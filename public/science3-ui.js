const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const pct = n => (n == null ? '—' : (100 * n).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' %');
const table = (heads, rows) =>
  '<div class="table-wrap"><table><thead><tr>' +
  heads.map(h => '<th>' + esc(h) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>';
export function science3Controller({ api, render, toast }) {
  let data = null,
    error = '',
    draft = '122.580465,-5.513852,34',
    busy = false;
  async function refresh() {
    try {
      const next = await api('/api/science3');
      const changed = JSON.stringify(next) !== JSON.stringify(data) || !!error;
      data = next;
      error = '';
      return changed;
    } catch (e) {
      error = e.message;
      return true;
    }
  }
  function update(el) {
    if (el.id === 'pilotFields') draft = el.value;
  }
  async function action(a, el) {
    if (busy) return;
    busy = true;
    try {
      if (a === 'refresh') await refresh();
      if (a === 'pilot') {
        const fields = draft
          .split(/\r?\n/)
          .filter(s => s.trim())
          .map(s => {
            const p = s.split(',').map(v => v.trim());
            if (p.length !== 3 || p.some(v => !v || !Number.isFinite(+v)))
              throw Error('Her satıra RA,Dec,sektör yazın.');
            return { ra: +p[0], dec: +p[1], sector: +p[2] };
          });
        await api('/api/science3/pilot', { fields });
        await refresh();
        toast('Keşif pilotu başlatıldı.');
      }
      if (a === 'save') {
        const id = el.dataset.id,
          card = el.closest('[data-review]');
        await api('/api/workspace', {
          action: 'update',
          id,
          status: card.querySelector('select').value,
          notes: card.querySelector('textarea').value
        });
        await refresh();
        toast('İnceleme kaydedildi.');
      }
    } catch (e) {
      error = e.message;
      toast(e.message);
    } finally {
      busy = false;
      render();
    }
  }
  function html() {
    const v = data?.validation,
      inj = data?.injection,
      p = data?.pilot;
    const rows = Object.entries(v?.methods || {}).map(([name, m]) => [
      esc(name),
      m.n,
      pct(m.precision),
      pct(m.recall),
      pct(m.falsePositiveRate)
    ]);
    const stars = (p?.results || []).flatMap(r => (r.stars || []).map(s => ({ ...s, sector: r.field.sector })));
    return (
      '<div class="page-head"><div><h1>OrbitScope 3.0</h1><p>Bağımsız doğrulama ve keşif araştırması</p></div></div>' +
      (error ? '<div class="notice">' + esc(error) + '</div>' : '') +
      '<section class="panel lab-card"><h2>TESS doğrulaması ve model karşılaştırması</h2>' +
      '<p>' +
      Number(data?.manifestCount || 0) +
      ' arşiv eğrisi · ' +
      (v ? v.counts.test + ' test, ' + v.counts.development + ' geliştirme' : 'Değerlendirme henüz yok') +
      '</p>' +
      (rows.length ? table(['Yöntem', 'Test', 'Kesinlik', 'Duyarlılık', 'Yanlış pozitif oranı'], rows) : '') +
      (v
        ? '<p class="lab-note">Periyot geri bulma ' +
          v.recovery.periodRecovered +
          ' / ' +
          v.recovery.test +
          '. Etiket sınıflandırması ve periyot geri bulma ayrı ölçülür.</p>'
        : '') +
      '</section>' +
      (data?.activity
        ? '<section class="panel lab-card"><h2>Yıldız değişkenliği deneyi</h2><p>Keşif amaçlı eşik · Duyarlılık ' +
          pct(data.activity.exploratory.recall) +
          ' · Yanlış pozitif ' +
          pct(data.activity.exploratory.falsePositiveRate) +
          '</p><p class="lab-note">Aynı test kümesinde sonradan incelendi. Otomatik elemede kullanılmıyor.</p></section>'
        : '') +
      '<section class="panel lab-card"><h2>Sinyal enjeksiyonu</h2>' +
      (inj
        ? table(
            ['Periyot (gün)', 'Derinlik (ppm)', 'Geri bulma'],
            inj.grid.map(g => [g.period, Math.round(g.depth * 1e6), pct(g.rate) + ' (' + g.recovered + '/' + g.n + ')'])
          )
        : '<p>Enjeksiyon raporu henüz üretilmedi.</p>') +
      '</section>' +
      '<section class="panel lab-card"><h2>Keşif pilotu</h2><p>Her satıra RA,Dec,sektör girin. En fazla 20 alan taranır.</p>' +
      '<textarea id="pilotFields" rows="3">' +
      esc(draft) +
      '</textarea><p><button class="btn ghost" data-action="s3-pilot" ' +
      (p?.status === 'running' ? 'disabled' : '') +
      '>Taramayı başlat</button> ' +
      '<button class="btn ghost" data-action="s3-refresh">Yenile</button></p>' +
      '<p>' +
      esc(p?.status || 'idle') +
      ' · ' +
      (p?.done || 0) +
      ' / ' +
      (p?.fields?.length || 0) +
      '</p>' +
      (stars.length
        ? table(
            ['RA', 'Dec', 'Sektör', 'Durum', 'SNR'],
            stars.map(s => [
              Number(s.ra).toFixed(5),
              Number(s.dec).toFixed(5),
              s.sector,
              esc(s.triage?.status),
              s.found?.snr == null ? '—' : Number(s.found.snr).toFixed(1)
            ])
          )
        : '') +
      '<p class="lab-note">Katalog eşleşmesi olmayan sinyaller inceleme için saklanır. Yeni gezegen doğrulaması gerektirir.</p></section>' +
      '<section class="panel lab-card"><h2>Araştırma panosu</h2>' +
      ((data?.candidates || [])
        .map(
          c =>
            '<div data-review><h3>' +
            esc(c.label) +
            '</h3><p>P ' +
            esc(c.period) +
            ' gün · ' +
            esc(c.id) +
            '</p>' +
            '<select>' +
            ['Yeni', 'İnceleniyor', 'Takip', 'Elendi']
              .map(s => '<option ' + (s === c.status ? 'selected' : '') + '>' + s + '</option>')
              .join('') +
            '</select>' +
            '<textarea rows="2">' +
            esc(c.notes) +
            '</textarea><button class="btn ghost" data-action="s3-save" data-id="' +
            esc(c.id) +
            '">Kaydet</button></div>'
        )
        .join('') || '<p>İnceleme adayı yok.</p>') +
      '</section><section class="panel lab-card"><h2>Bilimsel sonuç paketi</h2>' +
      '<a class="btn ghost" href="/api/science3/package" download>ZIP indir</a></section>'
    );
  }
  return { refresh, update, action, html };
}
