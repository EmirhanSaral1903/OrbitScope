// Seeded injection/recovery regression tests for the short-period search.
// Before 4.2 the 1200-step uniform frequency grid returned P/2, 2P or P/3 on
// long baselines (7/10 recovered at 1400 d in a synthetic test); these cases
// guard the Ofir grid and harmonic checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, searchTransits, periodGrid, fold, redNoiseBeta, nullSearch } from '../public/science.js';
import { decimate } from '../science4.js';
import { summarizeExofop } from '../exofop.js';
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
function curve({ span, period, epoch, hours, depth, noise = 3e-4, cadence = 1 / 48, seed = 1, rotation = 0 }) {
  const r = rng(seed),
    g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()),
    out = [];
  for (let t = 0; t < span; t += cadence) {
    const inside = Math.abs(fold(t, period, epoch)) < hours / 48;
    out.push([t, (1 + rotation * Math.sin((2 * Math.PI * t) / 4.7)) * (1 + noise * g() - (inside ? depth : 0))]);
  }
  return out;
}
test('Ofir grid scales with baseline', () => {
  const a = periodGrid(0.5, 20, 27, 2).count,
    b = periodGrid(0.5, 20, 1400, 2).count;
  assert.ok(b / a > 40 && b / a < 60, a + ' ' + b);
  const g = periodGrid(1, 10, 100, 3);
  assert.ok(Math.abs(1 / g.frequency(0) - 10) < 0.05 && Math.abs(1 / g.frequency(g.count) - 1) < 0.05);
});
test('long baseline recovers true period, not a harmonic', { timeout: 120000 }, () => {
  // These periods were returned as P/3 or P/2 by the pre-4.2 grid.
  for (const [period, seed] of [
    [11.079, 3],
    [9.899, 5]
  ]) {
    const pts = curve({ span: 1400, period, epoch: 2.1, hours: 2.9, depth: 600e-6, seed });
    const r = searchTransits(prepare(pts), { minPeriod: 0.5, maxPeriod: 20 });
    assert.ok(Math.abs(r.period / period - 1) < 0.002, JSON.stringify({ period, found: r.period, grid: r.grid }));
  }
});
test('2-minute TESS-like sector is packed and searched quickly', () => {
  const pts = curve({
    span: 27,
    period: 3.3,
    epoch: 1.2,
    hours: 2.2,
    depth: 1500e-6,
    noise: 1e-3,
    cadence: 2 / 1440,
    seed: 9,
    rotation: 0.003
  });
  const t = Date.now(),
    r = searchTransits(prepare(pts), { minPeriod: 0.5, maxPeriod: 10 });
  assert.ok(Date.now() - t < 5000);
  assert.ok(Math.abs(r.period - 3.3) < 0.01, JSON.stringify(r));
  assert.equal(r.grid.undersampled, false);
});
test('biweight prepare removes rotation but keeps a transit', () => {
  const pts = curve({
    span: 27,
    period: 6,
    epoch: 2,
    hours: 3,
    depth: 2000e-6,
    noise: 2e-4,
    cadence: 10 / 1440,
    seed: 2,
    rotation: 0.004
  });
  const flat = prepare(pts),
    inside = flat.filter(([t]) => Math.abs(fold(t, 6, 2)) < 0.04),
    outside = flat.filter(([t]) => Math.abs(fold(t, 6, 2)) > 0.3);
  const mean = a => a.reduce((s, v) => s + v[1], 0) / a.length,
    sd = a => Math.sqrt(a.reduce((s, v) => s + (v[1] - mean(a)) ** 2, 0) / a.length);
  assert.ok(Math.abs(1 - mean(inside) - 0.002) < 0.0004, String(1 - mean(inside)));
  assert.ok(sd(outside) < 6e-4, String(sd(outside)));
});
test('decimate averages groups and keeps gaps', () => {
  const pts = [];
  for (let i = 0; i < 20000; i++) pts.push([i < 10000 ? i / 720 : 20 + i / 720, 1 + (i % 2 ? 1e-3 : -1e-3)]);
  const d = decimate(pts, 8000);
  assert.ok(d.length <= 8100);
  assert.ok(d.every(([, f]) => Math.abs(f - 1) < 1e-3));
  assert.ok(d.some(([t], i) => i && t - d[i - 1][0] > 10));
});
test('ExoFOP summary follows the target.php JSON layout', () => {
  // Trimmed from a real response for TIC 261136679 (pi Men), 2026-12-21.
  const s = summarizeExofop(
    {
      basic_info: { tic_id: '261136679', confirmed_planets: 'pi Men c, pi Men d', tic_contamination_ratio: '0.000375' },
      coordinates: { ra: '84.29' },
      tois: [{ toi: 'TOI 144.01', disp_tess: 'CP', disp_tfop: 'CP' }],
      ctois: [],
      imaging: [{}, {}, {}, {}],
      imaging_units: {},
      spectroscopy: [{}, {}],
      time_series: [],
      stellar_companions: [],
      files: [{}]
    },
    '261136679'
  );
  assert.equal(s.counts.imaging, 4);
  assert.equal(s.counts.spectroscopy, 2);
  assert.equal(s.counts.photometry, 0);
  assert.equal(s.counts.companions, 0);
  assert.deepEqual(s.tois, [{ toi: 'TOI 144.01', disposition: 'CP', tessDisposition: 'CP' }]);
  assert.equal(s.confirmedPlanets, 'pi Men c, pi Men d');
  assert.deepEqual(s.otherSections, ['basic_info', 'coordinates']);
  assert.throws(() => summarizeExofop([], '1'));
});
test('red-noise beta is ~1 for white noise and > 1 for correlated noise', () => {
  const r = rng(21),
    g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const t = Float64Array.from({ length: 4000 }, (_, i) => i / 144);
  const white = Float64Array.from(t, () => 1 + 1e-3 * g());
  let walk = 0;
  const red = Float64Array.from(t, () => {
    walk = 0.97 * walk + 3e-4 * g();
    return 1 + 1e-3 * g() + walk;
  });
  const noise = a => {
    const m = [...a].sort((x, y) => x - y)[a.length >> 1];
    return 1.4826 * [...a].map(v => Math.abs(v - m)).sort((x, y) => x - y)[a.length >> 1];
  };
  assert.ok(redNoiseBeta(t, white, noise(white)).every(b => b < 1.3));
  assert.ok(redNoiseBeta(t, red, noise(red)).at(-1) > 2);
});
test('nullSearch finds no strong signal where only a transit exists', () => {
  const pts = curve({
    span: 27,
    period: 3,
    epoch: 1,
    hours: 2.5,
    depth: 3000e-6,
    noise: 5e-4,
    cadence: 10 / 1440,
    seed: 4
  });
  const flat = prepare(pts);
  const real = searchTransits(flat, { minPeriod: 0.5, maxPeriod: 10 }),
    nul = nullSearch(flat, { minPeriod: 0.5, maxPeriod: 10 });
  assert.ok(real.snr > 3 * nul.snr, real.snr + ' vs ' + nul.snr);
});
