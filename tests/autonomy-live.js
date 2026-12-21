import assert from 'node:assert/strict';
import { ffiSectors, ffiCurve } from '../ffi-service.js';
import { analyzeSectors } from '../autonomy-service.js';
import { readFile } from 'node:fs/promises';
const sectors = await ffiSectors(122.580465, -5.513852);
const chosen = [34, sectors.find(s => s.sector !== 34).sector];
const curves = [];
for (const s of chosen) curves.push(await ffiCurve(122.580465, -5.513852, s));
const model = JSON.parse(await readFile('data/model.json', 'utf8'));
const result = await analyzeSectors(curves, model, console.log);
assert.ok(Number.isFinite(result.found.period) && result.sectors.length === 2);
console.log(
  JSON.stringify({
    sectors: chosen,
    period: result.found.period,
    snr: result.found.snr,
    singles: result.singles.map(s => s.events.length)
  })
);
