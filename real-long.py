"""Blind long-period search on confirmed planets (data/real-long/targets.json)."""

import argparse
import importlib.util
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location("longsearch", Path(__file__).with_name("long-search.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
spec = importlib.util.spec_from_file_location("eventsys", Path(__file__).with_name("event-systematics.py"))
eventsys = importlib.util.module_from_spec(spec)
spec.loader.exec_module(eventsys)


def files(target):
    if target.get("files"):
        return [f["file"] for f in target["files"]]
    return [f".cache/tess/{target['tic']}-s{s}.json" for s in target["sectors"]]


def sector_spans(target):
    out = []
    for s, file in zip(target["sectors"], files(target)):
        data = json.loads(Path(file).read_text(encoding="utf8"))
        out.append(dict(sector=s, source=data["source"], start=data["points"][0][0], end=data["points"][-1][0]))
    return out


def load(target, mask):
    sectors = []
    known = [
        dict(period=p["period"], epoch=p["epoch"], duration=p["durationHours"] or 6)
        for p in target["planets"]
        if mask and p["epoch"] is not None and abs(p["period"] / target["period"] - 1) > 0.01
    ]
    for file in files(target):
        data = json.loads(Path(file).read_text(encoding="utf8"))
        a = module.decimate(np.asarray(data["points"], dtype=float), 8000)
        sectors.append({"points": module.remove_known(a, known).tolist()})
    return sectors


def near(p, q, tol=0.01):
    return abs(p / q - 1) < tol


def systematics(target, signal):
    try:
        r = eventsys.check(sector_spans(target), signal)
        return dict(
            systematic=r["systematic"],
            flagged=r["flagged"],
            events=len(r["events"]),
            consistency=r["consistency"],
            detail=r["events"],
        )
    except Exception as exc:
        return dict(error=str(exc))


def judge(target, found):
    period = target["period"]
    match, rank, inset, other, phase = "missed", None, False, None, None
    if found:
        aliases = found.get("aliases") or {}
        ranked = aliases.get("ranked") or []
        # Archive ephemerides propagated over years can drift: allow 3 sigma of n * sigma_P.
        cycles = abs(found["epoch"] - target["epoch"]) / period
        tol = max(0.5, 3 * cycles * float(target.get("periodError") or 0))

        def offset(q):
            return abs((target["epoch"] - found["epoch"] + q / 2) % q - q / 2)

        same = lambda q: near(q, period) and offset(q) < tol
        inset = any(same(q) for q in aliases.get("periods", []))
        rank = next((j + 1 for j, a in enumerate(ranked) if same(a["period"])), None)
        phase = offset(found["period"])
        if same(found["period"]):
            match = "recovered"
        elif any(near(found["period"], period * k) for k in [0.5, 2, 1 / 3, 3]):
            match = "harmonic"
        else:
            for p in target["planets"]:
                if not near(p["period"], period) and any(near(found["period"], p["period"] * k) for k in [1, 2, 3]):
                    match, other = "otherPlanet", p["name"]
    return match, rank, inset, other, phase


def run(job):
    target, mask, signals, check = job
    check = check and not mask
    req = {"sectors": load(target, mask), "minPeriod": 10, "maxPeriod": 300, "maxSignals": signals, "nullTest": True}
    # Archive densities outside 0.01-50 g/cm3 are treated as unreliable (e.g. Kepler-1731: 102.9).
    if target.get("stellarDensity") and 0.01 < float(target["stellarDensity"]) < 50:
        rho = float(target["stellarDensity"])
        err = float(target.get("stellarDensityError") or 0.3 * rho)
        req.update(stellarDensity=rho, densityFraction=max(0.1, err / rho))
    try:
        res = module.search(req)
    except Exception as exc:
        return dict(tic=target["tic"], masked=mask, match="error", error=str(exc))
    found, period = res["found"], target["period"]
    match, rank, inset, other, phase = judge(target, found)
    later = [judge(target, s) for s in res.get("signals", [])]
    signal = next((i + 1 for i, j in enumerate(later) if j[0] == "recovered"), None)
    signalRank1 = next((i + 1 for i, j in enumerate(later) if j[1] == 1), None)
    alternatives = [a["period"] for a in res["alternatives"]]
    return dict(
        tic=target["tic"],
        name=target["name"],
        period=period,
        transitsCovered=target.get("transitsCoveredAll", target["transitsCovered"]),
        depthPercent=target["depthPercent"],
        masked=mask,
        match=match,
        otherPlanet=other,
        epochOffsetDays=phase,
        inAliasSet=inset,
        aliasRank=rank,
        recoveredInSignal=signal,
        aliasRank1InSignal=signalRank1,
        nullSnr=res.get("nullSnr"),
        signals=[
            dict(
                period=s["period"],
                epoch=s["epoch"],
                snr=s["snr"],
                systematics=systematics(target, s) if check else None,
            )
            for s in res.get("signals", [])
        ],
        inAlternatives=any(near(q, period) for q in alternatives),
        found=(
            dict(period=found["period"], epoch=found["epoch"], snr=found["snr"], durationHours=found["duration"])
            if found
            else None
        ),
        aliasCount=len((found or {}).get("aliases", {}).get("periods", [])) if found else 0,
        mostProbable=((found or {}).get("aliases") or {}).get("mostProbable"),
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--out", default="data/real-long/results.json")
    parser.add_argument("--targets", default="data/real-long/targets.json")
    parser.add_argument(
        "--systematics", action="store_true", help="event-level centroid/gap check (downloads LC files)"
    )
    parser.add_argument("--signals", type=int, default=3, help="search again after masking each signal")
    args = parser.parse_args()
    targets = json.loads(Path(args.targets).read_text(encoding="utf8"))["targets"]
    jobs = [(t, m, args.signals, args.systematics) for m in (False, True) for t in targets]
    with ProcessPoolExecutor(args.workers) as pool:
        rows = list(pool.map(run, jobs))

    def summary(mask):
        r = [x for x in rows if x["masked"] == mask]
        count = lambda f: sum(1 for x in r if f(x))
        return dict(
            targets=len(r),
            recovered=count(lambda x: x["match"] == "recovered"),
            harmonic=count(lambda x: x["match"] == "harmonic"),
            otherPlanet=count(lambda x: x["match"] == "otherPlanet"),
            inAliasSet=count(lambda x: x["inAliasSet"]),
            aliasTop1=count(lambda x: x["aliasRank"] == 1),
            aliasTop3=count(lambda x: x["aliasRank"] is not None and x["aliasRank"] <= 3),
            inAlternatives=count(lambda x: x["inAlternatives"]),
            recoveredAnySignal=count(lambda x: x.get("recoveredInSignal")),
            aliasTop1AnySignal=count(lambda x: x.get("aliasRank1InSignal")),
            errors=count(lambda x: x["match"] == "error"),
        )

    out = dict(
        method="Blind long-search.py (10-300 d, defaults) on SPOC curves of confirmed planets. "
        "'blind': nothing masked. 'siblingsMasked': other known planets of the system masked. "
        "Host density from the archive feeds the alias ranking only. With --signals N the strongest signal is masked and the search repeated; 'AnySignal' counts use all N. Recovered: period within 1% and epoch within max(0.5 d, 3 x propagated archive timing error).",
        blind=summary(False),
        siblingsMasked=summary(True),
        rows=rows,
    )
    Path(args.out).write_text(json.dumps(out, indent=1), encoding="utf8")
    print(json.dumps({k: out[k] for k in ("blind", "siblingsMasked")}, indent=1))


if __name__ == "__main__":
    main()
