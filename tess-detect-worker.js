import { parentPort } from 'node:worker_threads';
import { readFile, writeFile } from 'node:fs/promises';
import { prepare, searchTransits, nullSearch } from './public/science.js';
import { diagnostics } from './science3.js';
parentPort.on('message', async row => {
  try {
    if (
      !/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(row.cache) ||
      !/^\d+$/.test(row.tid) ||
      !Number.isInteger(row.sector)
    )
      throw Error('Geçersiz kayıt');
    const file = '.cache/tess-benchmark/' + row.tid + '-s' + row.sector + '-detection-v4.json';
    let result;
    try {
      result = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      const points = prepare(JSON.parse(await readFile(row.cache, 'utf8')).points);
      // searchTransits averages onto a 10-minute cadence itself; dropping points
      // (the pre-4.2 stride) discarded up to 75% of the photometry.
      const found = searchTransits(points, { minPeriod: 0.5, maxPeriod: 20 });
      const nullSnr = nullSearch(points, { minPeriod: 0.5, maxPeriod: 20 }).snr;
      result = { found, nullSnr, diagnostic: diagnostics(points, found), span: points.at(-1)[0] - points[0][0] };
      await writeFile(file, JSON.stringify(result));
    }
    parentPort.postMessage({ result });
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
});
