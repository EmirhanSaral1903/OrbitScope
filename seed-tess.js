import { writeFile, mkdir } from 'node:fs/promises';
import { tessObservations, tessFiles, download } from './tess.js';
import { readFits } from './server.js';
import { gunzipSync } from 'node:zlib';
const ids = process.argv.slice(2);
await mkdir('data/tess', { recursive: true });
for (const tic of ids) {
  try {
    const observations = await tessObservations(tic);
    const sectors = [...new Set(observations.filter(o => Number(o.exptime) >= 60).map(o => o.sector))].filter(Boolean);
    if (!sectors.length) throw Error('Sektör bulunamadı');
    const files = await tessFiles(tic, sectors[0]);
    if (!files.length) throw Error('Işık eğrisi bulunamadı');
    const file = files[0],
      raw = await download(file.source);
    const points = readFits(file.filename.endsWith('.gz') ? gunzipSync(raw) : raw);
    const data = { tic, sector: sectors[0], source: file.source, filename: file.filename, points };
    await writeFile('data/tess/' + tic + '-s' + sectors[0] + '.json', JSON.stringify(data));
    console.log(tic, sectors[0], points.length);
  } catch (e) {
    console.error(tic, e.message);
  }
}
