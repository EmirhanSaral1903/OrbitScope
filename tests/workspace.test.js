import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('workspace persists candidates and automation scans a target', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'orbitscope-test-'));
  process.env.ORBITSCOPE_STATE_PATH = path.join(dir, 'workspace.json');
  const store = await import('../research-store.js');
  const { server } = await import('../server.js');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = async (url, body) => {
    const res = await fetch(base + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status, 200, JSON.stringify(data));
    return data;
  };
  try {
    const c = {
      label: 'Test',
      mission: 'TESS',
      tic: '123',
      sector: 1,
      period: 3,
      epoch: 0.5,
      duration: 3,
      depth: 0.01,
      score: 0.8
    };
    const { id } = await post('/api/workspace', { action: 'save', candidate: c });
    await post('/api/workspace', {
      action: 'assessment',
      candidate: c,
      assessment: { fit: { deltaBic: 12, binaryMinusPlanet: 7 }, vet: { events: 4 } }
    });
    await post('/api/workspace', { action: 'update', id, status: 'Takip', notes: 'Kontrol' });
    await post('/api/automation', {
      action: 'configure',
      config: { targets: ['123:1'], hour: 2, minScore: 10000, enabled: false }
    });
    await store.startScheduler({
      tessSearch: async () => ({ sectors: [1] }),
      loadTess: async () => ({ points: Array.from({ length: 1200 }, (_, i) => [i * 0.05, 1 + Math.sin(i) * 0.0001]) }),
      model: null
    });
    await post('/api/automation', { action: 'start' });
    let state;
    for (let i = 0; i < 200; i++) {
      state = await (await fetch(base + '/api/workspace')).json();
      if (state.automation.job.status !== 'running') break;
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(state.automation.job.status, 'complete');
    assert.equal(state.automation.job.done, 1);
    assert.equal(state.candidates[0].status, 'Takip');
    assert.equal(state.candidates[0].assessment.fit.binaryMinusPlanet, 7);
    assert.equal(JSON.parse(await readFile(process.env.ORBITSCOPE_STATE_PATH, 'utf8')).candidates[0].notes, 'Kontrol');
  } finally {
    store.stopScheduler();
    await new Promise(r => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
