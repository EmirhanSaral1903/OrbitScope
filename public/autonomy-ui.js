import { prepare } from './science.js';
import { fieldGrid } from './autonomy-core.js';
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const fmt = (v, n = 3) =>
  v == null || !Number.isFinite(+v) ? '—' : (+v).toLocaleString('tr-TR', { maximumFractionDigits: n });
const field = (s, k, label, type = 'number', extra = '') =>
  '<label>' +
  label +
  '<input data-auto="' +
  k +
  '" type="' +
  type +
  '" value="' +
  esc(s.draft[k]) +
  '" ' +
  extra +
  '></label>';
const btn = (a, label, busy) =>
  '<button class="btn ghost" data-action="auto-' + a + '" ' + (busy ? 'disabled' : '') + '>' + label + '</button>';
const card = (n, title, desc, body) =>
  '<section class="panel lab-card discovery-card"><div class="discovery-heading"><span class="step-num">' +
  n +
  '</span><h2>' +
  title +
  '</h2></div><p class="panel-description">' +
  desc +
  '</p>' +
  body +
  '</section>';
const table = (h, rows) =>
  '<div class="table-wrap"><table><thead><tr>' +
  h.map(v => '<th>' + v + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>';
function plot(points) {
  if (!points?.length) return '';
  const p = points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 800)) === 0),
    xs = p.map(v => v[0]),
    ys = p.map(v => v[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    ss = [...ys].sort((a, b) => a - b),
    lo = ss[Math.floor(ss.length * 0.02)],
    hi = ss[Math.floor(ss.length * 0.98)];
  return (
    '<svg class="fit-plot" viewBox="0 0 480 170" role="img" aria-label="Işık eğrisi"><path d="M30 10V140H460" stroke="#526079" fill="none"/><g fill="#65d5e7">' +
    p
      .map(
        ([x, y]) =>
          '<circle cx="' +
          (30 + (430 * (x - x0)) / (x1 - x0 || 1)).toFixed(1) +
          '" cy="' +
          (140 - 125 * Math.max(0, Math.min(1, (y - lo) / (hi - lo || 1)))).toFixed(1) +
          '" r="1.4"/>'
      )
      .join('') +
    '</g><text x="245" y="162" text-anchor="middle" fill="#aab4c9" font-size="11">Zaman (BTJD)</text></svg>'
  );
}
export function autonomyController({ api, render, toast }) {
  const s = {
    draft: {
      tic: '88863718',
      sectors: '34',
      ra: '122.580465',
      dec: '-5.513852',
      sector: '34',
      ffiList: '34, 7',
      period: '1.9316462',
      epoch: '2230.747478',
      duration: '3.166',
      samples: '10000',
      targets: '88863718:34',
      hour: '2',
      enabled: false,
      radius: '.07'
    },
    state: null,
    benchmark: null,
    status: null,
    busy: '',
    error: '',
    results: {},
    snapshot: null
  };
  const refresh = async () => {
    try {
      const d = await api('/api/autonomy');
      s.state = d.state;
      s.benchmark = d.benchmark;
      s.status = d.benchmarkStatus;
      const previous = s.triJob?.finished;
      s.triJob = d.triceratops;
      if (s.triJob?.status === 'complete' && s.triJob.finished !== previous) {
        const label = 'TIC ' + s.triJob.input.tic;
        s.snapshot = {
          ...(s.snapshot?.label === label ? s.snapshot : {}),
          label,
          triceratops: s.triJob.result,
          ephemeris: s.triJob.input
        };
      }
    } catch (e) {
      s.error = e.message;
    }
  };
  const update = el => {
    if (el.dataset?.auto) s.draft[el.dataset.auto] = el.type === 'checkbox' ? el.checked : el.value;
  };
  const call = (a, b = {}) => api('/api/autonomy/' + a, b);
  const sectors = () =>
    String(s.draft.sectors).trim()
      ? String(s.draft.sectors)
          .split(',')
          .map(v => Number(v.trim()))
      : [];
  const tess = () => ({ mode: 'tess', tic: s.draft.tic.trim(), sectors: sectors() });
  const ffi = () => ({ mode: 'ffi', ra: s.draft.ra, dec: s.draft.dec, sector: s.draft.sector });
  async function action(a, current) {
    if (a === 'grid-fields') {
      try {
        const fields = fieldGrid(s.draft.ra, s.draft.dec, s.draft.sector, s.draft.radius);
        const existing = s.draft.targets
          .split(/\r?\n/)
          .map(v => v.trim())
          .filter(Boolean);
        const lines = [...new Set([...existing, ...fields])];
        if (lines.length > 20) throw Error('Hedef listesi 20 satırı aşıyor.');
        s.draft.targets = lines.join('\n');
        toast(fields.length + ' alan hedef listesine eklendi.');
        render();
      } catch (e) {
        toast(e.message);
      }
      return;
    }
    if (a === 'use-current') {
      if (current?.mission !== 'TESS' || !current.tic) {
        toast('Önce bir TESS hedefi açın.');
        return;
      }
      Object.assign(s.draft, {
        tic: String(current.tic),
        sectors: String(current.sector),
        period: String(current.koi_period),
        epoch: String(current.koi_time0bk),
        duration: String(current.koi_duration)
      });
      render();
      return;
    }
    if (s.busy) return;
    s.busy = a;
    s.error = '';
    render();
    try {
      if (a === 'benchmark') {
        s.status = await call('benchmark');
      } else if (a === 'sectors') {
        s.results.sectors = await call('ffi-sectors', ffi());
      } else if (a === 'ffi') {
        const r = await call('ffi', ffi());
        r.points = prepare(r.points);
        s.results.ffi = r;
        s.snapshot = {
          label: 'FFI ' + s.draft.ra + ', ' + s.draft.dec,
          source: r.source,
          method: r.method,
          points: r.points
        };
      } else if (a === 'field') {
        const r = await call('field', ffi());
        s.results.field = r;
        s.snapshot = { label: 'FFI alanı ' + s.draft.ra + ', ' + s.draft.dec, source: r.source, analysis: r };
      } else if (['multi', 'single', 'ffi-multi', 'ffi-single'].includes(a)) {
        const fromFfi = a.startsWith('ffi-'),
          kind = fromFfi ? a.slice(4) : a;
        const target = fromFfi ? { ...ffi(), sectors: s.draft.ffiList.split(',').map(v => Number(v.trim())) } : tess();
        const r = await call(kind, target);
        s.results[kind] = r;
        const { points, ...analysis } = r;
        s.snapshot = {
          label: fromFfi ? 'FFI ' + s.draft.ra + ', ' + s.draft.dec : 'TIC ' + s.draft.tic,
          source: r.sectors,
          analysis,
          points
        };
      } else if (a === 'triceratops') {
        s.triJob = await call(a, {
          tic: s.draft.tic.trim(),
          sectors: sectors(),
          period: +s.draft.period,
          epoch: +s.draft.epoch,
          duration: +s.draft.duration,
          samples: +s.draft.samples
        });
      } else if (a === 'configure') {
        await call('configure', {
          targets: s.draft.targets
            .split(/\r?\n/)
            .map(v => v.trim())
            .filter(Boolean),
          hour: +s.draft.hour,
          enabled: s.draft.enabled
        });
        toast('Keşif hattı ayarları kaydedildi.');
      } else if (a === 'start' || a === 'resume' || a === 'stop') {
        await call(a === 'stop' ? 'stop' : 'start', { resume: a === 'resume' });
      } else if (a === 'report') {
        const res = await fetch('/api/autonomy/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot: s.snapshot || { label: 'OrbitScope 2.0' } })
        });
        if (!res.ok) throw Error((await res.json()).error || 'Rapor oluşturulamadı.');
        const url = URL.createObjectURL(await res.blob()),
          link = document.createElement('a');
        link.href = url;
        link.download = 'orbitscope-research.zip';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (['benchmark', 'configure', 'start', 'resume', 'stop', 'triceratops'].includes(a)) await refresh();
    } catch (e) {
      s.error = e.message;
      toast(e.message);
    } finally {
      s.busy = '';
      render();
    }
  }
  function html() {
    const d = s.draft,
      b = s.benchmark,
      m = b?.metrics,
      j = s.state?.job,
      c = s.state?.config,
      busy = !!s.busy;
    return (
      '<div class="page-head"><div><h1>OrbitScope 2.0</h1><p>Otonom keşif ve bilimsel doğrulama çalışma alanı.</p></div></div>' +
      (s.error ? '<div class="notice">' + esc(s.error) + '</div>' : '') +
      (busy ? '<div class="notice">İşlem sürüyor · ' + esc(s.busy) + '</div>' : '') +
      '<section class="panel lab-card"><h2>TESS hedefi</h2><div class="discovery-fields">' +
      field(s, 'tic', 'TIC', 'text') +
      field(s, 'sectors', 'Sektörler', 'text') +
      field(s, 'period', 'Periyot (gün)', 'number', 'step="any"') +
      field(s, 'epoch', 'Merkez (BTJD)', 'number', 'step="any"') +
      field(s, 'duration', 'Süre (saat)', 'number', 'step="any"') +
      '</div>' +
      btn('use-current', 'Açık TESS hedefini kullan', busy) +
      '</section>' +
      '<div class="lab-grid discovery-grid" style="margin-top:16px">' +
      card(
        1,
        'Kör doğrulama',
        'Eğitim yıldızlarından ayrılmış gerçek Kepler örneklerinde sabit tarama ve eleme ölçütleri.',
        btn('benchmark', 'Doğrulamayı çalıştır', busy || s.status?.status === 'running') +
          (s.status?.status === 'running' ? '<p>' + s.status.done + ' / ' + s.status.total + '</p>' : '') +
          (s.status?.error ? '<p class="notice">' + esc(s.status.error) + '</p>' : '') +
          (m
            ? '<p>' +
              m.total +
              ' örnek · Doğruluk ' +
              fmt(m.accuracy * 100, 1) +
              ' % · Duyarlılık ' +
              fmt(m.recall * 100, 1) +
              ' %</p>' +
              '<p>TP ' +
              m.tp +
              ' · FP ' +
              m.fp +
              ' · TN ' +
              m.tn +
              ' · FN ' +
              m.fn +
              ' · Periyot geri bulma ' +
              m.periodRecovered +
              '</p>' +
              (m.intervals?.recall
                ? '<p class="lab-note">Duyarlılık %95 aralığı ' +
                  fmt(m.intervals.recall[0] * 100, 1) +
                  '–' +
                  fmt(m.intervals.recall[1] * 100, 1) +
                  ' %</p>'
                : '') +
              '<p class="lab-note">Yüksek sinyalli küçük seçki. Katalog etiketleri değerlendirmede kullanılır.</p>'
            : '')
      ) +
      card(
        2,
        'TESS FFI kesitleri',
        'MAST TESSCut üzerinden 9 × 9 piksel kesit ve açıklık fotometrisi.',
        '<div class="discovery-fields">' +
          field(s, 'ra', 'RA (°)', 'number', 'step="any"') +
          field(s, 'dec', 'Dec (°)', 'number', 'step="any"') +
          field(s, 'sector', 'Sektör') +
          field(s, 'ffiList', 'Birleşik sektörler', 'text') +
          '</div>' +
          btn('sectors', 'Sektörleri bul', busy) +
          btn('ffi', 'Kesiti çıkar', busy) +
          btn('field', 'Alandaki yıldızları tara', busy) +
          btn('ffi-single', 'FFI tek geçiş ara', busy) +
          btn('ffi-multi', 'FFI sektörlerini birleştir', busy) +
          (s.results.field
            ? table(
                ['RA', 'Dec', 'Periyot', 'Ön eleme'],
                s.results.field.stars.map(v => [
                  fmt(v.ra, 6),
                  fmt(v.dec, 6),
                  fmt(v.found?.period, 5),
                  v.error ? esc(v.error) : v.assessment.candidate ? 'Aday' : 'İncelenmeli'
                ])
              )
            : '') +
          (s.results.sectors
            ? '<p>Sektörler ' + s.results.sectors.sectors.map(v => v.sector).join(', ') + '</p>'
            : '') +
          (s.results.ffi
            ? '<p>' +
              s.results.ffi.points.length +
              ' ölçüm · ' +
              s.results.ffi.aperturePixels +
              ' açıklık pikseli</p>' +
              plot(s.results.ffi.points)
            : '')
      ) +
      card(
        3,
        'TRICERATOPS',
        'TESS verisiyle senaryo olasılıkları, FPP ve yakın kaynak FPP hesabı.',
        '<div class="discovery-fields">' +
          field(s, 'samples', 'Monte Carlo örnekleri', 'number', 'min="10000" max="200000" step="10000"') +
          '</div>' +
          btn('triceratops', 'TRICERATOPS çalıştır', busy || s.triJob?.status === 'running') +
          (s.triJob?.status === 'running' ? '<p>Hesaplama sürüyor · TIC ' + esc(s.triJob.input.tic) + '</p>' : '') +
          (s.triJob?.error ? '<p class="notice">' + esc(s.triJob.error) + '</p>' : '') +
          (s.triJob?.status === 'interrupted'
            ? '<p class="notice">Sunucu yeniden başladığı için hesaplama kesildi.</p>'
            : '') +
          (s.triJob?.result
            ? '<p>TIC ' +
              esc(s.triJob.input.tic) +
              ' · FPP ' +
              fmt(s.triJob.result.fpp, 4) +
              ' · NFPP ' +
              fmt(s.triJob.result.nfpp, 4) +
              '</p>' +
              table(
                ['Senaryo', 'Olasılık'],
                s.triJob.result.scenarios.slice(0, 20).map(v => [esc(v.scenario), fmt(v.prob, 4)])
              )
            : '') +
          '<p class="lab-note">Ağ ve ayrı Python ortamı gerekir. Sonuç tek Monte Carlo çalışmasına dayanır.</p>'
      ) +
      card(
        4,
        'Tek geçiş araması',
        'Tekil düşüşleri sektör bazında arar. Tek geçişten kesin periyot çıkarılmaz.',
        btn('single', 'Tek geçişleri ara', busy) +
          (s.results.single
            ? '<p>' +
              (s.results.single.isolated
                ? 'Tekil sinyal adayı bulundu.'
                : 'Yalnızca bir olay koşulunu sağlayan hedef bulunamadı.') +
              '</p>' +
              table(
                ['Sektör', 'BTJD', 'Süre (sa)', 'Derinlik'],
                s.results.single.singles.flatMap(v =>
                  v.events.map(e => [v.sector, fmt(e.epoch, 5), fmt(e.duration), fmt(e.depth * 100, 3) + ' %'])
                )
              )
            : '')
      ) +
      card(
        5,
        'Çok sektörlü analiz',
        'Sektörleri zaman ekseninde birleştirir ve ortak BLS araması yapar.',
        btn('multi', 'Birleşik taramayı çalıştır', busy) +
          (s.results.multi
            ? '<p>Periyot ' +
              fmt(s.results.multi.found.period, 6) +
              ' gün · Skor ' +
              fmt(s.results.multi.found.snr, 1) +
              '</p>' +
              plot(s.results.multi.points)
            : '')
      ) +
      card(
        6,
        'Otonom keşif hattı',
        'Veri indirme, tarama, eleme ve aday kaydı. Zamanlama varsayılan olarak kapalıdır.',
        '<label>Hedefler<textarea data-auto="targets" rows="4">' +
          esc(d.targets) +
          '</textarea></label>' +
          '<p class="lab-note">Her satıra TIC:34,35, FFI:RA,Dec,sektör veya FIELD:RA,Dec,sektör yazın.</p>' +
          '<div class="discovery-fields">' +
          field(s, 'radius', 'Alan yarıçapı (°)', 'number', 'step="any" min=".01" max=".13"') +
          '</div>' +
          btn('grid-fields', 'FFI alanlarını listeye ekle', busy) +
          '<div class="discovery-fields">' +
          field(s, 'hour', 'Yerel saat', 'number', 'min="0" max="23"') +
          '<label><input type="checkbox" data-auto="enabled" ' +
          (d.enabled ? 'checked' : '') +
          '> Günlük etkin</label></div>' +
          btn('configure', 'Ayarları kaydet', busy) +
          btn('start', 'Başlat', busy || j?.status === 'running') +
          btn('resume', 'Sürdür', busy || !['interrupted', 'stopped', 'error'].includes(j?.status)) +
          btn('stop', 'Durdur', busy || j?.status !== 'running') +
          (j
            ? '<p>' +
              esc(j.status) +
              ' · ' +
              j.done +
              ' / ' +
              j.targets.length +
              ' · ' +
              esc(j.stage) +
              '</p>' +
              table(
                ['Hedef', 'Sonuç'],
                j.results.map(v => [
                  esc(v.target.tic || 'FFI ' + v.target.ra),
                  esc(
                    v.error ||
                      (v.field ? v.field.stars.length + ' alan hedefi' : 'P ' + fmt(v.found?.period, 5) + ' gün')
                  )
                ])
              )
            : '') +
          '<p class="lab-note">Sunucu açıkken çalışır. Durdurma hedef tamamlandığında uygulanır.</p>'
      ) +
      card(
        7,
        'Bilimsel yayın paketi',
        'Son analiz, ölçüm CSV’si, grafik, doğrulama ve hat sonuçlarını ZIP olarak indirir.',
        btn('report', 'Araştırma paketini indir', busy) +
          '<p class="lab-note">Son analiz · ' +
          esc(s.snapshot?.label || 'Henüz yok') +
          '. Paket ön inceleme raporudur.</p>'
      ) +
      '</div>'
    );
  }
  function syncConfig() {
    const c = s.state?.config;
    if (c)
      Object.assign(s.draft, {
        targets: c.targets.length ? c.targets.join('\n') : s.draft.targets,
        hour: String(c.hour),
        enabled: c.enabled
      });
  }
  return { html, action, update, refresh, syncConfig, state: s };
}
