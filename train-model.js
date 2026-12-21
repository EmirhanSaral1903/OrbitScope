import { readFile, writeFile } from 'node:fs/promises';
import { features } from './public/research.js';
const text = await readFile('data/training-koi.csv', 'utf8');
const records = text
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map(l => {
    const [id, label, p, d, h] = l.split(',').map(v => v.replace(/^"|"$/g, ''));
    return { id: Number(id), y: label === 'CONFIRMED' ? 1 : 0, f: features(+p, +d / 1e6, +h) };
  })
  .filter(v => v.f && v.f.every(Number.isFinite));
// Split by host star, so multiple KOIs from one star never cross the split.
const test = v => (Math.imul(v.id, 2654435761) >>> 0) % 5 === 0;
const train = records.filter(v => !test(v)),
  hold = records.filter(test);
const mean = [0, 1, 2].map(i => train.reduce((s, v) => s + v.f[i], 0) / train.length);
const scale = mean.map((m, i) => Math.sqrt(train.reduce((s, v) => s + (v.f[i] - m) ** 2, 0) / train.length) || 1);
const X = v => [1, ...v.f.map((x, i) => (x - mean[i]) / scale[i])];
const weights = [0, 0, 0, 0];
for (let step = 0; step < 700; step++) {
  const grad = [0, 0, 0, 0];
  for (const v of train) {
    const x = X(v),
      z = x.reduce((s, q, i) => s + q * weights[i], 0),
      p = 1 / (1 + Math.exp(-z));
    for (let i = 0; i < 4; i++) grad[i] += (p - v.y) * x[i];
  }
  for (let i = 0; i < 4; i++) weights[i] -= 0.15 * (grad[i] / train.length + (i ? 0.002 * weights[i] : 0));
}
const scores = hold.map(v => ({ y: v.y, p: 1 / (1 + Math.exp(-X(v).reduce((s, q, i) => s + q * weights[i], 0))) }));
const pos = scores.filter(v => v.y === 1),
  neg = scores.filter(v => v.y === 0);
let wins = 0;
for (const a of pos) for (const b of neg) wins += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0;
const model = {
  type: 'logistic-regression',
  features: ['log10(period_days)', 'log10(depth_fraction)', 'log10(duration_hours/(24*period_days))'],
  weights,
  mean,
  scale,
  train: train.length,
  test: hold.length,
  auc: wins / (pos.length * neg.length),
  accuracy: scores.filter(v => (v.p >= 0.5 ? 1 : 0) === v.y).length / scores.length,
  label: 'NASA KOI CONFIRMED vs FALSE POSITIVE',
  source: 'NASA Exoplanet Archive cumulative, first 3000 by kepid; host-star split'
};
await writeFile('data/model.json', JSON.stringify(model, null, 2));
console.log(model);
