"""Run the upstream TRICERATOPS model on a folded SPOC light curve."""

import contextlib
import json
import os
import sys
import warnings
import numpy as np
from astropy.io import fits


def run(req):
    from triceratops import triceratops as tr

    tic = int(req["tic"])
    sectors = np.asarray(req["sectors"], dtype=int)
    period, epoch, duration = (float(req[k]) for k in ("period", "epoch", "duration"))
    n = int(req.get("samples", 10000))
    if tic <= 0 or not len(sectors) or not (0 < duration < period * 12 and 10000 <= n <= 200000):
        raise ValueError("Geçersiz TRICERATOPS parametreleri.")
    a = np.asarray(req["points"], float)
    a = a[np.isfinite(a).all(axis=1)]
    a = a[np.argsort(a[:, 0])]
    if len(a) < 100:
        raise ValueError("Yeterli ışık eğrisi yok.")
    phase = (a[:, 0] - epoch + period / 2) % period - period / 2
    keep = np.abs(phase) < min(period / 2, 2 * duration / 24)
    t, y = phase[keep], a[keep, 1]
    order = np.argsort(t)
    t, y = t[order], y[order]
    if len(t) < 30:
        raise ValueError("Geçiş çevresinde yetersiz ölçüm.")
    if len(t) > 600:
        bins = np.linspace(t[0], t[-1], 601)
        bt = []
        by = []
        for l, r in zip(bins[:-1], bins[1:]):
            select = (t >= l) & (t < r)
            if select.any():
                bt.append(float(np.median(t[select])))
                by.append(float(np.median(y[select])))
        t, y = np.asarray(bt), np.asarray(by)
    outside = a[np.abs(phase) > duration / 24, 1]
    dif = np.diff(outside)
    noise = max(1e-6, 1.4826 * np.median(np.abs(dif - np.median(dif))) / np.sqrt(2))
    np.random.seed(42)
    os.makedirs(req["cache"], exist_ok=True)
    target = tr.target(ID=tic, sectors=sectors, lightkurve_cache_dir=req["cache"], verify_ssl=True)
    apertures = []
    for file in req["apertureFiles"]:
        with fits.open(file, memmap=False) as hdus:
            h = hdus["APERTURE"].header
            rows, cols = np.nonzero(np.asarray(hdus["APERTURE"].data, dtype=int) & 2)
            if not len(rows):
                raise ValueError("SPOC açıklığı bulunamadı.")
            apertures.append(np.column_stack([cols + h["CRVAL1P"], rows + h["CRVAL2P"]]))
    inside = a[np.abs(phase) < duration / 48, 1]
    if not len(inside) or not len(outside):
        raise ValueError("Geçiş derinliği ölçülemedi.")
    depth = float((np.median(outside) - np.median(inside)) / np.median(outside))
    if not 0 < depth < 1:
        raise ValueError("Pozitif geçiş derinliği gerekli.")
    target.calc_depths(tdepth=depth, all_ap_pixels=apertures, dilution_corrected=True)
    target.calc_probs(
        time=t,
        flux_0=y,
        flux_err_0=float(noise),
        P_orb=period,
        N=n,
        parallel=False,
        verbose=0,
        nsamples=7,
        exptime=float(np.clip(np.median(np.diff(a[:, 0])), 1 / 86400, 0.03)),
    )
    degenerate = bool(getattr(target, "FPP_degenerate", False))
    fpp, nfpp = float(target.FPP), float(target.NFPP)
    if degenerate or not np.isfinite([fpp, nfpp]).all():
        raise ValueError("TRICERATOPS sayısal olarak güvenilir bir sonuç üretemedi.")
    scenarios = [
        {"scenario": str(row.scenario), "id": str(row.ID), "prob": float(row.prob)}
        for row in target.probs.itertuples()
        if np.isfinite(row.prob)
    ]
    return {
        "fpp": fpp,
        "nfpp": nfpp,
        "scenarios": scenarios,
        "samples": n,
        "noise": float(noise),
        "method": "TRICERATOPS 1.1.0, tek Monte Carlo çalışması",
        "seed": 42,
    }


if __name__ == "__main__":
    try:
        request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        with contextlib.redirect_stdout(sys.stderr), warnings.catch_warnings():
            warnings.simplefilter("ignore")
            result = run(request)
        print(json.dumps(result, allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        if os.environ.get("ORBITSCOPE_TRICERATOPS_DEBUG"):
            import traceback

            traceback.print_exc(file=sys.stderr)
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
