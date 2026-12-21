import assert from 'node:assert/strict';
import { ffiSectors, ffiCurve, ffiField } from '../ffi-service.js';
const sectors = await ffiSectors(122.580465, -5.513852);
assert.ok(sectors.some(s => s.sector === 34));
const curve = await ffiCurve(122.580465, -5.513852, 34);
assert.ok(curve.points.length > 100);
console.log(
  JSON.stringify({
    sectors: sectors.length,
    measurements: curve.points.length,
    aperture: curve.aperturePixels,
    source: curve.source
  })
);
const field = await ffiField(122.580465, -5.513852, 34, 3);
assert.ok(field.stars.length > 0 && field.stars.every(s => Number.isFinite(s.ra) && s.points.length > 20));
console.log(JSON.stringify({ fieldStars: field.stars.length, method: field.method }));
