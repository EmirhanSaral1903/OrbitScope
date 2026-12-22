"""False-positive features for the TESS TOI benchmark and their evaluation.

Adds to the six detection features of evaluate-tess.js: ModShift-style metrics,
transit shape (V vs U), depth, implied planet radius (TIC stellar radius) and
the TIC contamination ratio. Logistic regression (L2) is evaluated on the fixed
host split (100 development / 400 test) and with repeated stratified 5-fold
cross-validation over all 500 hosts (one sector per host, so folds are host-disjoint).
Labels are TFOPWG dispositions (CP vs FP), not planet probabilities.
"""

import argparse
import importlib.util
import json
import math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


analysis = load("analysis", "analysis-backend.py")
longsearch = load("longsearch", "long-search.py")
BASE = ["logSnr", "logEvents", "oddEven", "secondary", "scatterRatio", "logDutyCycle"]
NEW = ["MS1", "MS2", "MS3", "MS4", "MS5", "MS6", "shape", "logDepth", "logRadius", "logContamination", "tmag"]
GAIA = ["logRuwe", "nonSingleStar"]


def features(job):
    record, star = job
    f = record["found"]
    out = dict(zip(BASE, record["features"]))
    if not f:
        return out
    a = np.asarray(json.loads(Path(record["cache"]).read_text(encoding="utf8"))["points"], dtype=float)
    a = a[np.isfinite(a).all(axis=1)]
    t, y = a[:, 0], a[:, 1]
    window = max(1.0, 3 * f["duration"] / 24)
    y = y / longsearch.biweight_trend(t, y, window)
    try:
        ms = analysis.modshift(
            dict(points=np.column_stack((t, y)).tolist(), **{k: f[k] for k in ("period", "epoch", "duration")})
        )
        out.update({k: float(np.clip(v, -50, 50)) for k, v in ms["metrics"].items()})
    except Exception:
        pass
    phase = np.abs((t - f["epoch"] + f["period"] / 2) % f["period"] - f["period"] / 2) * 24
    full, inner = phase < f["duration"] / 2, phase < f["duration"] / 4
    if inner.sum() >= 5 and full.sum() >= 10:
        base = np.median(y[phase > f["duration"]])
        dfull, dinner = base - np.mean(y[full]), base - np.mean(y[inner])
        # Box: inner == full; U-shaped transit: slightly deeper inside; V-shaped (grazing EB): much deeper inside.
        out["shape"] = float(np.clip(dinner / dfull, 0, 3)) if dfull > 0 else None
    depth = max(f["depth"], 1e-6)
    out["logDepth"] = math.log10(depth)
    if star and star.get("radius"):
        out["logRadius"] = math.log10(math.sqrt(depth) * star["radius"] * 109.1)
    if star and star.get("contratio") is not None:
        out["logContamination"] = math.log10(star["contratio"] + 1e-4)
    if star and star.get("tmag") is not None:
        out["tmag"] = star["tmag"]
    if star and star.get("gaia") and star["gaia"].get("ruwe") is not None:
        out["logRuwe"] = math.log10(star["gaia"]["ruwe"])
        out["nonSingleStar"] = float(bool(star["gaia"]["nonSingleStar"]))
    return out


def matrix(rows, names, fill=None):
    x = np.array([[np.nan if r["x"].get(n) is None else r["x"][n] for n in names] for r in rows], dtype=float)
    fill = np.nanmedian(x, axis=0) if fill is None else fill
    fill = np.where(np.isfinite(fill), fill, 0)
    x = np.where(np.isfinite(x), x, fill)
    return x, fill


def fit(x, y, l2=1.0):
    mean, sd = x.mean(0), x.std(0)
    sd[sd == 0] = 1
    z = np.column_stack((np.ones(len(x)), (x - mean) / sd))
    w = np.zeros(z.shape[1])
    for _ in range(50):  # Newton iterations
        p = 1 / (1 + np.exp(-np.clip(z @ w, -30, 30)))
        reg = np.r_[0, np.full(len(w) - 1, l2)]
        g = z.T @ (p - y) + reg * w
        h = (z * (p * (1 - p))[:, None]).T @ z + np.diag(reg)
        step = np.linalg.solve(h, g)
        w -= step
        if np.max(np.abs(step)) < 1e-8:
            break
    return dict(mean=mean, sd=sd, w=w)


def predict(model, x):
    z = np.column_stack((np.ones(len(x)), (x - model["mean"]) / model["sd"]))
    return 1 / (1 + np.exp(-np.clip(z @ model["w"], -30, 30)))


def auc(score, y):
    order = np.argsort(score)
    ranks = np.empty(len(score))
    ranks[order] = np.arange(1, len(score) + 1)
    pos = y == 1
    return float((ranks[pos].sum() - pos.sum() * (pos.sum() + 1) / 2) / (pos.sum() * (~pos).sum()))


def youden(score, y):
    best, cut = -1, 0.5
    for c in np.unique(score):
        tpr, fpr = np.mean(score[y == 1] >= c), np.mean(score[y == 0] >= c)
        if tpr - fpr > best:
            best, cut = tpr - fpr, c
    return float(cut)


def bootstrap_auc(score, y, n=2000, seed=3):
    rng = np.random.default_rng(seed)
    values = []
    for _ in range(n):
        i = rng.integers(0, len(y), len(y))
        if 0 < y[i].sum() < len(i):
            values.append(auc(score[i], y[i]))
    return [float(np.percentile(values, 2.5)), float(np.percentile(values, 97.5))]


def split_eval(rows, names):
    dev, test = [r for r in rows if r["split"] == "development"], [r for r in rows if r["split"] == "test"]
    xd, fill = matrix(dev, names)
    xt, _ = matrix(test, names, fill)
    yd, yt = np.array([r["y"] for r in dev]), np.array([r["y"] for r in test])
    model = fit(xd, yd)
    cut = youden(predict(model, xd), yd)
    s = predict(model, xt)
    return dict(
        auc=auc(s, yt),
        aucCI=bootstrap_auc(s, yt),
        recall=float(np.mean(s[yt == 1] >= cut)),
        falsePositiveRate=float(np.mean(s[yt == 0] >= cut)),
        n=len(test),
    )


def cv_eval(rows, names, repeats=20, folds=5):
    y = np.array([r["y"] for r in rows])
    aucs = []
    for rep in range(repeats):
        rng = np.random.default_rng(100 + rep)
        fold = np.empty(len(rows), dtype=int)
        for label in (0, 1):
            idx = np.flatnonzero(y == label)
            rng.shuffle(idx)
            fold[idx] = np.arange(len(idx)) % folds
        score = np.empty(len(rows))
        for k in range(folds):
            train, held = fold != k, fold == k
            xtr, fill = matrix([r for r, m in zip(rows, train) if m], names)
            xte, _ = matrix([r for r, m in zip(rows, held) if m], names, fill)
            score[held] = predict(fit(xtr, y[train]), xte)
        aucs.append(auc(score, y))
    return dict(auc=float(np.mean(aucs)), aucSd=float(np.std(aucs)), repeats=repeats, folds=folds, n=len(rows))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--out", default="data/tess-benchmark/fp-features.json")
    args = parser.parse_args()
    results = json.loads(Path("data/tess-benchmark/results.json").read_text(encoding="utf8"))
    manifest = {
        r["tid"]: r for r in json.loads(Path("data/tess-benchmark/manifest.json").read_text(encoding="utf8"))["records"]
    }
    stars = json.loads(Path("data/tess-benchmark/tic.json").read_text(encoding="utf8"))["stars"]
    gaia = json.loads(Path("data/external/gaia-ruwe.json").read_text(encoding="utf8"))["stars"]
    for tic, s in stars.items():
        s["gaia"] = gaia.get(tic)
    records = [dict(r, cache=manifest[r["tid"]]["cache"]) for r in results["records"]]
    with ProcessPoolExecutor(args.workers) as pool:
        feats = list(pool.map(features, [(r, stars.get(r["tid"])) for r in records], chunksize=4))
    rows = [
        dict(tid=r["tid"], split=r["split"], y=int(r["positive"]), recovered=r["match"] == "recovered", x=x)
        for r, x in zip(records, feats)
    ]
    sets = {
        "base": BASE,
        "base+modshift": BASE + NEW[:6],
        "base+shape+depth": BASE + ["shape", "logDepth"],
        "base+star": BASE + ["logRadius", "logContamination", "tmag"],
        "all": BASE + NEW,
        "base+star+gaia": BASE + ["logRadius", "logContamination", "tmag"] + GAIA,
        "all+gaia": BASE + NEW + GAIA,
    }
    report = dict(
        method=__doc__.strip(),
        coverage={n: sum(r["x"].get(n) is not None for r in rows) for n in BASE + NEW + GAIA},
        split={k: split_eval(rows, v) for k, v in sets.items()},
        crossValidation={k: cv_eval(rows, v) for k, v in sets.items()},
        recoveredOnly={
            k: cv_eval([r for r in rows if r["recovered"]], v) for k, v in (("base", BASE), ("all", BASE + NEW))
        },
        rows=rows,
    )
    Path(args.out).write_text(json.dumps(report, indent=1, allow_nan=False), encoding="utf8")
    print(json.dumps({k: report[k] for k in ("coverage", "split", "crossValidation", "recoveredOnly")}, indent=1))


if __name__ == "__main__":
    main()
