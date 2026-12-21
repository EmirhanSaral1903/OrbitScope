"""Local Astropy calculations. JSON requests and responses use stdin/stdout."""

import json
import sys
import numpy as np


def bls(request):
    from astropy.timeseries import BoxLeastSquares

    a = np.asarray(request["points"], dtype=float)
    a = a[np.isfinite(a).all(axis=1)]
    a = a[np.argsort(a[:, 0])]
    if len(a) < 30:
        raise ValueError("En az 30 ölçüm gerekli.")
    t, y = a.T
    lo = max(0.3, float(request.get("minPeriod", 0.5)))
    hi = min(float(request.get("maxPeriod", 20)), (t[-1] - t[0]) / 2.5)
    if hi <= lo:
        raise ValueError("Gözlem aralığı yetersiz.")
    if len(t) > 12000:
        idx = np.linspace(0, len(t) - 1, 12000, dtype=int)
        t, y = t[idx], y[idx]
    # Uniform frequency grid; cap the work for a local interactive request.
    periods = np.sort(1 / np.linspace(1 / hi, 1 / lo, 5000))
    durations = np.array([0.025, 0.05, 0.09, 0.16])
    durations = durations[durations < lo * 0.8]
    model = BoxLeastSquares(t, y)
    result = model.power(periods, durations, objective="likelihood", oversample=5)
    best = float(result.period[np.nanargmax(result.power)])
    step = max(best * 0.003, (hi - lo) / 5000)
    fine = np.linspace(max(lo, best - step), min(hi, best + step), 600)
    result = model.power(fine, durations, objective="likelihood", oversample=10)
    i = int(np.nanargmax(result.power))
    return {
        "period": float(result.period[i]),
        "epoch": float(result.transit_time[i]),
        "duration": float(result.duration[i] * 24),
        "depth": float(result.depth[i]),
        "power": float(result.power[i]),
        "points": len(t),
        "method": "Astropy BoxLeastSquares",
    }


def pixels(request):
    from astropy.io import fits

    period, epoch, duration = (float(request[k]) for k in ("period", "epoch", "duration"))
    if period <= 0 or duration <= 0:
        raise ValueError("Geçersiz geçiş parametreleri.")
    with fits.open(request["file"], memmap=False) as hdus:
        table = hdus[1].data
        t = np.asarray(table["TIME"], dtype=float)
        cube = np.asarray(table["FLUX"], dtype=float)
        quality = np.asarray(table["QUALITY"]) if "QUALITY" in table.names else np.zeros(len(t))
        aperture = (np.asarray(hdus[2].data, dtype=int) & 2) != 0
        good = np.isfinite(t) & (quality == 0)
        phase = ((t - epoch + period / 2) % period) - period / 2
        half = duration / 48
        inside = good & (np.abs(phase) <= half)
        outside = good & (np.abs(phase) >= 2 * half) & (np.abs(phase) <= min(period / 2, 5 * half))
        if inside.sum() < 3 or outside.sum() < 3:
            raise ValueError("Geçiş içi veya dışı piksel ölçümü yetersiz.")
        with np.errstate(invalid="ignore"):
            in_image = np.nanmean(cube[inside], axis=0)
            out_image = np.nanmean(cube[outside], axis=0)
        difference = out_image - in_image
        if not aperture.any():
            aperture = np.isfinite(out_image)
        yy, xx = np.indices(out_image.shape)

        def centroid(image):
            weight = np.where(aperture & np.isfinite(image), np.maximum(image, 0), 0)
            total = weight.sum()
            return [float((xx * weight).sum() / total), float((yy * weight).sum() / total)] if total > 0 else None

        c_out, c_in, c_diff = centroid(out_image), centroid(in_image), centroid(difference)
        offset = float(np.hypot(c_diff[0] - c_out[0], c_diff[1] - c_out[1])) if c_out and c_diff else None

        def clean(a):
            return np.where(np.isfinite(a), a, 0).tolist()

        return {
            "inside": clean(in_image),
            "outside": clean(out_image),
            "difference": clean(difference),
            "aperture": aperture.tolist(),
            "centroidIn": c_in,
            "centroidOut": c_out,
            "centroidDifference": c_diff,
            "offsetPixels": offset,
            "nIn": int(inside.sum()),
            "nOut": int(outside.sum()),
        }


if __name__ == "__main__":
    try:
        request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        result = bls(request) if sys.argv[1] == "bls" else pixels(request) if sys.argv[1] == "pixels" else None
        if result is None:
            raise ValueError("Bilinmeyen işlem.")
        print(json.dumps(result, allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
