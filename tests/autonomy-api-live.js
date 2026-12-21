import assert from 'node:assert/strict';
const base = process.env.ORBITSCOPE_URL || 'http://127.0.0.1:3000';
const post = async (action, body) => {
  const r = await fetch(base + '/api/autonomy/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw Error(await r.text());
  return r;
};
const state = await (await fetch(base + '/api/autonomy')).json();
assert.ok(state.state && state.benchmark?.metrics);
for (const file of ['autonomy-ui.js', 'autonomy-core.js']) assert.equal((await fetch(base + '/' + file)).status, 200);
const field = await (await post('field', { ra: 122.580465, dec: -5.513852, sector: 34, limit: 2 })).json();
assert.ok(field.stars.length && field.stars.some(s => s.found));
const zip = Buffer.from(await (await post('report', { snapshot: { label: 'TESSCut test' } })).arrayBuffer());
assert.equal(zip.readUInt32LE(0), 0x04034b50);
console.log(
  JSON.stringify({ benchmark: state.benchmark.metrics.total, fieldStars: field.stars.length, zipBytes: zip.length })
);
