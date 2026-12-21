// Explicit integration check. Downloads the TESS target-pixel product if absent.
import { readFile } from 'node:fs/promises';
import { scienceProcess, pixelAnalysis } from '../science-service.js';
import { searchTransits, prepare } from '../public/science.js';
const data = JSON.parse(await readFile(new URL('../data/tess/88863718-s34.json', import.meta.url), 'utf8'));
const points = prepare(data.points);
const sample = points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 6000)) === 0);
const reference = await scienceProcess('bls', { points: sample, minPeriod: 0.5, maxPeriod: 20 });
const local = searchTransits(sample, { minPeriod: 0.5, maxPeriod: 20 });
console.log('BLS', JSON.stringify({ reference, local }));
const pix = await pixelAnalysis({
  tic: '88863718',
  sector: 34,
  period: 1.9316462,
  epoch: 2987.948873,
  duration: 3.166
});
console.log(
  'Pixels',
  JSON.stringify({
    rows: pix.inside.length,
    columns: pix.inside[0].length,
    nIn: pix.nIn,
    nOut: pix.nOut,
    offsetPixels: pix.offsetPixels,
    source: pix.source
  })
);
