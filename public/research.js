import { median, fold } from './science.js';
const mad = a => {
  const m = median(a);
  return 1.4826 * median(a.map(v => Math.abs(v - m)));
};
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
export function features(period, depth, duration) {
  if (!(period > 0 && depth > 0 && duration > 0)) return null;
  return [Math.log10(period), Math.log10(depth), Math.log10(duration / (period * 24))];
}
export function classify(model, period, depth, duration) {
  const f = features(period, depth, duration);
  if (!model || !f) return null;
  const z =
    model.weights[0] + f.reduce((s, v, i) => s + (model.weights[i + 1] * (v - model.mean[i])) / model.scale[i], 0);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}
export function vet(points, period, epoch, duration) {
  if (!(period > 0 && duration > 0)) throw Error('Geçerli geçiş parametreleri gerekli.');
  const half = duration / 48,
    inside = [[], []],
    secondary = [],
    outside = [],
    events = new Map();
  for (const [t, f] of points) {
    const ph = fold(t, period, epoch),
      cycle = Math.round((t - epoch) / period);
    if (Math.abs(ph) <= half) {
      inside[((cycle % 2) + 2) % 2].push(f);
      if (!events.has(cycle)) events.set(cycle, []);
      events.get(cycle).push(f);
    } else if (Math.abs(Math.abs(ph) - period / 2) <= half) secondary.push(f);
    else outside.push(f);
  }
  const base = median(outside),
    noise = mad(outside);
  const depth = a => (a.length >= 3 && base > 0 ? (base - median(a)) / base : null);
  const odd = depth(inside[1]),
    even = depth(inside[0]),
    sec = depth(secondary);
  const err =
    noise > 0 && base > 0 && inside.every(a => a.length >= 3)
      ? (noise / base) * Math.sqrt(1 / inside[0].length + 1 / inside[1].length)
      : null;
  const difference = odd !== null && even !== null && err > 0 ? Math.abs(odd - even) / err : null;
  const secondarySigma = sec !== null && noise > 0 ? sec / (noise / base / Math.sqrt(secondary.length)) : null;
  const eventDepths = [...events.values()]
    .filter(a => a.length >= 3)
    .map(depth)
    .filter(v => v !== null);
  return {
    odd,
    even,
    secondary: sec,
    oddEvenSigma: difference,
    secondarySigma,
    events: eventDepths.length,
    variability: noise,
    depthScatter: eventDepths.length >= 3 ? mad(eventDepths) : null,
    flags: [
      difference !== null && difference >= 3 ? 'Tek/çift geçiş farkı yüksek' : null,
      secondarySigma !== null && secondarySigma >= 3 ? 'İkincil tutulma işareti' : null,
      eventDepths.length < 3 ? 'Üçten az ölçülebilir geçiş' : null
    ].filter(Boolean)
  };
}
export function periodogram(points, min = 0.5, max = 20, n = 450) {
  const t0 = points[0][0],
    span = points.at(-1)[0] - t0;
  max = Math.min(max, span / 2.5);
  if (max <= min) return [];
  const center = median(points.map(p => p[1])),
    noise = Math.max(1e-8, mad(points.map(p => p[1])));
  const meanFlux = mean(points.map(p => p[1])),
    N = points.length,
    bins = 64,
    out = [];
  for (let j = 0; j < n; j++) {
    const freq = 1 / max + ((1 / min - 1 / max) * j) / (n - 1),
      period = 1 / freq,
      sums = new Float64Array(bins),
      counts = new Uint32Array(bins);
    for (const [t, f] of points) {
      const k = Math.floor((((t - t0) * freq) % 1) * bins) % bins;
      sums[k] += f;
      counts[k]++;
    }
    let power = 0;
    for (const width of [1, 2, 4, 6]) {
      let s = 0,
        c = 0;
      for (let k = 0; k < width; k++) {
        s += sums[k];
        c += counts[k];
      }
      for (let k = 0; k < bins; k++) {
        if (c >= 5 && N - c >= 5)
          power = Math.max(power, ((N * meanFlux - s) / (N - c) - s / c) / (noise * Math.sqrt(1 / c + 1 / (N - c))));
        const next = (k + width) % bins;
        s += sums[next] - sums[k];
        c += counts[next] - counts[k];
      }
    }
    out.push([period, power]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
export function maskTransit(points, period, epoch, duration) {
  return points.filter(([t]) => Math.abs(fold(t, period, epoch)) > (duration / 48) * 1.35);
}
export function radiusEarth(depth, stellarRadius) {
  return depth > 0 && stellarRadius > 0 ? Math.sqrt(depth) * stellarRadius * 109.076 : null;
}
export function nextTransits(period, epoch, now, count = 5) {
  if (!(period > 0) || !Number.isFinite(epoch)) return [];
  const first = epoch + Math.ceil((now - epoch) / period) * period;
  return Array.from({ length: count }, (_, i) => first + i * period);
}
export const toJulian = (time, mission) => time + (mission === 'TESS' ? 2457000 : 2454833);
