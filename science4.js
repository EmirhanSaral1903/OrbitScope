import { random } from './public/validation.js';
import { fold } from './public/science.js';
// Approximate duration likelihood under explicitly stated transit priors.
export function observationWindows(sectors, gap = 0.25) {
  const times = sectors
    .flatMap(s => s.points.map(p => p[0]))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const out = [];
  for (const t of times) {
    const last = out.at(-1);
    if (last && t - last[1] <= gap) last[1] = t;
    else out.push([t, t]);
  }
  return out.filter(([a, b]) => b > a);
}
// Average consecutive measurements so that at most `limit` points remain.
// Unlike keeping every k-th point, this preserves the photometric precision
// (SNR) of the full light curve. Groups never cross gaps > 10 cadences.
export function decimate(points, limit = 8000) {
  const k = Math.max(1, Math.ceil(points.length / limit));
  if (k === 1) return points;
  const dt =
    points
      .slice(1)
      .map((p, i) => p[0] - points[i][0])
      .sort((a, b) => a - b)[Math.floor((points.length - 1) / 2)] || 0;
  const out = [];
  let st = 0,
    sf = 0,
    c = 0,
    last = null;
  for (const [t, f] of points) {
    if (c && (c === k || (dt > 0 && t - last > 10 * dt))) {
      out.push([st / c, sf / c]);
      st = sf = c = 0;
    }
    st += t;
    sf += f;
    c++;
    last = t;
  }
  if (c) out.push([st / c, sf / c]);
  return out;
}
export function maskKnownPoints(points, known) {
  return points.filter(([t]) =>
    known.every(
      ({ period, epoch, duration }) =>
        !(period > 0 && duration > 0) || Math.abs(fold(t, period, epoch)) > Math.max((duration / 24) * 1.5, 0.08)
    )
  );
}
function quantile(rows, q) {
  let sum = 0;
  for (const r of rows) {
    sum += r.weight;
    if (sum >= q) return r.period;
  }
  return rows.at(-1)?.period ?? null;
}
export function singlePosterior({
  duration,
  depth,
  epoch,
  windows = [],
  otherEpochs = [],
  density = 1.408,
  densityFraction = 0.3,
  maxPeriod = 300,
  efficiency = 0.8,
  eccentric = true
}) {
  if (
    ![duration, depth, epoch, density, densityFraction, maxPeriod, efficiency].every(Number.isFinite) ||
    duration <= 0 ||
    depth <= 0 ||
    depth >= 0.25 ||
    density <= 0 ||
    densityFraction <= 0 ||
    densityFraction > 2 ||
    maxPeriod < 2 ||
    maxPeriod > 300 ||
    efficiency < 0 ||
    efficiency > 1
  )
    throw Error('Geçersiz tek geçiş parametreleri.');
  if (
    !Array.isArray(windows) ||
    windows.some(w => !Array.isArray(w) || w.length !== 2 || !w.every(Number.isFinite) || w[1] <= w[0])
  )
    throw Error('Geçersiz gözlem pencereleri.');
  const rng = random(407),
    normal = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
  const draws = Array.from({ length: 256 }, () => {
    const rho = density * Math.exp(normal() * Math.sqrt(Math.log1p(densityFraction ** 2)));
    const e = eccentric ? 0.6 * rng() ** 2 : 0;
    return { rho, b: rng(), e, omega: 2 * Math.PI * rng() };
  });
  const rows = [],
    k = Math.sqrt(depth),
    G = 6.6743e-8;
  const min = 1,
    steps = 240,
    observed = [epoch, ...otherEpochs.filter(Number.isFinite)];
  for (let i = 0; i < steps; i++) {
    const period = min * (maxPeriod / min) ** (i / (steps - 1)),
      sec = period * 86400;
    let likelihood = 0;
    for (const { rho, b, e, omega } of draws) {
      const a = Math.cbrt((G * rho * sec ** 2) / (3 * Math.PI));
      if (a * (1 - e) <= 1 + k || b >= 1 + k) continue;
      const arg = Math.sqrt(Math.max(0, (1 + k) ** 2 - b * b)) / Math.sqrt(a * a - b * b);
      if (arg > 1) continue;
      const predicted = ((period / Math.PI) * Math.asin(arg) * 24 * Math.sqrt(1 - e * e)) / (1 + e * Math.sin(omega));
      const sigma = Math.max(duration * 0.12, 0.25);
      likelihood += Math.exp(-0.5 * ((predicted - duration) / sigma) ** 2);
    }
    let nondetection = 1;
    if (windows.length) {
      const low = Math.min(...windows.map(w => w[0])),
        high = Math.max(...windows.map(w => w[1]));
      for (let n = Math.ceil((low - epoch) / period); n <= Math.floor((high - epoch) / period); n++) {
        const t = epoch + n * period;
        if (observed.some(v => Math.abs(v - t) < duration / 12)) continue;
        const half = duration / 48;
        const overlap = windows.reduce(
          (s, [a, b]) => s + Math.max(0, Math.min(b, t + half) - Math.max(a, t - half)),
          0
        );
        const coverage = Math.min(1, overlap / (2 * half));
        nondetection *= Math.max(0.01, 1 - efficiency * coverage);
      }
    }
    rows.push({ period, weight: likelihood * nondetection });
  }
  const total = rows.reduce((s, r) => s + r.weight, 0);
  if (!(total > 0)) return { interval: null, grid: [], assumptions: 'No supported samples' };
  rows.forEach(r => (r.weight /= total));
  return {
    interval: [quantile(rows, 0.05), quantile(rows, 0.5), quantile(rows, 0.95)],
    grid: rows,
    assumptions: {
      density,
      densityFraction,
      eccentricity: eccentric ? '0–0.6, biased toward zero' : 'circular',
      prior: 'log-uniform period, uniform impact parameter',
      efficiency,
      durationUncertainty: '12% or 0.25 h minimum',
      note: 'Model-dependent intervals; window completeness is approximate.'
    }
  };
}
export function bestPixelSector(sectors, found) {
  if (!found) return null;
  return (
    sectors
      .map(s => ({
        sector: s.sector,
        count: s.points.filter(([t]) => Math.abs(fold(t, found.period, found.epoch)) <= found.duration / 48).length
      }))
      .sort((a, b) => b.count - a.count)[0] || null
  );
}
export function vetSummary({ pixels, gaia, catalog, vet }) {
  const flags = [...(vet?.flags || [])];
  if (!pixels) flags.push('Piksel kontrolü eksik');
  else if (pixels.offsetPixels == null) flags.push('Merkez kayması ölçülemedi');
  else if (pixels.offsetPixels > 1) flags.push('Piksel merkezi kayması yüksek');
  if (!gaia) flags.push('Gaia kontrolü eksik');
  else if (gaia.blend > 0.1) flags.push('Gaia ışık karışımı yüksek');
  if (!catalog?.complete) flags.push('Katalog kontrolü eksik');
  if (catalog?.matches?.length) flags.push('Bilinen katalog hedefi');
  return { flags, complete: !!(pixels && gaia && catalog?.complete), review: flags.length === 0 };
}
