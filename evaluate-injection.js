import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { prepare, searchTransits } from './public/science.js';
import { inject, random, recovery } from './public/validation.js';
import { maskTransit } from './public/research.js';
import { wilson } from './public/discovery-core.js';
const manifest = JSON.parse(await readFile('data/tess-benchmark/manifest.json', 'utf8'));
const hosts = manifest.records
  .filter(r => r.split === 'test')
  .sort((a, b) => a.tid.localeCompare(b.tid))
  .slice(0, 6);
if (!hosts.length) throw Error('Önce TESS doğrulama verisini hazırlayın.');
const periods = [1.3, 3.7, 8.1, 14.2],
  depths = [0.0001, 0.0003, 0.001, 0.003],
  rng = random(7321);
const results = [];
for (const host of hosts) {
  if (!/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(host.cache)) throw Error('Geçersiz eğri yolu.');
  let points = prepare(JSON.parse(await readFile(host.cache, 'utf8')).points);
  const stride = Math.max(1, Math.ceil(points.length / 5000));
  points = points.filter((_, i) => i % stride === 0);
  const file = '.cache/tess-benchmark/' + host.tid + '-s' + host.sector + '-detection-v1.json';
  let found;
  try {
    found = JSON.parse(await readFile(file, 'utf8')).found;
  } catch {
    found = searchTransits(points, { minPeriod: 0.5, maxPeriod: 20 });
  }
  const clean = maskTransit(points, found.period, found.epoch, found.duration);
  for (const period of periods)
    for (const depth of depths) {
      const duration = 2.5 * Math.cbrt(period / 3),
        epoch = clean[0][0] + rng() * period;
      const injected = inject(clean, period, epoch, duration, depth);
      let match = 'missed',
        signal = null;
      try {
        signal = searchTransits(injected, { minPeriod: 0.5, maxPeriod: 20 });
        match = recovery(signal, { period, epoch, duration }, clean.at(-1)[0] - clean[0][0]);
      } catch {}
      results.push({ tid: host.tid, period, depth, duration, epoch, match, snr: signal?.snr ?? null });
    }
  console.log('Injection host', host.tid);
}
const grid = periods.flatMap(period =>
  depths.map(depth => {
    const rows = results.filter(r => r.period === period && r.depth === depth),
      n = rows.length,
      k = rows.filter(r => r.match === 'recovered').length;
    return { period, depth, n, recovered: k, rate: k / n, interval: wilson(k, n) };
  })
);
await mkdir('data/tess-benchmark', { recursive: true });
await writeFile(
  'data/tess-benchmark/injection.json',
  JSON.stringify(
    {
      created: new Date().toISOString(),
      method:
        'Deterministic injections into six held-out TESS host curves after masking the strongest blind signal. One phase per host and grid cell; not a population completeness estimate.',
      hosts: hosts.map(r => r.tid),
      grid,
      results
    },
    null,
    2
  )
);
console.log(JSON.stringify(grid));
