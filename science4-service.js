import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { zip } from './publication.js';
import { campaignState } from './campaign4.js';
const root = path.dirname(fileURLToPath(import.meta.url));
async function artifact(name) {
  try {
    return JSON.parse(await readFile(path.join(root, 'data', 'long-benchmark', name + '.json'), 'utf8'));
  } catch {
    return null;
  }
}
export async function science4State() {
  const [injections, campaign, hosts] = await Promise.all([artifact('injections'), campaignState(), artifact('hosts')]);
  return {
    campaign,
    hosts: hosts?.hosts.map(h => ({ tic: h.tic, sectors: h.sectors })) || [],
    injection: injections
      ? { trials: injections.trials, hosts: injections.hosts, grid: injections.grid, method: injections.method }
      : null
  };
}
const escape = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
function heatmap(grid) {
  const periods = [...new Set(grid.map(r => r.period))],
    depths = [...new Set(grid.map(r => r.depth))];
  const cells = grid
    .map(r => {
      const x = 90 + periods.indexOf(r.period) * 90,
        y = 40 + depths.indexOf(r.depth) * 45;
      const color = Math.round(235 - 160 * r.rate);
      return (
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="85" height="40" fill="rgb(' +
        color +
        ',' +
        Math.min(255, color + 20) +
        ',' +
        color +
        ')"/>' +
        '<text x="' +
        (x + 8) +
        '" y="' +
        (y + 25) +
        '" font-size="13">' +
        Math.round(r.rate * 100) +
        '%</text>'
      );
    })
    .join('');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 650 245" font-family="sans-serif">' +
    '<text x="8" y="20" font-size="12">Depth (ppm) / Period (days)</text>' +
    periods.map((p, i) => '<text x="' + (105 + 90 * i) + '" y="33">' + p + '</text>').join('') +
    depths.map((d, i) => '<text x="5" y="' + (65 + 45 * i) + '">' + Math.round(d * 1e6) + '</text>').join('') +
    cells +
    '</svg>'
  );
}
export async function science4Package() {
  const [state, injections, hosts, config, automatic] = await Promise.all([
    science4State(),
    artifact('injections'),
    artifact('hosts'),
    artifact('campaign-config'),
    artifact('campaign-auto')
  ]);
  const grid = injections?.grid || [],
    svg = heatmap(grid);
  const csv =
    'period_days,depth_ppm,trials,observable,recovered,rate,conditional_rate\n' +
    grid
      .map(r =>
        [r.period, Math.round(r.depth * 1e6), r.n, r.observable, r.recovered, r.rate, r.conditionalRate].join(',')
      )
      .join('\n') +
    '\n';
  const html =
    '<!doctype html><html lang="tr"><meta charset="utf-8"><title>OrbitScope 4.0</title>' +
    '<style>body{font:16px system-ui;max-width:900px;margin:40px auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}img{width:100%}</style>' +
    '<h1>OrbitScope 4.0 araştırma raporu</h1><img src="recovery.svg" alt="Geri bulma ısı haritası">' +
    '<p>Isı haritası tüm denemeler üzerinden geri bulma oranını gösterir. İki geçiş gözlenebilirliği ayrıca CSV dosyasındadır. ' +
    'Adaylar bağımsız gözlemle doğrulanmalıdır.</p><h2>Kampanya</h2><pre>' +
    escape(JSON.stringify(state.campaign, null, 2)) +
    '</pre><h2>Yöntem</h2><p>Olay çifti eşleştirme, bilinen TOI geçiş maskeleri ve sektör bazlı normalizasyon kullanılır. ' +
    'Tek geçiş aralıkları seçilen yıldız yoğunluğu ve yörünge öncüllerine bağlıdır.</p></html>';
  const files = {
    'report.html': html,
    'recovery.svg': svg,
    'recovery.csv': csv,
    'campaign.json': JSON.stringify(state.campaign, null, 2)
  };
  if (injections) files['injections.json'] = JSON.stringify(injections);
  if (hosts) files['hosts.json'] = JSON.stringify(hosts, null, 2);
  if (config) files['campaign-config.json'] = JSON.stringify(config, null, 2);
  if (automatic) files['campaign-auto.json'] = JSON.stringify(automatic, null, 2);
  files['README.txt'] =
    'OrbitScope 4.0\n1. node prepare-long-hosts.js\n2. python long-injections.py --repeats 100 --workers 6\n3. node run-campaign4.js\nBilinen TOI geçişleri NASA arşivinden maskelenir. Python bilimsel ortamı gerekir.\n';
  files.SHA256SUMS =
    Object.entries(files)
      .map(([n, b]) => createHash('sha256').update(b).digest('hex') + '  ' + n)
      .join('\n') + '\n';
  return zip(files);
}
