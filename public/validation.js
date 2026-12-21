import { fold, median } from './science.js';
export function random(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export function inject(points, period, epoch, duration, depth) {
  const half = duration / 48;
  return points.map(([t, f]) => {
    const x = Math.abs(fold(t, period, epoch)) / half;
    const shape = x >= 1 ? 0 : x < 0.72 ? 1 : (1 - x) / 0.28;
    return [t, f * (1 - depth * shape)];
  });
}
export function recovery(found, truth, span) {
  const relative = Math.abs(found.period / truth.period - 1);
  const aligned = Math.abs(fold(truth.epoch, found.period, found.epoch)) < truth.duration / 24;
  const drift = relative * span < truth.duration / 12;
  if (relative < 0.01 && aligned && drift) return 'recovered';
  if ([0.5, 2, 1 / 3, 3].some(k => Math.abs(found.period / truth.period - k) < 0.01 * k)) return 'harmonic';
  return 'missed';
}
const quantile = (a, q) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y),
    x = (s.length - 1) * q,
    i = Math.floor(x);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (x - i);
};
function fit(events) {
  const n = events.length,
    mx = events.reduce((s, v) => s + v.cycle, 0) / n,
    my = events.reduce((s, v) => s + v.time, 0) / n;
  let xx = 0,
    xy = 0;
  for (const e of events) {
    xx += (e.cycle - mx) ** 2;
    xy += (e.cycle - mx) * (e.time - my);
  }
  return xx > 0 ? xy / xx : null;
}
export function uncertainty(points, period, epoch, duration, stellarRadius = null, iterations = 600) {
  const half = duration / 48,
    groups = new Map();
  if (!(period > 0 && half > 0 && half < period / 4)) return { events: 0, period: null, depth: null, radius: null };
  for (const [t, f] of points) {
    const cycle = Math.round((t - epoch) / period),
      dt = t - (epoch + cycle * period);
    if (Math.abs(dt) > half * 2.5) continue;
    if (!groups.has(cycle)) groups.set(cycle, []);
    groups.get(cycle).push([dt, f]);
  }
  const events = [];
  for (const [cycle, rows] of groups) {
    const side = rows.filter(([t]) => Math.abs(t) > half * 1.5).map(v => v[1]),
      base = median(side);
    if (side.length < 4 || !(base > 0)) continue;
    let best = null;
    for (let j = -4; j <= 4; j++) {
      const shift = j * half * 0.1,
        inside = rows.filter(([t]) => Math.abs(t - shift) <= half).map(v => v[1]);
      if (inside.length < 4) continue;
      const depth = (base - median(inside)) / base;
      if (!best || depth > best.depth) best = { cycle, time: epoch + cycle * period + shift, depth };
    }
    if (best && best.depth > 0) events.push(best);
  }
  if (events.length < 4) return { events: events.length, period: null, depth: null, radius: null };
  const rng = random(137),
    ps = [],
    ds = [];
  for (let b = 0; b < iterations; b++) {
    const sample = Array.from({ length: events.length }, () => events[Math.floor(rng() * events.length)]);
    const p = fit(sample);
    if (p > 0) ps.push(p);
    ds.push(median(sample.map(e => e.depth)));
  }
  const interval = a => [quantile(a, 0.025), quantile(a, 0.975)];
  const depth = interval(ds),
    radius = stellarRadius > 0 ? depth.map(d => Math.sqrt(Math.max(0, d)) * stellarRadius * 109.076) : null;
  return { events: events.length, period: ps.length ? interval(ps) : null, depth, radius };
}
