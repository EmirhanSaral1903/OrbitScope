import { readFile } from 'node:fs/promises';
import { catalogCheck, gaiaCheck } from '../discovery-service.js';
import { scienceProcess } from '../science-service.js';
import { prepare } from '../public/science.js';
import assert from 'node:assert/strict';
const data = JSON.parse(await readFile(new URL('../data/tess/88863718-s34.json', import.meta.url), 'utf8'));
const points = prepare(data.points);
const tests = {
  catalog: () => catalogCheck({ ra: 122.580465, dec: -5.513852, tic: '88863718', period: 1.9316462 }),
  gaia: () => gaiaCheck({ ra: 122.580465, dec: -5.513852, aperture: 21 }),
  fit: () => scienceProcess('fit', { points, period: 1.9316462, epoch: 2230.747478, duration: 3.166 }),
  plan: () =>
    scienceProcess('plan', {
      ra: 122.580465,
      dec: -5.513852,
      lat: 41,
      lon: 29,
      start: '2026-12-21',
      days: 3,
      minAlt: 30,
      sunAlt: -12,
      period: 1.9316462,
      epoch: 2987.948873,
      duration: 3.166,
      mission: 'TESS',
      depth: 0.001286,
      targetMag: 10,
      limitMag: 12,
      precisionPpm: 500,
      cadenceMinutes: 5
    })
};
const results = await Promise.allSettled(
  Object.entries(tests).map(async ([name, fn]) => {
    const v = await fn();
    if (name === 'catalog') assert.ok(v.complete && v.matches.some(m => m.periodMatch?.kind === 'period'));
    if (name === 'gaia') assert.ok(v.target && v.neighbors.length > 0);
    if (name === 'fit') assert.ok(v.radiusRatio > 0 && Number.isFinite(v.binaryMinusPlanet));
    if (name === 'plan') assert.ok(v.events.length && v.events.every(e => e.telescopeOk && e.estimatedSnr > 5));
    console.log(
      name,
      JSON.stringify(
        name === 'fit'
          ? { radiusRatio: v.radiusRatio, inclination: v.inclination, deltaBic: v.deltaBic, converged: v.converged }
          : name === 'gaia'
            ? { target: v.target?.source_id, neighbors: v.neighbors.length, blend: v.blend }
            : name === 'catalog'
              ? v
              : { events: v.events.length, visible: v.events.filter(e => e.visible).length }
      )
    );
  })
);
for (const r of results)
  if (r.status === 'rejected') {
    console.error(r.reason);
    process.exitCode = 1;
  }
