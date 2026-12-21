import { fold, median } from './science.js';
export function curveFeatures(points, period, epoch, duration, depth) {
  if (!(period > 0 && duration > 0 && depth > 0) || points.length < 20) return null;
  const global = 48,
    local = 32,
    n = global + local * 2;
  const sums = new Float64Array(n),
    counts = new Uint32Array(n),
    events = new Map();
  const scale = Math.max(depth, 1e-5),
    half = (duration / 24) * 1.5;
  const baseline = median(
    points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 1500)) === 0).map(p => p[1])
  );
  const add = (k, f) => {
    if (k >= 0 && k < n) {
      sums[k] += Math.max(-1, Math.min(2, (baseline - f) / scale));
      counts[k]++;
    }
  };
  for (const [t, f] of points) {
    const ph = fold(t, period, epoch),
      cycle = Math.round((t - epoch) / period);
    add(Math.min(global - 1, Math.floor((ph / period + 0.5) * global)), f);
    if (Math.abs(ph) < half) {
      add(global + Math.floor(((ph / half + 1) * local) / 2), f);
      if (!events.has(cycle)) events.set(cycle, []);
      events.get(cycle).push([ph, f]);
    }
  }
  const single = [...events.values()].sort((a, b) => b.length - a.length)[0] || [];
  for (const [ph, f] of single) add(global + local + Math.floor(((ph / half + 1) * local) / 2), f);
  return Array.from(sums, (v, i) => (counts[i] ? v / counts[i] : 0));
}
export function advancedScore(model, points, period, epoch, duration, depth) {
  const x = curveFeatures(points, period, epoch, duration, depth);
  if (!model || !x || x.length !== model.input) return null;
  const hidden = model.w1.map((row, i) => Math.tanh(row.reduce((s, w, j) => s + w * x[j], model.b1[i])));
  const z = model.w2.reduce((s, w, i) => s + w * hidden[i], model.b2);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}
