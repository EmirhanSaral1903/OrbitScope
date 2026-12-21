"""Transit analysis tools: TLS search, MCMC transit fit, TTV (O-C) and ModShift.

JSON requests are read from stdin and results written to stdout, like the
other OrbitScope backends. All statistics carry their assumptions in the
response; none of them is a calibrated planet probability.

References
- Hippke & Heller 2019, A&A 623, A39 (Transit Least Squares, SDE and FAP)
- Kreidberg 2015, PASP 127, 1161 (batman)
- Foreman-Mackey et al. 2013, PASP 125, 306 (emcee)
- Kipping 2013, MNRAS 435, 2152 (q1, q2 limb-darkening sampling)
- Coughlin et al. 2016, ApJS 224, 12; Thompson et al. 2018, ApJS 235, 38 (ModShift)
- Agol et al. 2005, MNRAS 359, 567; Holman & Murray 2005 (transit timing variations)
"""

import json
import math
import sys
import warnings
import numpy as np

G_CGS = 6.6743e-8


def _points(req, minimum=30):
    a = np.asarray(req.get("points", []), dtype=float)
    if a.ndim != 2 or a.shape[1] < 2:
        raise ValueError("points [[zaman, akı], ...] biçiminde olmalı.")
    a = a[np.isfinite(a[:, :2]).all(axis=1)]
    a = a[np.argsort(a[:, 0])]
    if len(a) < minimum:
        raise ValueError(f"En az {minimum} geçerli ölçüm gerekli.")
    return a[:, 0], a[:, 1] / np.median(a[:, 1])


def _ephemeris(req):
    p, e, hours = (float(req[k]) for k in ("period", "epoch", "duration"))
    if not (0 < p <= 5000 and 0 < hours < p * 24 / 2):
        raise ValueError("Geçersiz geçiş parametreleri.")
    return p, e, hours / 24


def _mad(x):
    return 1.4826 * float(np.median(np.abs(x - np.median(x)))) if len(x) else 0.0


# ---------------------------------------------------------------- TLS
def tls(req):
    from transitleastsquares import transitleastsquares

    t, y = _points(req, 100)
    lo = max(0.3, float(req.get("minPeriod", 0.5)))
    hi = min(float(req.get("maxPeriod", 20)), (t[-1] - t[0]) / 2)
    if hi <= lo:
        raise ValueError("Gözlem aralığı yetersiz.")
    dy = np.full(len(y), max(1e-6, _mad(np.diff(y)) / math.sqrt(2)))
    model = transitleastsquares(t, y, dy, verbose=False)
    kw = dict(
        period_min=lo,
        period_max=hi,
        use_threads=int(req.get("threads", 2)),
        show_progress_bar=False,
        oversampling_factor=int(req.get("oversample", 3)),
        duration_grid_step=1.1,
    )
    for key, name in (("radius", "R_star"), ("mass", "M_star")):
        if req.get(key) is not None:
            kw[name] = float(req[key])
            kw[name + "_min"] = max(0.08, kw[name] * 0.5)
            kw[name + "_max"] = kw[name] * 1.5
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        r = model.power(**kw)
    finite = lambda v: float(v) if v is not None and np.isfinite(v) else None
    times = [float(x) for x in np.asarray(r.transit_times)[:200]]
    per = [finite(x) for x in np.asarray(r.snr_per_transit)[:200]]
    return {
        "period": finite(r.period),
        "periodError": finite(r.period_uncertainty),
        "epoch": finite(r.T0),
        "duration": finite(r.duration * 24),
        "depth": finite(1 - r.depth),
        "sde": finite(r.SDE),
        "fap": finite(r.FAP),
        "snr": finite(r.snr),
        "oddEvenMismatch": finite(r.odd_even_mismatch),
        "transitCount": int(r.transit_count),
        "distinctTransits": int(r.distinct_transit_count),
        "transitTimes": times,
        "snrPerTransit": per,
        "rpRs": finite(r.rp_rs),
        "method": "Transit Least Squares (Hippke & Heller 2019); limb-darkened template",
        "note": "FAP, TLS yazarlarının beyaz gürültülü simülasyonlarından SDE için türetilen ampirik değerdir; "
        "kırmızı gürültülü yıldızlarda iyimserdir. SDE≥9 yaygın kullanılan eşik (FAP≈1e-4).",
    }


# ---------------------------------------------------------------- MCMC
def _window(t, y, p, e, dur, factor=1.5):
    phase = (t - e + p / 2) % p - p / 2
    keep = np.abs(phase) < dur * factor
    return t[keep], y[keep]


def mcmc(req):
    import batman
    import emcee

    t, y = _points(req)
    p0, e0, dur = _ephemeris(req)
    t, y = _window(t, y, p0, e0, dur, 2.0)
    if len(t) < 30:
        raise ValueError("MCMC için geçiş çevresinde en az 30 ölçüm gerekli.")
    if len(t) > 5000:
        idx = np.linspace(0, len(t) - 1, 5000, dtype=int)
        t, y = t[idx], y[idx]
    exptime = float(req.get("exposureMinutes", 2)) / 1440
    supersample = 1 if exptime <= 2.5 / 1440 else max(3, int(math.ceil(exptime * 1440 / 2)))
    steps = int(np.clip(int(req.get("steps", 3000)), 500, 20000))
    walkers = int(np.clip(int(req.get("walkers", 32)), 16, 128))
    rho_prior = req.get("stellarDensity")  # g/cm^3, optional Gaussian prior
    rho_err = req.get("stellarDensityError")
    out = np.abs((t - e0 + p0 / 2) % p0 - p0 / 2) > dur * 0.75
    sigma0 = max(1e-6, _mad(y[out]) if out.sum() > 10 else _mad(y))
    cycles = np.rint((t - e0) / p0)
    multi = len(np.unique(cycles)) >= 2
    params = batman.TransitParams()
    params.t0, params.per, params.rp, params.a, params.inc = e0, p0, 0.05, 10.0, 89.0
    params.ecc, params.w, params.u, params.limb_dark = 0.0, 90.0, [0.4, 0.2], "quadratic"
    model = (
        batman.TransitModel(params, t, supersample_factor=supersample, exp_time=exptime)
        if supersample > 1
        else batman.TransitModel(params, t)
    )

    names = ["dt0", "dP", "rp", "b", "log_rho", "q1", "q2", "f0", "log_jit"]

    def unpack(x):
        dt0, dP, rp, b, log_rho, q1, q2, f0, log_jit = x
        rho = math.exp(log_rho)
        P = p0 + (dP if multi else 0.0)
        a = (G_CGS * rho * (P * 86400) ** 2 / (3 * math.pi)) ** (1 / 3)
        return dt0, P, rp, b, rho, a, q1, q2, f0, math.exp(log_jit)

    def logp(x):
        dt0, P, rp, b, rho, a, q1, q2, f0, jit = unpack(x)
        if not (
            abs(dt0) < dur
            and abs(x[1]) < 0.05 * p0
            and 1e-4 < rp < 0.5
            and 0 <= b < 1 + rp
            and -6 < x[4] < 6
            and 0 < q1 < 1
            and 0 < q2 < 1
            and 0.9 < f0 < 1.1
            and -20 < x[8] < -2
            and a > 1 + rp
            and b < a
        ):
            return -np.inf
        lp = 0.0
        if rho_prior is not None and rho_err:
            lp += -0.5 * ((rho - float(rho_prior)) / float(rho_err)) ** 2
        sq = math.sqrt(q1)  # Kipping 2013: u1 = 2 sqrt(q1) q2, u2 = sqrt(q1)(1 - 2 q2)
        params.t0, params.per, params.rp, params.a = e0 + dt0, P, rp, a
        params.inc = math.degrees(math.acos(min(1.0, b / a)))
        params.u = [2 * sq * q2, sq * (1 - 2 * q2)]
        m = f0 * model.light_curve(params)
        s2 = sigma0**2 + jit**2
        return lp - 0.5 * float(np.sum((y - m) ** 2 / s2 + np.log(2 * math.pi * s2)))

    depth0 = max(1e-5, float(np.median(y[out]) - np.quantile(y[~out], 0.2))) if (~out).sum() > 3 else 1e-3
    rho0 = float(rho_prior) if rho_prior else 1.4
    start = np.array([0, 0, math.sqrt(depth0), 0.3, math.log(rho0), 0.36, 0.3, 1.0, math.log(sigma0 * 0.1)])
    rng = np.random.default_rng(int(req.get("seed", 42)))
    scale = np.array([dur * 0.02, 1e-5 * p0 if multi else 1e-9, 0.002, 0.05, 0.05, 0.05, 0.05, 1e-5, 0.1])
    p_init = []
    while len(p_init) < walkers:
        trial = start + scale * rng.standard_normal(len(start))
        trial[5:7] = np.clip(trial[5:7], 0.01, 0.99)
        trial[3] = abs(trial[3])
        if np.isfinite(logp(trial)):
            p_init.append(trial)
        if len(p_init) == 0 and rng.random() < 1e-4:
            raise ValueError("MCMC başlangıç noktası bulunamadı.")
    sampler = emcee.EnsembleSampler(walkers, len(start), logp)
    sampler.run_mcmc(np.array(p_init), steps, progress=False)
    burn = steps // 3
    chain = sampler.get_chain(discard=burn, thin=5, flat=True)
    try:
        tau = sampler.get_autocorr_time(discard=burn, quiet=True)
        tau_max = float(np.nanmax(tau))
    except Exception:
        tau_max = None
    derived = []
    for x in chain:
        dt0, P, rp, b, rho, a, q1, q2, f0, jit = unpack(x)
        inc = math.acos(min(1.0, b / a))
        arg = math.sqrt(max(0.0, (1 + rp) ** 2 - b * b)) / (a * math.sin(inc))
        t14 = P / math.pi * math.asin(min(1.0, arg)) * 24
        derived.append(
            [
                e0 + dt0,
                P,
                rp,
                b,
                rho,
                a,
                math.degrees(inc),
                t14,
                rp * rp,
                jit,
                2 * math.sqrt(q1) * q2,
                math.sqrt(q1) * (1 - 2 * q2),
            ]
        )
    derived = np.array(derived)
    labels = [
        "epoch",
        "period",
        "rpRs",
        "impact",
        "stellarDensity",
        "aRs",
        "inclination",
        "t14Hours",
        "depthRpRs2",
        "jitter",
        "u1",
        "u2",
    ]
    summary = {}
    for i, k in enumerate(labels):
        q = np.percentile(derived[:, i], [16, 50, 84])
        summary[k] = {"median": float(q[1]), "minus": float(q[1] - q[0]), "plus": float(q[2] - q[1])}
    result = {
        "posterior": summary,
        "acceptance": float(np.mean(sampler.acceptance_fraction)),
        "autocorrTime": tau_max,
        "steps": steps,
        "walkers": walkers,
        "burn": burn,
        "converged": bool(tau_max is not None and steps > 50 * tau_max),
        "n": int(len(t)),
        "supersample": supersample,
        "periodFree": multi,
        "grazing": float(np.mean(derived[:, 3] + derived[:, 2] > 1)),
        "method": "batman + emcee; circular orbit; Kipping (2013) q1,q2 uniform; uniform b; log-uniform rho*; white noise + jitter",
    }
    if req.get("radius") is not None:
        rs = float(req["radius"])
        rr = derived[:, 2] * rs * 109.076
        q = np.percentile(rr, [16, 50, 84])
        result["posterior"]["radiusEarth"] = {
            "median": float(q[1]),
            "minus": float(q[1] - q[0]),
            "plus": float(q[2] - q[1]),
            "note": "Yıldız yarıçapı belirsizliği dahil değil.",
        }
    if rho_prior is not None and rho_err:
        # Fit without the prior is more informative for the density test; report the tension anyway.
        med = summary["stellarDensity"]
        err = 0.5 * (med["minus"] + med["plus"])
        result["densityTension"] = float((med["median"] - float(rho_prior)) / math.hypot(err, float(rho_err)))
    elif rho_prior is not None:
        med = summary["stellarDensity"]
        result["densityRatio"] = float(med["median"] / float(rho_prior))
    if not result["converged"]:
        result["warning"] = "Zincir uzunluğu otokorelasyon zamanının 50 katından kısa; adımları artırın."
    return result


# ---------------------------------------------------------------- TTV
def _template(phase, dur, ingress=0.15):
    """Unit-depth trapezoid; ingress is the fraction of the total duration."""
    half = dur / 2
    tau = max(dur * ingress, 1e-6)
    return np.clip((half - np.abs(phase)) / tau, 0, 1)


def _smeared(phase, dur, ingress, exptime):
    """Trapezoid integrated over the exposure time (5 sub-samples)."""
    if exptime <= 0:
        return _template(phase, dur, ingress)
    offs = (np.arange(5) + 0.5) / 5 - 0.5
    return np.mean([_template(phase + o * exptime, dur, ingress) for o in offs], axis=0)


def ttv(req):
    t, y = _points(req)
    p, e, dur = _ephemeris(req)
    exptime = float(req.get("exposureMinutes", 0)) / 1440
    # 1) Shape from the stacked transit: depth and ingress fraction by least squares.
    phase = (t - e + p / 2) % p - p / 2
    near = np.abs(phase) < dur * 1.5
    best = None
    for ingress in np.linspace(0.05, 0.5, 19):
        s = _smeared(phase[near], dur, ingress, exptime)
        A = np.vstack([np.ones_like(s), -s]).T
        coef, *_ = np.linalg.lstsq(A, y[near], rcond=None)
        rss = float(np.sum((y[near] - A @ coef) ** 2))
        if best is None or rss < best[0]:
            best = (rss, ingress, float(coef[1]))
    _, ingress, depth = best
    if depth <= 0:
        raise ValueError("Katlanmış veride geçiş derinliği ölçülemedi.")
    cycles = np.rint((t - e) / p).astype(int)
    rows = []
    for c in np.unique(cycles):
        tc0 = e + c * p
        m = np.abs(t - tc0) < dur * 1.5
        if m.sum() < 10 or np.sum(np.abs(t[m] - tc0) < dur / 2) < 3:
            continue
        tt, yy = t[m], y[m]
        out = np.abs(tt - tc0) > dur * 0.6
        if out.sum() < 3:
            continue
        sig = max(1e-6, _mad(yy[out]) if out.sum() > 5 else _mad(yy))
        grid = np.linspace(-0.5 * dur, 0.5 * dur, 241)
        chi = []
        for dt in grid:
            s = _smeared(tt - tc0 - dt, dur, ingress, exptime)
            base = float(np.median(yy[out]))
            chi.append(float(np.sum((yy - (base - depth * s)) ** 2) / sig**2))
        chi = np.asarray(chi)
        i = int(np.argmin(chi))
        if i in (0, len(grid) - 1):
            continue
        within = grid[chi <= chi[i] + 1]
        err = max((within.max() - within.min()) / 2, grid[1] - grid[0])
        # Inflate by the reduced chi2 of the best fit (beta-like correction).
        red = chi[i] / max(1, len(tt) - 2)
        err *= math.sqrt(max(1.0, red))
        rows.append(
            {
                "cycle": int(c),
                "time": float(tc0 + grid[i]),
                "error": float(err),
                "reducedChi2": float(red),
                "chi2Improvement": float(np.max(chi) - chi[i]),
            }
        )
    meta = {"ingressFraction": float(ingress), "templateDepth": float(depth), "exposureMinutes": exptime * 1440}
    if len(rows) < 3:
        return {
            "transits": rows,
            **meta,
            "warning": "TTV için en az üç ölçülebilir geçiş gerekli.",
            "method": "Trapezoid template fitted to the stacked transit, per-transit chi2 scan",
        }
    n = np.array([r["cycle"] for r in rows], float)
    tm = np.array([r["time"] for r in rows])
    w = 1 / np.array([r["error"] for r in rows]) ** 2
    A = np.vstack([np.ones_like(n), n]).T
    cov = np.linalg.inv(A.T @ (A * w[:, None]))
    t0, P = cov @ (A.T @ (w * tm))
    oc = tm - (t0 + P * n)
    chi2 = float(np.sum(oc**2 * w))
    dof = len(rows) - 2
    from scipy.stats import chi2 as chi2dist

    for r, v in zip(rows, oc):
        r["ocMinutes"] = float(v * 1440)
        r["errorMinutes"] = float(r["error"] * 1440)
    red = chi2 / dof if dof > 0 else None
    # Ephemeris errors are scaled by sqrt(reduced chi2) when the O-C scatter exceeds the errors.
    scale = math.sqrt(max(1.0, red)) if red else 1.0
    return {
        "transits": rows,
        **meta,
        "epoch": float(t0),
        "epochError": float(math.sqrt(cov[0, 0]) * scale),
        "period": float(P),
        "periodError": float(math.sqrt(cov[1, 1]) * scale),
        "chi2": chi2,
        "dof": dof,
        "reducedChi2": red,
        "pValueLinear": float(chi2dist.sf(chi2, dof)) if dof > 0 else None,
        "rmsMinutes": float(np.sqrt(np.mean(oc**2)) * 1440),
        "method": "Trapezoid template fitted to the stacked transit (exposure-integrated); per-transit chi2 scan; "
        "weighted linear ephemeris; O-C",
        "note": "Düşük p değeri doğrusal efemeristen sapmayı gösterir; kırmızı gürültü ve az örnekli geçişler "
        "hataları küçük gösterebilir. TTV iddiası için dinamik model ve bağımsız veri gerekir. "
        "Efemeris hataları χ²/sd > 1 ise √(χ²/sd) ile büyütülür.",
    }


# ---------------------------------------------------------------- ModShift
def _erfcinv(x):
    from scipy.special import erfcinv

    return float(erfcinv(x))


def modshift(req):
    t, y = _points(req, 100)
    p, e, dur = _ephemeris(req)
    ntce = float(req.get("nTce", 20000))
    phase = ((t - e) / p + 0.5) % 1 - 0.5  # in cycles, transit at 0
    order = np.argsort(phase)
    ph, yy = phase[order], y[order] - 1.0
    qdur = dur / p
    nb = int(np.clip(round(4 / qdur), 200, 4000))
    edges = np.linspace(-0.5, 0.5, nb + 1)
    idx = np.clip(np.searchsorted(edges, ph, side="right") - 1, 0, nb - 1)
    cnt = np.bincount(idx, minlength=nb).astype(float)
    sm = np.bincount(idx, weights=yy, minlength=nb)
    centers = (edges[:-1] + edges[1:]) / 2
    tmpl = _template(centers * p, dur, float(req.get("ingressFraction", 0.15)))
    # Model shifted across all phases: best-fit depth (positive = dip) at each shift.
    kernel = tmpl[np.abs(centers) <= qdur / 2 + 1e-12]
    k = len(kernel)
    sig_pt = max(1e-7, _mad(np.diff(yy[np.argsort(order)])) / math.sqrt(2))
    depth = np.zeros(nb)
    err = np.full(nb, np.inf)
    ext_s = np.r_[sm, sm[:k]]
    ext_c = np.r_[cnt, cnt[:k]]
    for i in range(nb):
        s = ext_s[i : i + k]
        c = ext_c[i : i + k]
        den = float(np.sum(kernel**2 * c))
        if den > 0:
            depth[i] = -float(np.sum(kernel * s)) / den
            err[i] = sig_pt / math.sqrt(den)
    # Shift index i places the template centre at phase centers[i + k//2].
    shift_phase = np.roll(centers, -(k // 2))
    snr = depth / err
    # Red noise: scatter of the depth series away from the primary vs white expectation.
    away = np.abs(shift_phase) > 2 * qdur
    fin = np.isfinite(snr) & away
    fred = max(1.0, _mad(snr[fin])) if fin.sum() > 10 else 1.0
    i_pri = int(np.argmin(np.abs(shift_phase)))
    pri = snr[i_pri] if np.isfinite(snr[i_pri]) else 0.0
    mask = np.abs(shift_phase) > 2 * qdur
    i_sec = int(np.nanargmax(np.where(mask & np.isfinite(snr), snr, -np.inf)))
    mask2 = mask & (np.abs(((shift_phase - shift_phase[i_sec]) + 0.5) % 1 - 0.5) > 2 * qdur)
    ter = float(np.nanmax(np.where(mask2 & np.isfinite(snr), snr, -np.inf)))
    pos = float(-np.nanmin(np.where(mask & np.isfinite(snr), snr, np.inf)))
    sec = float(snr[i_sec])
    sfa1 = math.sqrt(2) * _erfcinv(qdur / ntce)
    sfa2 = math.sqrt(2) * _erfcinv(qdur)
    ms = {
        "MS1": sfa1 - pri / fred,
        "MS2": sfa2 - (pri - ter),
        "MS3": sfa2 - (pri - pos),
        "MS4": sfa1 - sec / fred,
        "MS5": sfa2 - (sec - ter),
        "MS6": sfa2 - (sec - pos),
    }
    flags = []
    if ms["MS1"] > 0:
        flags.append("Birincil sinyal benzersiz değil (MS1 > 0).")
    if ms["MS2"] > 0:
        flags.append("Üçüncül olay birincile yakın (MS2 > 0): sistematik veya yanlış periyot olabilir.")
    if ms["MS3"] > 0:
        flags.append("Pozitif olay birincile yakın (MS3 > 0): sistematik olabilir.")
    if ms["MS4"] < 0 and ms["MS5"] < 0 and ms["MS6"] < 0:
        flags.append(f"Anlamlı ikincil olay (faz {shift_phase[i_sec]:.3f}): tutulan çift yıldız olasılığı.")
    return {
        "primarySigma": float(pri),
        "secondarySigma": sec,
        "tertiarySigma": ter,
        "positiveSigma": pos,
        "secondaryPhase": float(shift_phase[i_sec]),
        "secondaryDepth": float(depth[i_sec]),
        "fRed": float(fred),
        "sigmaFA1": sfa1,
        "sigmaFA2": sfa2,
        "metrics": ms,
        "flags": flags,
        "nTce": ntce,
        "method": "ModShift-style uniqueness test after Coughlin et al. (2016), trapezoid template",
        "note": "σ_FA1 Kepler DR25 TCE sayısı (varsayılan 20000) ile hesaplanır. Bu bir yeniden uygulamadır; "
        "Kepler hattıyla birebir aynı sonuç beklenmemelidir.",
    }


MODES = {"tls": tls, "mcmc": mcmc, "ttv": ttv, "modshift": modshift}

if __name__ == "__main__":
    try:
        req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        mode = sys.argv[1] if len(sys.argv) > 1 else ""
        if mode not in MODES:
            raise ValueError("Bilinmeyen işlem.")
        print(json.dumps(MODES[mode](req), allow_nan=False, separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
