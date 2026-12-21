import { prepare, fold, parseLightCurve } from './science.js';
import { maskTransit, classify, vet } from './research.js';
import { analyze, labHTML, drawPeriod, orbitController, skyHTML, drawSky, reportHTML, drawPixels } from './lab-ui.js';
import { discoveryHTML } from './discovery-ui.js';
import { autonomyController } from './autonomy-ui.js';
import { science3Controller } from './science3-ui.js';
import { science4Controller } from './science4-ui.js';
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l7-7M12 3v2M3 12h2M12 19v2"/>',
  archive:
    '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M9 13h6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  wave: '<path d="M2 12h4l3-8 4 16 3-8h6"/>',
  spark:
    '<path d="m12 2 2.1 6.9L21 11l-6.9 2.1L12 20l-2.1-6.9L3 11l6.9-2.1L12 2ZM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8Z"/>',
  orbit: '<circle cx="12" cy="12" r="4"/><ellipse cx="12" cy="12" rx="11" ry="5" transform="rotate(-35 12 12)"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  refresh: '<path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5M4 16a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v12h14V9"/>'
};
const icon = n => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (paths[n] || '') + '</svg>';
const $ = s => document.querySelector(s);
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const fmt = (n, d = 2) =>
  Number.isFinite(Number(n))
    ? Number(n).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d })
    : '—';
const name = r => r.label || 'KOI-' + String(r.kepoi_name).replace(/^K0*/, '');
const navs = [
  ['overview', 'grid', 'Genel bakış'],
  ['scan', 'radar', 'Aday taraması'],
  ['tess', 'orbit', 'TESS gözlemleri'],
  ['lab', 'wave', 'Araştırma araçları'],
  ['sky', 'spark', 'Gökyüzü haritası'],
  ['archive', 'archive', 'Veri arşivi'],
  ['history', 'history', 'Analiz geçmişi']
];
const state = {
  view: 'overview',
  rows: [],
  ready: 0,
  selected: 0,
  mode: 'phase',
  curve: null,
  custom: null,
  history: [],
  cache: new Map(),
  sources: new Map(),
  search: '',
  rank: false,
  busy: false,
  batch: null,
  research: null,
  labCache: new WeakMap(),
  multi: null,
  tess: { tic: '88863718', sectors: [], sector: 34, loading: false }
};
navs.push(['workspace', 'archive', 'Aday yönetimi'], ['automation', 'history', 'Otomatik tarama']);
navs.push(['discovery', 'spark', 'Keşif merkezi']);
navs.push(['autonomy', 'radar', 'OrbitScope 2.0']);
navs.push(['science3', 'radar', 'OrbitScope 3.0']);
navs.push(['science4', 'radar', 'OrbitScope 4.0']);
Object.assign(state, { validation: null, workspace: null, workspaceError: '' });
state.discoveries = new WeakMap();
const autonomy = autonomyController({
  api,
  render: () => {
    if (state.view === 'autonomy') render();
  },
  toast
});
const science3 = science3Controller({
  api,
  render: () => {
    if (state.view === 'science3') render();
  },
  toast
});
const science4 = science4Controller({
  api,
  render: () => {
    if (state.view === 'science4') render();
  },
  toast
});
try {
  state.history = JSON.parse(localStorage.getItem('orbitscope-history') || '[]');
  if (!Array.isArray(state.history)) state.history = [];
} catch {}
const current = () => state.custom || state.rows[state.selected];
const selectedIndex = () => (state.custom ? -1 : state.selected);
const meta = r =>
  r
    ? {
        period: Number(r.koi_period),
        duration: Number(r.koi_duration),
        depth: Number(r.koi_depth) / 1e6,
        snr: Number(r.koi_model_snr),
        epoch: Number(r.koi_time0bk),
        radius: Number(r.koi_prad)
      }
    : {};
const selectHTML = (id, items, value) =>
  '<div class="select-wrap"><select id="' +
  id +
  '">' +
  items
    .map(
      ([v, t]) =>
        '<option value="' + esc(v) + '" ' + (String(v) === String(value) ? 'selected' : '') + '>' + esc(t) + '</option>'
    )
    .join('') +
  '</select>' +
  icon('down') +
  '</div>';
let toastTimer, chartObserver, planetObserver, stopOrbit;
function toast(s) {
  const e = $('#toast');
  e.textContent = s;
  e.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => e.classList.remove('show'), 3200);
}
function nav() {
  $('#navigation').innerHTML = navs
    .map(
      ([id, i, label]) =>
        '<button class="nav-item ' +
        (state.view === id ? 'active' : '') +
        '" data-nav="' +
        id +
        '" title="' +
        label +
        '" aria-label="' +
        label +
        '">' +
        icon(i) +
        '<span>' +
        label +
        '</span></button>'
    )
    .join('');
  $('#crumbCurrent').textContent = navs.find(v => v[0] === state.view)[2];
}
function pageHead(title, desc, action = '') {
  return '<div class="page-head"><div><h1>' + title + '</h1><p>' + desc + '</p></div>' + action + '</div>';
}
function stat(label, value, unit, i, color = '') {
  return (
    '<div class="stat"><div class="stat-icon ' +
    color +
    '">' +
    icon(i) +
    '</div><div><div class="stat-label">' +
    label +
    '</div><div class="stat-value">' +
    value +
    '<span class="stat-note">' +
    unit +
    '</span></div></div></div>'
  );
}
function metrics(r) {
  const m = meta(r);
  return (
    '<div class="metrics">' +
    [
      ['Yörünge periyodu', fmt(m.period) + ' gün'],
      ['Geçiş süresi', fmt(m.duration, 1) + ' sa'],
      ['Geçiş derinliği', fmt(m.depth * 100, 3) + ' %'],
      r.mission === 'TESS' ? ['TIC', esc(r.tic)] : [r.label ? 'Tarama skoru' : 'Model SNR', fmt(m.snr, 1)]
    ]
      .map(([a, b]) => '<div class="metric"><span>' + a + '</span><strong>' + b + '</strong></div>')
      .join('') +
    '</div>'
  );
}
function tableHTML(rows, limit) {
  const list = rows.slice(0, limit || rows.length);
  const ranked = state.view === 'archive' && state.rank && state.research;
  if (!list.length) return '<div class="empty">Eşleşen kayıt bulunamadı.</div>';
  return (
    '<div class="table-wrap"><table><thead><tr><th>Hedef</th><th>Durum</th><th>Periyot</th><th>Derinlik</th><th>Model SNR</th>' +
    (ranked ? '<th>ML skoru</th>' : '') +
    '<th></th></tr></thead><tbody>' +
    list
      .map(r => {
        const m = meta(r),
          i = state.rows.indexOf(r);
        return (
          '<tr><td><div class="target-cell"><span class="target-icon">' +
          icon('orbit') +
          '</span><span><strong>' +
          esc(name(r)) +
          '</strong><small>KIC ' +
          esc(r.kepid) +
          '</small></span></div></td><td><span class="pill candidate">● &nbsp;Aday</span></td><td>' +
          fmt(m.period) +
          ' gün</td><td>' +
          fmt(m.depth * 100, 3) +
          ' %</td><td><div class="snr"><strong>' +
          fmt(m.snr, 1) +
          '</strong><span class="snr-track"><i style="width:' +
          Math.min(100, (m.snr / 220) * 100) +
          '%"></i></span></div></td>' +
          (ranked ? '<td>' + fmt(modelScore(r) * 100, 1) + '</td>' : '') +
          '<td><button class="icon-btn" data-target="' +
          i +
          '" aria-label="' +
          esc(name(r)) +
          ' hedefini aç">' +
          icon('right') +
          '</button></td></tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}
function overview() {
  const r = current(),
    max = Math.max(0, ...state.rows.map(v => Number(v.koi_model_snr)));
  const options = state.rows.map((v, i) => [i, name(v)]);
  if (state.custom) options.unshift([-1, name(state.custom)]);
  return (
    pageHead(
      'Gözlem paneli',
      'Kepler verilerinde geçiş sinyallerini keşfedin ve adayları inceleyin.',
      '<button class="btn primary" data-nav="scan">' + icon('radar') + 'Yeni tarama</button>'
    ) +
    '<section class="stats" aria-label="Katalog özeti">' +
    stat('Katalog adayları', fmt(state.rows.length, 0), 'KOI', 'layers') +
    stat('Hazır ışık eğrisi', fmt(state.ready, 0), 'Kepler', 'wave', 'cyan') +
    stat('En yüksek model SNR', fmt(max, 1), 'SNR', 'spark', 'amber') +
    '</section>' +
    '<section class="analysis-grid"><article class="panel chart-panel"><div class="panel-head"><div><h2>Işık eğrisi analizi</h2><p>' +
    (r.mission === 'TESS' ? 'TESS fotometrisi' : r.kepid ? 'Kepler fotometrisi' : 'Yerel fotometri') +
    ' · Normalize akı</p></div>' +
    selectHTML('targetSelect', options, selectedIndex()) +
    '</div>' +
    '<div class="chart-tools"><div class="segmented"><button data-mode="phase" class="' +
    (state.mode === 'phase' ? 'active' : '') +
    '">Katlanmış</button><button data-mode="time" class="' +
    (state.mode === 'time' ? 'active' : '') +
    '">Zaman serisi</button></div><span class="chart-unit">' +
    (state.mode === 'phase' ? 'YÖRÜNGE FAZI' : 'ZAMAN') +
    '</span></div>' +
    '<div class="chart-wrap"><canvas id="lightChart" aria-label="Işık eğrisi grafiği"></canvas><div class="chart-tip" id="chartTip"></div></div>' +
    '<div class="legend"><span><i class="legend-dot"></i>Ölçümler</span><span><i class="legend-line"></i>Ort. akı</span><span><i class="legend-band"></i>Geçiş penceresi</span></div></article>' +
    '<article class="panel summary"><div class="panel-head"><div><h2>Aday özeti</h2></div><span class="pill summary-badge">' +
    (r.mission === 'TESS' ? 'TESS' : state.custom ? 'Tarama' : 'KOI') +
    '</span></div>' +
    '<div class="planet-wrap"><canvas id="planet" aria-hidden="true"></canvas><span class="planet-caption">Temsili görsel</span></div><div class="summary-body"><div class="summary-title"><h3>' +
    esc(name(r)) +
    '</h3></div>' +
    '<p>' +
    (r.mission === 'TESS'
      ? 'TESS · TIC ' + esc(r.tic) + ' · Sektör ' + esc(r.sector)
      : r.kepid
        ? 'Kepler · KIC ' + esc(r.kepid)
        : 'Yerel ışık eğrisi') +
    '</p>' +
    metrics(r) +
    '<button class="btn ghost" data-action="detail">Aday ayrıntıları ' +
    icon('right') +
    '</button></div></article></section>' +
    '<section class="panel"><div class="table-head"><div><h2>Öne çıkan adaylar</h2><p class="panel-description">NASA KOI kataloğundan seçilen hedefler</p></div><button class="btn ghost small" data-nav="archive">Tümünü gör ' +
    icon('right') +
    '</button></div>' +
    tableHTML(state.rows, 5) +
    '</section>'
  );
}
function archive() {
  return (
    pageHead(
      'Veri arşivi',
      'NASA Exoplanet Archive KOI aday kataloğu.',
      '<button class="btn ghost" data-action="refresh">' + icon('refresh') + 'NASA’dan güncelle</button>'
    ) +
    '<section class="panel"><div class="table-head"><div><h2>Aday kataloğu</h2><p class="panel-description">' +
    state.rows.length +
    ' kayıt · ' +
    (state.rank ? 'ML skoruna göre sıralı' : 'SNR’ye göre sıralı') +
    '</p></div>' +
    '<div class="toolbar"><button class="btn ghost small" data-action="rank" ' +
    (!state.research ? 'disabled' : '') +
    '>' +
    (state.rank ? 'SNR sırası' : 'ML ile sırala') +
    '</button><input type="search" id="archiveSearch" placeholder="Hedef ara…" aria-label="Hedef ara" value="' +
    esc(state.search) +
    '"></div></div><div id="archiveTable">' +
    tableHTML(filtered()) +
    '</div>' +
    '<div class="legend"><button class="btn ghost small" data-action="export">' +
    icon('download') +
    'CSV dışa aktar</button>' +
    (state.rank ? '<span>ML skoru, arşiv sınıflarına benzerliği gösterir.</span>' : '') +
    '</div></section>'
  );
}
function starFor(r) {
  if (r?.star) return r.star;
  if (r?.koi_srad) return { ra: +r.ra, dec: +r.dec, radius: +r.koi_srad, mass: +r.koi_smass, teff: +r.koi_steff };
  const s = state.research?.stars.find(v => String(v.kepid) === String(r?.kepid));
  return s ? { ra: +s.ra, dec: +s.dec, radius: +s.koi_srad, mass: +s.koi_smass, teff: +s.koi_steff } : null;
}
function skyTargets() {
  if (!state.research) return [];
  const a = state.rows
    .map((r, i) => ({ ...starFor(r), label: name(r), mission: 'Kepler', index: i }))
    .filter(v => Number.isFinite(v.ra) && Number.isFinite(v.dec));
  const b = state.research.toi
    .filter(r => r.ra !== '' && r.dec !== '')
    .map(r => ({ ra: +r.ra, dec: +r.dec, label: 'TOI-' + r.toi, mission: 'TESS', tic: r.tid }));
  return [...a, ...b];
}
function tessPage() {
  const t = state.tess,
    rows = state.research?.toi || [];
  return (
    pageHead('TESS gözlemleri', 'TIC kimliğiyle MAST sektörlerini ve gerçek ışık eğrilerini açın.') +
    '<section class="panel form-panel"><h2>TESS hedefi ara</h2><p>Bir TIC kimliği ve gözlem sektörü seçin. Hazır örnekler çevrimdışı açılır.</p>' +
    '<div class="toolbar"><input class="field" id="ticInput" inputmode="numeric" value="' +
    esc(t.tic) +
    '" aria-label="TIC kimliği">' +
    '<button class="btn primary" data-action="tess-search" ' +
    (t.loading ? 'disabled' : '') +
    '> ' +
    icon('search') +
    'Sektörleri bul</button>' +
    '<button class="btn ghost" data-action="tess-live" ' +
    (t.loading ? 'disabled' : '') +
    '>MAST’ta tümünü ara</button></div>' +
    (t.loading ? '<p>MAST sorgusu sürüyor…</p>' : '') +
    (t.error ? '<div class="notice">' + esc(t.error) + '</div>' : '') +
    (t.sectors.length
      ? '<div class="toolbar" style="margin-top:15px">' +
        selectHTML(
          'sectorSelect',
          t.sectors.map(s => [s, 'Sektör ' + s]),
          t.sector
        ) +
        '<button class="btn ghost" data-action="tess-open" ' +
        (t.loading ? 'disabled' : '') +
        '>Işık eğrisini aç ' +
        icon('right') +
        '</button>' +
        '<span class="lab-note">' +
        (t.cached ? 'Yerel örnek' : 'MAST sonucu') +
        '</span></div>'
      : '') +
    '</section>' +
    '<section class="panel" style="margin-top:16px"><div class="table-head"><div><h2>TOI aday kataloğu</h2><p class="panel-description">NASA arşivindeki PC kayıtlarından seçki</p></div><button class="btn ghost small" data-action="tess-refresh">' +
    icon('refresh') +
    'Kataloğu güncelle</button></div>' +
    '<div class="table-wrap"><table><thead><tr><th>TOI</th><th>TIC</th><th>Periyot</th><th>Yarıçap</th><th></th></tr></thead><tbody>' +
    rows
      .map(
        (r, i) =>
          '<tr><td><strong>TOI-' +
          esc(r.toi) +
          '</strong></td><td>' +
          esc(r.tid) +
          '</td><td>' +
          fmt(r.pl_orbper) +
          ' gün</td><td>' +
          fmt(r.pl_rade) +
          ' R⊕</td>' +
          '<td><button class="btn ghost small" data-tess-row="' +
          i +
          '">Sektörler ' +
          icon('right') +
          '</button></td></tr>'
      )
      .join('') +
    '</tbody></table></div></section>'
  );
}
async function refreshTess(button) {
  button.disabled = true;
  try {
    const res = await fetch('/api/tess/catalog'),
      d = await res.json();
    if (!res.ok || !d.rows?.length) throw Error(d.error || 'TOI kataloğu alınamadı.');
    state.research.toi = d.rows;
    if (state.view === 'tess') render();
    toast('TOI kataloğu güncellendi.');
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
  }
}
async function searchTess(tic, live = false) {
  if (!/^\d{1,12}$/.test(tic)) {
    toast('Geçerli bir TIC kimliği girin.');
    return;
  }
  state.tess = { tic, sectors: [], sector: 0, loading: true };
  render();
  try {
    const res = await fetch('/api/tess/search?' + new URLSearchParams({ tic, live: live ? '1' : '0' })),
      d = await res.json();
    if (!res.ok) throw Error(d.error || 'TESS sorgusu başarısız.');
    state.tess = {
      tic,
      sectors: d.sectors,
      sector: d.sectors[0] || 0,
      cached: d.cached,
      loading: false,
      error: d.sectors.length ? '' : 'SPOC ışık eğrisi bulunamadı.'
    };
  } catch (e) {
    state.tess = { tic, sectors: [], loading: false, error: e.message };
  }
  if (state.view === 'tess') render();
}
async function openTess() {
  const t = state.tess;
  if (!t.sectors.length || t.loading) return;
  t.loading = true;
  toast('TESS ışık eğrisi yükleniyor…');
  try {
    const res = await fetch('/api/tess/curve?' + new URLSearchParams({ tic: t.tic, sector: t.sector })),
      d = await res.json();
    if (!res.ok) throw Error(d.error || 'TESS eğrisi alınamadı.');
    const points = prepare(d.points),
      row = state.research?.toi.find(v => String(v.tid) === t.tic);
    const star = row ? { ra: +row.ra, dec: +row.dec, radius: +row.st_rad, teff: +row.st_teff } : null;
    let p, h, depth, epoch, label;
    if (row && +row.pl_orbper > 0 && +row.pl_trandurh > 0 && +row.pl_tranmid > 0) {
      p = +row.pl_orbper;
      h = +row.pl_trandurh;
      depth = +row.pl_trandep;
      epoch = +row.pl_tranmid - 2457000;
      label = 'TOI-' + row.toi;
    } else {
      const result = await scanInWorker(
        points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 12000)) === 0),
        { minPeriod: 0.5, maxPeriod: 20 }
      );
      p = result.period;
      h = result.duration;
      depth = result.depth * 1e6;
      epoch = result.epoch;
      label = 'TIC ' + t.tic + ' · Tarama';
    }
    state.custom = {
      label,
      mission: 'TESS',
      tic: t.tic,
      sector: t.sector,
      points,
      star,
      sourceUrl: d.source,
      koi_period: p,
      koi_duration: h,
      koi_depth: depth,
      koi_time0bk: epoch
    };
    state.curve = points;
    state.mode = 'phase';
    state.labError = '';
    navigate('overview');
  } catch (e) {
    toast(e.message);
  } finally {
    t.loading = false;
    if (state.view === 'tess') render();
  }
}
async function api(url, body, signal) {
  const res = await fetch(
    url,
    body === undefined
      ? { signal }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || 'İstek tamamlanamadı.');
  return data;
}
let validationTask = null;
function cancelValidation() {
  if (!validationTask) return;
  validationTask.controller.abort();
  validationTask.worker?.terminate();
  validationTask.reject?.(Error('İşlem durduruldu.'));
}
async function runValidation(kind) {
  if (validationTask) return;
  const r = current(),
    m = meta(r),
    count = Math.max(1, Math.min(12, Math.round(Number($('#injCount')?.value) || 3))),
    depth = Math.max(100, Math.min(50000, Number($('#injDepth')?.value) || 2000)) / 1e6;
  const v = state.validation?.target === r ? state.validation : { target: r };
  const task = { controller: new AbortController() };
  validationTask = task;
  Object.assign(v, { running: true, error: '', progress: 'İşlem sürüyor…' });
  state.validation = v;
  render();
  try {
    const points = await getCurve(r),
      stride = Math.max(1, Math.ceil(points.length / 12000)),
      sample = points.filter((_, i) => i % stride === 0);
    if (task.controller.signal.aborted) throw Error('İşlem durduruldu.');
    if (kind === 'inject') {
      const masked = maskTransit(points, m.period, m.epoch, m.duration),
        step = Math.max(1, Math.ceil(masked.length / 6000));
      v.injection = await new Promise((resolve, reject) => {
        const w = (task.worker = new Worker('/worker.js', { type: 'module' }));
        task.reject = reject;
        w.onmessage = ({ data }) => {
          if (data.progress) {
            v.progress = 'Deneme ' + data.progress + ' / ' + data.total;
            const el = $('#validationProgress');
            if (el) el.textContent = v.progress;
            return;
          }
          w.terminate();
          data.error ? reject(Error(data.error)) : resolve(data.result);
        };
        w.onerror = () => {
          w.terminate();
          reject(Error('Enjeksiyon iş parçacığı durdu.'));
        };
        w.postMessage({
          type: 'injection',
          points: masked.filter((_, i) => i % step === 0),
          count,
          depth,
          seed: 42,
          options: { minPeriod: 0.5, maxPeriod: 20 }
        });
      });
    } else if (kind === 'astropy') {
      const options = { minPeriod: 0.5, maxPeriod: 20 };
      const [reference, local] = await Promise.all([
        api('/api/science/astropy', { points: sample, ...options }, task.controller.signal),
        scanInWorker(sample, options)
      ]);
      v.astropy = { reference, local };
    } else {
      v.pixels = await api(
        '/api/science/pixels?' +
          new URLSearchParams({ tic: r.tic, sector: r.sector, period: m.period, epoch: m.epoch, duration: m.duration }),
        undefined,
        task.controller.signal
      );
    }
  } catch (e) {
    v.error = task.controller.signal.aborted ? 'İşlem durduruldu.' : e.message;
  } finally {
    task.worker?.terminate();
    validationTask = null;
    v.running = false;
    if (state.view === 'lab' && current() === r) render();
  }
}
async function loadWorkspace() {
  try {
    state.workspace = await api('/api/workspace');
    state.workspaceError = '';
  } catch (e) {
    state.workspaceError = e.message;
  }
  if (['workspace', 'automation', 'discovery'].includes(state.view)) render();
}
const statuses = ['Yeni', 'İnceleniyor', 'Takip', 'Elendi'];
function workspacePage() {
  const list = state.workspace?.candidates;
  return (
    pageHead('Aday yönetimi', 'Kaydedilen adayların durumlarını ve inceleme notlarını yönetin.') +
    (state.workspaceError ? '<div class="notice">' + esc(state.workspaceError) + '</div>' : '') +
    (!list
      ? '<div class="notice">Adaylar yükleniyor…</div>'
      : !list.length
        ? '<section class="panel form-panel"><p>Henüz aday kaydedilmedi. Araştırma araçlarından bir hedefi kaydedebilirsiniz.</p><button class="btn ghost" data-nav="lab">Araştırma araçlarına git</button></section>'
        : list
            .map(
              (c, i) =>
                '<section class="panel lab-card" style="margin-bottom:14px"><h2>' +
                esc(c.label) +
                '</h2><p class="panel-description">' +
                esc(c.mission) +
                ' · ' +
                fmt(c.period, 5) +
                ' gün · ' +
                fmt(c.depth * 100, 3) +
                ' %' +
                (c.automatic ? ' · Otomatik tarama' : '') +
                '</p>' +
                '<div class="toolbar" style="margin-top:12px">' +
                selectHTML(
                  'status-' + i,
                  statuses.map(s => [s, s]),
                  c.status
                ) +
                '<button class="btn ghost" data-action="open-saved" data-index="' +
                i +
                '">Grafiği aç</button></div>' +
                '<label for="notes-' +
                i +
                '">İnceleme notu</label><textarea id="notes-' +
                i +
                '" rows="3" maxlength="5000">' +
                esc(c.notes) +
                '</textarea>' +
                '<button class="btn primary" data-action="save-note" data-index="' +
                i +
                '">Değişiklikleri kaydet</button></section>'
            )
            .join(''))
  );
}
function jobStatusHTML() {
  const j = state.workspace?.automation?.job;
  if (!j) return '<p>Henüz otomatik tarama çalışmadı.</p>';
  const label =
    { running: 'Çalışıyor', complete: 'Tamamlandı', stopped: 'Durduruldu', error: 'Hata' }[j.status] || j.status;
  return (
    '<p>' +
    esc(label) +
    ' · ' +
    j.done +
    ' / ' +
    j.targets.length +
    ' hedef · ' +
    j.found +
    ' aday</p>' +
    (j.errors?.length
      ? '<div class="notice">' +
        j.errors.map(e => esc((e.target ? e.target + ' · ' : '') + e.error)).join('<br>') +
        '</div>'
      : '')
  );
}
function automationPage() {
  const a = state.workspace?.automation;
  return (
    pageHead('Otomatik tarama', 'TESS hedeflerini belirlediğiniz saatte toplu tarayın.') +
    (!a
      ? '<div class="notice">' + esc(state.workspaceError || 'Ayarlar yükleniyor…') + '</div>'
      : '<section class="panel form-panel"><h2>Tarama ayarları</h2><p>Her satıra TIC veya TIC:sektör yazın. Sektör verilmezse en son sektör kullanılır.</p>' +
        '<label for="jobTargets">Hedefler (en fazla 200)</label><textarea id="jobTargets" rows="5" placeholder="88863718:34">' +
        esc(a.targets.join('\n')) +
        '</textarea>' +
        '<div class="toolbar"><label>Yerel saat (0–23) <input id="jobHour" type="number" min="0" max="23" value="' +
        a.hour +
        '"></label>' +
        '<label>En düşük tarama skoru <input id="jobScore" type="number" min="0" max="10000" step=".1" value="' +
        a.minScore +
        '"></label>' +
        '<label><input id="jobEnabled" type="checkbox" ' +
        (a.enabled ? 'checked' : '') +
        '> Günlük taramayı etkinleştir</label></div>' +
        '<button class="btn primary" data-action="automation-config">Ayarları kaydet</button>' +
        '<p class="lab-note">Zamanlama sunucunun yerel saatini kullanır. Sunucu çalışırken yürütülür.</p></section>' +
        '<section class="panel lab-card" style="margin-top:16px"><h2>Tarama işi</h2><div id="jobStatus">' +
        jobStatusHTML() +
        '</div>' +
        '<div class="toolbar"><button class="btn ghost" data-action="automation-start">Şimdi başlat</button><button class="btn ghost" data-action="automation-stop">Durdur</button></div></section>')
  );
}
async function saveCurrent() {
  const r = current(),
    m = meta(r),
    a = state.labCache.get(r);
  try {
    await api('/api/workspace', {
      action: 'save',
      candidate: {
        label: name(r),
        mission: r.mission || (r.kepid ? 'Kepler' : 'LOCAL'),
        tic: r.tic,
        sector: r.sector,
        kepid: r.kepid,
        period: m.period,
        epoch: m.epoch,
        duration: m.duration,
        depth: m.depth,
        score: a?.advanced ?? null
      }
    });
    toast('Aday kaydedildi.');
  } catch (e) {
    toast(e.message);
  }
}
async function updateSaved(i) {
  const c = state.workspace?.candidates[i];
  if (!c) return;
  try {
    await api('/api/workspace', {
      action: 'update',
      id: c.id,
      status: $('#status-' + i).value,
      notes: $('#notes-' + i).value
    });
    await loadWorkspace();
    toast('Aday güncellendi.');
  } catch (e) {
    toast(e.message);
  }
}
async function openSaved(i, view = 'lab') {
  const c = state.workspace?.candidates[i];
  if (!c) return;
  try {
    let d;
    if (c.mission === 'TESS' && c.tic)
      d = await api('/api/tess/curve?' + new URLSearchParams({ tic: c.tic, sector: c.sector }));
    else if (c.mission === 'TESS' && c.ra != null && c.dec != null)
      d = await api('/api/autonomy/ffi', { ra: c.ra, dec: c.dec, sector: c.sector });
    else if (c.kepid) d = await api('/api/curve?kic=' + encodeURIComponent(c.kepid));
    else throw Error('Yerel CSV dosyasını yeniden yükleyin.');
    const points = prepare(d.points);
    state.custom = {
      ...c,
      points,
      sourceUrl: d.source,
      koi_period: c.period,
      koi_time0bk: c.epoch,
      koi_duration: c.duration,
      koi_depth: c.depth * 1e6
    };
    state.curve = points;
    state.labError = '';
    navigate(view);
  } catch (e) {
    toast(e.message);
  }
}
async function configureJob() {
  try {
    await api('/api/automation', {
      action: 'configure',
      config: {
        targets: $('#jobTargets').value.split(/[\s,]+/),
        hour: Number($('#jobHour').value),
        minScore: Number($('#jobScore').value),
        enabled: $('#jobEnabled').checked
      }
    });
    await loadWorkspace();
    toast('Tarama ayarları kaydedildi.');
  } catch (e) {
    toast(e.message);
  }
}
async function controlJob(action) {
  try {
    await api('/api/automation', { action });
    await loadWorkspace();
    toast(action === 'start' ? 'Tarama başlatıldı.' : 'Durdurma istendi.');
  } catch (e) {
    toast(e.message);
  }
}
const workspacePoll = setInterval(async () => {
  if (state.view !== 'automation') return;
  try {
    const w = await api('/api/workspace');
    state.workspace = w;
    const el = $('#jobStatus');
    if (el) el.innerHTML = jobStatusHTML();
  } catch {}
}, 5000);
workspacePoll.unref?.();
let discoveryTask = null;
function discoveryFor(r = current()) {
  if (!state.discoveries.has(r)) {
    const star = starFor(r),
      coord = v => (v != null && Number.isFinite(+v) ? String(+v) : '');
    state.discoveries.set(r, {
      tic: r.tic,
      mission: r.mission || (r.kepid ? 'Kepler' : 'LOCAL'),
      draft: {
        ra: coord(star?.ra),
        dec: coord(star?.dec),
        aperture: '21',
        periods: '1, 3, 8',
        depths: '500, 1500, 5000',
        repeats: '2',
        lat: '',
        lon: '',
        start: new Date().toISOString().slice(0, 10),
        days: '7',
        minAlt: '30',
        sunAlt: '-12',
        targetMag: '',
        limitMag: '',
        precisionPpm: '',
        cadenceMinutes: '',
        periodError: '',
        epochError: '',
        mcmcSteps: '2000'
      },
      results: {},
      errors: {},
      vet: null,
      initialized: false
    });
  }
  return state.discoveries.get(r);
}
function discoveryPage() {
  const r = current(),
    d = discoveryFor(r),
    opts = state.rows.map((v, i) => [i, name(v)]);
  if (state.custom) opts.unshift([-1, name(state.custom)]);
  return discoveryHTML(d, {
    label: name(r),
    options: selectHTML('discoveryTarget', opts, selectedIndex()),
    workspace: state.workspace,
    busy: discoveryTask?.kind || false
  });
}
async function loadDiscovery() {
  const r = current(),
    d = discoveryFor(r);
  if (d.initialized) return;
  d.initialized = true;
  try {
    const points = await getCurve(r),
      m = meta(r);
    d.vet = vet(points, m.period, m.epoch, m.duration);
  } catch (e) {
    d.errors.vet = e.message;
  }
  if (state.view === 'discovery' && current() === r) render();
}
function cancelDiscovery() {
  if (!discoveryTask) return;
  discoveryTask.controller.abort();
  discoveryTask.worker?.terminate();
  discoveryTask.reject?.(Error('İşlem durduruldu.'));
}
function editDiscovery(key, value) {
  const d = discoveryFor();
  if (d.draft[key] === value) return;
  d.draft[key] = value;
  d.saved = false;
  const invalidate = ['ra', 'dec'].includes(key)
    ? ['catalog', 'gaia', 'plan']
    : key === 'aperture'
      ? ['gaia']
      : [
            'lat',
            'lon',
            'start',
            'days',
            'minAlt',
            'sunAlt',
            'targetMag',
            'limitMag',
            'precisionPpm',
            'cadenceMinutes',
            'periodError',
            'epochError'
          ].includes(key)
        ? ['plan']
        : key === 'mcmcSteps'
          ? ['mcmc']
          : [];
  for (const k of invalidate) delete d.results[k];
  const dirty = $('#discoveryDirty');
  if (invalidate.length && dirty) dirty.hidden = false;
}
async function runDiscovery(kind) {
  if (discoveryTask) return;
  const r = current(),
    d = discoveryFor(r),
    m = meta(r),
    draft = d.draft;
  const task = { kind, controller: new AbortController() };
  discoveryTask = task;
  d.running = true;
  d.errors[kind] = '';
  d.saved = false;
  d.progress = kind === 'grid' ? 'Izgara hazırlanıyor…' : '';
  if (kind !== 'save' && kind !== 'coordinates') delete d.results[kind];
  render();
  const call = (path, body) => api('/api/discovery/' + path, body, task.controller.signal);
  const coordinates = async () => {
    if ((draft.ra === '' || draft.dec === '') && d.tic) {
      const v = await call('coordinates', { tic: d.tic });
      draft.ra = String(v.ra);
      draft.dec = String(v.dec);
    }
    const ra = Number(draft.ra),
      dec = Number(draft.dec);
    if (
      draft.ra === '' ||
      draft.dec === '' ||
      !Number.isFinite(ra) ||
      !Number.isFinite(dec) ||
      ra < 0 ||
      ra >= 360 ||
      Math.abs(dec) > 90
    )
      throw Error('Geçerli RA ve Dec girin.');
    return { ra, dec };
  };
  try {
    if (kind === 'coordinates') {
      if (!d.tic) throw Error('TIC kimliği gerekli.');
      const v = await call('coordinates', { tic: d.tic });
      draft.ra = String(v.ra);
      draft.dec = String(v.dec);
      for (const k of ['catalog', 'gaia', 'plan']) delete d.results[k];
    } else if (kind === 'catalog' || kind === 'gaia') {
      const c = await coordinates();
      d.results[kind] = await call(kind, { ...c, tic: d.tic, period: m.period, aperture: Number(draft.aperture) });
    } else if (kind === 'fit') {
      const points = await getCurve(r),
        stride = Math.max(1, Math.ceil(points.length / 25000));
      d.results.fit = await call('fit', {
        points: points.filter((_, i) => i % stride === 0),
        period: m.period,
        epoch: m.epoch,
        duration: m.duration
      });
    } else if (kind === 'grid') {
      const parse = (s, min, max) =>
        [
          ...new Set(
            String(s)
              .split(',')
              .map(x => Number(x.trim()))
          )
        ].filter(x => Number.isFinite(x) && x >= min && x <= max);
      const periods = parse(draft.periods, 0.5, 20),
        depths = parse(draft.depths, 100, 50000).map(x => x / 1e6),
        repeats = Number(draft.repeats);
      if (
        !periods.length ||
        periods.length > 4 ||
        !depths.length ||
        depths.length > 4 ||
        !Number.isInteger(repeats) ||
        repeats < 1 ||
        repeats > 5
      )
        throw Error('En fazla dört periyot ve dört derinlik, 1–5 tekrar girin.');
      const points = maskTransit(await getCurve(r), m.period, m.epoch, m.duration),
        stride = Math.max(1, Math.ceil(points.length / 6000));
      if (task.controller.signal.aborted) throw Error('İşlem durduruldu.');
      d.results.grid = await new Promise((resolve, reject) => {
        if (points.length < 30) return reject(Error('Yeterli ölçüm yok.'));
        const w = (task.worker = new Worker('/worker.js', { type: 'module' }));
        task.reject = reject;
        w.onmessage = ({ data }) => {
          if (data.progress) {
            d.progress = 'Deneme ' + data.progress + ' / ' + data.total;
            const el = $('#gridProgress');
            if (el) el.textContent = d.progress;
            return;
          }
          w.terminate();
          data.error ? reject(Error(data.error)) : resolve(data.result);
        };
        w.onerror = () => reject(Error('Izgara iş parçacığı durdu.'));
        w.postMessage({
          type: 'grid',
          points: points.filter((_, i) => i % stride === 0),
          periods,
          depths,
          repeats,
          options: { minPeriod: 0.5, maxPeriod: 20 }
        });
      });
    } else if (kind === 'plan') {
      if (d.mission === 'LOCAL') throw Error('Yerel CSV için BJD zaman sistemi bilinmiyor.');
      const c = await coordinates();
      if (draft.lat === '' || draft.lon === '' || !draft.start)
        throw Error('Gözlem konumu ve başlangıç tarihi gerekli.');
      const optional = k => (draft[k] === '' ? null : Number(draft[k]));
      d.results.plan = await call('plan', {
        ...c,
        lat: +draft.lat,
        lon: +draft.lon,
        start: draft.start,
        days: +draft.days,
        minAlt: +draft.minAlt,
        sunAlt: +draft.sunAlt,
        period: m.period,
        epoch: m.epoch,
        duration: m.duration,
        mission: d.mission,
        depth: m.depth,
        targetMag: optional('targetMag'),
        limitMag: optional('limitMag'),
        precisionPpm: optional('precisionPpm'),
        cadenceMinutes: optional('cadenceMinutes'),
        periodError: optional('periodError'),
        epochError: optional('epochError')
      });
    } else if (['tls', 'mcmc', 'ttv', 'modshift'].includes(kind)) {
      const points = await getCurve(r),
        stride = Math.max(1, Math.ceil(points.length / 25000));
      // Average groups instead of dropping points, so no photometry is discarded.
      const sample =
        stride === 1
          ? points
          : Array.from({ length: Math.ceil(points.length / stride) }, (_, i) => {
              const g = points.slice(i * stride, (i + 1) * stride);
              return [g.reduce((s, v) => s + v[0], 0) / g.length, g.reduce((s, v) => s + v[1], 0) / g.length];
            });
      const star = starFor(r) || {};
      const body = { points: sample, period: m.period, epoch: m.epoch, duration: m.duration, depth: m.depth };
      if (kind === 'tls')
        Object.assign(body, {
          minPeriod: 0.5,
          maxPeriod: Math.min(20, (sample.at(-1)[0] - sample[0][0]) / 2),
          radius: star.radius ?? null,
          mass: star.mass ?? null
        });
      const exposureMinutes = d.mission === 'Kepler' ? 29.4 : 2;
      if (kind === 'mcmc')
        Object.assign(body, { steps: Number(draft.mcmcSteps) || 2000, radius: star.radius ?? null, exposureMinutes });
      if (kind === 'ttv') body.exposureMinutes = exposureMinutes;
      d.results[kind] = await call(kind, body);
      if (kind === 'ttv' && d.results.ttv.periodError != null) {
        // Linear-ephemeris errors from timing feed the observation planner.
        draft.periodError = String(d.results.ttv.periodError);
        draft.epochError = String(d.results.ttv.epochError);
        delete d.results.plan;
      }
    } else if (kind === 'exofop') {
      if (!d.tic) throw Error('ExoFOP yalnızca TIC kimliği olan TESS hedefleri için kullanılabilir.');
      d.results.exofop = await call('exofop', { tic: d.tic });
    } else if (kind === 'save') {
      const candidate = {
        label: name(r),
        mission: d.mission,
        tic: r.tic,
        sector: r.sector,
        kepid: r.kepid,
        period: m.period,
        epoch: m.epoch,
        duration: m.duration,
        depth: m.depth,
        score: state.labCache.get(r)?.advanced ?? null
      };
      await api(
        '/api/workspace',
        { action: 'assessment', candidate, assessment: { ...d.results, vet: d.vet } },
        task.controller.signal
      );
      d.saved = true;
      await loadWorkspace();
      toast('İnceleme kaydedildi.');
    }
  } catch (e) {
    d.errors[kind] = task.controller.signal.aborted ? 'İşlem durduruldu.' : e.message;
  } finally {
    task.worker?.terminate();
    discoveryTask = null;
    d.progress = '';
    d.running = false;
    if (state.view === 'discovery') render();
  }
}
function researchPage() {
  const r = current(),
    a = state.labCache.get(r);
  const options = state.rows.map((v, i) => [i, name(v)]);
  if (state.custom) options.unshift([-1, name(state.custom)]);
  return (
    pageHead('Araştırma araçları', 'Geçiş sinyalini farklı ölçütlerle inceleyin.') +
    '<div class="toolbar" style="margin-bottom:16px">' +
    selectHTML('labTarget', options, selectedIndex()) +
    '</div>' +
    (a
      ? '<div class="toolbar" style="margin-bottom:16px"><button class="btn primary" data-action="save-candidate">Adayı kaydet</button></div>' +
        labHTML(
          r,
          a,
          state.multi?.target === r ? state.multi : [],
          state.validation?.target === r ? state.validation : {}
        ) +
        (r.mission === 'TESS' ? sectorCompareHTML(r) : '')
      : '<div class="notice">' + (state.labError || 'Araştırma verileri hazırlanıyor…') + '</div>')
  );
}
function sectorCompareHTML(r) {
  const c = state.comparison?.target === r ? state.comparison : null;
  return (
    '<section class="panel lab-card" style="margin-top:16px"><h2>Sektör tutarlılığı</h2><p class="panel-description">Aynı efemerisi en fazla üç TESS sektöründe karşılaştırın.</p>' +
    '<button class="btn ghost" style="margin-top:10px" data-action="compare-sectors" ' +
    (c?.running ? 'disabled' : '') +
    '>' +
    (c?.running ? 'Sektörler inceleniyor…' : 'Sektörleri karşılaştır') +
    '</button>' +
    (c?.error ? '<p class="lab-note">' + esc(c.error) + '</p>' : '') +
    (c?.items?.length
      ? '<div class="table-wrap"><table><thead><tr><th>Sektör</th><th>Geçiş</th><th>Derinlik</th></tr></thead><tbody>' +
        c.items
          .map(
            v =>
              '<tr><td>' +
              v.sector +
              '</td><td>' +
              v.events +
              '</td><td>' +
              fmt(v.depth === null ? null : v.depth * 100, 3) +
              ' %</td></tr>'
          )
          .join('') +
        '</tbody></table></div>'
      : '') +
    '<p class="lab-note">Sektörler arasında yıldız etkinliği ve ölçüm koşulları farklı olabilir.</p></section>'
  );
}
async function compareSectors() {
  const r = current();
  if (r.mission !== 'TESS') return;
  const c = { target: r, running: true, items: [] };
  state.comparison = c;
  render();
  try {
    const res = await fetch('/api/tess/search?' + new URLSearchParams({ tic: r.tic, live: '1' })),
      d = await res.json();
    if (!res.ok) throw Error(d.error || 'Sektör listesi alınamadı.');
    const sectors = [r.sector, ...d.sectors.filter(s => s !== r.sector)].slice(0, 3),
      m = meta(r);
    for (const sector of sectors) {
      const response = await fetch('/api/tess/curve?' + new URLSearchParams({ tic: r.tic, sector })),
        data = await response.json();
      if (!response.ok) continue;
      const v = vet(prepare(data.points), m.period, m.epoch, m.duration);
      const depths = [v.odd, v.even].filter(x => x !== null);
      c.items.push({
        sector,
        events: v.events,
        depth: depths.length ? depths.reduce((a, b) => a + b, 0) / depths.length : null
      });
    }
    if (c.items.length < 2) c.error = 'Karşılaştırma için ikinci sektör bulunamadı.';
  } catch (e) {
    c.error = e.message;
  } finally {
    c.running = false;
    if (state.view === 'lab' && current() === r) render();
  }
}
async function loadLab() {
  const r = current();
  if (!state.research || state.labCache.has(r)) return;
  try {
    const points = await getCurve(r);
    const a = analyze(r, points, state.research.model, starFor(r), state.research.advanced);
    state.labCache.set(r, a);
    state.labError = '';
  } catch (e) {
    state.labError = e.message;
  }
  if (state.view === 'lab' && current() === r) render();
}
async function multiSearch() {
  const r = current(),
    a = state.labCache.get(r);
  if (!a || state.busy) return;
  state.busy = true;
  const m = meta(r),
    s = { target: r, running: true, items: [] };
  state.multi = s;
  render();
  try {
    let points = await getCurve(r);
    points = maskTransit(points, m.period, m.epoch, m.duration);
    for (let i = 0; i < 2; i++) {
      const result = await scanInWorker(
        points.filter((_, j) => j % Math.max(1, Math.ceil(points.length / 12000)) === 0),
        { minPeriod: 0.5, maxPeriod: 20 }
      );
      s.items.push(result);
      points = maskTransit(points, result.period, result.epoch, result.duration);
    }
  } catch (e) {
    s.error = e.message;
  } finally {
    s.running = false;
    state.busy = false;
    if (state.view === 'lab' && current() === r) render();
  }
}
function reportAction(print) {
  const r = current(),
    a = state.labCache.get(r);
  if (!a) return;
  const body = reportHTML({ ...r, label: name(r), sourceUrl: r.sourceUrl || state.sources.get(String(r.kepid)) }, a);
  if (print) {
    $('#printArea')?.remove();
    const area = document.createElement('div');
    area.id = 'printArea';
    area.innerHTML = body;
    document.body.append(area);
    window.print();
  } else {
    const html =
      '<!doctype html><html lang="tr"><meta charset="utf-8"><title>OrbitScope raporu</title><style>body{font:15px system-ui;max-width:760px;margin:40px auto;color:#222}td,th{padding:8px;text-align:left;border-bottom:1px solid #ccc}table{border-collapse:collapse;width:100%}</style>' +
      body +
      '</html>';
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })),
      link = document.createElement('a');
    link.href = url;
    link.download = 'orbitscope-rapor.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
function modelScore(r) {
  const m = meta(r);
  return classify(state.research?.model, m.period, m.depth, m.duration) ?? 0;
}
function filtered() {
  const rows = state.rows.filter(r => (name(r) + ' ' + r.kepid).toLowerCase().includes(state.search.toLowerCase()));
  return state.rank && state.research ? rows.sort((a, b) => modelScore(b) - modelScore(a)) : rows;
}
function scanPage() {
  return (
    pageHead('Aday taraması', 'Işık eğrilerinde düzenli parlaklık düşüşlerini arayın.') +
    '<section class="scan-grid"><article class="panel form-panel"><div class="stat-icon">' +
    icon('radar') +
    '</div><h2 style="margin-top:14px">Kepler hedefini tara</h2>' +
    '<p>Arşivdeki bir hedefin gerçek ışık eğrisinde kaba bir kutu geçiş araması çalıştırın.</p><label for="scanTarget">Hedef</label>' +
    selectHTML(
      'scanTarget',
      state.rows.map((v, i) => [i, name(v)]),
      state.selected
    ) +
    scanFields('catalog') +
    '<button class="btn primary" data-scan="catalog">' +
    icon('radar') +
    'Taramayı başlat</button></article>' +
    '<article class="panel form-panel"><div class="stat-icon cyan">' +
    icon('upload') +
    '</div><h2 style="margin-top:14px">CSV yükle</h2>' +
    '<p>Zamanı gün cinsinden ve pozitif akıyı içeren bir CSV dosyası seçin. Sütun adları time ve flux olabilir.</p>' +
    '<label for="csvFile">Işık eğrisi dosyası</label><input type="file" id="csvFile" accept=".csv,.txt,text/csv">' +
    scanFields('csv') +
    '<button class="btn primary" data-scan="csv">' +
    icon('radar') +
    'CSV’yi tara</button></article></section>' +
    '<section class="panel form-panel" style="margin-top:16px"><h2>Katalog taraması</h2><p>Listelenen Kepler hedeflerini varsayılan 0,5–20 gün aralığında topluca tarayın.</p><div id="batchPanel">' +
    batchHTML() +
    '</div></section>' +
    '<div class="notice" style="margin-top:16px">Tarama, dönem ve faz boyunca kutu biçimli düşüşleri karşılaştırır. Sonuç bir ön elemedir. Yıldız değişkenliği ve çift yıldızlar benzer sinyaller oluşturabilir.</div>'
  );
}
function batchHTML() {
  const b = state.batch;
  if (!b) return '<button class="btn ghost" data-action="batch-start">' + icon('radar') + 'Kataloğu tara</button>';
  const progress =
    '<p>' + b.done + ' / ' + b.total + ' hedef tamamlandı' + (b.cancelled ? ' · Durduruldu' : '') + '</p>';
  const action = b.running
    ? '<button class="btn ghost" data-action="batch-cancel">' + icon('close') + 'Taramayı durdur</button>'
    : '<button class="btn ghost" data-action="batch-start">' + icon('refresh') + 'Yeniden tara</button>';
  const results = [...b.results].sort((a, c) => c.result.snr - a.result.snr);
  return (
    progress +
    action +
    (results.length
      ? '<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Hedef</th><th>Bulunan periyot</th><th>Tarama skoru</th><th></th></tr></thead><tbody>' +
        results
          .map(
            (v, i) =>
              '<tr><td><strong>' +
              esc(v.label) +
              '</strong></td><td>' +
              fmt(v.result.period) +
              ' gün</td><td>' +
              fmt(v.result.snr, 1) +
              '</td><td><button class="btn ghost small" data-batch-result="' +
              b.results.indexOf(v) +
              '">Grafik ' +
              icon('right') +
              '</button></td></tr>'
          )
          .join('') +
        '</tbody></table></div>'
      : '') +
    (b.errors.length ? '<p>' + b.errors.length + ' hedef taranamadı.</p>' : '')
  );
}
function updateBatch() {
  const panel = $('#batchPanel');
  if (panel) panel.innerHTML = batchHTML();
}
async function runBatch() {
  if (state.busy || state.batch?.running) return;
  const b = { running: true, cancelled: false, done: 0, total: state.rows.length, results: [], errors: [] };
  state.batch = b;
  state.busy = true;
  let next = 0;
  updateBatch();
  const work = async () => {
    while (!b.cancelled && next < b.total) {
      const source = state.rows[next++];
      try {
        const points = await getCurve(source);
        const stride = Math.max(1, Math.ceil(points.length / 12000));
        const result = await scanInWorker(
          points.filter((_, i) => i % stride === 0),
          { minPeriod: 0.5, maxPeriod: 20 }
        );
        if (!b.cancelled) {
          b.results.push({ result, label: name(source), points, source });
          state.history.unshift({ label: name(source), result, date: new Date().toISOString(), kepid: source.kepid });
        }
      } catch (e) {
        b.errors.push({ target: name(source), error: e.message });
      }
      b.done++;
      updateBatch();
    }
  };
  await Promise.all([work(), work()]);
  state.history = state.history.slice(0, 50);
  try {
    localStorage.setItem('orbitscope-history', JSON.stringify(state.history));
  } catch {}
  b.running = false;
  state.busy = false;
  updateBatch();
  toast(b.cancelled ? 'Katalog taraması durduruldu.' : 'Katalog taraması tamamlandı.');
}
function scanFields(id) {
  return (
    '<div class="scan-form"><div><label for="min-' +
    id +
    '">En kısa periyot (gün)</label><input type="number" id="min-' +
    id +
    '" min=".3" step=".1" value="0.5"></div><div><label for="max-' +
    id +
    '">En uzun periyot (gün)</label><input type="number" id="max-' +
    id +
    '" min=".4" step=".1" value="20"></div></div>'
  );
}
function historyPage() {
  return (
    pageHead('Analiz geçmişi', 'Bu tarayıcıda çalıştırılan yerel analizler.') +
    '<section class="panel"><div class="table-head"><h2>Son taramalar</h2></div>' +
    (state.history.length
      ? state.history
          .map(
            (h, i) =>
              '<div class="history-item"><div><strong>' +
              esc(h.label) +
              '</strong><small>' +
              esc(new Date(h.date).toLocaleString('tr-TR')) +
              ' · ' +
              fmt(h.result.period) +
              ' gün · SNR ' +
              fmt(h.result.snr, 1) +
              '</small></div><button class="btn ghost small" data-history="' +
              i +
              '">Sonuç ' +
              icon('right') +
              '</button></div>'
          )
          .join('')
      : '<div class="empty">Henüz tarama yapılmadı.</div>') +
    '</section>'
  );
}
function render() {
  chartObserver?.disconnect();
  planetObserver?.disconnect();
  stopOrbit?.();
  stopOrbit = null;
  nav();
  const main = $('#main');
  if (!state.rows.length) {
    main.innerHTML = '<div class="empty">Katalog yükleniyor…</div>';
    return;
  }
  main.innerHTML = {
    overview,
    scan: scanPage,
    archive,
    history: historyPage,
    tess: tessPage,
    lab: researchPage,
    workspace: workspacePage,
    automation: automationPage,
    discovery: discoveryPage,
    autonomy: autonomy.html,
    science3: science3.html,
    science4: science4.html,
    sky: () => (state.research ? skyHTML(skyTargets()) : '<div class="notice">Gökyüzü verileri yükleniyor…</div>')
  }[state.view]();
  if (state.view === 'overview') {
    drawPlanet();
    drawChart();
    const planet = $('#planet');
    if (planet) {
      planetObserver = new ResizeObserver(() => drawPlanet());
      planetObserver.observe(planet.parentElement);
    }
    if (state.curve) attachChart();
    else loadSelected();
  }
  if (state.view === 'lab') {
    const a = state.labCache.get(current());
    if (a) {
      drawPeriod($('#periodPlot'), a.periods);
      stopOrbit = orbitController($('#orbitPlot'));
      drawPixels(state.validation?.target === current() ? state.validation.pixels : null);
    } else if (state.research && !state.labError) loadLab();
  }
  if (state.view === 'sky' && state.research) drawSky($('#skyPlot'), skyTargets(), openSky);
  if (state.view === 'discovery') loadDiscovery();
}
function openSky(i) {
  const target = skyTargets()[i];
  if (!target) return;
  if (target.mission === 'Kepler') {
    selectTarget(target.index);
    return;
  }
  navigate('tess');
  searchTess(String(target.tic));
}
async function getCurve(r) {
  if (r.points) return r.points;
  const id = String(r.kepid);
  if (!state.cache.has(id)) {
    const response = await fetch('/api/curve?kic=' + encodeURIComponent(id));
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Işık eğrisi alınamadı.');
    state.cache.set(id, prepare(data.points));
    state.sources.set(id, data.source);
  }
  return state.cache.get(id);
}
async function loadSelected() {
  const r = current();
  try {
    const p = await getCurve(r);
    if (current() !== r) return;
    state.curve = p;
    if (state.view === 'overview') {
      drawChart();
      attachChart();
    }
  } catch (e) {
    if (current() === r && state.view === 'overview') {
      drawChart(e.message);
      toast(e.message);
    }
  }
}
function canvasSize(canvas) {
  if (!canvas) return null;
  const { width: w, height: h } = canvas.getBoundingClientRect();
  if (!w || !h) return null;
  const d = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * d);
  canvas.height = Math.round(h * d);
  const ctx = canvas.getContext('2d');
  ctx.scale(d, d);
  return { ctx, w, h };
}
function drawChart(error = '') {
  const canvas = $('#lightChart'),
    size = canvasSize(canvas);
  if (!size) return;
  const { ctx, w, h } = size,
    r = current(),
    m = meta(r);
  if (!state.curve || error) {
    ctx.fillStyle = '#8993aa';
    ctx.font = '12px Segoe UI';
    ctx.textAlign = 'center';
    ctx.fillText(error || 'Işık eğrisi yükleniyor…', w / 2, h / 2);
    return;
  }
  const phase = state.mode === 'phase';
  let points = state.curve.map(([t, f]) => [phase ? fold(t, m.period, m.epoch) * 24 : t, f]);
  let lo, hi;
  if (phase) {
    const half = Math.min(m.period * 12, Math.max(m.duration * 3.5, 3));
    lo = -half;
    hi = half;
  } else {
    lo = points[0][0];
    hi = points.at(-1)[0];
  }
  points = points.filter(([x]) => x >= lo && x <= hi);
  if (!points.length) return;
  const ys = points.map(p => p[1]).sort((a, b) => a - b);
  let bottom = ys[Math.floor((ys.length - 1) * 0.015)],
    top = ys[Math.ceil((ys.length - 1) * 0.985)];
  bottom = Math.min(bottom, 1 - m.depth * 1.15);
  top = Math.max(top, 1);
  const pad = Math.max((top - bottom) * 0.14, 0.00015);
  bottom -= pad;
  top += pad;
  const l = 54,
    rr = w - 13,
    t = 20,
    b = h - 31;
  const X = x => l + ((x - lo) / (hi - lo)) * (rr - l),
    Y = y => b - ((y - bottom) / (top - bottom)) * (b - t);
  ctx.font = '10px Segoe UI';
  ctx.fillStyle = '#8994ad';
  ctx.textAlign = 'left';
  ctx.fillText('Bağıl akı', 8, 11);
  ctx.save();
  ctx.beginPath();
  ctx.rect(l, t, rr - l, b - t);
  ctx.clip();
  const band = (a, z) => {
    ctx.fillStyle = '#8662ed22';
    ctx.fillRect(X(a), t, X(z) - X(a), b - t);
    ctx.strokeStyle = '#9472ed66';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(X(a), t);
    ctx.lineTo(X(a), b);
    ctx.moveTo(X(z), t);
    ctx.lineTo(X(z), b);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (phase) band(-m.duration / 2, m.duration / 2);
  else {
    const start = Math.ceil((lo - m.epoch) / m.period);
    for (let e = m.epoch + start * m.period; e <= hi; e += m.period) band(e - m.duration / 48, e + m.duration / 48);
  }
  ctx.restore();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#262d40';
  ctx.fillStyle = '#8792a9';
  ctx.font = '10px Segoe UI';
  for (let i = 0; i <= 4; i++) {
    const y = bottom + ((top - bottom) * i) / 4,
      py = Y(y);
    ctx.beginPath();
    ctx.moveTo(l, py);
    ctx.lineTo(rr, py);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(y.toFixed(3), l - 7, py + 3);
  }
  for (let i = 0; i <= 4; i++) {
    const x = lo + ((hi - lo) * i) / 4,
      px = X(x);
    ctx.beginPath();
    ctx.moveTo(px, t);
    ctx.lineTo(px, b);
    ctx.stroke();
    ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
    ctx.fillText(phase ? fmt(x, 1) + ' sa' : fmt(x, 0), px, b + 15);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#73809b';
  ctx.fillText(
    phase
      ? 'Geçiş merkezine göre saat'
      : r.mission === 'TESS'
        ? 'TESS zamanı (BTJD)'
        : r.kepid
          ? 'Kepler zamanı (BKJD)'
          : 'Zaman (gün)',
    (l + rr) / 2,
    h - 3
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(l, t, rr - l, b - t);
  ctx.clip();
  ctx.fillStyle = '#67d5e7a8';
  const stride = Math.max(1, Math.floor(points.length / 4500));
  for (let i = 0; i < points.length; i += stride) {
    const [x, y] = points[i];
    ctx.beginPath();
    ctx.arc(X(x), Y(y), phase ? 1.75 : 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const n = phase ? 60 : Math.min(220, Math.floor((rr - l) / 3)),
    sums = new Float64Array(n),
    counts = new Uint32Array(n);
  for (const [x, y] of points) {
    const k = Math.min(n - 1, Math.floor(((x - lo) / (hi - lo)) * n));
    if (k >= 0) {
      sums[k] += y;
      counts[k]++;
    }
  }
  ctx.beginPath();
  let started = false;
  for (let k = 0; k < n; k++) {
    let sum = 0,
      count = 0;
    for (let j = Math.max(0, k - 1); j <= Math.min(n - 1, k + 1); j++) {
      sum += sums[j];
      count += counts[j];
    }
    if (!count) continue;
    const px = X(lo + ((k + 0.5) / n) * (hi - lo)),
      py = Y(sum / count);
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#ad93ff';
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#9c7bff';
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.restore();
  canvas.onmousemove = e => {
    const rect = canvas.getBoundingClientRect(),
      x = lo + ((e.clientX - rect.left - l) / (rr - l)) * (hi - lo);
    const tip = $('#chartTip');
    if (!tip || x < lo || x > hi) return;
    let nearest = points[0];
    for (const p of points) if (Math.abs(p[0] - x) < Math.abs(nearest[0] - x)) nearest = p;
    tip.textContent = (phase ? fmt(nearest[0], 2) + ' sa' : fmt(nearest[0], 2)) + ' · ' + nearest[1].toFixed(4);
    tip.style.display = 'block';
    tip.style.left = Math.max(0, Math.min(w - 150, e.clientX - rect.left + 8)) + 'px';
    tip.style.top = '4px';
  };
  canvas.onmouseleave = () => {
    const tip = $('#chartTip');
    if (tip) tip.style.display = 'none';
  };
}
function attachChart() {
  const c = $('#lightChart');
  if (!c) return;
  chartObserver?.disconnect();
  chartObserver = new ResizeObserver(() => drawChart());
  chartObserver.observe(c.parentElement);
}
let globe;
function hash(x, y, z) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const a = Math.floor(x),
    b = Math.floor(y),
    c = Math.floor(z);
  let u = x - a,
    v = y - b,
    w = z - c;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  const mix = (p, q, t) => p + (q - p) * t;
  return mix(
    mix(mix(hash(a, b, c), hash(a + 1, b, c), u), mix(hash(a, b + 1, c), hash(a + 1, b + 1, c), u), v),
    mix(mix(hash(a, b, c + 1), hash(a + 1, b, c + 1), u), mix(hash(a, b + 1, c + 1), hash(a + 1, b + 1, c + 1), u), v),
    w
  );
}
function makeGlobe() {
  const n = 280,
    c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d'),
    im = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const nx = (x - n / 2) / (n / 2 - 3),
        ny = (y - n / 2) / (n / 2 - 3),
        r2 = nx * nx + ny * ny;
      if (r2 > 1) continue;
      const nz = Math.sqrt(1 - r2),
        i = (y * n + x) * 4;
      const warp = noise3(nx * 3 + 8, ny * 3 + 5, nz * 3 + 2);
      let f = 0,
        amp = 0.53,
        freq = 1;
      for (let k = 0; k < 5; k++) {
        f += amp * noise3(nx * 4 * freq + 13, ny * 9 * freq + warp * 2.5, nz * 4 * freq + 5);
        amp *= 0.49;
        freq *= 2;
      }
      const bands = Math.sin(ny * 36 + warp * 12 + nx * 2) * 0.09;
      const texture = Math.max(0, Math.min(1, (f + bands - 0.25) * 1.8));
      const light = Math.max(0, nx * -0.63 + ny * -0.48 + nz * 0.58);
      const rim = Math.pow(1 - nz, 3) * Math.max(0, -nx * 0.7 - ny * 0.4 + 0.2);
      const purple = (ny + 1) / 2;
      const base = [65 + texture * 115 + purple * 20, 66 + texture * 94, 126 + texture * 116];
      im.data[i] = Math.min(255, base[0] * (0.12 + light * 1.1) + rim * 73);
      im.data[i + 1] = Math.min(255, base[1] * (0.14 + light * 1.1) + rim * 132);
      im.data[i + 2] = Math.min(255, base[2] * (0.21 + light * 1.1) + rim * 160);
      im.data[i + 3] = 255;
    }
  ctx.putImageData(im, 0, 0);
  return c;
}
function drawPlanet() {
  const c = $('#planet'),
    size = canvasSize(c);
  if (!size) return;
  const { ctx, w, h } = size,
    cx = w * 0.52,
    cy = h * 0.5,
    r = h * 0.46;
  const bg = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.62);
  bg.addColorStop(0, '#252344');
  bg.addColorStop(0.48, '#14182d');
  bg.addColorStop(1, '#0b1020');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  let seed = 24631;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 65; i++) {
    const x = rand() * w,
      y = rand() * h,
      s = rand();
    ctx.fillStyle = 'rgba(198,209,255,' + (0.16 + s * 0.55) + ')';
    ctx.beginPath();
    ctx.arc(x, y, s > 0.95 ? 1.15 : 0.25 + s * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.36);
  ctx.strokeStyle = '#a190e863';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.85, r * 0.56, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.shadowBlur = 19;
  ctx.shadowColor = '#7971f6a0';
  if (!globe) globe = makeGlobe();
  ctx.drawImage(globe, cx - r, cy - r, 2 * r, 2 * r);
  ctx.restore();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.36);
  ctx.strokeStyle = '#a79bfa88';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.85, r * 0.56, 0, 0, Math.PI);
  ctx.stroke();
  ctx.restore();
}
let pending = null;
function scanInWorker(points, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('/worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.result);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(Error('Tarama iş parçacığı başlatılamadı.'));
    };
    worker.postMessage({ points, options });
  });
}
function showModal(title, body, actions = '') {
  $('#modalRoot').innerHTML =
    '<div class="overlay"><section class="modal" role="dialog" aria-modal="true" aria-label="' +
    esc(title) +
    '"><div class="modal-head"><h2>' +
    esc(title) +
    '</h2><button class="icon-btn" data-action="close" aria-label="Kapat">' +
    icon('close') +
    '</button></div>' +
    body +
    '<div class="modal-actions">' +
    actions +
    '</div></section></div>';
  $('#modalRoot .icon-btn').focus();
}
function closeModal() {
  $('#modalRoot').innerHTML = '';
}
function detail() {
  const r = current(),
    source = r.sourceUrl || state.sources.get(String(r.kepid));
  showModal(
    name(r),
    '<p>' +
      (r.mission === 'TESS'
        ? 'TESS · TIC ' + esc(r.tic) + ' · Sektör ' + esc(r.sector)
        : r.label
          ? 'Yerel tarama sonucu. Sinyal doğrulama gerektirir.'
          : r.kepid
            ? 'NASA Exoplanet Archive · KOI aday kaydı, KIC ' + esc(r.kepid) + '.'
            : 'Yerel tarama sonucu.') +
      '</p>' +
      metrics(r) +
      '<div class="notice">' +
      (r.label ? 'Tarama skoru kaba bir sinyal ölçüsüdür.' : 'Model SNR, sinyalin gücüne ilişkin bir ölçüdür.') +
      ' Gezegen doğrulaması için ek inceleme gerekir.</div>' +
      (source
        ? '<p><a class="source-link" href="' +
          esc(source) +
          '" target="_blank" rel="noreferrer">FITS kaynağını aç ↗</a></p>'
        : ''),
    '<button class="btn ghost" data-action="close">Kapat</button><button class="btn primary" data-action="scan-current">' +
      icon('radar') +
      'Taramayı çalıştır</button>'
  );
}
function selectTarget(i) {
  if (!state.rows[i]) return;
  state.selected = i;
  state.custom = null;
  state.labError = '';
  state.curve = state.cache.get(String(state.rows[i].kepid)) || null;
  state.view = 'overview';
  closeModal();
  render();
}
function navigate(view) {
  if (!navs.some(v => v[0] === view)) return;
  state.view = view;
  closeModal();
  render();
  window.scrollTo(0, 0);
  if (['workspace', 'automation', 'discovery'].includes(view)) loadWorkspace();
  if (view === 'autonomy')
    autonomy.refresh().then(() => {
      if (!autoConfigLoaded) {
        autonomy.syncConfig();
        autoConfigLoaded = true;
      }
      if (state.view === 'autonomy') render();
    });
  if (view === 'science3')
    science3.refresh().then(() => {
      if (state.view === 'science3') render();
    });
  if (view === 'science4')
    science4.refresh().then(() => {
      if (state.view === 'science4') render();
    });
}
const science4Poll = setInterval(async () => {
  if (state.view !== 'science4' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if ((await science4.refresh()) && state.view === 'science4') render();
}, 5000);
science4Poll.unref?.();
const science3Poll = setInterval(async () => {
  if (state.view !== 'science3' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const changed = await science3.refresh();
  if (state.view === 'science3' && changed) render();
}, 5000);
science3Poll.unref?.();
let autoConfigLoaded = false;
let autoNeedsRender = false;
const autoPoll = setInterval(async () => {
  if (state.view !== 'autonomy') return;
  const before = JSON.stringify([autonomy.state.state?.job, autonomy.state.status, autonomy.state.triJob?.status]);
  await autonomy.refresh();
  if (state.view !== 'autonomy') return;
  const after = JSON.stringify([autonomy.state.state?.job, autonomy.state.status, autonomy.state.triJob?.status]);
  if (before !== after) autoNeedsRender = true;
  if (autoNeedsRender && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    autoNeedsRender = false;
    render();
  }
}, 5000);
autoPoll.unref?.();
function resultModal(result, label) {
  const row = {
    label,
    koi_period: result.period,
    koi_duration: result.duration,
    koi_depth: result.depth * 1e6,
    koi_model_snr: result.snr,
    koi_time0bk: result.epoch
  };
  showModal(
    'Tarama sonucu',
    '<p>' +
      esc(label) +
      ' için bulunan en güçlü kutu geçiş eşleşmesi.</p>' +
      metrics(row) +
      (result.nullSnr != null
        ? '<p>Bu yıldızın null SNR değeri (ters çevrilmiş eğri) ' +
          fmt(result.nullSnr, 1) +
          ' · oran ' +
          fmt(result.snr / result.nullSnr, 2) +
          '</p>' +
          (result.snr < 1.5 * result.nullSnr
            ? '<div class="notice">SNR, bu yıldızın null değerinin 1,5 katından düşük. TESS deneyinde bu eşiğin altındaki tespitlerin çoğu yanlış periyottu.</div>'
            : '')
        : '') +
      '<div class="notice">Bu değer kaba arama skorudur. Yanlış alarm olasılığı hesaplanmadı. Periyot katları ve yıldız etkinliği kontrol edilmelidir.</div>',
    '<button class="btn ghost" data-action="close">Kapat</button>' +
      (pending
        ? '<button class="btn primary" data-action="result-chart">Grafiği aç ' + icon('right') + '</button>'
        : '')
  );
}
async function runScan(kind) {
  if (state.busy) return;
  state.busy = true;
  const buttons = [...document.querySelectorAll('[data-scan], [data-action="scan-current"]')];
  buttons.forEach(b => (b.disabled = true));
  try {
    let points,
      label,
      source,
      field = kind === 'current' ? '' : kind;
    const minPeriod = field ? Number($('#min-' + field)?.value) : 0.5;
    const maxPeriod = field ? Number($('#max-' + field)?.value) : 20;
    if (!Number.isFinite(minPeriod) || !Number.isFinite(maxPeriod) || minPeriod < 0.3 || maxPeriod <= minPeriod)
      throw Error('Geçerli bir periyot aralığı girin.');
    if (kind === 'csv') {
      const file = $('#csvFile')?.files[0];
      if (!file) throw Error('Önce bir CSV dosyası seçin.');
      if (file.size > 15 * 1024 * 1024) throw Error('Dosya boyutu 15 MB sınırını aşıyor.');
      points = prepare(parseLightCurve(await file.text()));
      label = file.name.replace(/\.[^.]+$/, '');
      source = null;
    } else {
      source = kind === 'catalog' ? state.rows[Number($('#scanTarget').value)] : current();
      if (!source) throw Error('Bir hedef seçin.');
      points = await getCurve(source);
      label = name(source);
    }
    toast('Geçiş araması çalışıyor…');
    await new Promise(resolve => setTimeout(resolve, 30));
    const stride = Math.max(1, Math.ceil(points.length / 12000));
    const result = await scanInWorker(
      points.filter((_, i) => i % stride === 0),
      { minPeriod, maxPeriod }
    );
    pending = { result, label, points, source };
    state.history.unshift({ label, result, date: new Date().toISOString(), kepid: source?.kepid || null });
    state.history = state.history.slice(0, 50);
    try {
      localStorage.setItem('orbitscope-history', JSON.stringify(state.history));
    } catch {}
    resultModal(result, label);
  } catch (e) {
    toast(e.message || 'Tarama tamamlanamadı.');
  } finally {
    state.busy = false;
    buttons.forEach(b => (b.disabled = false));
  }
}
function openResult() {
  if (!pending) return;
  const { result: r, label, points, source } = pending;
  state.custom = {
    label: label + ' · Tarama',
    points,
    kepid: source?.kepid,
    mission: source?.mission || (!source ? 'LOCAL' : undefined),
    tic: source?.tic,
    sector: source?.sector,
    star: source?.star,
    sourceUrl: source?.sourceUrl,
    koi_period: r.period,
    koi_duration: r.duration,
    koi_depth: r.depth * 1e6,
    koi_model_snr: r.snr,
    koi_time0bk: r.epoch
  };
  state.curve = points;
  state.mode = 'phase';
  state.labError = '';
  navigate('overview');
}
async function refreshCatalog(button) {
  button.disabled = true;
  try {
    const response = await fetch('/api/catalog?live=1'),
      data = await response.json();
    if (!response.ok || !data.rows?.length) throw Error(data.error || 'NASA kataloğu alınamadı.');
    state.rows = data.rows;
    state.ready = data.ready || 0;
    state.selected = 0;
    state.custom = null;
    state.curve = null;
    state.search = '';
    render();
    toast('NASA kataloğu güncellendi.');
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
  }
}
function exportCsv() {
  const keys = [
    'kepoi_name',
    'kepid',
    'koi_disposition',
    'koi_period',
    'koi_duration',
    'koi_depth',
    'koi_prad',
    'koi_model_snr',
    'koi_time0bk'
  ];
  const content = [
    keys.join(','),
    ...filtered().map(r => keys.map(k => '"' + String(r[k] ?? '').replace(/"/g, '""') + '"').join(','))
  ].join('\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'orbitscope-koi.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener('click', e => {
  const b = e.target.closest('button,a');
  if (!b) {
    if (e.target.classList.contains('overlay')) closeModal();
    return;
  }
  if (b.matches('.brand')) {
    e.preventDefault();
    navigate('overview');
    return;
  }
  if (b.dataset.nav) {
    navigate(b.dataset.nav);
    return;
  }
  if (b.dataset.target !== undefined) {
    selectTarget(Number(b.dataset.target));
    return;
  }
  if (b.dataset.mode) {
    state.mode = b.dataset.mode;
    render();
    return;
  }
  if (b.dataset.scan) {
    runScan(b.dataset.scan);
    return;
  }
  if (b.dataset.tessRow !== undefined) {
    searchTess(String(state.research.toi[Number(b.dataset.tessRow)].tid));
    return;
  }
  if (b.dataset.batchResult !== undefined) {
    pending = state.batch?.results[Number(b.dataset.batchResult)];
    if (pending) openResult();
    return;
  }
  if (b.dataset.discoveryOpen !== undefined) {
    openSaved(Number(b.dataset.discoveryOpen), 'discovery');
    return;
  }
  if (b.dataset.action?.startsWith('auto-')) {
    autonomy.action(b.dataset.action.slice(5), current());
    return;
  }
  if (b.dataset.action?.startsWith('s3-')) {
    science3.action(b.dataset.action.slice(3), b);
    return;
  }
  if (b.dataset.action?.startsWith('s4-')) {
    science4.action(b.dataset.action.slice(3), b);
    return;
  }
  if (b.dataset.history !== undefined) {
    const h = state.history[Number(b.dataset.history)];
    pending = null;
    if (h) resultModal(h.result, h.label);
    return;
  }
  switch (b.dataset.action) {
    case 'close':
      closeModal();
      break;
    case 'detail':
      detail();
      break;
    case 'scan-current':
      runScan('current');
      break;
    case 'result-chart':
      openResult();
      break;
    case 'refresh':
      refreshCatalog(b);
      break;
    case 'export':
      exportCsv();
      break;
    case 'batch-start':
      runBatch();
      break;
    case 'batch-cancel':
      if (state.batch) {
        state.batch.cancelled = true;
        updateBatch();
      }
      break;
    case 'tess-search':
      searchTess($('#ticInput').value.trim());
      break;
    case 'tess-live':
      searchTess($('#ticInput').value.trim(), true);
      break;
    case 'tess-open':
      openTess();
      break;
    case 'multi':
      multiSearch();
      break;
    case 'sky-open':
      openSky(Number($('#skySelect').value));
      break;
    case 'print-report':
      reportAction(true);
      break;
    case 'download-report':
      reportAction(false);
      break;
    case 'rank':
      state.rank = !state.rank;
      render();
      break;
    case 'tess-refresh':
      refreshTess(b);
      break;
    case 'compare-sectors':
      compareSectors();
      break;
    case 'inject':
    case 'astropy':
    case 'pixels':
      runValidation(b.dataset.action);
      break;
    case 'cancel-validation':
      cancelValidation();
      break;
    case 'save-candidate':
      saveCurrent();
      break;
    case 'save-note':
      updateSaved(Number(b.dataset.index));
      break;
    case 'open-saved':
      openSaved(Number(b.dataset.index));
      break;
    case 'automation-config':
      configureJob();
      break;
    case 'automation-start':
    case 'automation-stop':
      controlJob(b.dataset.action.slice(11));
      break;
    case 'discover-cancel':
      cancelDiscovery();
      break;
    case 'discover-coordinates':
    case 'discover-catalog':
    case 'discover-gaia':
    case 'discover-fit':
    case 'discover-grid':
    case 'discover-plan':
    case 'discover-save':
    case 'discover-tls':
    case 'discover-mcmc':
    case 'discover-ttv':
    case 'discover-modshift':
    case 'discover-exofop':
      runDiscovery(b.dataset.action.slice(9));
      break;
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'targetSelect') {
    const i = Number(e.target.value);
    if (i === -1 && state.custom) {
      state.curve = state.custom.points;
      render();
    } else selectTarget(i);
  }
  if (e.target.id === 'sectorSelect') state.tess.sector = Number(e.target.value);
  if (e.target.id === 'labTarget') {
    const i = Number(e.target.value);
    if (i !== -1) {
      selectTarget(i);
      navigate('lab');
    }
  }
  if (e.target.id === 'discoveryTarget') {
    const i = Number(e.target.value);
    if (i !== -1) {
      selectTarget(i);
      navigate('discovery');
    }
  }
});
document.addEventListener('input', e => {
  autonomy.update(e.target);
  science3.update(e.target);
  science4.update(e.target);
  if (e.target.id === 'archiveSearch') {
    state.search = e.target.value;
    $('#archiveTable').innerHTML = tableHTML(filtered());
  }
  if (e.target.dataset?.draft && state.view === 'discovery') editDiscovery(e.target.dataset.draft, e.target.value);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});
$('#sourceIcon').innerHTML = icon('archive');
$('#crumbIcon').innerHTML = icon('home');
nav();
render();
try {
  const response = await fetch('/api/catalog'),
    data = await response.json();
  if (!response.ok || !data.rows?.length) throw Error('Katalog yüklenemedi.');
  state.rows = data.rows;
  state.ready = data.ready || 0;
  render();
} catch (e) {
  $('#main').innerHTML =
    '<div class="notice">Katalog yüklenemedi. Sunucunun çalıştığını kontrol edip sayfayı yenileyin.</div>';
}
try {
  const res = await fetch('/api/research'),
    data = await res.json();
  if (!res.ok) throw Error('Araştırma verileri yüklenemedi.');
  state.research = data;
  if (['lab', 'sky', 'tess', 'archive', 'discovery'].includes(state.view)) render();
} catch (e) {
  state.labError = e.message;
  toast(e.message);
}
