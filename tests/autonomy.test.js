import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { singleTransits, combineSectors, metrics } from '../autonomy-science.js';
import { validateTess } from '../triceratops-service.js';
import { publication } from '../publication.js';
import { fieldGrid } from '../public/autonomy-core.js';
const dir = await mkdtemp(path.join(os.tmpdir(), 'orbitscope-auto-'));
process.env.ORBITSCOPE_AUTONOMY_PATH = path.join(dir, 'auto.json');
process.env.ORBITSCOPE_STATE_PATH = path.join(dir, 'workspace.json');
const { parseTargets, startAutonomyScheduler, stopAutonomyScheduler, configureAutonomy, startAutonomy, autonomyState } =
  await import('../autonomy-store.js');
test('isolated events, sector normalization and metrics', () => {
  const p = Array.from({ length: 2000 }, (_, i) => [
    i * 0.01,
    1 + Math.sin(i * 1.7) * 0.0001 - (Math.abs(i * 0.01 - 5) < 0.1 ? 0.02 : 0)
  ]);
  assert.equal(singleTransits(p).length, 1);
  const combined = combineSectors([{ points: p }, { points: p }]);
  assert.equal(combined.length, p.length);
  const m = metrics([
    { label: 'CONFIRMED', predicted: true, match: 'recovered' },
    { label: 'FALSE POSITIVE', predicted: true, match: 'missed' }
  ]);
  assert.equal(m.tp, 1);
  assert.equal(m.fp, 1);
  assert.equal(m.precision, 0.5);
});
test('target and TRICERATOPS input validation', () => {
  assert.equal(parseTargets(['88863718:34,7', 'FFI:122,-5,34', 'FIELD:122,-5,34'])[2].mode, 'field');
  assert.throws(() => parseTargets(['FIELD:400,0,1']));
  assert.throws(() => validateTess({ tic: '123', sectors: [1], period: 2, epoch: 0, duration: 3, samples: 1 }));
  assert.ok(fieldGrid(359.99, 10, 34, 0.07).every(s => s.startsWith('FIELD:')));
  assert.throws(() => fieldGrid(10, 0, 34, 2));
});
test('publication is a ZIP with reproducible data and escaped HTML', () => {
  const z = publication({
    label: '<script>x</script>',
    points: [
      [1, 1],
      [2, 0.99]
    ]
  });
  let pos = 0;
  const names = [];
  let html = '';
  while (z.readUInt32LE(pos) === 0x04034b50) {
    const len = z.readUInt32LE(pos + 18),
      n = z.readUInt16LE(pos + 26),
      name = z.subarray(pos + 30, pos + 30 + n).toString();
    names.push(name);
    if (name === 'report.html') html = z.subarray(pos + 30 + n, pos + 30 + n + len).toString();
    pos += 30 + n + len;
  }
  assert.ok(names.includes('measurements.csv') && names.includes('analysis.json'));
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'));
});
test('autonomous pipeline saves candidates and persists progress', async () => {
  const store = await import('../research-store.js');
  try {
    await startAutonomyScheduler({
      analyzeTarget: async () => ({
        found: { period: 3, epoch: 1, duration: 3, depth: 0.01 },
        assessment: { candidate: true, score: 0.7, vet: { events: 4 } },
        sectors: [{ sector: 34 }],
        singles: []
      })
    });
    await configureAutonomy({ targets: ['123:34'], hour: 2, enabled: false });
    await startAutonomy();
    let state;
    for (let i = 0; i < 100; i++) {
      state = await autonomyState();
      if (state.job.status !== 'running') break;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(state.job.status, 'complete');
    assert.equal(state.job.results.length, 1);
    assert.equal((await store.workspace()).candidates.length, 1);
  } finally {
    stopAutonomyScheduler();
    await rm(dir, { recursive: true, force: true });
  }
});
