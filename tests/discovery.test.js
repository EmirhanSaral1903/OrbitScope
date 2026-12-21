import test from 'node:test';
import assert from 'node:assert/strict';
import { separation, contamination, comparePeriod, wilson, priority } from '../public/discovery-core.js';
import { parseCSV, catalogCheck, gaiaCheck } from '../discovery-service.js';
test('spherical separation, blending and period harmonics', () => {
  assert.ok(Math.abs(separation(359.999, 0, 0.001, 0) - 7.2) < 1e-6);
  const c = contamination(
    [
      { source_id: '1', ra: 10, dec: 0, phot_g_mean_mag: 10 },
      { source_id: '2', ra: 10.001, dec: 0, phot_g_mean_mag: 12 }
    ],
    10,
    0,
    21
  );
  assert.equal(c.target.source_id, '1');
  assert.ok(c.blend > 0 && c.blend < 0.2);
  assert.equal(contamination([], 10, 0).blend, null);
  assert.equal(comparePeriod(6, 3).kind, 'harmonic');
  assert.equal(comparePeriod(3, 3).kind, 'period');
  assert.equal(comparePeriod(3, 5), null);
  assert.ok(wilson(0, 3)[1] > 0 && wilson(3, 3)[0] < 1);
});
test('catalog and Gaia responses preserve IDs and distinguish incomplete checks', async () => {
  assert.deepEqual(parseCSV('source_id,name\n123,"a,b"'), [{ source_id: '123', name: 'a,b' }]);
  const c = await catalogCheck({ ra: 10, dec: 0, tic: '123', period: 3 }, async url => {
    if (decodeURIComponent(url).includes('pscomppars')) throw Error('offline');
    return [{ toi: '1.01', tid: '123', ra: '10', dec: '0', pl_orbper: '6', tfopwg_disp: 'PC' }];
  });
  assert.equal(c.complete, false);
  assert.equal(c.matches[0].periodMatch.kind, 'harmonic');
  const g = await gaiaCheck({ ra: 10, dec: 0, aperture: 21 }, async () => [
    { source_id: '3067555424799970560', ra: 10, dec: 0, phot_g_mean_mag: 10 }
  ]);
  assert.equal(g.target.source_id, '3067555424799970560');
  assert.equal(g.blend, 0);
  await assert.rejects(() => gaiaCheck({ ra: 10, dec: 0, aperture: 999 }, async () => []));
});
test('priority explains penalties and never claims probability', () => {
  const p = priority({
    catalog: { matches: [{ periodMatch: { kind: 'period' } }] },
    gaia: { blend: 0.4 },
    fit: { binaryMinusPlanet: -10 }
  });
  assert.equal(p.score, 0);
  assert.equal(p.reasons.length, 3);
});
test('grid worker produces recovery cells and progress', async () => {
  const messages = [];
  globalThis.self = { postMessage: m => messages.push(m) };
  try {
    await import('../public/worker.js');
    const points = Array.from({ length: 3000 }, (_, i) => [i * 0.02, 1 + Math.sin(i * 1.2) * 0.0001]);
    self.onmessage({
      data: {
        type: 'grid',
        points,
        periods: [3],
        depths: [0.01],
        repeats: 1,
        options: { minPeriod: 0.5, maxPeriod: 20 }
      }
    });
    assert.equal(messages[0].progress, 1);
    assert.equal(messages.at(-1).result.length, 1);
    assert.equal(messages.at(-1).result[0].total, 1);
  } finally {
    delete globalThis.self;
  }
});
