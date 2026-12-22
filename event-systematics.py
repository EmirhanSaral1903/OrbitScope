"""Event-level systematics check for long-period signals.

For each predicted event of a signal, SPOC light-curve columns are read
(PDCSAP_FLUX, QUALITY, MOM_CENTR1/2). Out-of-event flux in a 1 d window is
regressed on time and centroid; the centroid term's contribution to the
in-event dip, divided by the observed dip, is the fraction "explained" by
image motion. Events close to a data gap (thermal settling) are also flagged.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

CACHE = Path(".cache/lc")


def fetch(source):
    if not source.startswith(
        (
            "https://stpubdata.s3.amazonaws.com/tess/public/",
            "https://mast.stsci.edu/api/v0.1/Download/file?uri=mast:HLSP/",
        )
    ):
        raise ValueError("Unexpected light-curve source")
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / source.rsplit("/", 1)[1]
    if not file.exists():
        part = file.with_suffix(".part")
        subprocess.run(
            ["curl", "--fail", "--silent", "--show-error", "--location", "--max-time", "120", "-o", str(part), source],
            check=True,
        )
        part.rename(file)
    return file


def columns(file):
    from astropy.io import fits

    with fits.open(file, memmap=False) as h:
        d = h[1].data
        out = {k: np.asarray(d[k], dtype=float) for k in ("TIME", "PDCSAP_FLUX", "MOM_CENTR1", "MOM_CENTR2")}
        out["QUALITY"] = np.asarray(d["QUALITY"])
    return out


def event(c, epoch, hours, window=1.0):
    t, f, q = c["TIME"], c["PDCSAP_FLUX"], c["QUALITY"]
    near = np.isfinite(t) & (np.abs(t - epoch) < window)
    if near.sum() < 20:
        return None
    half = hours / 48
    flagged = (
        float(np.mean(q[near & (np.abs(t - epoch) <= half)] != 0))
        if (near & (np.abs(t - epoch) <= half)).any()
        else 0.0
    )
    ok = near & (q == 0) & np.isfinite(f) & np.isfinite(c["MOM_CENTR1"]) & np.isfinite(c["MOM_CENTR2"])
    inside, outside = ok & (np.abs(t - epoch) <= half), ok & (np.abs(t - epoch) > 1.5 * half)
    if inside.sum() < 3 or outside.sum() < 10:
        return None
    y = f / np.median(f[outside]) - 1
    c1, c2 = c["MOM_CENTR1"] - np.median(c["MOM_CENTR1"][outside]), c["MOM_CENTR2"] - np.median(
        c["MOM_CENTR2"][outside]
    )
    X = np.column_stack((np.ones(ok.sum()), t[ok] - epoch, c1[ok], c2[ok]))
    o = outside[ok]
    coef, *_ = np.linalg.lstsq(X[o], y[ok][o], rcond=None)
    baseline = X @ np.r_[coef[:2], 0, 0]
    i = inside[ok]
    dip = float(np.mean(baseline[i] - y[ok][i]))
    resid = y[ok][o] - X[o] @ coef
    # White-noise error of the mean in-event flux, from out-of-event residual scatter (red noise ignored).
    dip_error = float(1.4826 * np.median(np.abs(resid - np.median(resid))) / np.sqrt(i.sum()))
    centroid = float(-np.mean(X[i][:, 2:] @ coef[2:]))
    # Gaps are measured in usable data: quality-flagged cadences (e.g. scattered light) have a TIME but no flux.
    finite = np.flatnonzero(np.isfinite(t) & (q == 0) & np.isfinite(f))
    gaps = np.flatnonzero(np.diff(t[finite]) > 0.5)
    starts = np.r_[t[finite][0], t[finite][gaps + 1]]
    ends = np.r_[t[finite][gaps], t[finite][-1]]
    edge = float(min(np.min(np.abs(epoch - starts)), np.min(np.abs(epoch - ends))))
    explained = centroid / dip if dip > 0 else None
    return dict(
        epoch=float(epoch),
        dip=dip,
        dipError=dip_error,
        centroidDip=centroid,
        explained=explained,
        qualityFraction=flagged,
        gapEdgeDays=edge,
        flag=bool((explained is not None and explained > 0.5) or edge < 0.5 or flagged > 0.5 or dip <= 0),
    )


def consistency(events):
    """Do all predicted events show the same depth? A periodic transit should; a pair of unrelated
    single events or systematics usually does not (predicted events without a dip)."""
    from scipy.stats import chi2

    d = np.array([e["dip"] for e in events if e.get("dipError")])
    s = np.array([e["dipError"] for e in events if e.get("dipError")])
    if len(d) < 2:
        return None
    w = 1 / s**2
    mean = float(np.sum(w * d) / np.sum(w))
    stat = float(np.sum(w * (d - mean) ** 2))
    return dict(
        meanDip=mean,
        chi2=stat,
        dof=len(d) - 1,
        p=float(chi2.sf(stat, len(d) - 1)),
        missing=int(np.sum(d < mean - 3 * s)),
        note="White-noise errors; red noise makes p too small, so use p only as a ranking.",
    )


def transit_shape(t, period, epoch, hours, depth):
    """Trapezoid transit (28 % ingress), the same shape long-injections.py injects."""
    delta = (t - epoch + period / 2) % period - period / 2
    return 1 - depth * np.clip((hours / 48 - np.abs(delta)) / (hours / 48 * 0.28), 0, 1)


def check(sectors, signal, inject=None):
    """sectors: [{source, start, end}]; signal: {period, epoch, duration (hours)}.
    inject: optional {period, epoch, hours, depth}, multiplied into PDCSAP_FLUX (injection tests)."""
    p, e, hours = float(signal["period"]), float(signal["epoch"]), float(signal["duration"])
    events = []
    for s in sectors:
        epochs = [e + n * p for n in range(int(np.ceil((s["start"] - e) / p)), int(np.floor((s["end"] - e) / p)) + 1)]
        if not epochs:
            continue
        c = columns(fetch(s["source"]))
        if inject:
            c["PDCSAP_FLUX"] = c["PDCSAP_FLUX"] * transit_shape(
                c["TIME"], inject["period"], inject["epoch"], inject["hours"], inject["depth"]
            )
        for epoch in epochs:
            r = event(c, epoch, hours)
            if r:
                events.append(dict(r, sector=s.get("sector")))
    flagged = sum(r["flag"] for r in events)
    return dict(
        events=events,
        consistency=consistency(events),
        flagged=flagged,
        systematic=bool(events and flagged * 2 >= len(events)),
        note="An event is flagged if centroid motion explains > 50 % of its dip, it lies < 0.5 d from a data gap, "
        "most in-event cadences carry quality flags, or no dip remains after detrending. The signal is marked "
        "systematic if at least half of its events are flagged.",
    )


if __name__ == "__main__":
    try:
        req = json.load(sys.stdin)
        print(json.dumps(check(req["sectors"], req["signal"]), allow_nan=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
