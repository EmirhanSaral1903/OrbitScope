"""Circular transit shape fitting and approximate ground-based visibility."""

import json
import math
import sys
import warnings
import numpy as np


def fit(req):
    import batman
    from scipy.optimize import least_squares

    p, epoch, hours = (float(req[k]) for k in ("period", "epoch", "duration"))
    if not (0 < p <= 5000 and 0 < hours < p * 24 / 2):
        raise ValueError("Geçersiz geçiş parametreleri.")
    data = np.asarray(req["points"], dtype=float)
    data = data[np.isfinite(data).all(axis=1)]
    phase = (data[:, 0] - epoch + p / 2) % p - p / 2
    keep = np.abs(phase) < hours / 24 * 1.5
    t, y = phase[keep], data[keep, 1]
    if len(t) < 30:
        raise ValueError("Model için en az 30 yakın geçiş ölçümü gerekli.")
    order = np.argsort(t)
    t, y = t[order], y[order]
    if len(t) > 4000:
        idx = np.linspace(0, len(t) - 1, 4000, dtype=int)
        t, y = t[idx], y[idx]
    base = float(np.median(y[np.abs(t) > hours / 24])) if np.any(np.abs(t) > hours / 24) else 1.0
    noise = max(1e-7, 1.4826 * float(np.median(np.abs(y - base))))
    depth = max(1e-5, min(0.2, float(base - np.quantile(y, 0.1))))
    params = batman.TransitParams()
    params.t0, params.per, params.rp, params.a = 0.0, p, math.sqrt(depth), max(1.2, p / (math.pi * hours / 24))
    params.inc, params.ecc, params.w = 90.0, 0.0, 90.0
    params.u, params.limb_dark = [0.3, 0.2], "quadratic"
    model = batman.TransitModel(params, t)

    def geometry(rp, bf, logrho):
        rho = math.exp(logrho)
        a = (6.6743e-8 * rho * (p * 86400) ** 2 / (3 * math.pi)) ** (1 / 3)
        b = bf * min(1 + rp, a * 0.999)
        return a, b, rho

    def planet(x):
        rp, bf, logrho, shift, baseline = x
        a, b, _ = geometry(rp, bf, logrho)
        params.rp, params.a, params.inc, params.t0 = rp, a, math.degrees(math.acos(b / a)), shift
        return baseline * model.light_curve(params)

    bounds = ([0.0005, 0, math.log(0.03), -hours / 24 * 0.3, 0.97], [0.5, 0.999, math.log(30), hours / 24 * 0.3, 1.03])
    fits = [
        least_squares(
            lambda x: (planet(x) - y) / noise,
            [min(0.49, math.sqrt(depth)), b0, math.log(1.4), 0, np.clip(base, 0.971, 1.029)],
            bounds=bounds,
            max_nfev=120,
            loss="soft_l1",
        )
        for b0 in (0.1, 0.6, 0.9)
    ]
    result = min(fits, key=lambda v: v.cost)
    yp = planet(result.x)

    def trap(x, times=t):
        baseline, d, width, ingress, shift = x
        shape = np.clip((width - np.abs(times - shift)) / max(width * ingress, 1e-9), 0, 1)
        return baseline - d * shape

    tr = least_squares(
        lambda x: (trap(x) - y) / noise,
        [np.clip(base, 0.971, 1.029), depth, hours / 48, 0.25, 0],
        bounds=([0.97, 0, hours / 48 * 0.25, 0.01, -hours / 24 * 0.3], [1.03, 0.3, hours / 24, 0.99, hours / 24 * 0.3]),
        max_nfev=100,
        loss="soft_l1",
    )

    def bic(pred, k):
        rss = max(1e-30, float(np.sum((y - pred) ** 2)))
        return len(y) * math.log(rss / len(y)) + k * math.log(len(y))

    bp, bc, bt = bic(yp, 5), bic(np.full_like(y, np.mean(y)), 1), bic(trap(tr.x), 5)
    # Compare a diluted circular eclipsing binary against the planet on the
    # same primary and secondary windows. Uniform stellar disks are assumed.
    allphase = (data[:, 0] - epoch + p / 2) % p - p / 2
    halfwindow = hours / 24 * 1.5
    primary = np.abs(allphase) < halfwindow
    secondary = np.abs(np.abs(allphase) - p / 2) < halfwindow
    indexes = np.flatnonzero(primary | secondary)
    if len(indexes) > 6000:
        indexes = indexes[np.linspace(0, len(indexes) - 1, 6000, dtype=int)]
    tb, yb = allphase[indexes], data[indexes, 1]
    # Restore the best planet parameters after the other fits.
    planet(result.x)
    full_model = batman.TransitModel(params, tb)
    planet_pred = result.x[4] * full_model.light_curve(params)

    def overlap(z, r):
        z = np.maximum(z, 1e-12)
        u = np.clip((z * z + 1 - r * r) / (2 * z), -1, 1)
        v = np.clip((z * z + r * r - 1) / (2 * z * r), -1, 1)
        area = (
            np.arccos(u)
            + r * r * np.arccos(v)
            - 0.5 * np.sqrt(np.maximum(0, (-z + 1 + r) * (z + 1 - r) * (z - 1 + r) * (z + 1 + r)))
        )
        return np.where(z >= 1 + r, 0, np.where(z <= abs(1 - r), math.pi * min(1, r * r), area))

    def binary(x):
        r, bf, loga, logq, logf, shift, base0 = x
        aa = math.exp(loga)
        bb = bf * min(1 + r, aa * 0.999)
        phi = 2 * math.pi * (tb - shift) / p
        z = aa * np.sqrt(np.sin(phi) ** 2 + (bb / aa) ** 2 * np.cos(phi) ** 2)
        area = overlap(z, r) / math.pi
        q, f = math.exp(logq), math.exp(logf)
        loss = np.where(np.cos(phi) > 0, area / (1 + q), area / (r * r) * q / (1 + q))
        return base0 * (1 - f * loss)

    blo = [0.08, 0, math.log(1.001), math.log(1e-5), math.log(1e-5), -hours / 24 * 0.3, 0.97]
    bhi = [1, 0.999, math.log(500), 0, 0, hours / 24 * 0.3, 1.03]
    binary_fits = [
        least_squares(
            lambda x: (binary(x) - yb) / noise,
            [
                0.2,
                b0,
                math.log(min(499, max(1.01, p / (math.pi * hours / 24)))),
                math.log(0.1),
                math.log(0.1),
                0,
                np.clip(base, 0.971, 1.029),
            ],
            bounds=(blo, bhi),
            max_nfev=100,
            loss="soft_l1",
        )
        for b0 in (0.2, 0.8)
    ]
    binary_fit = min(binary_fits, key=lambda v: v.cost)

    def full_bic(pred, k):
        return len(yb) * math.log(max(1e-30, float(np.sum((yb - pred) ** 2))) / len(yb)) + k * math.log(len(yb))

    binary_delta = full_bic(binary(binary_fit.x), 7) - full_bic(planet_pred, 5)
    grid = np.linspace(-hours / 24 * 1.4, hours / 24 * 1.4, 160)
    # Build a separate model for the plotting grid.
    rp, bf, lr, shift, baseline = result.x
    a, b, rho = geometry(rp, bf, lr)
    plot_model = batman.TransitModel(params, grid)
    pred = baseline * plot_model.light_curve(params)
    edges = np.linspace(grid[0], grid[-1], 61)
    bins = []
    for l, r in zip(edges[:-1], edges[1:]):
        v = y[(t >= l) & (t < r)]
        if len(v):
            bins.append([float((l + r) / 2 * 24), float(np.median(v))])
    return {
        "radiusRatio": float(rp),
        "impact": float(b),
        "aOverR": float(a),
        "stellarDensity": float(rho),
        "inclination": float(params.inc),
        "epochShiftHours": float(shift * 24),
        "bicPlanet": bp,
        "bicConstant": bc,
        "bicTrapezoid": bt,
        "deltaBic": bc - bp,
        "trapezoidMinusPlanet": bt - bp,
        "converged": bool(result.success),
        "n": len(y),
        "binaryMinusPlanet": float(binary_delta),
        "binaryConverged": bool(binary_fit.success),
        "model": [[float(x * 24), float(v)] for x, v in zip(grid, pred)],
        "bins": bins,
        "assumptions": "Dairesel yörünge, 0,03–30 g/cm³ yıldız yoğunluğu, sabit kuadratik kenar kararması (0.3, 0.2).",
    }


def plan(req):
    from astropy import units as u
    from astropy.coordinates import SkyCoord, EarthLocation, AltAz, get_sun
    from astropy.time import Time
    from astropy.utils import iers

    iers.conf.auto_download = False
    ra, dec, lat, lon, p, epoch, hours = (
        float(req[k]) for k in ("ra", "dec", "lat", "lon", "period", "epoch", "duration")
    )
    days = int(req.get("days", 7))
    min_alt = float(req.get("minAlt", 30))
    sun_alt = float(req.get("sunAlt", -12))

    def optional(key):
        value = req.get(key)
        if value is None:
            return None
        value = float(value)
        if not math.isfinite(value):
            raise ValueError("Geçersiz teleskop parametresi.")
        return value

    mag, limit, precision, cadence, depth = (
        optional(k) for k in ("targetMag", "limitMag", "precisionPpm", "cadenceMinutes", "depth")
    )
    if (mag is None) != (limit is None) or (precision is None) != (cadence is None):
        raise ValueError("Teleskop ölçütlerini çift olarak girin.")
    if precision is not None and (precision <= 0 or cadence <= 0 or depth is None or depth <= 0):
        raise ValueError("Pozitif hassasiyet, kadans ve geçiş derinliği gerekli.")
    snr = depth / (precision * 1e-6) * math.sqrt(hours * 60 / cadence) if precision is not None else None
    checks = ([mag <= limit] if mag is not None else []) + ([snr >= 5] if snr is not None else [])
    telescope_ok = bool(all(checks)) if checks else None
    if not (
        0 <= ra < 360
        and -90 <= dec <= 90
        and -90 <= lat <= 90
        and -180 <= lon <= 180
        and 0 < p <= 5000
        and 0 < hours < p * 24 / 2
        and 1 <= days <= 30
        and 0 <= min_alt < 90
        and -90 <= sun_alt <= 0
    ):
        raise ValueError("Geçersiz gözlem parametreleri.")
    perr = float(req.get("periodError") or 0)
    eerr = float(req.get("epochError") or 0)
    if perr < 0 or eerr < 0 or not (math.isfinite(perr) and math.isfinite(eerr)):
        raise ValueError("Geçersiz efemeris belirsizliği.")
    loc = EarthLocation.from_geodetic(lon * u.deg, lat * u.deg, 0 * u.m)
    target = SkyCoord(ra * u.deg, dec * u.deg)
    start = Time(str(req["start"]) + "T00:00:00", scale="utc")
    offset = 2457000 if req.get("mission") == "TESS" else 2454833
    # BJD TDB to local arrival time, iterated with barycentric light travel time.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        approx = float(start.tdb.jd)
        first = math.ceil((approx - (epoch + offset)) / p) - 1
        count = min(300, int(days / p) + 5)
        events = []
        for cycle in range(first, first + count):
            bjd = epoch + offset + cycle * p
            bary = Time(bjd, format="jd", scale="tdb", location=loc)
            obs = bary
            for _ in range(2):
                obs = bary - obs.light_travel_time(target, kind="barycentric")
            utc = obs.utc
            if utc < start or utc >= start + days * u.day:
                continue
            # Linear ephemeris propagation: sigma_T(n)^2 = sigma_T0^2 + n^2 sigma_P^2 (days).
            sigma = math.hypot(eerr, cycle * perr)
            pad = 0.5 + 3 * sigma * 24
            times = utc + np.array([-hours / 2 - pad, 0, hours / 2 + pad]) * u.hour
            frame = AltAz(obstime=times, location=loc)
            alts = target.transform_to(frame).alt.deg
            suns = get_sun(times).transform_to(frame).alt.deg
            events.append(
                {
                    "utc": utc.isot.split(".")[0] + "Z",
                    "startUtc": times[0].utc.isot.split(".")[0] + "Z",
                    "endUtc": times[-1].utc.isot.split(".")[0] + "Z",
                    "minAltitude": float(np.min(alts)),
                    "maxSunAltitude": float(np.max(suns)),
                    "visible": bool(np.min(alts) >= min_alt and np.max(suns) <= sun_alt),
                    "telescopeOk": telescope_ok,
                    "estimatedSnr": snr,
                    "timingSigmaMinutes": sigma * 1440,
                    "cyclesFromEpoch": int(cycle),
                }
            )
    return {
        "events": events,
        "note": "BJD TDB ışık zamanı düzeltmeli yaklaşık plan. Geçiş öncesi ve sonrası 30 dakika ile efemeris belirsizliğinin 3σ değeri eklenir (σ² = σ_T0² + n²σ_P²). SNR bağımsız ölçüm gürültüsü varsayar. Hava ve yerel ufuk dahil değildir.",
    }


if __name__ == "__main__":
    try:
        req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        result = fit(req) if sys.argv[1] == "fit" else plan(req) if sys.argv[1] == "plan" else None
        if result is None:
            raise ValueError("Bilinmeyen işlem.")
        print(json.dumps(result, allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
