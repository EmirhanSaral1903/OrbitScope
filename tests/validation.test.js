import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { random, inject, recovery, uncertainty } from '../public/validation.js';
import { curveFeatures, advancedScore } from '../public/advanced.js';
import { fold } from '../public/science.js';
const points = Array.from({ length: 12000 }, (_, i) => [i * 0.01, 1 + Math.sin(i * 1.73) * 0.0001]);
test('injection is deterministic and preserves the original curve', () => {
  assert.equal(random(42)(), random(42)());
  const injected = inject(points, 3, 0.5, 5, 0.01);
  assert.equal(injected.length, points.length);
  assert.ok(injected.some(([t, f], i) => f < points[i][1] - 0.009));
  assert.deepEqual(injected[0], points[0]);
  const truth = { period: 3, epoch: 0.5, duration: 5 };
  assert.equal(recovery({ period: 3, epoch: 0.5 }, truth, 120), 'recovered');
  assert.equal(recovery({ period: 6, epoch: 0.5 }, truth, 120), 'harmonic');
  assert.equal(recovery({ period: 4, epoch: 0.5 }, truth, 120), 'missed');
});
test('event bootstrap reports ordered intervals and handles insufficient data', () => {
  const u = uncertainty(inject(points, 3, 0.5, 5, 0.01), 3, 0.5, 5, 1);
  assert.ok(u.events >= 4);
  for (const key of ['period', 'depth', 'radius']) assert.ok(u[key][0] <= u[key][1]);
  assert.equal(uncertainty(points.slice(0, 10), 3, 0.5, 5).period, null);
});
test('dual-view model accepts real-shaped input and produces bounded scores', async () => {
  const model = JSON.parse(await readFile(new URL('../data/advanced-model.json', import.meta.url), 'utf8'));
  const curve = inject(points, 3, 0.5, 5, 0.01);
  assert.equal(curveFeatures(curve, 3, 0.5, 5, 0.01).length, model.input);
  const score = advancedScore(model, curve, 3, 0.5, 5, 0.01);
  assert.ok(score > 0 && score < 1);
  assert.equal(advancedScore(model, curve, -1, 0.5, 5, 0.01), null);
});
