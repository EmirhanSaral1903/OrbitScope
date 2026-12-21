"""Joint BLS over time-stamped, individually normalized sectors."""

import json
import sys
import numpy as np
from astropy.timeseries import BoxLeastSquares


def search(req):
    a = np.asarray(req["points"], dtype=float)
    a = a[np.isfinite(a).all(axis=1)]
    a = a[np.argsort(a[:, 0])]
    if len(a) < 100:
        raise ValueError("Birleşik arama için ölçüm yetersiz.")
    if len(a) > 12000:
        a = a[np.linspace(0, len(a) - 1, 12000, dtype=int)]
    t, y = a.T
    lo = max(0.5, float(req.get("minPeriod", 0.5)))
    hi = min(50.0, float(req.get("maxPeriod", 30)), (t[-1] - t[0]) / 2.5)
    if hi <= lo:
        raise ValueError("Birleşik gözlem aralığı yetersiz.")
    diff = np.diff(y)
    noise = max(1e-7, 1.4826 * np.median(np.abs(diff - np.median(diff))) / np.sqrt(2))
    model = BoxLeastSquares(t - t[0], y, dy=np.full_like(y, noise))
    durations = np.array([0.025, 0.05, 0.09, 0.16])
    durations = durations[durations < lo * 0.8]
    freq = np.linspace((1 / hi) ** (1 / 3), (1 / lo) ** (1 / 3), 120000) ** 3
    step = np.diff(freq)
    result = model.power(1 / freq, durations, objective="likelihood", method="fast", oversample=5)
    order = np.argsort(result.power)[::-1]
    seeds = []
    for i in order:
        f = freq[i]
        local = step[min(i, len(step) - 1)]
        if all(abs(f - s) > 3 * local for s, _ in seeds):
            seeds.append((f, local))
        if len(seeds) == 8:
            break
    best = None
    for seed, step in seeds:
        center = seed
        for radius in (step, step / 30):
            fs = np.linspace(max(1 / hi, center - radius), min(1 / lo, center + radius), 120)
            r = model.power(1 / fs, durations, objective="likelihood", method="fast", oversample=10)
            i = int(np.nanargmax(r.power))
            if best is None or r.power[i] > best[0]:
                best = (float(r.power[i]), r, i, step)
            center = fs[i]
    _, r, i, step = best
    depth = float(r.depth[i])
    err = float(r.depth_err[i])
    return {
        "period": float(r.period[i]),
        "epoch": float(r.transit_time[i] + t[0]),
        "duration": float(r.duration[i] * 24),
        "depth": depth,
        "snr": depth / err if err > 0 else 0,
        "power": float(r.power[i]),
        "points": len(t),
        "frequencyStep": float(step),
        "method": "Astropy BLS, 120.000 uyarlamalı frekans ve yerel iyileştirme",
    }


if __name__ == "__main__":
    try:
        print(json.dumps(search(json.loads(sys.stdin.buffer.read().decode("utf-8"))), allow_nan=False))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
