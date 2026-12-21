import { readFile } from 'node:fs/promises';
import { loadTess } from './server.js';
const manifest = JSON.parse(await readFile('data/validation5/hosts.json', 'utf8'));
for (const h of manifest.hosts)
  for (const source of h.sources) {
    const curve = await loadTess(h.tic, String(source.sector));
    if (curve.source !== source.source) throw Error('Sabitlenmiş kaynak adresi değişti.');
    console.log(h.tic, source.sector, curve.points.length);
  }
