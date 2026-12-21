"""Empirical false-alarm calibration for the long-period search.

Null realisations are built from real multi-sector TESS curves that contain no
injected signal:
  * inverted: flux -> 2*median - flux, so true dips become bumps and only
    noise/systematics can produce a dip detection;
  * shifted: each sector's flux is circularly shifted in time by a random
    fraction of the sector, which destroys any cross-sector periodicity while
    keeping the noise properties of each sector.
Known TOI transits are masked first. The distribution of the top SNR across
null realisations gives an empirical threshold for a chosen false-alarm rate
per star. Realisations on the same star are correlated, so the thresholds are
descriptive, not a population-level calibration.
"""

import argparse
import importlib.util
import json
import math
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np

spec = importlib.util.spec_from_file_location("long_search", Path(__file__).with_name("long-search.py"))
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)


def load(host):
    out = []
    for s in host["sectors"]:
        paths = [Path(f"data/tess/{host['tic']}-s{s}.json"), Path(f".cache/tess/{host['tic']}-s{s}.json")]
        f = next((p for p in paths if p.exists()), None)
        if not f:
            raise ValueError(f"Eksik eğri: {host['tic']} sektör {s}")
        a = np.asarray(json.loads(f.read_text(encoding="utf8"))["points"], dtype=float)
        a = search.decimate(a, 8000)
        out.append(search.remove_known(a, host.get("known", [])))
    return out


def realise(sectors, kind, rng):
    result = []
    for a in sectors:
        t, y = a[:, 0].copy(), a[:, 1].copy()
        if kind == "inverted":
            y = 2 * np.median(y) - y
        else:
            y = np.roll(y, int(rng.random() * len(y)))
        result.append({"points": np.column_stack((t, y)).tolist()})
    return result


def job(args):
    host, kind, seed, options = args
    rng = random.Random(seed)
    try:
        r = search.search({"sectors": realise(load(host), kind, rng), "minPeriod": 10, "maxPeriod": 300, **options})
        f = r["found"]
        return dict(
            tic=host["tic"],
            kind=kind,
            seed=seed,
            snr=f["snr"] if f else 0.0,
            period=f["period"] if f else None,
            events=f["events"] if f else 0,
        )
    except Exception as exc:
        return dict(tic=host["tic"], kind=kind, seed=seed, error=str(exc))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--hosts", nargs="+", default=["data/validation5/hosts.json", "data/long-benchmark/hosts.json"])
    p.add_argument("--shifts", type=int, default=8)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--detrend-window", type=float, default=2.0)
    p.add_argument("--white-noise", action="store_true")
    p.add_argument("--out", default="data/null-test/long.json")
    a = p.parse_args()
    options = {"detrendWindow": a.detrend_window, "redNoise": not a.white_noise}
    hosts = [
        h for f in a.hosts for h in json.loads(Path(f).read_text(encoding="utf8"))["hosts"] if len(h["sectors"]) >= 2
    ]
    jobs = [(h, "inverted", 0, options) for h in hosts] + [
        (h, "shifted", 1000 + i, options) for h in hosts for i in range(a.shifts)
    ]
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        rows = list(pool.map(job, jobs))
    snr = np.array([r["snr"] for r in rows if "snr" in r])
    q = lambda x: float(np.quantile(snr, x)) if len(snr) else None
    report = dict(
        method=__doc__.strip(),
        searchOptions=options,
        hosts=len(hosts),
        realisations=len(rows),
        errors=sum("error" in r for r in rows),
        thresholds={"fap10": q(0.90), "fap5": q(0.95), "fap1": q(0.99), "max": float(snr.max()) if len(snr) else None},
        perHost={
            h["tic"]: dict(
                max=max([r["snr"] for r in rows if r["tic"] == h["tic"] and "snr" in r], default=None),
                inverted=next((r.get("snr") for r in rows if r["tic"] == h["tic"] and r["kind"] == "inverted"), None),
            )
            for h in hosts
        },
        note="fapX = top-SNR quantile over null star-realisations. Null SNR is strongly host dependent; "
        "use perHost maxima for a given star rather than the pooled quantiles. fap1 needs >=100 realisations per host to be meaningful.",
        rows=rows,
    )
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1), encoding="utf8")
    print(json.dumps(report["thresholds"]), report["realisations"], "realisations", report["errors"], "errors")


if __name__ == "__main__":
    main()
