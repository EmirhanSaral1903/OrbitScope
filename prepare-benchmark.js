// Run explicitly to refresh the small, held-out NASA/MAST benchmark.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { download } from './tess.js';
import { parseCSV } from './discovery-service.js';
import { curve } from './server.js';
const training = new Set(
  (await readFile('data/training-koi.csv', 'utf8'))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map(l => l.split(',')[0].replace(/"/g, ''))
);
const manifest = [],
  used = new Set(
    (await readFile('data/koi.csv', 'utf8'))
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map(l => String(+l.split(',')[1]))
  );
await mkdir('data/benchmark', { recursive: true });
if (process.argv.includes('--next')) {
  const prior = JSON.parse(await readFile('data/benchmark/manifest.json', 'utf8'));
  await writeFile('data/benchmark/development.json', JSON.stringify(prior, null, 2));
  for (const r of prior.records) used.add(r.kepid);
}
for (const label of ['CONFIRMED', 'FALSE POSITIVE']) {
  const query =
    "select top 1000 kepoi_name,kepid,koi_disposition,koi_period,koi_duration,koi_depth,koi_time0bk from cumulative where koi_disposition='" +
    label +
    "' and koi_period between 1 and 6 and koi_duration between 1 and 6 and koi_depth between 500 and 30000 and koi_model_snr>20 order by koi_model_snr desc";
  const url = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'csv' });
  const rows = parseCSV((await download(url)).toString('utf8'));
  let count = 0;
  for (const row of rows) {
    if (count >= 6) break;
    if (used.has(row.kepid) || (training.has(row.kepid) && (Math.imul(+row.kepid, 2654435761) >>> 0) % 5 !== 0))
      continue;
    used.add(row.kepid);
    try {
      const data = await curve(row.kepid);
      if (data.points.length < 100) throw Error('Yetersiz ölçüm');
      manifest.push({
        ...row,
        curve: 'data/curves/' + String(row.kepid).padStart(9, '0') + '.json',
        source: data.source
      });
      count++;
      console.log(label, row.kepoi_name, row.kepid, count);
      await writeFile(
        'data/benchmark/manifest.json',
        JSON.stringify(
          {
            created: new Date().toISOString(),
            selection: 'Training KIC values excluded; high-SNR short-period sample',
            records: manifest
          },
          null,
          2
        )
      );
    } catch (e) {
      console.error(row.kepid, e.message.slice(0, 100));
    }
  }
}
if (manifest.length < 8) throw Error('Yeterli bağımsız eğri indirilemedi.');
