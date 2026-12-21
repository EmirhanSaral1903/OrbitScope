import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { loadTess } from './server.js';
const out = 'data/long-benchmark/hosts.json';
await mkdir('data/long-benchmark', { recursive: true });
let manifest;
try {
  manifest = JSON.parse(await readFile(out, 'utf8'));
} catch {}
// Pinned sectors keep the experiment reproducible when MAST is unavailable.
const targets = [
  {
    tic: '88863718',
    sectors: [34, 61, 88, 99],
    known: [{ toi: '1001.01', period: 1.9316462, epoch: 2987.948873, duration: 3.166 }]
  },
  {
    tic: '261136679',
    sectors: [1, 4, 27],
    known: [{ toi: '144.01', period: 6.2678139, epoch: 3901.578202, duration: 2.789 }]
  }
];
const hosts = [];
for (const { tic, sectors: chosen, known } of targets) {
  const sectors = [];
  for (const sector of chosen) {
    try {
      const curve = await loadTess(tic, String(sector));
      const pinned = manifest?.hosts.find(h => h.tic === tic)?.sources.find(s => s.sector === sector);
      if (pinned && pinned.source !== curve.source) throw Error('Sabitlenmiş kaynak adresi değişti.');
      sectors.push({ sector, source: curve.source });
      console.log(tic, sector, curve.points.length);
    } catch (e) {
      if (manifest) throw e;
      console.error(tic, sector, e.message.slice(0, 100));
    }
  }
  if (sectors.length) hosts.push({ tic, sectors: sectors.map(s => s.sector), sources: sectors, known });
}
if (!hosts.some(h => h.sectors.length >= 2)) throw Error('Çok sektörlü örnek bulunamadı.');
await writeFile(
  out,
  JSON.stringify(
    {
      created: manifest?.created || new Date().toISOString(),
      hosts,
      selection:
        'Convenience sample of pinned TESS targets and spread-out SPOC sectors. Known ephemerides from NASA Exoplanet Archive TOI.'
    },
    null,
    2
  )
);
