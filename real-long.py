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


def load(target, mask):
    sectors = []
    known = [
        dict(period=p["period"], epoch=p["epoch"], duration=p["durationHours"] or 6)
        for p in target["planets"]
        if mask and p["epoch"] is not None and abs(p["period"] / target["period"] - 1) > 0.01
    ]
    for s in target["sectors"]:
        data = json.loads(Path(f".cache/tess/{target['tic']}-s{s}.json").read_text(encoding="utf8"))
        a = module.decimate(np.asarray(data["points"], dtype=float), 8000)
        sectors.append({"points": module.remove_known(a, known).tolist()})
    return sectors


def near(p, q, tol=0.01):
    return abs(p / q - 1) < tol


def run(job):
    target, mask = job
    req = {"sectors": load(target, mask), "minPeriod": 10, "maxPeriod": 300}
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
    alternatives = [a["period"] for a in res["alternatives"]]
    return dict(
        tic=target["tic"],
        name=target["name"],
        period=period,
        transitsCovered=target["transitsCovered"],
        depthPercent=target["depthPercent"],
        masked=mask,
        match=match,
        otherPlanet=other,
        epochOffsetDays=phase,
        inAliasSet=inset,
        aliasRank=rank,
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
    args = parser.parse_args()
    targets = json.loads(Path("data/real-long/targets.json").read_text(encoding="utf8"))["targets"]
    jobs = [(t, m) for m in (False, True) for t in targets]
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
            errors=count(lambda x: x["match"] == "error"),
        )

    out = dict(
        method="Blind long-search.py (10-300 d, defaults) on SPOC curves of confirmed planets. "
        "'blind': nothing masked. 'siblingsMasked': other known planets of the system masked. "
        "Host density from the archive feeds the alias ranking only. Recovered: period within 1% and epoch within max(0.5 d, 3 x propagated archive timing error).",
        blind=summary(False),
        siblingsMasked=summary(True),
        rows=rows,
    )
    Path(args.out).write_text(json.dumps(out, indent=1), encoding="utf8")
    print(json.dumps({k: out[k] for k in ("blind", "siblingsMasked")}, indent=1))


if __name__ == "__main__":
    main()
