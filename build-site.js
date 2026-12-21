import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
const read = async p => JSON.parse(await readFile(p, 'utf8'));
const [validation, long] = await Promise.all([
  read('data/tess-benchmark/results.json'),
  read('data/long-benchmark/injections.json')
]);
let independent = null;
try {
  const v = await read('data/validation5/results.json');
  independent = { trials: v.trials, hosts: v.hosts, summary: v.summary };
} catch {}
let liveUrl = null;
if (process.env.ORBITSCOPE_LIVE_URL) {
  const u = new URL(process.env.ORBITSCOPE_LIVE_URL);
  if (u.protocol !== 'https:' || u.username || u.password) throw Error('HTTPS adresi gerekli.');
  liveUrl = u.href;
}
await mkdir('_site', { recursive: true });
for (const f of ['index.html', 'style.css', 'app.js', 'curve.js']) await copyFile('site/' + f, '_site/' + f);
await copyFile('public/science.js', '_site/science.js');
const sample = await read('data/tess/88863718-s34.json');
// Preserve the minimum and maximum flux within each time bucket for display.
const buckets = new Map(),
  step = (sample.points.at(-1)[0] - sample.points[0][0]) / 800;
for (const p of sample.points) {
  const k = Math.floor((p[0] - sample.points[0][0]) / step),
    b = buckets.get(k) || [p, p];
  if (p[1] < b[0][1]) b[0] = p;
  if (p[1] > b[1][1]) b[1] = p;
  buckets.set(k, b);
}
const points = [...buckets.values()].flatMap(([a, b]) => (a === b ? [a] : [a, b].sort((x, y) => x[0] - y[0])));
await writeFile('_site/curve-sample.json', JSON.stringify({ points, epoch: 2987.948873, source: sample.source }));
await writeFile(
  '_site/data.json',
  JSON.stringify({
    validation: { total: validation.counts.total },
    long: { trials: long.trials, hosts: long.hosts, grid: long.grid },
    independent,
    liveUrl
  })
);
