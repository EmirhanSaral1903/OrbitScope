import { createHash } from 'node:crypto';
const escape = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const references = [
  'MAST TESSCut: https://mast.stsci.edu/tesscut/docs/',
  'NASA Exoplanet Archive: https://exoplanetarchive.ipac.caltech.edu/',
  'Astropy BLS: https://docs.astropy.org/en/stable/timeseries/bls.html',
  'TRICERATOPS: https://github.com/stevengiacalone/triceratops',
  'Giacalone et al. 2021: https://doi.org/10.3847/1538-3881/abc6af'
];
const crcTable = Array.from({ length: 256 }, (_, i) => {
  let x = i;
  for (let j = 0; j < 8; j++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1;
  return x >>> 0;
});
function crc(b) {
  let v = 0xffffffff;
  for (const x of b) v = crcTable[(v ^ x) & 255] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
export function zip(files) {
  const chunks = [],
    central = [];
  let offset = 0;
  for (const [name, value] of Object.entries(files)) {
    const n = Buffer.from(name),
      b = Buffer.isBuffer(value) ? value : Buffer.from(value),
      sum = crc(b);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt32LE(sum, 14);
    h.writeUInt32LE(b.length, 18);
    h.writeUInt32LE(b.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x800, 8);
    c.writeUInt32LE(sum, 16);
    c.writeUInt32LE(b.length, 20);
    c.writeUInt32LE(b.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    chunks.push(h, n, b);
    central.push(c, n);
    offset += h.length + n.length + b.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22),
    count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}
function plot(points) {
  if (points.length < 2) return '';
  const xs = points.map(v => v[0]),
    ys = points.map(v => v[1]),
    xmin = Math.min(...xs),
    xmax = Math.max(...xs),
    sorted = [...ys].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.01)],
    hi = sorted[Math.floor(sorted.length * 0.99)];
  const circles = points
    .filter((_, i) => i % Math.max(1, Math.ceil(points.length / 1500)) === 0)
    .map(
      ([x, y]) =>
        '<circle cx="' +
        (40 + (540 * (x - xmin)) / (xmax - xmin || 1)).toFixed(1) +
        '" cy="' +
        (165 - 140 * Math.max(0, Math.min(1, (y - lo) / (hi - lo || 1)))).toFixed(1) +
        '" r="1.5"/>'
    )
    .join('');
  return (
    '<svg viewBox="0 0 600 195" role="img" aria-label="Işık eğrisi"><path d="M40 15V165H580" stroke="#666" fill="none"/><g fill="#387ba8">' +
    circles +
    '</g><text x="300" y="188" font-size="12">Zaman (gün)</text></svg>'
  );
}
export function publication(snapshot, benchmark = null, job = null) {
  const points = (Array.isArray(snapshot?.points) ? snapshot.points : [])
    .filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    .slice(0, 12000);
  const { points: unused, ...rest } = snapshot || {};
  const analysis = {
    ...rest,
    created: new Date().toISOString(),
    software: { name: 'OrbitScope', version: '2.0', node: process.version },
    measurements: points.length,
    benchmark: benchmark?.metrics || null
  };
  const json = JSON.stringify(analysis, null, 2);
  const csv = 'time,normalized_flux\n' + points.map(p => p.join(',')).join('\n') + '\n';
  const html =
    '<!doctype html><html lang="tr"><meta charset="utf-8"><title>OrbitScope araştırma raporu</title>' +
    '<style>body{font:15px system-ui;max-width:850px;margin:40px auto;padding:0 20px;color:#172033}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f2f4f8;padding:16px}svg{width:100%}</style>' +
    '<h1>OrbitScope araştırma raporu</h1><h2>' +
    escape(rest.label || 'Hedef analizi') +
    '</h2>' +
    plot(points) +
    '<h2>Yöntem ve sınırlar</h2><p>Geçiş taraması ve model karşılaştırmaları aday ön incelemesidir. Tek geçişlerde periyot belirlenmez. ' +
    'BLS ve TRICERATOPS sonuçları gürültü, yıldız parametreleri ve model varsayımlarına bağlıdır. Bağımsız takip gözlemi gerekir.</p>' +
    '<h2>Sonuçlar ve kaynak bilgisi</h2><pre>' +
    escape(json) +
    '</pre>' +
    '<h2>Kaynaklar</h2><ul>' +
    references.map(r => '<li>' + escape(r) + '</li>').join('') +
    '</ul></html>';
  const files = { 'report.html': html, 'analysis.json': json, 'measurements.csv': csv };
  if (benchmark) files['benchmark.json'] = JSON.stringify(benchmark, null, 2);
  if (job) files['pipeline.json'] = JSON.stringify(job, null, 2);
  files['references.txt'] = references.join('\n') + '\n';
  files['README.txt'] =
    'OrbitScope 2.0\nreport.html: araştırma özeti\nanalysis.json: yöntem ve sonuçlar\nmeasurements.csv: kullanılan veya görüntülenen örnek ölçümler\nSHA256 (analysis.json): ' +
    createHash('sha256').update(json).digest('hex') +
    '\n';
  return zip(files);
}
