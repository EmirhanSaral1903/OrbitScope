import test from 'node:test';
import assert from 'node:assert/strict';
import { observationWindows, maskKnownPoints, singlePosterior, bestPixelSector, vetSummary } from '../science4.js';
import { validateCampaign4, rankCampaign } from '../campaign4.js';
import { knownEphemerides } from '../discovery-service.js';
import { science4Package } from '../science4-service.js';

test('windows retain sector gaps and known transits are masked', () => {
  const sectors = [
    {
      points: [
        [0, 1],
        [0.1, 1],
        [0.2, 1]
      ]
    },
    {
      points: [
        [5, 1],
        [5.1, 1]
      ]
    }
  ];
  assert.deepEqual(observationWindows(sectors), [
    [0, 0.2],
    [5, 5.1]
  ]);
  assert.deepEqual(
    maskKnownPoints(
      [
        [0, 1],
        [0.5, 1],
        [1, 1]
      ],
      [{ period: 1, epoch: 0, duration: 2 }]
    ),
    [[0.5, 1]]
  );
});
test('single transit posterior is reproducible and normalized', () => {
  const input = { duration: 4, depth: 0.001, epoch: 100, maxPeriod: 300, density: 1.408 };
  const a = singlePosterior(input),
    b = singlePosterior(input);
  assert.deepEqual(a, b);
  assert.ok(a.interval[0] <= a.interval[1] && a.interval[1] <= a.interval[2]);
  assert.ok(Math.abs(a.grid.reduce((s, r) => s + r.weight, 0) - 1) < 1e-9);
  assert.throws(() => singlePosterior({ ...input, depth: -1 }));
  assert.throws(() => singlePosterior({ ...input, windows: [[2, 1]] }));
});
test('campaign validation and evidence checks exclude known or incomplete hosts', () => {
  const cfg = validateCampaign4({ targets: [{ tic: '123', sectors: [2, 1, 2] }], maxPeriod: 300 });
  assert.deepEqual(cfg.targets[0].sectors, [1, 2]);
  assert.throws(() => validateCampaign4({ targets: [{ tic: '123' }, { tic: '123' }] }));
  assert.throws(() => validateCampaign4({ targets: [{ tic: '123' }], maxPeriod: 301 }));
  const found = { period: 100, epoch: 5, duration: 4, snr: 10, events: 2 };
  const checks = { catalog: { complete: true, matches: [] }, summary: { flags: ['İncelenmeli'] } };
  assert.equal(rankCampaign([{ tic: '1', search: { found }, checks }]).length, 1);
  assert.equal(rankCampaign([{ tic: '1', search: { found }, checks, maskWarning: 'failed' }]).length, 0);
  assert.equal(
    rankCampaign([{ tic: '1', search: { found }, checks: { catalog: { complete: true, matches: [{}] } } }]).length,
    0
  );
  assert.equal(
    vetSummary({ pixels: { offsetPixels: 2 }, gaia: { blend: 0.2 }, catalog: { complete: false } }).flags.length,
    3
  );
  assert.equal(bestPixelSector([{ sector: 2, points: [[5, 1]] }], found).sector, 2);
});
test('NASA ephemerides convert BJD to BTJD', async () => {
  const rows = await knownEphemerides('123', async () => [
    { toi: '1.01', pl_orbper: '20', pl_tranmid: '2457010', pl_trandurh: '4' }
  ]);
  assert.deepEqual(rows, [{ toi: '1.01', period: 20, epoch: 10, duration: 4 }]);
});
test('research archive includes the recovery plot and checksums', async () => {
  const zip = await science4Package();
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.includes(Buffer.from('recovery.svg')) && zip.includes(Buffer.from('SHA256SUMS')));
});
