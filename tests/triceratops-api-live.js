import assert from 'node:assert/strict';
const base = process.env.ORBITSCOPE_URL || 'http://127.0.0.1:3000';
const r = await fetch(base + '/api/autonomy/triceratops', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    tic: '88863718',
    sectors: [34],
    period: 1.9316462,
    epoch: 2230.747478,
    duration: 3.166,
    samples: 10000
  })
});
if (!r.ok) throw Error(await r.text());
for (let i = 0; i < 250; i++) {
  const state = await (await fetch(base + '/api/autonomy')).json(),
    job = state.triceratops;
  if (job?.status === 'complete') {
    assert.ok(job.result.fpp >= 0 && job.result.fpp <= 1 && job.result.scenarios.length);
    console.log(JSON.stringify({ status: job.status, fpp: job.result.fpp, nfpp: job.result.nfpp }));
    process.exit(0);
  }
  if (job?.status === 'error' || job?.status === 'interrupted') throw Error(job.error || job.status);
  await new Promise(r => setTimeout(r, 5000));
}
throw Error('Doğrulama zaman aşımı.');
