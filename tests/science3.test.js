import test from 'node:test';
import assert from 'node:assert/strict';
import { hostSplit, train, predict, threshold, evaluate, diagnostics } from '../science3.js';
import { triage, validateFields } from '../discovery3.js';
import { science3Package } from '../science3-service.js';

test('host split is stable and independent of signal labels', () => {
  assert.equal(hostSplit('123'), hostSplit(123));
  const splits = new Set(Array.from({ length: 100 }, (_, i) => hostSplit(i)));
  assert.equal(splits.size, 2);
});
test('regularized model and threshold use development rows', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ features: [i / 10, 1], positive: i >= 15 }));
  const model = train(rows),
    cut = threshold(rows, model);
  assert.ok(predict(model, [2, 1]) > predict(model, [0, 1]));
  const evaluated = rows.map(r => ({ ...r, decision: predict(model, r.features) >= cut }));
  assert.equal(evaluate(evaluated, 'decision').n, 30);
  assert.ok(evaluate(evaluated, 'decision').recall > 0.8);
  assert.equal(train(rows.slice(0, 3)), null);
});
test('diagnostics expose finite features and pilot handles incomplete catalogs', () => {
  const points = Array.from({ length: 4000 }, (_, i) => [
    i * 0.01,
    1 + 0.0001 * Math.sin(i) - (Math.abs(((i * 0.01 + 1) % 2) - 1) < 0.04 ? 0.01 : 0)
  ]);
  const found = { period: 2, epoch: 0, duration: 1.92, depth: 0.01, snr: 30 };
  const d = diagnostics(points, found);
  assert.ok(d.features.every(Number.isFinite));
  const star = { found, diagnostics: { ...d, rules: true } };
  assert.equal(triage(star, { complete: false, matches: [] }).status, 'catalog-incomplete');
  assert.equal(triage(star, { complete: true, matches: [{}] }).status, 'known-host');
  assert.equal(triage(star, { complete: true, matches: [] }).status, 'review');
  assert.throws(() => validateFields([{ ra: 360, dec: 0, sector: 1 }]));
  assert.deepEqual(validateFields([{ ra: 10, dec: 0, sector: 1 }])[0], { ra: 10, dec: 0, sector: 1, limit: 12 });
});
test('research package contains reproducibility artifacts', async () => {
  const bytes = await science3Package();
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.ok(bytes.includes(Buffer.from('SHA256SUMS')));
  assert.ok(bytes.includes(Buffer.from('metrics.svg')));
});
