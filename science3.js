import { createHash } from 'node:crypto';
import { vet } from './public/research.js';
import { fold, median } from './public/science.js';
import { wilson } from './public/discovery-core.js';

export function hostSplit(tic) {
  const n = createHash('sha256').update(String(tic)).digest().readUInt32BE(0);
  return n % 5 === 0 ? 'development' : 'test';
}
const clip = (x, a, b) => Math.max(a, Math.min(b, x));
export function diagnostics(points, f) {
  const v = vet(points, f.period, f.epoch, f.duration);
  const depths = [];
  const base = median(points.map(p => p[1]));
  const groups = new Map();
  for (const [t, y] of points) {
    if (Math.abs(fold(t, f.period, f.epoch)) > f.duration / 48) continue;
    const k = Math.round((t - f.epoch) / f.period);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(y);
  }
  for (const g of groups.values()) if (g.length >= 3) depths.push((base - median(g)) / base);
  const mid = median(depths),
    scatter = depths.length >= 3 ? 1.4826 * median(depths.map(d => Math.abs(d - mid))) : null;
  const ratio = scatter == null ? 1 : scatter / Math.max(f.depth, 1e-6);
  const values = [
    Math.log1p(Math.max(0, f.snr)),
    Math.log1p(v.events),
    clip(v.oddEvenSigma ?? 3, 0, 20),
    clip(v.secondarySigma ?? 3, -5, 20),
    clip(ratio, 0, 5),
    Math.log10(Math.max(0.0001, f.duration / (24 * f.period)))
  ];
  const baseline = f.snr >= 8 && v.events >= 3 && v.flags.length === 0;
  const rules = baseline && ratio < 1.5 && f.duration / (24 * f.period) < 0.2;
  return { vet: v, features: values, baseline, rules, scatterRatio: ratio };
}
// A coarse variability indicator for human review. It is sensitive to cadence,
// gaps and instrumental trends and is not a physical stellar-activity diagnosis.
export function variability(points, f) {
  const bins = new Map(),
    origin = points[0][0],
    width = 0.1;
  for (const [t, y] of points) {
    if (Math.abs(fold(t, f.period, f.epoch)) < (f.duration / 48) * 1.5) continue;
    const k = Math.floor((t - origin) / width);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(y);
  }
  const series = [...bins]
    .filter(([, v]) => v.length >= 3)
    .map(([k, v]) => [k, median(v)])
    .sort((a, b) => a[0] - b[0]);
  if (series.length < 12) return { ratio: null, lag: null, flag: false };
  const center = median(series.map(v => v[1]));
  const amp = 1.4826 * median(series.map(v => Math.abs(v[1] - center)));
  let xy = 0,
    xx = 0,
    yy = 0;
  for (let i = 1; i < series.length; i++) {
    if (series[i][0] !== series[i - 1][0] + 1) continue;
    const a = clip(series[i - 1][1] - center, -5 * amp, 5 * amp),
      b = clip(series[i][1] - center, -5 * amp, 5 * amp);
    xy += a * b;
    xx += a * a;
    yy += b * b;
  }
  const lag = xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null,
    ratio = amp / Math.max(f.depth, 1e-8);
  return { ratio, lag, flag: ratio > 0.5 && lag !== null && lag > 0.6 };
}
const sigmoid = z => 1 / (1 + Math.exp(-clip(z, -30, 30)));
export function predict(model, features) {
  if (!model || !features.every(Number.isFinite)) return null;
  return sigmoid(
    model.weights[0] +
      features.reduce((s, x, i) => s + (model.weights[i + 1] * (x - model.mean[i])) / model.scale[i], 0)
  );
}
export function train(rows) {
  if (rows.length < 8 || new Set(rows.map(r => r.positive)).size < 2) return null;
  const n = rows.length,
    d = rows[0].features.length;
  const mean = Array.from({ length: d }, (_, i) => rows.reduce((s, r) => s + r.features[i], 0) / n);
  const scale = mean.map((m, i) => Math.sqrt(rows.reduce((s, r) => s + (r.features[i] - m) ** 2, 0) / n) || 1);
  const x = rows.map(r => [1, ...r.features.map((v, i) => (v - mean[i]) / scale[i])]);
  const weights = Array(d + 1).fill(0);
  for (let step = 0; step < 600; step++) {
    const grad = Array(d + 1).fill(0);
    for (let j = 0; j < n; j++) {
      const err = sigmoid(x[j].reduce((s, v, i) => s + v * weights[i], 0)) - Number(rows[j].positive);
      x[j].forEach((v, i) => (grad[i] += (err * v) / n));
    }
    weights.forEach((w, i) => (weights[i] -= 0.08 * (grad[i] + (i ? 0.03 * w : 0))));
  }
  return { mean, scale, weights };
}
export function evaluate(rows, key) {
  const c = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const r of rows) c[r[key] ? (r.positive ? 'tp' : 'fp') : r.positive ? 'fn' : 'tn']++;
  const { tp, fp, tn, fn } = c,
    div = (a, b) => (b ? a / b : null);
  return {
    ...c,
    n: rows.length,
    precision: div(tp, tp + fp),
    recall: div(tp, tp + fn),
    falsePositiveRate: div(fp, fp + tn),
    accuracy: div(tp + tn, rows.length),
    recallCI: wilson(tp, tp + fn),
    fprCI: wilson(fp, fp + tn)
  };
}
export function threshold(rows, model) {
  if (!model) return 0.5;
  let best = -Infinity,
    cut = 0.5;
  for (let i = 1; i < 20; i++) {
    const t = i / 20,
      scored = rows.map(r => ({ ...r, decision: predict(model, r.features) >= t }));
    const m = evaluate(scored, 'decision');
    if (m.recall == null || m.falsePositiveRate == null) continue;
    const value = (m.recall + 1 - m.falsePositiveRate) / 2;
    if (value > best) {
      best = value;
      cut = t;
    }
  }
  return cut;
}
