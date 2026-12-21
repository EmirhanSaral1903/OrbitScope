import { readFile, writeFile } from 'node:fs/promises';
import { prepare, fold } from './public/science.js';
import { maskTransit } from './public/research.js';
import { random } from './public/validation.js';
import { curveFeatures } from './public/advanced.js';
const rng = random(20261220),
  csv = (await readFile('data/koi.csv', 'utf8')).trim().split(/\r?\n/).slice(1);
const groups = [];
for (const line of csv) {
  const v = line.split(',').map(s => s.replace(/^"|"$/g, ''));
  const raw = JSON.parse(await readFile('data/curves/' + v[1].padStart(9, '0') + '.json', 'utf8')).points;
  let base = prepare(raw);
  base = maskTransit(base, +v[3], +v[8], +v[4]);
  base = base.filter((_, i) => i % Math.max(1, Math.ceil(base.length / 2400)) === 0);
  groups.push(base);
}
const samples = groups.map(base =>
  Array.from({ length: 100 }, (_, i) => {
    const period = 1.5 + rng() * 13,
      epoch = base[0][0] + rng() * period,
      depth = 0.0006 + rng() * 0.014;
    const duration = Math.min(period * 24 * 0.09, 1.3 + rng() * 3.5),
      half = duration / 48;
    const label = i % 2,
      kind = Math.floor(rng() * 4),
      edge = 0.1 + rng() * 0.65;
    const points = base.map(([t, f]) => {
      const phase = fold(t, period, epoch),
        x = Math.abs(phase) / half;
      const shape = x >= 1 ? 0 : x < 1 - edge ? 1 : (1 - x) / edge;
      let signal = 0;
      if (label) signal = shape;
      else if (kind === 0) signal = Math.max(0, 1 - x) * (0.7 + rng() * 0.1);
      else if (kind === 1) signal = shape + 0.65 * Math.max(0, 1 - Math.abs(Math.abs(phase) - period / 2) / half);
      else if (kind === 2) signal = 0.35 * (1 + Math.cos((2 * Math.PI * (t - epoch)) / period));
      else signal = Math.abs(t - epoch) < half ? 1 : 0;
      return [t, f * (1 - depth * signal)];
    });
    return { x: curveFeatures(points, period, epoch, duration, depth), y: label };
  })
);
// Host-star split. The final two stars are held out from training and validation.
const train = samples.slice(0, 8).flat(),
  val = samples.slice(8, 10).flat(),
  test = samples.slice(10).flat();
const D = train[0].x.length,
  H = 24,
  scale = Math.sqrt(2 / (D + H));
const w1 = Array.from({ length: H }, () => Array.from({ length: D }, () => (rng() * 2 - 1) * scale));
const b1 = Array(H).fill(0),
  w2 = Array.from({ length: H }, () => (rng() * 2 - 1) * 0.2),
  bias = [0];
const params = [...w1.flat(), ...b1, ...w2, ...bias];
const m = new Float64Array(params.length),
  v = new Float64Array(params.length);
function forward(x) {
  const h = w1.map((row, i) => Math.tanh(row.reduce((s, w, j) => s + w * x[j], b1[i])));
  const z = w2.reduce((s, w, i) => s + w * h[i], bias[0]);
  return [h, 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))))];
}
function metrics(set) {
  const pred = set.map(o => [o.y, forward(o.x)[1]]),
    pos = pred.filter(o => o[0]),
    neg = pred.filter(o => !o[0]);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a[1] > b[1] ? 1 : a[1] === b[1] ? 0.5 : 0;
  return {
    auc: wins / (pos.length * neg.length),
    accuracy: pred.filter(([y, p]) => (p >= 0.5 ? 1 : 0) === y).length / pred.length,
    loss:
      -pred.reduce((s, [y, p]) => s + y * Math.log(Math.max(p, 1e-9)) + (1 - y) * Math.log(Math.max(1 - p, 1e-9)), 0) /
      pred.length
  };
}
let step = 0,
  best = null,
  bestLoss = Infinity,
  stale = 0;
for (let epoch = 0; epoch < 100; epoch++) {
  for (let i = train.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [train[i], train[j]] = [train[j], train[i]];
  }
  for (let start = 0; start < train.length; start += 32) {
    const batch = train.slice(start, start + 32),
      g = new Float64Array(params.length);
    for (const { x, y } of batch) {
      const [h, p] = forward(x),
        err = p - y,
        bo = H * D,
        wo = bo + H,
        oo = wo + H;
      g[oo] += err;
      for (let i = 0; i < H; i++) {
        g[wo + i] += err * h[i];
        const d = err * w2[i] * (1 - h[i] * h[i]);
        g[bo + i] += d;
        for (let j = 0; j < D; j++) g[i * D + j] += d * x[j];
      }
    }
    step++;
    for (let j = 0; j < params.length; j++) {
      const grad = g[j] / batch.length + 1e-4 * params[j];
      m[j] = 0.9 * m[j] + 0.1 * grad;
      v[j] = 0.999 * v[j] + 0.001 * grad * grad;
      params[j] -= (0.003 * (m[j] / (1 - 0.9 ** step))) / (Math.sqrt(v[j] / (1 - 0.999 ** step)) + 1e-8);
    }
    let k = 0;
    for (let i = 0; i < H; i++) for (let j = 0; j < D; j++) w1[i][j] = params[k++];
    for (let i = 0; i < H; i++) b1[i] = params[k++];
    for (let i = 0; i < H; i++) w2[i] = params[k++];
    bias[0] = params[k];
  }
  const loss = metrics(val).loss;
  if (loss < bestLoss - 1e-5) {
    bestLoss = loss;
    best = { w1: w1.map(r => [...r]), b1: [...b1], w2: [...w2], b2: bias[0] };
    stale = 0;
  } else if (++stale >= 12) break;
}
const model = {
  type: 'two-view MLP',
  input: D,
  ...best,
  validation: null,
  description:
    'Folded global/local and single-event views; injected transits vs synthetic artifacts on real Kepler backgrounds.',
  train: train.length,
  test: test.length
};
// Restore the best validation checkpoint before measuring the held-out stars.
for (let i = 0; i < H; i++) {
  w1[i] = [...best.w1[i]];
  b1[i] = best.b1[i];
  w2[i] = best.w2[i];
}
bias[0] = best.b2;
model.validation = metrics(val);
model.heldOut = metrics(test);
await writeFile('data/advanced-model.json', JSON.stringify(model));
console.log(model.heldOut);
