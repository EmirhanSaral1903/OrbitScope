import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { prepare, fold, parseLightCurve, searchTransits } from '../public/science.js';
import { readFits } from '../server.js';

test('phase folding is centered on the epoch', () => {
  assert.equal(fold(10, 4, 10), 0);
  assert.equal(fold(15, 4, 10), 1);
  assert.equal(fold(7, 4, 10), 1);
});
test('CSV parsing and normalization', () => {
  const csv = 'time,flux\n' + Array.from({ length: 30 }, (_, i) => i + ',' + (100 + i / 100)).join('\n');
  const p = prepare(parseLightCurve(csv));
  assert.equal(p.length, 30);
  assert.ok(p.every(([, f]) => f > 0.99 && f < 1.01));
  assert.throws(() => parseLightCurve('time,flux\n1,2'));
});
test('all bundled catalog targets have real source curves', async () => {
  const csv = await readFile(new URL('../data/koi.csv', import.meta.url), 'utf8');
  const rows = csv.trim().split(/\r?\n/).slice(1);
  const files = await readdir(new URL('../data/curves/', import.meta.url));
  assert.equal(rows.length, 12);
  for (const row of rows) {
    const id = row.split(',')[1].padStart(9, '0'),
      file = id + '.json';
    assert.ok(files.includes(file), file);
    const curve = JSON.parse(await readFile(new URL('../data/curves/' + file, import.meta.url), 'utf8'));
    assert.match(curve.source, /^https:\/\/archive\.stsci\.edu\//);
    assert.ok(prepare(curve.points).length > 1000);
  }
});
test('box search recovers a periodic transit', () => {
  const points = Array.from({ length: 2400 }, (_, i) => {
    const t = i * 0.025,
      phase = fold(t, 3.17, 0.7);
    return [t, 1 + Math.sin(i * 2.31) * 0.00015 - (Math.abs(phase) < 0.085 ? 0.008 : 0)];
  });
  const result = searchTransits(prepare(points), { minPeriod: 2, maxPeriod: 5 });
  assert.ok(Math.abs(result.period - 3.17) < 0.04, JSON.stringify(result));
  assert.ok(result.depth > 0.005);
});
test('FITS binary table reader extracts quality-filtered flux', () => {
  const card = (key, value) => (key.padEnd(8) + '= ' + value).padEnd(80).slice(0, 80);
  const header = cards =>
    Buffer.from(
      (cards.join('') + 'END'.padEnd(80)).padEnd(Math.ceil(((cards.length + 1) * 80) / 2880) * 2880),
      'ascii'
    );
  const primary = header([card('SIMPLE', 'T'), card('BITPIX', '8'), card('NAXIS', '0')]);
  const table = header([
    card('XTENSION', "'BINTABLE'"),
    card('BITPIX', '8'),
    card('NAXIS', '2'),
    card('NAXIS1', '16'),
    card('NAXIS2', '2'),
    card('PCOUNT', '0'),
    card('TFIELDS', '3'),
    card('TTYPE1', "'TIME'"),
    card('TFORM1', "'D'"),
    card('TTYPE2', "'PDCSAP_FLUX'"),
    card('TFORM2', "'E'"),
    card('TTYPE3', "'SAP_QUALITY'"),
    card('TFORM3', "'J'")
  ]);
  const data = Buffer.alloc(2880);
  data.writeDoubleBE(1, 0);
  data.writeFloatBE(100, 8);
  data.writeInt32BE(0, 12);
  data.writeDoubleBE(2, 16);
  data.writeFloatBE(101, 24);
  data.writeInt32BE(1, 28);
  assert.deepEqual(readFits(Buffer.concat([primary, table, data])), [[1, 100]]);
  assert.throws(() => readFits(Buffer.from('not a FITS file')));
});
