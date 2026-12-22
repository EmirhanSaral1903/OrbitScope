"""Injection-recovery completeness of the pre-registered blind search (data/duo-search).

Transits are injected into the same TESS-SPOC light curves (and into the light-curve
files read by the event check), and the registered search and candidate criteria are
applied unchanged. A trial counts as recovered when one of the reported signals matches
the injected period (1 %) and epoch and passes all criteria. The null SNR of each star is
taken from the uninjected run (data/duo-search/results.json), not recomputed per trial.
"""

import argparse
import json
import math
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

import importlib.util


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


longsearch = load("longsearch", "long-search.py")
eventsys = load("eventsys", "event-systematics.py")
duo = load("duo", "duo-search.py")
STARS = {}
# Prefixes of duo.criteria() reasons -> short labels.
CATEGORY = {"SNR <": "null", "SNR ": "snr", "fewer": "events", "event check": "eventCheck"}


def init(targets, nulls):
    for t in targets:
        sectors, spans = longsearch.load_sectors([(f["sector"], f["file"]) for f in t["files"]])
        arrays = [np.asarray(s["points"]) for s in sectors]
        STARS[t["tic"]] = dict(target=t, sectors=arrays, spans=spans, null=nulls.get(t["tic"]))


def trial(job):
    ident, tic, period, radius, u_epoch, u_b, consistency, folded = job
    s = STARS[tic]
    t = s["target"]
    rstar = t.get("radius") or 1.0
    rho = t.get("rho") if t.get("rho") and 0.01 < t["rho"] < 50 else 1.41
    depth = (radius / (rstar * 109.1)) ** 2
    # Central duration for a circular orbit around this star, times sqrt(1 - b^2) with b ~ U(0, 0.9).
    hours = 13.0 * (period / 365.25) ** (1 / 3) * (1.41 / rho) ** (1 / 3) * math.sqrt(1 - (0.9 * u_b) ** 2)
    start = min(a[0, 0] for a in s["sectors"])
    epoch = start + u_epoch * period
    inject = dict(period=period, epoch=epoch, hours=hours, depth=depth)
    observed = set()
    sectors = []
    for a in s["sectors"]:
        tt, y = a[:, 0], a[:, 1] * eventsys.transit_shape(a[:, 0], period, epoch, hours, depth)
        inside = np.abs((tt - epoch + period / 2) % period - period / 2) <= hours / 48
        cycles, counts = np.unique(np.rint((tt[inside] - epoch) / period), return_counts=True)
        observed.update(int(c) for c, n in zip(cycles, counts) if n >= 3)
        sectors.append({"points": np.column_stack((tt, y)).tolist()})
    row = dict(
        id=ident,
        tic=tic,
        period=period,
        radius=radius,
        depth=depth,
        hours=hours,
        epoch=float(epoch),
        observed=len(observed),
    )
    if len(observed) < 2:
        return dict(row, outcome="unobservable")
    req = dict(
        sectors=sectors, minPeriod=10, maxPeriod=300, maxSignals=3, eventConsistency=consistency, foldedSeeds=folded
    )
    req.update(longsearch.density_prior(t))
    try:
        res = longsearch.search(req)
    except Exception as exc:
        return dict(row, outcome="error", error=str(exc))
    outcome = "missed"
    for sig in res["signals"]:
        phase = abs((epoch - sig["epoch"] + sig["period"] / 2) % sig["period"] - sig["period"] / 2)
        if abs(sig["period"] / period - 1) >= 0.01 or phase > max(0.3, hours / 24):
            continue
        try:
            check = eventsys.check(s["spans"], sig, inject=inject)
        except Exception as exc:
            check = dict(error=str(exc))
        reasons = [
            CATEGORY[next(k for k in CATEGORY if r.startswith(k))]
            for r in duo.criteria(sig, s["null"], check, folded=folded)
        ]
        if not reasons and sig["depth"] > duo.MAX_DEPTH:
            reasons.append("ebLike")
        outcome = "recovered" if not reasons else "found:" + "+".join(reasons)
        break
    return dict(row, outcome=outcome)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--pipeline", choices=sorted(duo.PIPELINES), default="current")
    parser.add_argument(
        "--out", default=None, help="default: completeness.json (current) or completeness-<pipeline>.json"
    )
    args = parser.parse_args()
    targets = json.loads(Path("data/duo-search/targets.json").read_text(encoding="utf8"))["targets"]
    # Null SNRs come from the search run with the same settings (the veto also applies to the inverted search).
    name = duo.OUTPUT[args.pipeline]
    veto, folded = duo.PIPELINES[args.pipeline]
    results = json.loads(Path("data/duo-search/" + name).read_text(encoding="utf8"))
    nulls = {r["tic"]: r.get("nullSnr") for r in results["rows"]}
    periods, radii = [25, 50, 100, 200], [2, 3, 4, 6]
    rng = random.Random(2026)
    jobs = []
    for t in targets:
        for p in periods:
            for r in radii:
                for _ in range(args.repeats):
                    jobs.append((len(jobs), t["tic"], p, r, rng.random(), rng.random(), veto, folded))
    # Trials are appended to a cache as they finish, so an interrupted run resumes where it stopped.
    tag = {"registered": "noveto", "4.7": "veto", "current": "current"}[args.pipeline]
    cache = Path(f".cache/completeness/{tag}-r{args.repeats}.jsonl")
    cache.parent.mkdir(parents=True, exist_ok=True)
    done = {}
    if cache.exists():
        for line in cache.read_text(encoding="utf8").splitlines():
            if line.strip():
                row = json.loads(line)
                done[row["id"]] = row
    todo = [j for j in jobs if j[0] not in done]
    print(f"{len(done)} cached, {len(todo)} to run", flush=True)
    with ProcessPoolExecutor(args.workers, initializer=init, initargs=(targets, nulls)) as pool, cache.open("a") as out:
        for i, row in enumerate(pool.map(trial, todo, chunksize=1), 1):
            done[row["id"]] = row
            out.write(json.dumps(row, default=float) + "\n")
            out.flush()
            if i % 20 == 0:
                print(f"{len(done)} / {len(jobs)}", flush=True)
    rows = [done[j[0]] for j in jobs]
    grid = {}
    for p in periods:
        for r in radii:
            cell = [x for x in rows if x["period"] == p and x["radius"] == r]
            obs = [x for x in cell if x["outcome"] != "unobservable"]
            grid[f"{p}d_{r}Re"] = dict(
                trials=len(cell),
                observable=len(obs),
                recovered=sum(x["outcome"] == "recovered" for x in obs),
                foundButRejected=sum(x["outcome"].startswith("found") for x in obs),
            )
    # Expected single-event SNR of each injection on the uninjected light curve (bin noise, red-noise beta,
    # number of 0.02 d bins in the event). The search builds periods from pairs of single events with SNR >= 5,
    # so recovery is expected to follow this quantity rather than the folded SNR.
    noise = {}
    for t in targets:
        sectors, _ = longsearch.load_sectors([(f["sector"], f["file"]) for f in t["files"]])
        tt, yy, ww = longsearch.binned(sectors, known=[], window=2.0)
        noise[t["tic"]] = (float(np.median(1 / np.sqrt(ww))), longsearch.red_noise(tt, yy, ww))
    for x in rows:
        sigma, beta = noise[x["tic"]]
        days = x["hours"] / 24
        x["eventSnr"] = x["depth"] / (sigma / math.sqrt(max(1.0, days / 0.02)) * longsearch.beta_for(beta, days))
    edges = [0, 3, 5, 7, 10, 20, 1e9]
    by_snr = []
    for lo, hi in zip(edges, edges[1:]):
        cell = [x for x in rows if lo <= x["eventSnr"] < hi and x["outcome"] != "unobservable"]
        by_snr.append(
            dict(
                eventSnr=[lo, hi if hi < 1e9 else None],
                observable=len(cell),
                recovered=sum(x["outcome"] == "recovered" for x in cell),
                foundButRejected=sum(x["outcome"].startswith("found") for x in cell),
            )
        )
    # Same grid restricted to stars the search marks as searchable (6 h noise <= NOISE_LIMIT_PPM).
    limit = longsearch.NOISE_LIMIT_PPM
    six = {tic: s / math.sqrt(0.25 / 0.02) * longsearch.beta_for(b, 0.24) * 1e6 for tic, (s, b) in noise.items()}
    quiet = {tic for tic, v in six.items() if v <= limit}
    grid_searchable = {}
    for p in periods:
        for r in radii:
            obs = [x for x in rows if x["period"] == p and x["radius"] == r and x["outcome"] != "unobservable"]
            obs = [x for x in obs if x["tic"] in quiet]
            grid_searchable[f"{p}d_{r}Re"] = dict(
                observable=len(obs), recovered=sum(x["outcome"] == "recovered" for x in obs)
            )
    reasons = {}
    for x in rows:
        if x["outcome"].startswith("found:"):
            for k in x["outcome"][6:].split("+"):
                reasons[k] = reasons.get(k, 0) + 1
    out = dict(
        method=__doc__.strip(),
        periods=periods,
        radiiEarth=radii,
        repeats=args.repeats,
        pipeline=args.pipeline,
        eventConsistency=veto,
        foldedSeeds=folded,
        grid=grid,
        byEventSnr=by_snr,
        noise6hPpm={tic: round(v, 1) for tic, v in six.items()},
        searchableStars=len(quiet),
        gridSearchable=grid_searchable,
        rejectionReasons=reasons,
        rows=rows,
    )
    out_file = args.out or "data/duo-search/" + (
        "completeness.json" if args.pipeline == "current" else f"completeness-{args.pipeline}.json"
    )
    Path(out_file).write_text(json.dumps(out, indent=1), encoding="utf8")
    print(json.dumps({k: out[k] for k in ("grid", "gridSearchable", "byEventSnr", "rejectionReasons")}, indent=1))


if __name__ == "__main__":
    main()
