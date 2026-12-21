import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { zip } from './publication.js';
import { reviewBoard } from './discovery3.js';
const root = path.dirname(fileURLToPath(import.meta.url));
async function artifact(name) {
  try {
    return JSON.parse(await readFile(path.join(root, 'data', 'tess-benchmark', name + '.json'), 'utf8'));
  } catch {
    return null;
  }
}
export async function science3State() {
  const [report, injection, manifest, activity, board] = await Promise.all([
    artifact('results'),
    artifact('injection'),
    artifact('manifest'),
    artifact('activity'),
    reviewBoard()
  ]);
  return {
    validation: report
      ? {
          created: report.created,
          counts: report.counts,
          methods: report.methods,
          recovery: report.recovery,
          threshold: report.threshold,
          method: report.method
        }
      : null,
    injection: injection
      ? { created: injection.created, method: injection.method, grid: injection.grid, hosts: injection.hosts }
      : null,
    activity: activity ? { method: activity.method, rules: activity.rules, exploratory: activity.exploratory } : null,
    manifestCount: manifest?.records.length || 0,
    ...board
  };
}
export async function science3Model() {
  // The experimental model underperformed on the held-out test. Keep it in the
  // report for comparison and use the explicit screening rules for review.
  return { model: null, cut: 0.5 };
}
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
export async function science3Package() {
  const [state, report, injection, manifest, activity] = await Promise.all([
    science3State(),
    artifact('results'),
    artifact('injection'),
    artifact('manifest'),
    artifact('activity')
  ]);
  const methods = Object.entries(state.validation?.methods || {});
  const bars = methods
    .map(([name, m], i) => {
      const y = 25 + i * 45,
        rec = m.recall ?? 0,
        fpr = m.falsePositiveRate ?? 0;
      return (
        '<text x="5" y="' +
        (y + 13) +
        '">' +
        esc(name) +
        '</text><rect x="100" y="' +
        y +
        '" width="' +
        240 * rec +
        '" height="12" fill="#248b80"/>' +
        '<rect x="100" y="' +
        (y + 14) +
        '" width="' +
        240 * fpr +
        '" height="12" fill="#c06c45"/>'
      );
    })
    .join('');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 410 180"><g font-family="sans-serif" font-size="12">' +
    bars +
    '<text x="5" y="170">Yeşil: duyarlılık · Turuncu: yanlış pozitif oranı</text></g></svg>';
  const html =
    '<!doctype html><html lang="tr"><meta charset="utf-8"><title>OrbitScope 3.0</title>' +
    '<style>body{font:16px system-ui;max-width:900px;margin:40px auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}img{width:100%;max-width:550px}</style>' +
    '<h1>OrbitScope 3.0 araştırma özeti</h1><img src="metrics.svg" alt="Yöntem karşılaştırması">' +
    '<p>TOI etiketleri ve dönem geri bulma ayrı değerlendirilir. Pilot sonuçlar bağımsız gezegen doğrulaması gerektirir.</p>' +
    '<h2>Ölçümler</h2><pre>' +
    esc(JSON.stringify(state.validation, null, 2)) +
    '</pre><h2>Enjeksiyon</h2><pre>' +
    esc(JSON.stringify(state.injection, null, 2)) +
    '</pre><h2>Keşif pilotu</h2><pre>' +
    esc(JSON.stringify(state.pilot, null, 2)) +
    '</pre></html>';
  const csv =
    'method,n,precision,recall,false_positive_rate,accuracy\n' +
    methods.map(([k, m]) => [k, m.n, m.precision, m.recall, m.falsePositiveRate, m.accuracy].join(',')).join('\n') +
    '\n';
  const files = {
    'report.html': html,
    'metrics.svg': svg,
    'metrics.csv': csv,
    'state.json': JSON.stringify(state, null, 2)
  };
  if (report) files['validation.json'] = JSON.stringify(report, null, 2);
  if (injection) files['injection.json'] = JSON.stringify(injection, null, 2);
  if (manifest) files['manifest.json'] = JSON.stringify(manifest, null, 2);
  if (activity) files['activity.json'] = JSON.stringify(activity, null, 2);
  files['README.txt'] =
    'OrbitScope 3.0\nVeriyi indir: node prepare-tess-benchmark.js\nDoğrula: node evaluate-tess.js\nEnjeksiyon: node evaluate-injection.js\nKaynak: NASA Exoplanet Archive TOI, MAST SPOC.\nGeliştirme ve test ayrımı TIC hash ile yapılır.\n';
  files['SHA256SUMS'] =
    Object.entries(files)
      .map(([name, b]) => createHash('sha256').update(b).digest('hex') + '  ' + name)
      .join('\n') + '\n';
  return zip(files);
}
