const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const num = (v, n = 2) => (v == null ? '—' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: n }));
const table = (heads, rows) =>
  '<div class="table-wrap"><table><thead><tr>' +
  heads.map(h => '<th>' + esc(h) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>';
export function science4Controller({ api, render, toast }) {
  let state = null,
    error = '',
    posterior = null,
    busy = false;
  const draft = {
    targets: '88863718',
    min: '10',
    max: '300',
    density: '1.408',
    duration: '4',
    depth: 1000,
    epoch: '2987.95',
    eccentric: true
  };
  async function refresh() {
    try {
      const next = await api('/api/science4');
      const changed = JSON.stringify(next) !== JSON.stringify(state) || !!error;
      state = next;
      error = '';
      return changed;
    } catch (e) {
      error = e.message;
      return true;
    }
  }
  function update(el) {
    if (el.dataset?.s4) draft[el.dataset.s4] = el.type === 'checkbox' ? el.checked : el.value;
  }
  async function action(a) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (a === 'refresh') await refresh();
      if (a === 'campaign') {
        const targets = draft.targets
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(Boolean)
          .map(line => {
            const [tic, sectorList, ra, dec] = line.split('|').map(v => v.trim());
            return {
              tic,
              sectors: sectorList ? sectorList.split(',').map(Number) : null,
              ...(ra && dec ? { ra: +ra, dec: +dec } : {}),
              density: +draft.density
            };
          });
        await api('/api/science4/campaign', { targets, minPeriod: +draft.min, maxPeriod: +draft.max, vet: true });
        await refresh();
        toast('Keşif kampanyası başlatıldı.');
      }
      if (a === 'single') {
        posterior = await api('/api/science4/single', {
          duration: +draft.duration,
          depth: +draft.depth / 1e6,
          epoch: +draft.epoch,
          density: +draft.density,
          maxPeriod: +draft.max,
          eccentric: !!draft.eccentric
        });
      }
    } catch (e) {
      error = e.message;
      toast(e.message);
    } finally {
      busy = false;
      render();
    }
  }
  function field(k, label, type = 'number', extra = '') {
    return (
      '<label>' +
      esc(label) +
      '<input data-s4="' +
      k +
      '" type="' +
      type +
      '" value="' +
      esc(draft[k]) +
      '" ' +
      extra +
      '></label>'
    );
  }
  function html() {
    const c = state?.campaign,
      inj = state?.injection;
    return (
      '<div class="page-head"><div><h1>OrbitScope 4.0</h1><p>Uzun periyot araştırması</p></div></div>' +
      (error ? '<div class="notice">' + esc(error) + '</div>' : '') +
      '<section class="panel lab-card"><h2>Çok sektörlü keşif kampanyası</h2>' +
      '<p>Her satıra TIC girin. İsteğe bağlı biçim TIC|34,61|RA|Dec. Sektörler boşsa MAST sorgulanır.</p>' +
      '<textarea data-s4="targets" rows="3">' +
      esc(draft.targets) +
      '</textarea><div class="discovery-fields">' +
      field('min', 'En kısa periyot (gün)', 'number', 'min="2" max="299"') +
      field('max', 'En uzun periyot (gün)', 'number', 'min="3" max="300"') +
      field('density', 'Yıldız yoğunluğu (g/cm³)', 'number', 'step="any"') +
      '</div>' +
      '<button class="btn ghost" data-action="s4-campaign" ' +
      (busy || c?.status === 'running' ? 'disabled' : '') +
      '>Kampanyayı başlat</button> ' +
      '<button class="btn ghost" data-action="s4-refresh">Yenile</button><p>' +
      esc(c?.status || 'idle') +
      ' · ' +
      (c?.done || 0) +
      ' / ' +
      (c?.config?.targets.length || 0) +
      ' · ' +
      esc(c?.stage) +
      '</p>' +
      (c?.reviewQueue?.length
        ? '<h3>İnceleme sırası</h3>' +
          table(
            ['TIC', 'Periyot', 'SNR', 'Uyarılar'],
            c.reviewQueue.map(q => [esc(q.tic), num(q.period, 5), num(q.snr, 1), esc(q.flags.join(' · '))])
          )
        : '<p class="lab-note">Katalogdan elenmemiş inceleme adayı yok.</p>') +
      (c?.results || [])
        .map(
          r =>
            '<div class="panel"><h3>TIC ' +
            esc(r.tic) +
            '</h3>' +
            (r.error
              ? '<p class="notice">' + esc(r.error) + '</p>'
              : '<p>Sektörler ' +
                esc(r.sectors?.map(s => s.sector).join(', ')) +
                ' · Gözlem aralığı ' +
                num(r.search?.span, 1) +
                ' gün</p>' +
                (r.errors?.length
                  ? '<p class="lab-note">Yüklenemeyen sektörler · ' +
                    esc(r.errors.map(e => e.sector + ' ' + e.error).join(' · ')) +
                    '</p>'
                  : '') +
                (r.observationWarning || r.maskWarning
                  ? '<p class="lab-note">' + esc(r.observationWarning || r.maskWarning) + '</p>'
                  : '') +
                (r.search?.alternatives?.length
                  ? table(
                      ['Periyot (gün)', 'Süre (sa)', 'SNR', 'Geçiş'],
                      r.search.alternatives.map(a => [num(a.period, 5), num(a.duration), num(a.snr, 1), a.events])
                    )
                  : '<p>Tekrarlanan sinyal bulunamadı.</p>') +
                (r.search?.signals?.length
                  ? '<p>Sinyaller (her biri bulunduktan sonra maskelenip arama tekrarlandı)</p>' +
                    table(
                      ['Sıra', 'Periyot (gün)', 'Süre (sa)', 'SNR', 'Null SNR', 'Olay kontrolü'],
                      r.search.signals.map((s, i) => [
                        i + 1,
                        num(s.period, 5),
                        num(s.duration),
                        num(s.snr, 1),
                        num(s.nullSnr, 1),
                        esc(
                          s.systematics?.error
                            ? 'yapılamadı'
                            : s.systematics
                              ? (s.systematics.systematic ? 'sistematik şüphesi ' : 'temiz ') +
                                s.systematics.flagged +
                                '/' +
                                s.systematics.events.length
                              : '—'
                        )
                      ])
                    ) +
                    '<p class="lab-note">Bilinen 30 gezegenlik testte 2. ve 3. sinyallerin çoğu bilinen bir gezegene karşılık gelmedi. SNR, null değerinin 1,5 katından düşükse veya olay kontrolü sistematik şüphesi veriyorsa sinyali güvenilir saymayın.</p>'
                  : '') +
                '<p class="lab-note">' +
                esc(r.checks?.summary?.flags?.join(' · ') || 'Kontrol sonucu yok veya uyarı yok.') +
                '</p>' +
                (r.singles?.length
                  ? table(
                      ['Olay BTJD', 'Süre (sa)', 'Olası periyot %5 / %50 / %95'],
                      r.singles.map(e => [
                        num(e.epoch, 4),
                        num(e.duration * 24),
                        esc(e.posterior?.interval?.map(v => num(v, 1)).join(' / ') || '—')
                      ])
                    )
                  : '')) +
            '</div>'
        )
        .join('') +
      '<p class="lab-note">Skorlar yanlış alarm olasılığı değildir. Eksik sektörler ve kontroller raporda belirtilir.</p></section>' +
      '<section class="panel lab-card"><h2>Tek geçiş için fiziksel aralık</h2><div class="discovery-fields">' +
      field('duration', 'Süre (saat)', 'number', 'step="any"') +
      field('depth', 'Derinlik (ppm)', 'number', 'step="any"') +
      field('epoch', 'Merkez (BTJD)', 'number', 'step="any"') +
      '<label><input type="checkbox" data-s4="eccentric" ' +
      (draft.eccentric ? 'checked' : '') +
      '> Dışmerkezlik öncülü</label></div>' +
      '<button class="btn ghost" data-action="s4-single">Aralığı hesapla</button>' +
      (posterior
        ? '<p>%5 / %50 / %95 · ' + esc(posterior.interval?.map(v => num(v, 1)).join(' / ') || '—') + ' gün</p>'
        : '') +
      '<p class="lab-note">Yoğunluk ve yörünge öncüllerine bağlıdır. Bağımsız periyot ölçümü sağlamaz.</p></section>' +
      '<section class="panel lab-card"><h2>Enjeksiyon sonuçları</h2>' +
      (inj
        ? '<p>' +
          inj.trials +
          ' deneme · ' +
          inj.hosts +
          ' yıldız</p>' +
          table(
            ['Periyot', 'Derinlik (ppm)', 'Gözlenebilir', 'Geri bulma'],
            inj.grid.map(g => [g.period, Math.round(g.depth * 1e6), g.observable, num(100 * g.rate, 1) + ' %'])
          )
        : '<p>Henüz sonuç yok.</p>') +
      '<a class="btn ghost" href="/api/science4/package" download>Bilimsel paketi indir</a></section>'
    );
  }
  return { refresh, update, action, html };
}
