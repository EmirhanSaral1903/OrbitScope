// Empirical null distribution for the short-period box search.
// Each bundled Kepler/TESS curve is detrended and inverted (f -> 2 - f), so a
// real transit becomes a bump (clipped) and any detected "dip" comes from noise or
// systematics. The top SNR per inverted curve gives a descriptive threshold.
// Curves with real planets still contribute their noise; this is not a
// population calibration (few curves, correlated systematics).
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { prepare, searchTransits, median } from './public/science.js';
const dirs = ['data/curves', 'data/tess', '.cache/tess'],
  rows = [];
const limit = Number(process.argv[2]) || Infinity;
for (const dir of dirs) {
  let files = [];
  try {
    files = (await readdir(dir)).filter(f => f.endsWith('.json'));
  } catch {
    continue;
  }
  for (const file of files.slice(0, limit)) {
    const curve = JSON.parse(await readFile(dir + '/' + file, 'utf8'));
    if (!Array.isArray(curve.points) || curve.points.length < 200) continue;
    // Inverted real transits become positive outliers that bias the box model's
    // out-of-transit mean; clip > 5 sigma upward points (masks known signals).
    let inverted = prepare(curve.points).map(([t, f]) => [t, 2 - f]);
    const m = median(inverted.map(v => v[1])),
      s = 1.4826 * median(inverted.map(v => Math.abs(v[1] - m)));
    const before = inverted.length;
    inverted = inverted.filter(v => v[1] < m + 5 * s);
    try {
      const r = searchTransits(inverted, { minPeriod: 0.5, maxPeriod: 20, budget: 1e9 });
      rows.push({
        file: dir + '/' + file,
        points: curve.points.length,
        clipped: before - inverted.length,
        snr: r.snr,
        period: r.period,
        undersampled: r.grid.undersampled
      });
      console.log(file, r.snr.toFixed(2));
    } catch (e) {
      rows.push({ file: dir + '/' + file, error: e.message });
    }
  }
}
const snr = rows
  .filter(r => r.snr != null)
  .map(r => r.snr)
  .sort((a, b) => a - b);
const q = p => (snr.length ? snr[Math.min(snr.length - 1, Math.floor(p * snr.length))] : null);
const report = {
  method:
    'Inverted, biweight-detrended real curves (>5 sigma upward points clipped, i.e. the inverted real transits) searched with searchTransits (0.5-20 d). Descriptive only.',
  curves: snr.length,
  thresholds: { median: q(0.5), fap10: q(0.9), max: snr.at(-1) },
  rows
};
await mkdir('data/null-test', { recursive: true });
await writeFile('data/null-test/short.json', JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.thresholds));
