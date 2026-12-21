import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { prepare, fold } from '../public/science.js';
import {
  features,
  classify,
  vet,
  periodogram,
  maskTransit,
  radiusEarth,
  nextTransits,
  toJulian
} from '../public/research.js';
import { tessFiles } from '../tess.js';
const json = async p => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
test('trained model has finite held-out metrics and scores', async () => {
  const model = await json('../data/model.json');
  assert.ok(model.train > 1000 && model.test > 100);
  assert.ok(model.auc > 0.5 && model.auc <= 1);
  assert.ok(classify(model, 5, 0.001, 3) > 0 && classify(model, 5, 0.001, 3) < 1);
  assert.equal(features(-1, 0.001, 3), null);
});
test('vetting identifies alternating eclipses and masks transits', () => {
  const p = Array.from({ length: 3000 }, (_, i) => {
    const t = i * 0.02,
      phase = fold(t, 3, 0.5),
      cycle = Math.round((t - 0.5) / 3);
    return [t, 1 + Math.sin(i * 2.1) * 0.0001 - (Math.abs(phase) < 0.12 ? (cycle % 2 === 0 ? 0.02 : 0.005) : 0)];
  });
  const v = vet(p, 3, 0.5, 5.76);
  assert.ok(v.oddEvenSigma > 3);
  assert.ok(v.events >= 3);
  assert.ok(maskTransit(p, 3, 0.5, 5.76).length < p.length);
  assert.ok(periodogram(p, 2, 4, 100).length === 100);
});
test('physical estimates and time conversion', () => {
  assert.ok(Math.abs(radiusEarth(0.01, 1) - 10.9076) < 0.001);
  assert.equal(radiusEarth(0.01, 0), null);
  assert.deepEqual(nextTransits(3, 1, 5, 3), [7, 10, 13]);
  assert.equal(toJulian(10, 'TESS'), 2457010);
});
test('bundled TESS observations contain usable measured flux and source URLs', async () => {
  const dir = new URL('../data/tess/', import.meta.url),
    files = await readdir(dir);
  assert.ok(files.length >= 3);
  for (const file of files) {
    const curve = await json('../data/tess/' + file);
    assert.match(curve.source, /^https:\/\/stpubdata\.s3\.amazonaws\.com\/tess\/public\/tid\//);
    assert.ok(prepare(curve.points).length > 1000);
  }
  await assert.rejects(tessFiles('bad', 1));
});
