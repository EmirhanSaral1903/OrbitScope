"""Independent-host long-period injection study, using the existing blind search."""

import argparse
import importlib.util
import json
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

spec = importlib.util.spec_from_file_location("injections", Path(__file__).with_name("long-injections.py"))
injections = importlib.util.module_from_spec(spec)
spec.loader.exec_module(injections)


def initialize(hosts, options=None):
    injections.init(hosts, options)


def run_trial(job):
    return injections.trial(job)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--detrend-window", type=float, default=2.0)
    parser.add_argument("--white-noise", action="store_true")
    parser.add_argument("--stride", action="store_true")
    parser.add_argument("--tag", default="v5")
    parser.add_argument("--out", default="data/validation5/results.json")
    args = parser.parse_args()
    options = {
        "detrendWindow": args.detrend_window,
        "redNoise": not args.white_noise,
        "decimate": "stride" if args.stride else "mean",
        "stellarDensity": 1.41,
        "densityFraction": 0.3,
        "eventConsistency": True,
        "foldedSeeds": True,
    }
    hosts = json.loads(Path("data/validation5/hosts.json").read_text(encoding="utf8"))["hosts"]
    if not hosts or any(len(h["sectors"]) < 2 for h in hosts):
        raise ValueError("En az iki sektörlü hedefler gerekli.")
    periods = [30, 60, 100, 200, 280]
    depths = [0.0003, 0.001, 0.003]
    rng = random.Random(5081)
    jobs = []
    for h in hosts:
        for p in periods:
            for d in depths:
                for _ in range(6):
                    jobs.append((len(jobs), h["tic"], p, d, rng.random()))
    cache = Path(".cache/validation5") / args.tag
    cache.mkdir(parents=True, exist_ok=True)
    design = json.dumps({"hosts": hosts, "jobs": jobs, "options": options}, sort_keys=True)
    designfile = cache / "design.json"
    log = cache / "trials.jsonl"
    if designfile.exists() and designfile.read_text(encoding="utf8") != design:
        raise ValueError("Deney tasarımı değişti. Önceki önbelleği ayrı bir dizine taşıyın.")
    designfile.write_text(design, encoding="utf8")
    results = {}
    if log.exists():
        for line in log.read_text(encoding="utf8").splitlines():
            r = json.loads(line)
            results[r["id"]] = r
    pending = [j for j in jobs if j[0] not in results]
    with ProcessPoolExecutor(
        max_workers=max(1, min(args.workers, 8)), initializer=initialize, initargs=(hosts, options)
    ) as pool:
        with log.open("a", encoding="utf8") as out:
            for r in pool.map(run_trial, pending, chunksize=1):
                results[r["id"]] = r
                out.write(json.dumps(r) + "\n")
                out.flush()
                if len(results) % 60 == 0:
                    print(len(results), "/", len(jobs), flush=True)
    rows = [results[i] for i in range(len(jobs))]

    def summarize(cell):
        n = len(cell)
        observable = sum(r.get("observedEvents", 0) >= 2 for r in cell)
        recovered = sum(r["match"] == "recovered" for r in cell)
        aliasSet = sum(bool(r.get("inAliasSet")) for r in cell)
        top1 = sum(r.get("aliasRank") == 1 for r in cell)
        top3 = sum((r.get("aliasRank") or 99) <= 3 for r in cell)
        return dict(
            n=n,
            observable=observable,
            recovered=recovered,
            inAliasSet=aliasSet,
            aliasTop1=top1,
            aliasTop3=top3,
            rate=recovered / n if n else None,
            conditionalRate=recovered / observable if observable else None,
            descriptiveInterval=injections.wilson(recovered, n),
            errors=sum(r["match"] == "error" for r in cell),
        )

    grid = [
        dict(period=p, depth=d, **summarize([r for r in rows if r["period"] == p and r["depth"] == d]))
        for p in periods
        for d in depths
    ]
    byhost = [dict(tic=h["tic"], **summarize([r for r in rows if r["tic"] == h["tic"]])) for h in hosts]
    report = dict(
        method="Blind event-pair search on real multi-sector TESS curves with seeded random phases. "
        "Convenience sample of high ecliptic latitude TOI hosts, excluded from prior benchmarks. "
        "Two observed events required. Wilson intervals treat trials as independent and are descriptive only; "
        "repeated injections on each host are correlated.",
        trials=len(rows),
        hosts=len(hosts),
        searchOptions=options,
        summary=summarize(rows),
        grid=grid,
        byHost=byhost,
    )
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2), encoding="utf8")
    print("Completed", len(rows), flush=True)


if __name__ == "__main__":
    main()
