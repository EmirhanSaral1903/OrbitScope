import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { download, tessObservationsAll } from './tess.js';
import { loadTess } from './server.js';
const dir = 'data/validation5',
  file = dir + '/hosts.json';
await mkdir(dir, { recursive: true });
async function read(p) {
  return JSON.parse(await readFile(p, 'utf8'));
}
const old = await read('data/long-benchmark/hosts.json'),
  prior = await read('data/tess-benchmark/manifest.json');
const excluded = new Set([...old.hosts.map(h => h.tic), ...prior.records.map(r => r.tid)].map(String));
const query =
  "select toi,tid,tfopwg_disp,pl_orbper,pl_tranmid,pl_trandurh,ra,dec from toi where tfopwg_disp in ('CP','FP') and pl_orbper>1 and pl_tranmid is not null and ra is not null and dec is not null";
const url = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'json' });
const rows = JSON.parse((await download(url)).toString());
const grouped = new Map();
for (const r of rows) {
  const tic = String(r.tid);
  if (excluded.has(tic) || !/^\d+$/.test(tic)) continue;
  if (!grouped.has(tic)) grouped.set(tic, { tic, ra: +r.ra, dec: +r.dec, known: [] });
  if (+r.pl_orbper > 0 && +r.pl_trandurh > 0)
    grouped.get(tic).known.push({
      toi: String(r.toi),
      period: +r.pl_orbper,
      epoch: +r.pl_tranmid - 2457000,
      duration: +r.pl_trandurh
    });
}
function latitude(h) {
  const a = (h.ra * Math.PI) / 180,
    d = (h.dec * Math.PI) / 180,
    e = (23.4393 * Math.PI) / 180;
  return Math.abs(Math.asin(Math.sin(d) * Math.cos(e) - Math.cos(d) * Math.sin(e) * Math.sin(a)));
}
const targets = [...grouped.values()].sort((a, b) => latitude(b) - latitude(a)).slice(0, 60);
let hosts = [];
try {
  hosts = (await read(file)).hosts;
} catch {}
let cursor = 0;
async function worker() {
  while (cursor < targets.length && hosts.length < 8) {
    const h = targets[cursor++];
    if (hosts.some(x => x.tic === h.tic)) continue;
    try {
      const obs = await tessObservationsAll(h.tic);
      const sectors = [...new Set(obs.rows.map(r => +r.sequence_number).filter(n => n > 0))].sort((a, b) => a - b);
      if (sectors.length < 2) continue;
      const chosen = [...new Set([sectors[0], sectors[Math.floor(sectors.length / 2)], sectors.at(-1)])];
      const sources = [];
      for (const sector of chosen) {
        try {
          const c = await loadTess(h.tic, String(sector));
          if (c.points.length >= 100) sources.push({ sector, source: c.source });
        } catch {}
      }
      if (sources.length < 2 || hosts.length >= 8) continue;
      hosts.push({ ...h, sectors: sources.map(s => s.sector), sources });
      const snapshot = {
        created: new Date().toISOString(),
        selection:
          'Convenience sample of high absolute ecliptic latitude TOI CP/FP hosts; excludes previous validation hosts. At least two available SPOC sectors. Known TOI ephemerides from NASA Archive.',
        hosts: [...hosts]
      };
      await writeFile(file + '.tmp', JSON.stringify(snapshot, null, 2));
      await rename(file + '.tmp', file);
      console.log(
        'Selected',
        h.tic,
        sources.map(s => s.sector)
      );
    } catch (e) {
      console.error(h.tic, e.message.slice(0, 100));
    }
  }
}
await Promise.all(Array.from({ length: 3 }, worker));
if (!hosts.length) throw Error('Çok sektörlü bağımsız hedef bulunamadı.');
console.log('Hosts', hosts.length);
