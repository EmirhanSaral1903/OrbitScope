"""Pre-registered blind long-period search (docs/preregistration-duo.md). Settings and criteria are fixed there."""

import argparse
import importlib.util
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


longsearch = load("longsearch", "long-search.py")
eventsys = load("eventsys", "event-systematics.py")
MIN_SNR, NULL_RATIO, MAX_DEPTH = 10.0, 1.5, 0.03


def criteria(signal, null, check):
    """The registered candidate criteria (docs/preregistration-duo.md). Returns the rejection reasons."""
    reasons = []
    if signal["snr"] < MIN_SNR:
        reasons.append(f"SNR {signal['snr']:.1f} < {MIN_SNR}")
    if null and signal["snr"] < NULL_RATIO * null:
        reasons.append(f"SNR < {NULL_RATIO} x null ({null:.1f})")
    if signal["events"] < 2:
        reasons.append("fewer than two supported events")
    if check.get("error"):
        reasons.append("event check failed: " + check["error"][:80])
    elif check.get("systematic"):
        reasons.append(f"event check: {check['flagged']}/{len(check['events'])} events flagged")
    return reasons


def run(job):
    target, consistency = job
    sectors, spans = longsearch.load_sectors([(f["sector"], f["file"]) for f in target["files"]])
    req = dict(sectors=sectors, minPeriod=10, maxPeriod=300, maxSignals=3, nullTest=True, eventConsistency=consistency)
    req.update(longsearch.density_prior(target))
    try:
        res = longsearch.search(req)
    except Exception as exc:
        return dict(tic=target["tic"], error=str(exc))
    null = res.get("nullSnr")
    signals = []
    for s in res["signals"]:
        try:
            sysr = eventsys.check(spans, s)
        except Exception as exc:
            sysr = dict(error=str(exc))
        reasons = criteria(s, null, sysr)
        status = "candidate" if not reasons else "rejected"
        if status == "candidate" and s["depth"] > MAX_DEPTH:
            status = "EB-like"
        aliases = s.get("aliases") or {}
        signals.append(
            dict(
                period=s["period"],
                epoch=s["epoch"],
                durationHours=s["duration"],
                depth=s["depth"],
                snr=s["snr"],
                events=s["events"],
                nullSnr=null,
                status=status,
                reasons=reasons,
                aliases=aliases.get("ranked"),
                mostProbable=aliases.get("mostProbable"),
                eventCheck=sysr,
            )
        )
    return dict(tic=target["tic"], tmag=target.get("tmag"), sectors=len(target["files"]), nullSnr=null, signals=signals)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=4)
    # The registered analysis predates the missing-event veto (4.7), so it runs without it by default.
    parser.add_argument("--consistency", action="store_true", help="enable the 4.7 missing-event veto")
    parser.add_argument("--out", default=None, help="default: results.json, or results-veto.json with --consistency")
    args = parser.parse_args()
    targets = json.loads(Path("data/duo-search/targets.json").read_text(encoding="utf8"))["targets"]
    with ProcessPoolExecutor(args.workers) as pool:
        rows = list(pool.map(run, [(t, args.consistency) for t in targets]))
    signals = [s for r in rows for s in r.get("signals", [])]
    count = lambda k: sum(s["status"] == k for s in signals)
    summary = dict(
        stars=len(rows),
        errors=sum("error" in r for r in rows),
        signals=len(signals),
        candidates=count("candidate"),
        ebLike=count("EB-like"),
        rejected=count("rejected"),
        starsWithCandidate=sum(any(s["status"] == "candidate" for s in r.get("signals", [])) for r in rows),
    )
    Path(args.out or f"data/duo-search/results{'-veto' if args.consistency else ''}.json").write_text(
        json.dumps(dict(preregistration="docs/preregistration-duo.md", summary=summary, rows=rows), indent=1),
        encoding="utf8",
    )
    print(json.dumps(summary, indent=1))
    for r in rows:
        for s in r.get("signals", []):
            if s["status"] != "rejected":
                print(r["tic"], s["status"], round(s["period"], 3), round(s["snr"], 1), r["nullSnr"])


if __name__ == "__main__":
    main()
