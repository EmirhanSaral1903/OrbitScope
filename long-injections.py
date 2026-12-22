"""Blind long-period injection/recovery on pinned, real multi-sector TESS data."""

import argparse
import importlib.util
import json
import math
import os
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np

spec = importlib.util.spec_from_file_location("long_search", Path(__file__).with_name("long-search.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
HOSTS = {}
SEARCH = {}
DECIMATE = "mean"


def init(hosts, options=None):
    global HOSTS, SEARCH, DECIMATE
    HOSTS = {}
    SEARCH = dict(options or {})
    DECIMATE = SEARCH.pop("decimate", "mean")
    for h in hosts:
        sectors = []
        for s in h["sectors"]:
            paths = [Path(f"data/tess/{h['tic']}-s{s}.json"), Path(f".cache/tess/{h['tic']}-s{s}.json")]
            file = next((p for p in paths if p.exists()), None)
            if not file:
                raise ValueError(f"Eksik eğri: {h['tic']} sektör {s}")
            data = json.loads(file.read_text(encoding="utf8"))
            a = np.asarray(data["points"], dtype=float)
            if DECIMATE == "stride":
                a = a[:: max(1, math.ceil(len(a) / 8000))]
            else:
                a = module.decimate(a, 8000)
            sectors.append(module.remove_known(a, h.get("known", [])))
        if len(sectors) >= 2:
            HOSTS[h["tic"]] = sectors


def trial(job):
    ident, tic, period, depth, phase = job
    sectors = HOSTS[tic]
    start = min(a[0, 0] for a in sectors)
    epoch = start + phase * period
    duration = 4 * (period / 30) ** (1 / 3)  # hours, illustrative solar-like transit
    injected = []
    observed = set()
    for a in sectors:
        t, y = a.T
        delta = (t - epoch + period / 2) % period - period / 2
        shape = np.clip((duration / 48 - np.abs(delta)) / (duration / 48 * 0.28), 0, 1)
        cycles = np.rint((t - epoch) / period).astype(int)
        for cycle in np.unique(cycles[np.abs(delta) <= duration / 48]):
            if np.sum((cycles == cycle) & (np.abs(delta) <= duration / 48)) >= 3:
                observed.add(int(cycle))
        injected.append({"points": np.column_stack((t, y * (1 - depth * shape))).tolist()})
    match = "unobservable"
    found = None
    inAliases = False
    aliasRank = None
    if len(observed) >= 2:
        try:
            found = module.search({"sectors": injected, "minPeriod": 10, "maxPeriod": 300, **SEARCH})["found"]
            match = "missed"
            if found:
                rel = abs(found["period"] / period - 1)
                span = max(a[-1, 0] for a in sectors) - start
                align = abs((epoch - found["epoch"] + found["period"] / 2) % found["period"] - found["period"] / 2)
                if rel < 0.01 and rel * span < duration / 12 and align < duration / 24:
                    match = "recovered"
                elif any(abs(found["period"] / period - k) < 0.01 * k for k in [0.5, 2, 1 / 3, 3]):
                    match = "harmonic"
                aliases = (found.get("aliases") or {}).get("periods", [])
                inAliases = any(abs(q / period - 1) < 0.01 for q in aliases)
                ranked = (found.get("aliases") or {}).get("ranked") or []
                aliasRank = next((j + 1 for j, a in enumerate(ranked) if abs(a["period"] / period - 1) < 0.01), None)
        except Exception as exc:
            return dict(id=ident, tic=tic, period=period, depth=depth, match="error", error=str(exc))
    return dict(
        id=ident,
        tic=tic,
        period=period,
        depth=depth,
        epoch=epoch,
        duration=duration,
        observedEvents=len(observed),
        match=match,
        found=found,
        inAliasSet=bool(found and match != "unobservable" and inAliases),
        aliasCount=len((found or {}).get("aliases", {}).get("periods", [])) if found else 0,
        aliasRank=aliasRank if match != "unobservable" else None,
    )


def wilson(k, n):
    if not n:
        return None
    z = 1.96
    p = k / n
    den = 1 + z * z / n
    center = (p + z * z / (2 * n)) / den
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return [max(0, center - half), min(1, center + half)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--repeats", type=int, default=50)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument(
        "--detrend-window",
        type=float,
        default=2.0,
        help="biweight window in days; 0 = median normalisation (pre-4.2 behaviour)",
    )
    parser.add_argument("--white-noise", action="store_true", help="disable red-noise SNR scaling (pre-4.2 behaviour)")
    parser.add_argument("--stride", action="store_true", help="decimate by taking every k-th point (pre-4.2 behaviour)")
    parser.add_argument("--period-prior", type=float, default=-5 / 3, help="alias prior exponent, P^x")
    parser.add_argument("--no-consistency", action="store_true", help="disable the missing-event veto (pre-4.7)")
    parser.add_argument("--no-folded", action="store_true", help="disable folded BLS seeds (pre-4.8)")
    parser.add_argument("--tag", default="v6", help="cache/output tag, keeps experiments separate")
    parser.add_argument("--out", default="data/long-benchmark/injections.json")
    args = parser.parse_args()
    options = {
        "detrendWindow": args.detrend_window,
        "redNoise": not args.white_noise,
        "decimate": "stride" if args.stride else "mean",
        # Injected durations follow a Sun-like scaling, so the alias prior uses rho_sun.
        "stellarDensity": 1.41,
        "densityFraction": 0.3,
        "periodPrior": args.period_prior,
        "eventConsistency": not args.no_consistency,
        "foldedSeeds": not args.no_folded,
    }
    manifest = json.loads(Path("data/long-benchmark/hosts.json").read_text(encoding="utf8"))
    hosts = [h for h in manifest["hosts"] if len(h["sectors"]) >= 2]
    if not hosts:
        raise ValueError("Çok sektörlü hedef yok.")
    periods = [14, 30, 60, 100, 200, 280]
    depths = [0.0001, 0.0003, 0.001, 0.003]
    rng = random.Random(321)
    jobs = []
    for p in periods:
        for d in depths:
            for _ in range(args.repeats):
                h = hosts[len(jobs) % len(hosts)]
                jobs.append((len(jobs), h["tic"], p, d, rng.random()))
    cache = Path(f".cache/campaign4/injections-{args.tag}.jsonl")
    cache.parent.mkdir(parents=True, exist_ok=True)
    # Cache keys include the complete design, so changing it cannot reuse results.
    design = json.dumps({"hosts": hosts, "jobs": jobs, "options": options}, sort_keys=True)
    designfile = cache.with_suffix(".design.json")
    if designfile.exists() and designfile.read_text(encoding="utf8") != design:
        raise ValueError("Önbellek başka deney tasarımına ait. Ayrı bir çalışma dizini kullanın.")
    designfile.write_text(design, encoding="utf8")
    results = {}
    if cache.exists():
        for line in cache.read_text(encoding="utf8").splitlines():
            r = json.loads(line)
            results[r["id"]] = r
    pending = [j for j in jobs if j[0] not in results]
    with ProcessPoolExecutor(
        max_workers=max(1, min(args.workers, 8)), initializer=init, initargs=(hosts, options)
    ) as pool:
        with cache.open("a", encoding="utf8") as out:
            for r in pool.map(trial, pending, chunksize=1):
                results[r["id"]] = r
                out.write(json.dumps(r) + "\n")
                out.flush()
                if len(results) % 50 == 0:
                    print(len(results), "/", len(jobs), flush=True)
    rows = [results[i] for i in range(len(jobs))]
    grid = []
    for p in periods:
        for d in depths:
            cell = [r for r in rows if r["period"] == p and r["depth"] == d]
            n = len(cell)
            observable = sum(r.get("observedEvents", 0) >= 2 for r in cell)
            recovered = sum(r["match"] == "recovered" for r in cell)
            aliasSet = sum(bool(r.get("inAliasSet")) for r in cell)
            top1 = sum(r.get("aliasRank") == 1 for r in cell)
            top3 = sum((r.get("aliasRank") or 99) <= 3 for r in cell)
            grid.append(
                dict(
                    period=p,
                    depth=d,
                    n=n,
                    observable=observable,
                    recovered=recovered,
                    inAliasSet=aliasSet,
                    aliasTop1=top1,
                    aliasTop3=top3,
                    rate=recovered / n,
                    interval=wilson(recovered, n),
                    conditionalRate=recovered / observable if observable else None,
                )
            )
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # Full trial results remain reproducible and are compact enough to publish.
    out.write_text(
        json.dumps(
            dict(
                method="Blind event-pair search on real TESS curves; random phases, shared hosts; two-event coverage required. Rates are not independent population estimates.",
                searchOptions=options,
                trials=len(rows),
                hosts=len(hosts),
                grid=grid,
                results=rows,
            ),
            separators=(",", ":"),
        ),
        encoding="utf8",
    )
    print("Completed", len(rows), "trials", flush=True)
