// Explicit, resumable network acquisition. Raw light curves remain in .cache.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { download, mast, tessFiles } from './tess.js';
import { parseCSV } from './discovery-service.js';
import { readFits } from './server.js';
import { hostSplit } from './science3.js';
const cache = '.cache/tess-benchmark',
  out = 'data/tess-benchmark/manifest.json';
const quota = Math.max(5, Math.min(250, Number(process.env.TESS_BENCH_PER_CLASS) || 125));
await mkdir(cache, { recursive: true });
await mkdir(path.dirname(out), { recursive: true });
let saved = { records: [], errors: [] };
try {
  saved = JSON.parse(await readFile(out, 'utf8'));
} catch {}
const used = new Set(saved.records.map(r => r.tid));
// Restore the untracked cache from the pinned source URLs after a fresh clone.
for (const row of saved.records) {
  if (
    !/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(row.cache) ||
    !/^https:\/\/stpubdata\.s3\.amazonaws\.com\/tess\/public\//.test(row.source)
  )
    throw Error('Geçersiz manifest kaynağı.');
  try {
    await readFile(row.cache);
  } catch {
    const raw = await download(row.source);
    const points = readFits(row.source.endsWith('.gz') ? gunzipSync(raw) : raw);
    await writeFile(row.cache, JSON.stringify({ source: row.source, points }));
  }
}
let writes = Promise.resolve();
function checkpoint() {
  const snapshot = JSON.stringify(
    {
      ...saved,
      created: new Date().toISOString(),
      selection: 'NASA TOI CP/FP; deterministic TOI hash ordering, one SPOC sector per TIC; TIC-hash split'
    },
    null,
    2
  );
  writes = writes.then(async () => {
    await writeFile(out + '.tmp', snapshot);
    await rename(out + '.tmp', out);
  });
  return writes;
}
const hash = s => createHash('sha256').update(String(s)).digest('hex');
for (const label of ['CP', 'FP']) {
  const query =
    "select top 1500 toi,tid,tfopwg_disp,pl_orbper,pl_tranmid,pl_trandurh,pl_trandep,ra,dec from toi where tfopwg_disp='" +
    label +
    "' and pl_orbper between 0.7 and 20 and pl_trandurh between 1 and 12 and pl_trandep between 200 and 100000 order by toi";
  const url = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'csv' });
  const rows = parseCSV((await download(url)).toString()).filter(
    r => /^\d+$/.test(r.tid) && +r.pl_orbper > 0 && Number.isFinite(+r.pl_tranmid)
  );
  rows.sort((a, b) => hash(a.toi).localeCompare(hash(b.toi)));
  const count = split => saved.records.filter(r => r.tfopwg_disp === label && r.split === split).length;
  const targetDev = Math.max(2, Math.floor(quota / 5)),
    targetTest = quota - targetDev;
  for (let i = 0; i < rows.length && (count('development') < targetDev || count('test') < targetTest); i += 40) {
    const batch = rows.slice(i, i + 40).filter(r => !used.has(r.tid));
    if (!batch.length) continue;
    let observations;
    try {
      observations = await mast('Mast.Caom.Filtered', {
        columns: 'target_name,sequence_number,t_exptime',
        filters: [
          { paramName: 'obs_collection', values: ['TESS'] },
          { paramName: 'target_name', values: batch.map(r => r.tid) },
          { paramName: 'dataproduct_type', values: ['timeseries'] }
        ]
      });
    } catch (e) {
      console.error('MAST batch', e.message.slice(0, 100));
      continue;
    }
    const reserved = { development: count('development'), test: count('test') };
    const selected = batch.filter(row => {
      const split = hostSplit(row.tid);
      if (used.has(row.tid) || reserved[split] >= (split === 'development' ? targetDev : targetTest)) return false;
      reserved[split]++;
      used.add(row.tid);
      return true;
    });
    async function acquire(row) {
      const split = hostSplit(row.tid);
      const sectors = [
        ...new Set(
          observations.filter(o => String(o.target_name) === row.tid && +o.t_exptime >= 60).map(o => +o.sequence_number)
        )
      ]
        .filter(Boolean)
        .sort((a, b) => a - b);
      for (const sector of sectors.slice(0, 3)) {
        try {
          const file = cache + '/' + row.tid + '-s' + sector + '.json';
          let data;
          try {
            data = JSON.parse(await readFile(file, 'utf8'));
          } catch {
            const files = await tessFiles(row.tid, sector);
            if (!files.length) throw Error('SPOC ürünü yok');
            const source = files[0],
              raw = await download(source.source);
            const points = readFits(source.filename.endsWith('.gz') ? gunzipSync(raw) : raw);
            if (points.length < 100) throw Error('Yetersiz ölçüm');
            data = { source: source.source, points };
            await writeFile(file, JSON.stringify(data));
          }
          saved.records.push({ ...row, sector, split, source: data.source, cache: file.replaceAll('\\', '/') });
          await checkpoint();
          console.log(label, split, count(split), row.tid, sector);
          return;
        } catch (e) {
          saved.errors.push({ tid: row.tid, sector, error: e.message.slice(0, 120) });
        }
      }
      used.delete(row.tid);
    }
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(8, selected.length) }, async () => {
        while (cursor < selected.length) {
          const row = selected[cursor++];
          await acquire(row);
        }
      })
    );
  }
}
await checkpoint();
console.log('Total', saved.records.length);
