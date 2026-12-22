// TIC v8 stellar parameters for the TESS benchmark hosts (MAST Catalogs.Filtered.Tic).
import { readFile, writeFile } from 'node:fs/promises';
import { mast } from './tess.js';
const manifest = JSON.parse(await readFile('data/tess-benchmark/manifest.json', 'utf8'));
const ids = [...new Set(manifest.records.map(r => r.tid))];
const out = {};
for (let i = 0; i < ids.length; i += 25) {
  const rows = await mast('Mast.Catalogs.Filtered.Tic', {
    columns: 'ID,Tmag,Teff,rad,mass,rho,logg,contratio,lumclass',
    filters: [{ paramName: 'ID', values: ids.slice(i, i + 25) }]
  });
  for (const r of rows)
    out[String(r.ID)] = {
      tmag: r.Tmag,
      teff: r.Teff,
      radius: r.rad,
      mass: r.mass,
      rho: r.rho,
      logg: r.logg,
      contratio: r.contratio,
      lumclass: r.lumclass,
      gaiaDr2: r.GAIA ?? null
    };
  console.log(Object.keys(out).length, '/', ids.length);
}
await writeFile(
  'data/tess-benchmark/tic.json',
  JSON.stringify(
    { created: new Date().toISOString(), source: 'MAST Mast.Catalogs.Filtered.Tic (TIC v8.2)', stars: out },
    null,
    1
  )
);
