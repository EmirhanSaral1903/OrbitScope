export const median = a => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y),
    n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
// Tukey biweight location (c=5, as in wotan; Hippke et al. 2019, AJ 158, 143).
function biweight(values) {
  let m = median(values);
  for (let it = 0; it < 5; it++) {
    const s = 1.4826 * median(values.map(v => Math.abs(v - m)));
    if (!(s > 0)) return m;
    let sw = 0,
      swy = 0;
    for (const v of values) {
      const u = (v - m) / (5 * s);
      if (Math.abs(u) < 1) {
        const w = (1 - u * u) ** 2;
        sw += w;
        swy += w * v;
      }
    }
    if (!(sw > 0)) return m;
    const next = swy / sw;
    if (Math.abs(next - m) < 1e-12 * Math.abs(m || 1)) return next;
    m = next;
  }
  return m;
}
// Normalise by a sliding biweight trend. The window should be >= ~3 transit
// durations; the default 1 d preserves transits up to ~8 h (Sun-like hosts
// out to P ~ 85 d) while removing rotation on time scales of a few days. A
// 1.5 d window left enough 4.7 d rotation for 16 h boxes to win in tests. The trend is
// evaluated on knots every window/6 and linearly interpolated, so cost is
// independent of cadence.
export function prepare(raw, options = {}) {
  const p = raw
    .filter(v => Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) && v[1] > 0)
    .sort((a, b) => a[0] - b[0]);
  if (p.length < 20) throw Error('En az 20 geçerli zaman ve akı ölçümü gerekli.');
  const origin = p[0][0],
    span = p.at(-1)[0] - origin;
  if (span <= 0) throw Error('Zaman aralığı sıfır olamaz.');
  const window = Number(options.window) || 1,
    minCount = Math.min(10, Math.max(3, Math.floor(p.length / 20)));
  const knots = [];
  let lo = 0,
    hi = 0;
  for (let k = origin; k <= p.at(-1)[0] + window / 6; k += window / 6) {
    while (lo < p.length && p[lo][0] < k - window / 2) lo++;
    while (hi < p.length && p[hi][0] <= k + window / 2) hi++;
    if (hi - lo >= minCount) knots.push([k, biweight(p.slice(lo, hi).map(v => v[1]))]);
  }
  if (!knots.length) {
    const m = median(p.map(v => v[1]));
    return p.map(([t, f]) => [t, f / m]);
  }
  let j = 0;
  return p.map(([t, f]) => {
    while (j < knots.length - 2 && knots[j + 1][0] < t) j++;
    const [ta, a] = knots[j],
      [tb, b] = knots[Math.min(j + 1, knots.length - 1)];
    const trend = tb > ta ? a + (b - a) * Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : a;
    return [t, f / trend];
  });
}
export function fold(t, period, epoch) {
  return ((((t - epoch + period / 2) % period) + period) % period) - period / 2;
}
export function parseLightCurve(text) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .filter(l => l.trim() && !l.trim().startsWith('#'));
  const split = l =>
    l
      .trim()
      .split(/[,;\t ]+/)
      .map(s => s.replace(/^"|"$/g, ''));
  const first = split(lines[0] || ''),
    lower = first.map(x => x.toLowerCase());
  const ti = lower.findIndex(x => ['time', 't', 'bkjd', 'btjd', 'jd', 'bjd'].includes(x));
  const fi = lower.findIndex(x => ['flux', 'pdcsap_flux', 'sap_flux', 'brightness', 'akı'].includes(x));
  const start = ti >= 0 && fi >= 0 ? 1 : 0,
    a = ti >= 0 && fi >= 0 ? ti : 0,
    b = ti >= 0 && fi >= 0 ? fi : 1;
  const points = lines
    .slice(start)
    .map(split)
    .map(v => [Number(v[a]), Number(v[b])])
    .filter(v => v.every(Number.isFinite));
  if (points.length < 20) throw Error('CSV en az 20 ölçüm ve time, flux sütunları içermeli.');
  if (points.length > 100000) throw Error('En fazla 100.000 ölçüm yüklenebilir.');
  return points;
}
// Optimal frequency sampling for transit searches (Ofir 2014, A&A 561, A138).
// Sampling is uniform in f^(1/3), the step shrinks with the observing baseline,
// and the transit drifts by at most ~1/oversample durations across the baseline
// between neighbouring frequencies (Sun-like host assumed for the duration scale).
export function periodGrid(minPeriod, maxPeriod, baseline, oversample = 2) {
  const G = 6.674e-11,
    R = 6.957e8,
    M = 1.989e30,
    day = 86400;
  if (!(minPeriod > 0 && maxPeriod > minPeriod && baseline > 0 && oversample > 0))
    throw Error('Geçersiz periyot ızgarası.');
  const A = (((2 * Math.PI) ** (2 / 3) / Math.PI) * R) / Math.cbrt(G * M) / (baseline * day * oversample);
  const fmin = 1 / (maxPeriod * day),
    fmax = 1 / (minPeriod * day),
    C = Math.cbrt(fmin) - A / 3;
  const count = Math.ceil(((Math.cbrt(fmax) - Math.cbrt(fmin) + A / 3) * 3) / A);
  return { count, frequency: i => ((A / 3) * i + C) ** 3 * day };
}
// Average neighbouring measurements onto a cadence no finer than `cadence` days.
// Transit durations below ~30 minutes are not searched, so this loses no signal.
function packPoints(points, cadence) {
  const t = [],
    f = [];
  let st = 0,
    sf = 0,
    c = 0,
    anchor = null;
  for (const [x, y] of points) {
    if (anchor !== null && x - anchor >= cadence) {
      t.push(st / c);
      f.push(sf / c);
      st = sf = c = 0;
      anchor = null;
    }
    if (anchor === null) anchor = x;
    st += x;
    sf += y;
    c++;
  }
  if (c) {
    t.push(st / c);
    f.push(sf / c);
  }
  return { t: Float64Array.from(t), f: Float64Array.from(f) };
}
// Noise inflation factor beta per box duration (Pont et al. 2006, MNRAS 373, 231):
// robust scatter of box-averaged flux divided by the white-noise expectation.
// Values >= 1; correlated noise (granulation, systematics) gives beta > 1.
export function redNoiseBeta(t, f, noise) {
  const n = t.length,
    prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + f[i];
  return DURATIONS_H.map(hours => {
    const half = hours / 48,
      means = [],
      expected = [];
    let lo = 0,
      hi = 0;
    const step = Math.max(1, Math.floor(n / 20000));
    for (let i = 0; i < n; i += step) {
      while (t[lo] < t[i] - half) lo++;
      while (hi < n && t[hi] <= t[i] + half) hi++;
      const c = hi - lo;
      if (c < 3) continue;
      means.push((prefix[hi] - prefix[lo]) / c);
      expected.push(noise / Math.sqrt(c));
    }
    if (means.length < 20) return 1;
    const m = median(means),
      scatter = 1.4826 * median(means.map(v => Math.abs(v - m)));
    return Math.max(1, scatter / median(expected));
  });
}
const DURATIONS_H = [0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
// Box least squares search with an Ofir frequency grid, a compute budget and
// explicit harmonic tests. SNR values are screening statistics computed with a
// white-noise model; they are not calibrated false-alarm probabilities.
export function searchTransits(points, options = {}) {
  if (!Array.isArray(points) || points.length < 20) throw Error('En az 20 ölçüm gerekli.');
  const span = points.at(-1)[0] - points[0][0];
  const min = Math.max(0.3, Number(options.minPeriod) || 0.5);
  const max = Math.min(span / 2.5, Number(options.maxPeriod) || 20);
  if (max <= min) throw Error('Tarama için daha uzun bir zaman aralığı gerekli.');
  const { t, f } = packPoints(points, Number(options.cadence) || 10 / 1440);
  const n = t.length,
    t0 = t[0];
  let sumAll = 0;
  for (let i = 0; i < n; i++) sumAll += f[i];
  const mean = sumAll / n;
  const center = median(Array.from(f));
  const noise = Math.max(1e-8, 1.4826 * median(Array.from(f, v => Math.abs(v - center))));
  const budget = Number(options.budget) || 3e9;
  let oversample = Number(options.oversample) || 2;
  let grid = periodGrid(min, max, span, oversample);
  const minOversample = oversample;
  if (grid.count * n > budget) {
    oversample *= budget / (grid.count * n);
    grid = periodGrid(min, max, span, oversample);
  }
  const undersampled = oversample < 1;
  const beta = options.redNoise === false ? null : redNoiseBeta(t, f, noise);
  const betaAt = hours => {
    if (!beta) return 1;
    const x = Math.log(hours);
    let j = 0;
    while (j < DURATIONS_H.length - 2 && Math.log(DURATIONS_H[j + 1]) < x) j++;
    const a = Math.log(DURATIONS_H[j]),
      b = Math.log(DURATIONS_H[j + 1]),
      u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return beta[j] + (beta[j + 1] - beta[j]) * u;
  };
  function evaluate(freq, fine = false) {
    if (!(freq > 0)) return null;
    const period = 1 / freq;
    const bins = Math.max(48, Math.min(fine ? 1200 : 600, Math.ceil((period * 24) / (fine ? 0.25 : 0.5))));
    const sums = new Float64Array(bins),
      counts = new Uint32Array(bins);
    for (let i = 0; i < n; i++) {
      const x = (t[i] - t0) * freq,
        k = ((x - Math.floor(x)) * bins) | 0;
      sums[k] += f[i];
      counts[k]++;
    }
    // Physical cap: 3x the central-transit duration of a Sun-like star,
    // 13 h (P/365.25 d)^(1/3), which still admits evolved hosts down to ~rho_sun/27.
    const maxHours = Math.min(16, 24 * 0.15 * period, 3 * 13 * Math.cbrt(period / 365.25));
    const widths = [
      ...new Set(
        DURATIONS_H.filter(d => d <= Math.max(maxHours, 0.75)).map(d =>
          Math.max(1, Math.round((d / 24 / period) * bins))
        )
      )
    ].filter(w => w < bins / 2);
    let local = null;
    for (const width of widths) {
      const scale = betaAt((width / bins) * period * 24);
      let sum = 0,
        count = 0;
      for (let k = 0; k < width; k++) {
        sum += sums[k];
        count += counts[k];
      }
      for (let k = 0; k < bins; k++) {
        if (count >= 5 && n - count >= 5) {
          const depth = (sumAll - sum) / (n - count) - sum / count;
          if (depth > 0) {
            const snr = depth / (noise * Math.sqrt(1 / count + 1 / (n - count))) / scale;
            if (!local || snr > local.snr) {
              const epoch = t0 + ((k + width / 2) / bins) * period;
              local = { period, epoch, depth: depth / mean, snr, duration: (width / bins) * period * 24, count };
            }
          }
        }
        const next = (k + width) % bins;
        sum += sums[next] - sums[k];
        count += counts[next] - counts[k];
      }
    }
    return local;
  }
  // Coarse pass over the full grid, keeping well separated local maxima.
  const peaks = [];
  for (let i = 0; i < grid.count; i++) {
    const c = evaluate(grid.frequency(i));
    if (c) peaks.push({ i, c });
  }
  peaks.sort((a, b) => b.c.snr - a.c.snr);
  const seeds = [];
  for (const p of peaks) {
    if (seeds.every(s => Math.abs(s.i - p.i) > 3)) seeds.push(p);
    if (seeds.length === 10) break;
  }
  if (!seeds.length) throw Error('Uygun geçiş sinyali bulunamadı.');
  const stepAt = i => Math.abs(grid.frequency(i + 1) - grid.frequency(i));
  function refine(freq, step) {
    let best = evaluate(freq, true),
      c0 = freq;
    for (let round = 0; round < 3; round++) {
      const radius = (step * 1.5) / Math.pow(6, round);
      for (let k = -6; k <= 6; k++) {
        const c = evaluate(c0 + (radius * k) / 6, true);
        if (c && (!best || c.snr > best.snr)) best = c;
      }
      if (best) c0 = 1 / best.period;
    }
    return best;
  }
  const refined = seeds.map(s => refine(grid.frequency(s.i), stepAt(s.i))).filter(Boolean);
  refined.sort((a, b) => b.snr - a.snr);
  // Harmonic tests: a coarse grid can favour P/k or kP over the true period,
  // so the best seeds are re-evaluated at simple period ratios.
  const ratios = [1 / 3, 1 / 2, 2, 3],
    tested = [];
  let best = refined[0];
  for (const c of refined.slice(0, 3)) {
    for (const r of ratios) {
      const period = c.period * r;
      if (period < min || period > max) continue;
      const step = Math.abs(1 / period - 1 / (period * (1 + 1 / (span * grid.count))));
      const h = refine(1 / period, Math.max(step, stepAt(0) / Math.max(1, r)));
      if (!h) continue;
      tested.push({ ratio: r, period: h.period, snr: h.snr });
      if (h.snr > best.snr) best = h;
    }
  }
  // Events at phase j/k of the selected period that match the primary depth imply
  // that the true period is P/k (the "2P with every other transit" alias).
  for (const k of [2, 3]) {
    const sub = best.period / k;
    if (sub < min) continue;
    const half = best.duration / 48,
      phaseDepths = [];
    for (let j = 0; j < k; j++) {
      const ep = best.epoch + j * sub;
      let s = 0,
        c = 0;
      for (let i = 0; i < n; i++) {
        const ph = (((((t[i] - ep) / best.period) % 1) + 1.5) % 1) - 0.5;
        if (Math.abs(ph * best.period) < half) {
          s += f[i];
          c++;
        }
      }
      phaseDepths.push(c >= 3 ? { depth: mean - s / c, err: noise / Math.sqrt(c) } : null);
    }
    if (
      phaseDepths.every(Boolean) &&
      phaseDepths
        .slice(1)
        .every(
          d =>
            d.depth > 3 * d.err && Math.abs(d.depth - phaseDepths[0].depth) < 3 * Math.hypot(d.err, phaseDepths[0].err)
        )
    ) {
      const h = refine(1 / sub, stepAt(0) * k);
      if (h) {
        best = { ...h, harmonicCorrection: k };
        break;
      }
    }
  }
  return {
    ...best,
    grid: {
      size: grid.count,
      oversample: +oversample.toFixed(3),
      requested: minOversample,
      undersampled,
      method: 'Ofir (2014) frequency grid; BLS box model; ' + (beta ? 'red-noise (beta) scaled SNR' : 'white-noise SNR')
    },
    harmonics: tested,
    redNoise: beta ? Object.fromEntries(DURATIONS_H.map((h, i) => [h, +beta[i].toFixed(3)])) : null
  };
}
// Per-target null: search the inverted light curve (f -> 2m - f) after clipping
// > 5 sigma upward points (real transits become bumps and are removed). The
// best "dip" SNR found there is what noise and systematics of this star alone
// produce; a candidate is only meaningful well above it. Descriptive, one draw.
export function nullSearch(points, options = {}) {
  const m = median(points.map(v => v[1])),
    s = 1.4826 * median(points.map(v => Math.abs(v[1] - m)));
  const inverted = points.map(([t, f]) => [t, 2 * m - f]).filter(v => v[1] < m + 5 * s);
  return searchTransits(inverted, options);
}
