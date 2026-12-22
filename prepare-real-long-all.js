// Same 30 confirmed planets as data/real-long/targets.json, now with every available sector:
// SPOC 2-min where it exists, otherwise TESS-SPOC FFI light curves (30, 10 or 3.3 min cadence).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { download, tessObservationsAll, tessSpocSectors, tessSpocSource } from './tess.js';
import { loadTess, readFits } from './server.js';
const base = JSON.parse(await readFile('data/real-long/targets.json', 'utf8'));
const dir = '.cache/tess-spoc';
await mkdir(dir, { recursive: true });
function covered(points, period, epoch, hours) {
  const half = hours / 48,
    seen = new Set();
  for (const [t] of points) {
    const n = Math.round((t - epoch) / period);
    if (Math.abs(t - epoch - n * period) < half) seen.add(n);
  }
  return seen;
}
async function ffi(tic, sector) {
  const file = `${dir}/${tic}-s${sector}.json`;
  if (existsSync(file)) return { file, data: JSON.parse(await readFile(file, 'utf8')) };
  const source = tessSpocSource(tic, sector);
  const points = readFits(await download(source));
  const data = { tic, sector, source, points };
  await writeFile(file, JSON.stringify(data));
  return { file, data };
}
const targets = [];
let cursor = 0;
async function worker() {
  while (cursor < base.targets.length) {
    const t = base.targets[cursor++];
    const files = [],
      transits = new Set();
    let spoc = [],
      hlsp = [];
    try {
      const obs = await tessObservationsAll(t.tic);
      spoc = [...new Set(obs.rows.map(r => +r.sequence_number).filter(n => n > 0))];
    } catch (e) {
      console.error(t.name, 'SPOC list', e.message.slice(0, 80));
    }
    try {
      hlsp = await tessSpocSectors(t.tic);
    } catch (e) {
      console.error(t.name, 'TESS-SPOC list', e.message.slice(0, 80));
    }
    for (const sector of [...new Set([...spoc, ...hlsp])].sort((a, b) => a - b)) {
      let entry = null;
      if (spoc.includes(sector))
        try {
          const c = await loadTess(t.tic, String(sector));
          if (c.points.length >= 100)
            entry = { sector, kind: '2min', file: `.cache/tess/${t.tic}-s${sector}.json`, points: c.points };
        } catch {}
      if (!entry && hlsp.includes(sector))
        try {
          const { file, data } = await ffi(t.tic, sector);
          if (data.points.length >= 100) entry = { sector, kind: 'ffi', file, points: data.points };
        } catch (e) {
          console.error(t.name, sector, e.message.slice(0, 80));
        }
      if (!entry) continue;
      for (const n of covered(entry.points, t.period, t.epoch, t.durationHours || 6)) transits.add(n);
      files.push({ sector: entry.sector, kind: entry.kind, file: entry.file });
    }
    targets.push({ ...t, sectors: files.map(f => f.sector), files, transitsCoveredAll: transits.size });
    console.log(
      t.name,
      'sectors',
      t.sectors.length,
      '->',
      files.length,
      'transits',
      t.transitsCovered,
      '->',
      transits.size
    );
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
targets.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(
  'data/real-long/targets-all.json',
  JSON.stringify(
    {
      created: new Date().toISOString(),
      selection:
        'Same targets as targets.json. Every sector listed by MAST: SPOC 2-min light curve when available, else TESS-SPOC FFI light curve (HLSP).',
      targets
    },
    null,
    2
  )
);
console.log('done', targets.length);
