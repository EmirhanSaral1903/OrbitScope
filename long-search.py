"""Search sparse, multi-sector observations by matching independently detected events.

Scores are ranking statistics, not calibrated false-alarm probabilities.
"""

import json
import math
import sys
import numpy as np


def mad(x):
    return 1.4826 * np.median(np.abs(x - np.median(x))) if len(x) else 0.0


def decimate(a, limit=8000):
    """Average consecutive points so at most `limit` remain.

    Averaging keeps the information of all measurements; taking every k-th point
    (used before 4.2) discarded (k-1)/k of the photons and lowered SNR by ~sqrt(k).
    Groups never span gaps longer than 10x the median cadence.
    """
    a = np.asarray(a, dtype=float)
    k = max(1, math.ceil(len(a) / limit))
    if k == 1:
        return a
    t = a[:, 0]
    cad = np.median(np.diff(t)) if len(t) > 1 else 0
    gap = np.r_[False, np.diff(t) > 10 * cad] if cad > 0 else np.zeros(len(t), bool)
    seg = np.cumsum(gap)
    idx = np.zeros(len(t), int)
    start = 0
    g = 0
    for s_ in np.split(np.arange(len(t)), np.flatnonzero(np.diff(seg)) + 1):
        idx[s_] = g + np.arange(len(s_)) // k
        g = idx[s_[-1]] + 1
    counts = np.bincount(idx)
    return np.column_stack([np.bincount(idx, weights=a[:, j]) / counts for j in range(a.shape[1])])


def load_sectors(entries, known=(), limit=8000):
    """entries: [(sector, file)] of cached light-curve JSON files ({source, points}).
    Returns (sectors for search(), spans for event-systematics.check())."""
    sectors, spans = [], []
    for sector, file in entries:
        with open(file, encoding="utf8") as handle:
            data = json.load(handle)
        a = decimate(np.asarray(data["points"], dtype=float), limit)
        spans.append(dict(sector=sector, source=data["source"], start=float(a[0, 0]), end=float(a[-1, 0])))
        sectors.append({"points": (remove_known(a, known) if known else a).tolist()})
    return sectors, spans


def density_prior(target):
    """Stellar-density prior for the alias ranking; archive densities outside 0.01-50 g/cm3 are ignored."""
    rho = target.get("rho")
    if not rho or not 0.01 < rho < 50:
        return {}
    return dict(stellarDensity=rho, densityFraction=max(0.1, (target.get("rhoError") or 0.3 * rho) / rho))


def remove_known(a, known):
    keep = np.ones(len(a), dtype=bool)
    for ep in known:
        p, e, d = float(ep["period"]), float(ep["epoch"]), float(ep["duration"])
        if p <= 0 or d <= 0:
            continue
        phase = np.abs((a[:, 0] - e + p / 2) % p - p / 2)
        keep &= phase > max(d / 24 * 1.5, 0.08)
    return a[keep]


def biweight_location(y, c=5.0, iterations=5):
    """Tukey biweight location estimate (wotan default tuning constant c=5)."""
    m = np.median(y)
    for _ in range(iterations):
        s = mad(y)
        if s <= 0:
            return m
        u = (y - m) / (c * s)
        w = np.where(np.abs(u) < 1, (1 - u * u) ** 2, 0.0)
        if w.sum() <= 0:
            return m
        m_new = float((w * y).sum() / w.sum())
        if abs(m_new - m) < 1e-9:
            return m_new
        m = m_new
    return m


def biweight_trend(t, y, window):
    """Sliding biweight trend evaluated on knots spaced window/6 and interpolated.

    The window should be >= ~3 transit durations to preserve transit depth
    (Hippke et al. 2019, AJ 158, 143). Knots with fewer than 10 points are skipped.
    """
    if window <= 0 or len(t) < 10:
        return np.full(len(t), np.median(y))
    knots = np.arange(t[0], t[-1] + window / 6, window / 6)
    lo = np.searchsorted(t, knots - window / 2)
    hi = np.searchsorted(t, knots + window / 2, side="right")
    kt, kv = [], []
    for k, a, b in zip(knots, lo, hi):
        if b - a >= 10:
            kt.append(k)
            kv.append(biweight_location(y[a:b]))
    if not kt:
        return np.full(len(t), np.median(y))
    return np.interp(t, kt, kv)


def binned(sectors, width=0.02, known=None, window=2.0):
    ts, ys, ws = [], [], []
    for sector in sectors:
        a = np.asarray(sector["points"], dtype=float)
        a = a[np.isfinite(a).all(axis=1)]
        a = remove_known(a, known or [])
        if len(a) < 30:
            continue
        a = a[np.argsort(a[:, 0])]
        t, y = a.T
        y = y / biweight_trend(t, y, window) - 1 if window > 0 else y / np.median(y) - 1
        k = np.floor((t - t[0]) / width).astype(int)
        starts = np.r_[0, np.flatnonzero(np.diff(k)) + 1, len(k)]
        bt = np.array([np.median(t[l:r]) for l, r in zip(starts[:-1], starts[1:])])
        by = np.array([np.median(y[l:r]) for l, r in zip(starts[:-1], starts[1:])])
        if len(by) < 10:
            continue
        # Estimate the scatter of neighbouring bins within a sector.
        close = np.diff(bt) < 2.5 * width
        noise = max(2e-6, mad(np.diff(by)[close]) / np.sqrt(2))
        ts.extend(bt)
        ys.extend(by)
        ws.extend(np.full(len(by), 1 / noise**2))
    if not ts:
        raise ValueError("Yeterli sektör ölçümü yok.")
    order = np.argsort(ts)
    return np.asarray(ts)[order], np.asarray(ys)[order], np.asarray(ws)[order]


DURATIONS = [0.06, 0.12, 0.24, 0.48, 0.96]
NOISE_LIMIT_PPM = 500.0


def red_noise(t, y, w):
    """Noise inflation factor beta per box duration (Pont et al. 2006 style).

    beta compares the robust scatter of box-averaged flux with the white-noise
    expectation from the per-bin weights; beta >= 1.
    """
    wy = w * y
    sw, sy = np.r_[0, np.cumsum(w)], np.r_[0, np.cumsum(wy)]
    beta = {}
    for d in DURATIONS:
        left = np.searchsorted(t, t - d / 2)
        right = np.searchsorted(t, t + d / 2, side="right")
        weight = sw[right] - sw[left]
        ok = (right - left >= 3) & (weight > 0)
        if ok.sum() < 20:
            beta[d] = 1.0
            continue
        mean = (sy[right] - sy[left])[ok] / weight[ok]
        expected = np.median(1 / np.sqrt(weight[ok]))
        beta[d] = float(max(1.0, mad(mean) / expected)) if expected > 0 else 1.0
    return beta


def beta_for(beta, d):
    keys = np.array(sorted(beta))
    return float(np.interp(np.log(d), np.log(keys), [beta[k] for k in keys]))


def events(t, y, w, limit=80, beta=None):
    # Evaluate boxes only where measurements exist, using prefix sums.
    wy = w * y
    sw, sy = np.r_[0, np.cumsum(w)], np.r_[0, np.cumsum(wy)]
    found = []
    for d in DURATIONS:
        left = np.searchsorted(t, t - d / 2)
        right = np.searchsorted(t, t + d / 2, side="right")
        weight = sw[right] - sw[left]
        depth = -(sy[right] - sy[left]) / np.maximum(weight, 1e-30)
        snr = depth * np.sqrt(np.maximum(weight, 0)) / ((beta or {}).get(d, 1.0))
        valid = (right - left >= 3) & (snr >= 5)
        for i in np.flatnonzero(valid):
            found.append((float(snr[i]), float(t[i]), d, float(depth[i])))
    found.sort(reverse=True)
    result = []
    for snr, epoch, d, depth in found:
        if any(abs(epoch - e["epoch"]) < max(0.4, (d + e["duration"]) / 2) for e in result):
            continue
        result.append(dict(epoch=epoch, duration=d, depth=depth, snr=snr))
        if len(result) >= limit:
            break
    return result


def period_aliases(t, y, w, beta, best, lo, hi, max_n=5000, density=None):
    """Periods consistent with the detected events when coverage is sparse.

    With few observed transits separated by gaps, every P_obs * m / n that keeps
    the detected events and predicts no transit inside covered data is allowed
    (the duo-transit alias problem; cf. Osborn et al. 2022, A&A 664, A156).
    Each candidate period is rejected if a predicted epoch with >= 3 bins of
    coverage is significantly (> 3 sigma) shallower than the measured depth.
    """
    p, e, dur = best["period"], best["epoch"], best["duration"] / 24
    b = beta_for(beta, dur)
    phase = np.abs((t - e + p / 2) % p - p / 2)
    inside = phase <= dur / 2
    cyc = np.rint((t[inside] - e) / p).astype(int)
    epochs = []
    ti, yi, wi = t[inside], y[inside], w[inside]
    for c in np.unique(cyc):
        m = cyc == c
        if m.sum() < 3:
            continue
        wt = wi[m].sum()
        if -(wi[m] * yi[m]).sum() / wt > 3 * b / math.sqrt(wt):
            epochs.append(e + c * p)
    if len(epochs) < 2:
        return dict(periods=[float(p)], ambiguous=False)
    first, last = min(epochs), max(epochs)
    delta = last - first
    depth = best["depth"]
    allowed = []
    det = np.asarray(epochs) - first
    for n in range(1, min(max_n, int(delta / lo)) + 1):
        q = delta / n
        if q > hi:
            continue
        # every detected event must fall on a predicted epoch of the alias
        off = np.abs(det / q - np.rint(det / q)) * q
        if np.any(off > dur / 2):
            continue
        ok = True
        k0 = math.floor((t[0] - first) / q) - 1
        k1 = math.ceil((t[-1] - first) / q) + 1
        for k in range(k0, k1 + 1):
            ep = first + k * q
            # detected events are the evidence itself; only test the other predictions
            if np.any(np.abs(np.asarray(epochs) - ep) < dur):
                continue
            m = np.abs(t - ep) <= dur / 2
            if m.sum() < 3:
                continue
            wt = w[m].sum()
            d = float(-(w[m] * y[m]).sum() / wt)
            err = b / math.sqrt(wt)
            if d < depth - 3 * err:
                ok = False
                break
        if ok:
            allowed.append(float(q))
    if not allowed:
        allowed = [float(p)]
    out = dict(
        periods=allowed,
        ambiguous=len(allowed) > 1,
        baseline=float(delta),
        note="Periods not excluded by coverage.",
    )
    if density is not None:
        dmeas, derr = event_duration(t, y, w, epochs, dur)
        weights = alias_weights(allowed, dmeas, derr, math.sqrt(max(depth, 1e-8)), **density)
        order = np.argsort(weights)[::-1]
        out.update(
            ranked=[dict(period=allowed[i], weight=float(weights[i])) for i in order],
            mostProbable=allowed[int(order[0])],
            durationHours=dmeas * 24,
            durationErrorHours=derr * 24,
            informative=bool(weights.max() > 2 / len(weights)),
            note="Periods not excluded by coverage, weighted by the duration likelihood under the stellar density "
            "prior (circular-to-eccentric orbits, uniform b) and a P^-5/3 prior (log-uniform occurrence x geometric "
            "transit probability). With unknown impact parameter the duration constrains the period only weakly: "
            "in injection tests the ranking was the same for P^0, P^-2/3 and P^-5/3 priors and favoured the shortest "
            "allowed alias. Treat weights as a ranking, not as probabilities.",
        )
    return out


def event_duration(t, y, w, epochs, dur):
    """Box duration that maximises the joint SNR of the detected events.

    Independent of the period, so it can constrain the aliases. Returns
    (duration, sigma) in days; sigma from the SNR^2 - 1 interval, floored at 10 %.
    """
    grid = np.exp(np.linspace(np.log(0.02), np.log(1.5), 60))
    shifts = np.linspace(-0.4, 0.4, 17) * dur
    best = (-np.inf, dur, 0.0)
    table = []
    for d in grid:
        row = -np.inf
        for s in shifts:
            m = np.zeros(len(t), bool)
            for e in epochs:
                m |= np.abs(t - e - s) <= d / 2
            if m.sum() < 3:
                continue
            wt = w[m].sum()
            snr = float(-(w[m] * y[m]).sum() / math.sqrt(wt))
            row = max(row, snr)
            if snr > best[0]:
                best = (snr, d, s)
        table.append(row)
    table = np.asarray(table)
    ok = table**2 >= best[0] ** 2 - 1
    lo, hi = grid[ok].min(), grid[ok].max()
    return float(best[1]), float(max(0.1 * best[1], (hi - lo) / 2, 0.01))


def alias_weights(periods, dmeas, derr, k, rho=1.41, fraction=0.3, eccentric=True, draws=400, seed=11, prior=-5 / 3):
    """Relative posterior weight of each alias period.

    The measured box duration is compared with the mid-depth duration
    (T14 + T23) / 2 of a transit with stellar density rho (g/cm^3, log-normal
    with the given fractional width), impact parameter b ~ U(0, 1) and, if
    eccentric, e = 0.6 u^2 with uniform argument of periastron.
    """
    rng = np.random.default_rng(seed)
    r = rho * np.exp(rng.standard_normal(draws) * math.sqrt(math.log1p(fraction**2)))
    b = rng.random(draws)
    e = 0.6 * rng.random(draws) ** 2 if eccentric else np.zeros(draws)
    om = 2 * math.pi * rng.random(draws)
    factor = np.sqrt(1 - e**2) / (1 + e * np.sin(om))
    out = []
    for P in periods:
        a = (6.6743e-8 * r * (P * 86400) ** 2 / (3 * math.pi)) ** (1 / 3)
        sini = np.sqrt(np.clip(1 - (b / a) ** 2, 1e-12, 1))
        t14 = P / math.pi * np.arcsin(np.clip(np.sqrt(np.clip((1 + k) ** 2 - b**2, 0, None)) / (a * sini), 0, 1))
        t23 = P / math.pi * np.arcsin(np.clip(np.sqrt(np.clip((1 - k) ** 2 - b**2, 0, None)) / (a * sini), 0, 1))
        dm = 0.5 * (t14 + t23) * factor
        like = np.mean(np.exp(-0.5 * ((dmeas - dm) / derr) ** 2))
        out.append(like * P**prior)
    out = np.asarray(out)
    return out / out.sum() if out.sum() > 0 else np.full(len(out), 1 / len(out))


def folded_seeds(req, count=20):
    """Box least squares on the folded light curve (astropy, 0.04 d bins) for periods with at least three
    transits in the baseline. A pair of single events must each reach SNR 5; a planet with many shallow
    transits never does, but its folded signal can. The strongest distinct BLS peaks are returned as seed
    ephemerides and are then scored, vetoed and refined like the pair seeds."""
    from astropy.timeseries import BoxLeastSquares

    window = float(req.get("detrendWindow", 2.0))
    t, y, w = binned(req["sectors"], width=0.04, known=req.get("known", []), window=window)
    if req.get("invert"):
        y = -y
        keep = y * np.sqrt(w) < 5
        t, y, w = t[keep], y[keep], w[keep]
    span = float(t[-1] - t[0])
    lo = max(2.0, float(req.get("minPeriod", 10)))
    hi = min(300.0, float(req.get("maxPeriod", 300)), span / 3)
    if not lo < hi:
        return []
    # Period step: the epoch may drift by half of a short (0.5 x central, Sun-like) transit over the baseline.
    periods = [lo]
    while periods[-1] < hi:
        p = periods[-1]
        periods.append(p + 0.5 * (13 / 24) * (p / 365.25) ** (1 / 3) * p / (2 * span))
    model = BoxLeastSquares(t, y, dy=1 / np.sqrt(w))
    res = model.power(np.asarray(periods), [0.12, 0.24, 0.48], method="fast", objective="likelihood", oversample=3)
    order = np.argsort(res.power)[::-1]
    seeds = []
    for i in order:
        p = float(res.period[i])
        if res.depth[i] <= 0 or any(abs(p / q - 1) < 0.002 for _, q, _, _ in seeds):
            continue
        seeds.append((float(res.depth_snr[i]), p, float(res.transit_time[i]), float(res.duration[i])))
        if len(seeds) == count:
            break
    return seeds


def search_once(req):
    lo = max(2.0, float(req.get("minPeriod", 10)))
    hi = min(300.0, float(req.get("maxPeriod", 300)))
    if not lo < hi:
        raise ValueError("Geçersiz periyot aralığı.")
    window = float(req.get("detrendWindow", 2.0))
    if window != 0 and not 0.5 <= window <= 10:
        raise ValueError("Trend penceresi 0 veya 0,5-10 gün olmalı.")
    t, y, w = binned(req["sectors"], known=req.get("known", []), window=window)
    if req.get("invert"):
        # Null realisation: dips become bumps; clip the bumps (>5 sigma) so real transits do not bias the fit.
        y = -y
        keep = y * np.sqrt(w) < 5
        t, y, w = t[keep], y[keep], w[keep]
    redNoise = bool(req.get("redNoise", True))
    beta = red_noise(t, y, w) if redNoise else {d: 1.0 for d in DURATIONS}
    ev = events(t, y, w, beta=beta)
    span = float(t[-1] - t[0])
    noise6h = float(np.median(1 / np.sqrt(w)) / math.sqrt(0.25 / 0.02) * beta_for(beta, 0.24) * 1e6)
    seeds = []
    for i, a in enumerate(ev):
        for b in ev[i + 1 :]:
            delta = abs(a["epoch"] - b["epoch"])
            if delta < lo:
                continue
            for k in range(max(1, math.ceil(delta / hi)), min(100, math.floor(delta / lo)) + 1):
                p = delta / k
                seeds.append((min(a["snr"], b["snr"]), p, a["epoch"], (a["duration"] + b["duration"]) / 2))
    seeds.sort(reverse=True)
    folded = bool(req.get("foldedSeeds", False))
    unique = list(req.get("seedEphemerides") or []) if folded else []
    # Deduplicate ephemerides by their drift across the observed baseline.
    for strength, p, epoch, d in seeds:
        if any(abs(p / q - 1) * span < 0.04 and abs((epoch - e + p / 2) % p - p / 2) < 0.08 for _, q, e, _ in unique):
            continue
        unique.append((strength, p, epoch, d))
        if len(unique) >= 1000 + (len(req.get("seedEphemerides") or []) if folded else 0):
            break

    consistency = bool(req.get("eventConsistency", True))

    def score(p, epoch, d):
        phase = np.abs((t - epoch + p / 2) % p - p / 2)
        best = None
        for duration in sorted(set([max(0.06, d * 0.75), d, min(1.2, d * 1.5)])):
            mask = phase <= duration / 2
            weight = float(w[mask].sum())
            if weight <= 0:
                continue
            depth = float(-(w[mask] * y[mask]).sum() / weight)
            if depth <= 0:
                continue
            snr = depth * math.sqrt(weight) / beta_for(beta, duration)
            cycles = np.rint((t[mask] - epoch) / p).astype(int)
            _, inverse = np.unique(cycles, return_inverse=True)
            cw = np.bincount(inverse, weights=w[mask])
            cy = np.bincount(inverse, weights=-w[mask] * y[mask])
            count = np.bincount(inverse)
            b = beta_for(beta, duration)
            support = int(np.sum((count >= 3) & (cy / np.sqrt(cw) / b >= 3)))
            covered = int(np.sum(count >= 3))
            # With folded seeds, three or more covered events can carry a signal whose single events are weak;
            # the folded SNR, the missing-event veto and the null test then decide.
            if support < 2 and not (folded and covered >= 3):
                continue
            # Missing-event veto: a predicted event that is well covered but shows clearly less than half the
            # mean depth (3 sigma, red-noise errors) contradicts this period. Partly covered events are skipped,
            # because a box model fitted to a partial event is biased.
            full = count >= max(3, 0.5 * float(np.median(count)))
            d_i = cy / cw
            weak = full & (d_i < depth / 2)
            missing = int(weak.sum())
            # Combine all weak, well-covered events: is their mean depth significantly below half the depth?
            missingSigma = 0.0
            if missing:
                missingSigma = float((depth / 2 - cy[weak].sum() / cw[weak].sum()) * math.sqrt(cw[weak].sum()) / b)
            if consistency and missingSigma > 3:
                continue
            candidate = dict(
                period=float(p),
                epoch=float(epoch),
                duration=float(duration * 24),
                depth=depth,
                snr=snr,
                missingEvents=missing,
                missingSigma=missingSigma,
                events=int(support),
                coveredEvents=covered,
            )
            if best is None or snr > best["snr"]:
                best = candidate
        return best

    ranked = []
    for _, p, epoch, d in unique:
        best = score(p, epoch, d)
        if best:
            ranked.append(best)
    ranked.sort(key=lambda r: (r["snr"], r["events"]), reverse=True)
    # Refine the strongest aliases on the time scale of a transit.
    refined = []
    for r in ranked[:12]:
        p, e, d = r["period"], r["epoch"], r["duration"] / 24
        width = min(p * 0.002, d * p / max(span, p) * 0.8)
        best = r
        for dp in np.linspace(-width, width, 7):
            for de in np.linspace(-d * 0.3, d * 0.3, 5):
                if not lo <= p + dp <= hi:
                    continue
                candidate = score(p + dp, e + de, d)
                if candidate and candidate["snr"] > best["snr"]:
                    best = candidate
        refined.append(best)
    ranked = refined + ranked[12:]
    ranked.sort(key=lambda r: (r["snr"], r["events"]), reverse=True)
    alternatives = []
    for r in ranked:
        if any(abs(r["period"] / a["period"] - 1) * span < 0.08 for a in alternatives):
            continue
        alternatives.append(r)
        if len(alternatives) == 8:
            break
    found = alternatives[0] if alternatives else None
    if found:
        if req.get("stellarDensity") is not None:
            density = dict(rho=float(req["stellarDensity"]), fraction=float(req.get("densityFraction", 0.3)))
            if req.get("periodPrior") is not None:
                density["prior"] = float(req["periodPrior"])
            source = "request"
        else:
            # No host density: a broad Sun-centred prior (factor ~2.7 at 1 sigma).
            density = dict(rho=1.41, fraction=1.3)
            source = "assumed solar, broad"
        found["aliases"] = period_aliases(t, y, w, beta, found, lo, hi, density=density)
        found["aliases"]["densityPrior"] = dict(density, source=source)
    return dict(
        found=found,
        alternatives=alternatives,
        events=ev,
        span=span,
        binDays=0.02,
        seedsTested=len(unique),
        # 6 h noise (bin scatter, red-noise beta at 0.24 d): the searchability diagnostic. In the blind CVZ
        # completeness test no injection was recovered on stars above ~600 ppm (variable stars, binaries).
        noise6hPpm=noise6h,
        searchable=noise6h <= NOISE_LIMIT_PPM,
        detrendWindow=window,
        redNoiseBeta={str(k): round(v, 3) for k, v in beta.items()},
        method=(
            "Per-sector biweight detrending (%.2f d window); " % window
            if window
            else "Per-sector median normalisation; "
        )
        + ("red-noise scaled SNR; " if redNoise else "white-noise SNR; ")
        + "sector-binned event-pair search; two-event minimum; uncalibrated SNR",
    )


def search(req):
    """Strongest signal first; with maxSignals > 1 mask it and search again (multi-planet systems)."""
    count = max(1, min(5, int(req.get("maxSignals", 1))))
    known = list(req.get("known", []))
    if req.get("foldedSeeds", True) and "seedEphemerides" not in req:
        # BLS once per call (it is the slow step); later signals rescore the same seeds on masked data.
        req = dict(req, foldedSeeds=True, seedEphemerides=folded_seeds(req))
    result = None
    signals = []
    for _ in range(count):
        res = search_once(dict(req, known=known))
        if result is None:
            result = res
        found = res["found"]
        if not found:
            break
        signals.append(found)
        known.append(dict(period=found["period"], epoch=found["epoch"], duration=found["duration"]))
    result["signals"] = signals
    if req.get("nullTest") and not req.get("invert"):
        # Same search on the inverted curve of this star: a per-target null level (no alias ranking needed).
        nreq = dict(req, invert=True, known=list(req.get("known", [])), stellarDensity=None)
        if req.get("foldedSeeds"):
            nreq["seedEphemerides"] = folded_seeds(nreq)
        null = search_once(nreq)["found"]
        result["nullSnr"] = null["snr"] if null else None
        result["nullPeriod"] = null["period"] if null else None
        for s in signals:
            s["nullSnr"] = result["nullSnr"]
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(search(json.load(sys.stdin)), allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
