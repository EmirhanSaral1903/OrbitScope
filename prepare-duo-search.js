// Target selection for the pre-registered blind search (docs/preregistration-duo.md).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { download, mast, tessSpocSectors, tessSpocSource } from './tess.js';
import { readFits } from './server.js';
const out = 'data/duo-search/targets.json',
  wanted = 30,
  minSectors = 15;
await mkdir('data/duo-search', { recursive: true });
await mkdir('.cache/tess-spoc', { recursive: true });
async function tap(query) {
  const url = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'json' });
  return JSON.parse((await download(url)).toString());
}
const pool = await mast('Mast.Catalogs.Filtered.Tic', {
  columns: 'ID',
  filters: [
    { paramName: 'eclat', values: [{ min: -90, max: -80 }] },
    { paramName: 'Tmag', values: [{ min: 8, max: 10.5 }] },
    { paramName: 'lumclass', values: ['DWARF'] }
  ]
});
const known = new Set([
  ...(await tap('select tid from toi')).map(r => String(r.tid)),
  ...(await tap('select tic_id from pscomppars where tic_id is not null')).map(r => r.tic_id.replace('TIC ', ''))
]);
const hash = tic => createHash('sha256').update(String(tic)).digest('hex');
const ordered = pool
  .map(r => ({
    tic: String(r.ID),
    tmag: r.Tmag,
    teff: r.Teff,
    radius: r.rad,
    rho: r.rho,
    rhoError: r.e_rho,
    contratio: r.contratio,
    eclat: r.eclat
  }))
  .sort((a, b) => hash(a.tic).localeCompare(hash(b.tic)));
const excluded = ordered.filter(s => known.has(s.tic)).map(s => s.tic);
const targets = [],
  skipped = [];
for (const star of ordered) {
  if (targets.length >= wanted) break;
  if (known.has(star.tic)) continue;
  let sectors = [];
  try {
    sectors = await tessSpocSectors(star.tic);
  } catch (e) {
    skipped.push({ tic: star.tic, reason: 'sector query: ' + e.message.slice(0, 60) });
    continue;
  }
  if (sectors.length < minSectors) {
    skipped.push({ tic: star.tic, reason: sectors.length + ' TESS-SPOC sectors' });
    continue;
  }
  const files = [];
  let next = 0;
  // Parallel downloads; the selection rule itself does not depend on download order.
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < sectors.length) {
        const sector = sectors[next++];
        const file = `.cache/tess-spoc/${star.tic}-s${sector}.json`;
        try {
          if (!existsSync(file)) {
            const source = tessSpocSource(star.tic, sector);
            const points = readFits(await download(source));
            await writeFile(file, JSON.stringify({ tic: star.tic, sector, source, points }));
          }
          files.push({ sector, kind: 'ffi', file });
        } catch (e) {
          console.error(star.tic, sector, e.message.slice(0, 80));
        }
      }
    })
  );
  files.sort((x, y) => x.sector - y.sector);
  if (files.length < minSectors) {
    skipped.push({ tic: star.tic, reason: files.length + ' sectors downloaded' });
    continue;
  }
  targets.push({ ...star, sectors: files.map(f => f.sector), files });
  console.log(targets.length, star.tic, 'Tmag', star.tmag, 'sectors', files.length);
  await writeFile(
    out,
    JSON.stringify({ created: new Date().toISOString(), poolSize: pool.length, excluded, skipped, targets }, null, 1)
  );
}
console.log('targets', targets.length, 'excluded', excluded.length, 'skipped', skipped.length);
