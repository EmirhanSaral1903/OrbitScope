// Selects confirmed long-period transiting planets with at least two transits inside SPOC 2-min data.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { download, tessObservationsAll } from './tess.js';
import { loadTess } from './server.js';
const file = 'data/real-long/targets.json',
  limit = Number(process.env.REAL_LONG_TARGETS || 30),
  maxSectors = Number(process.env.REAL_LONG_SECTORS || 14);
async function tap(query) {
  const url = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'json' });
  return JSON.parse((await download(url)).toString());
}
const columns = 'pl_name,tic_id,pl_orbper,pl_orbpererr1,pl_tranmid,pl_trandur,pl_trandep,st_dens,st_denserr1,sy_tmag';
const rows = await tap(
  `select ${columns} from pscomppars where tran_flag=1 and pl_orbper between 20 and 300 and tic_id is not null and pl_tranmid is not null and pl_trandep>0.1 and sy_tmag<12`
);
const all = await tap(
  `select pl_name,tic_id,pl_orbper,pl_tranmid,pl_trandur from pscomppars where tran_flag=1 and tic_id is not null and pl_orbper is not null`
);
const siblings = new Map();
for (const r of all) {
  const tic = r.tic_id.replace('TIC ', '');
  if (!siblings.has(tic)) siblings.set(tic, []);
  siblings.get(tic).push({
    name: r.pl_name,
    period: +r.pl_orbper,
    epoch: r.pl_tranmid ? +r.pl_tranmid - 2457000 : null,
    durationHours: r.pl_trandur ? +r.pl_trandur : null
  });
}
// Deterministic order: by period, one entry per host (the longest qualifying planet).
const byHost = new Map();
for (const r of rows.sort((a, b) => a.pl_orbper - b.pl_orbper)) byHost.set(r.tic_id.replace('TIC ', ''), r);
const candidates = [...byHost.entries()].sort((a, b) => a[1].pl_name.localeCompare(b[1].pl_name));
function covered(points, period, epoch, hours) {
  const half = hours / 48,
    seen = new Set();
  for (const [t] of points) {
    const n = Math.round((t - epoch) / period);
    if (Math.abs(t - epoch - n * period) < half) seen.add(n);
  }
  return seen;
}
let targets = [];
try {
  targets = JSON.parse(await readFile(file, 'utf8')).targets;
} catch {}
const tried = new Set(targets.map(t => t.tic));
let cursor = 0;
async function worker() {
  while (cursor < candidates.length && targets.length < limit) {
    const [tic, r] = candidates[cursor++];
    if (tried.has(tic)) continue;
    try {
      const obs = await tessObservationsAll(tic);
      const sectors = [...new Set(obs.rows.map(x => +x.sequence_number).filter(n => n > 0))].sort((a, b) => a - b);
      if (sectors.length < 2) continue;
      const period = +r.pl_orbper,
        epoch = +r.pl_tranmid - 2457000,
        hours = +r.pl_trandur || 6;
      const usable = [],
        transits = new Set();
      for (const s of sectors.slice(0, maxSectors)) {
        try {
          const c = await loadTess(tic, String(s));
          if (c.points.length < 100) continue;
          usable.push(s);
          for (const n of covered(c.points, period, epoch, hours)) transits.add(n);
        } catch {}
      }
      console.log(r.pl_name, tic, 'sectors', usable.length, 'transits', transits.size);
      if (usable.length < 2 || transits.size < 2 || targets.length >= limit) continue;
      targets.push({
        tic,
        name: r.pl_name,
        period,
        periodError: r.pl_orbpererr1 ?? null,
        epoch,
        durationHours: r.pl_trandur ?? null,
        depthPercent: r.pl_trandep,
        stellarDensity: r.st_dens ?? null,
        stellarDensityError: r.st_denserr1 ?? null,
        tmag: r.sy_tmag,
        sectors: usable,
        transitsCovered: transits.size,
        planets: siblings.get(tic) || []
      });
      const snapshot = {
        created: new Date().toISOString(),
        selection: `NASA Exoplanet Archive pscomppars: transiting, 20-300 d, depth > 0.1 %, Tmag < 12, one planet per host (longest qualifying), alphabetical, processed by 4 parallel workers. First ${maxSectors} SPOC sectors; kept if at least two transits of the planet fall inside the data. The ephemeris is used only for this selection and for scoring, never in the search.`,
        targets
      };
      await writeFile(file + '.tmp', JSON.stringify(snapshot, null, 2));
      await rename(file + '.tmp', file);
    } catch (e) {
      console.error(tic, e.message.slice(0, 120));
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
targets.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), targets }, null, 2));
console.log('Targets', targets.length);
