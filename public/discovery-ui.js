import { priority } from './discovery-core.js';
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const fmt = (v, n = 2) =>
  v == null || !Number.isFinite(+v) ? '—' : (+v).toLocaleString('tr-TR', { maximumFractionDigits: n });
const field = (d, key, label, type = 'number', extra = '') =>
  '<label>' +
  label +
  '<input data-draft="' +
  key +
  '" type="' +
  type +
  '" value="' +
  esc(d.draft[key]) +
  '" ' +
  extra +
  (d.running ? ' disabled' : '') +
  '></label>';
const button = (kind, label, busy) =>
  '<button class="btn ghost" data-action="discover-' +
  kind +
  '" ' +
  (busy ? 'disabled' : '') +
  '>' +
  label +
  '</button>';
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
const table = (heads, rows) =>
  '<div class="table-wrap"><table><thead><tr>' +
  heads.map(h => '<th>' + h + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>';
function curvePlot(f) {
  const ys = [...f.model, ...f.bins].map(v => v[1]),
    lo = Math.min(...ys),
    hi = Math.max(...ys),
    xmin = f.model[0][0],
    xmax = f.model.at(-1)[0];
  const X = x => 35 + ((x - xmin) / (xmax - xmin)) * 420,
    Y = y => 145 - ((y - lo) / (hi - lo || 1)) * 125;
  const line = f.model.map(([x, y]) => X(x) + ',' + Y(y)).join(' ');
  return (
    '<svg class="fit-plot" viewBox="0 0 480 180" role="img" aria-label="Fiziksel geçiş modeli ve ölçüm kutuları"><path d="M35 15V145H455" stroke="#526079" fill="none"/>' +
    '<polyline points="' +
    line +
    '" stroke="#aa92ff" stroke-width="2.5" fill="none"/>' +
    f.bins.map(([x, y]) => '<circle cx="' + X(x) + '" cy="' + Y(y) + '" r="2.7" fill="#65d5e7"/>').join('') +
    '<text x="245" y="170" text-anchor="middle" fill="#aab4c9" font-size="11">Geçiş merkezine göre saat</text></svg>'
  );
}
const pm = v => (v ? fmt(v.median, 4) + ' <small>−' + fmt(v.minus, 4) + ' / +' + fmt(v.plus, 4) + '</small>' : '—');
function advancedCard(d, r, busy, input, status) {
  const { tls, mcmc, ttv, modshift, exofop } = r;
  return card(
    '6b',
    'İleri analiz',
    'TLS araması, MCMC geçiş uydurma, geçiş zamanlaması (TTV) ve ModShift benzersizlik testi.',
    '<div class="toolbar">' +
      button('tls', 'TLS araması', busy) +
      button('mcmc', 'MCMC uydur', busy) +
      button('ttv', 'TTV / O−C', busy) +
      button('modshift', 'ModShift', busy) +
      (d.mission === 'TESS' ? button('exofop', 'ExoFOP kayıtları', busy) : '') +
      '</div>' +
      '<div class="discovery-fields">' +
      input('mcmcSteps', 'MCMC adım sayısı', 'number', 'min="500" max="20000" step="500"') +
      '</div>' +
      ['tls', 'mcmc', 'ttv', 'modshift', 'exofop'].map(status).join('') +
      (tls
        ? '<h3>TLS</h3><p>Periyot ' +
          fmt(tls.period, 5) +
          ' ± ' +
          fmt(tls.periodError, 5) +
          ' gün · SDE ' +
          fmt(tls.sde, 1) +
          ' · FAP ' +
          (tls.fap == null ? '—' : tls.fap.toExponential(1)) +
          ' · SNR ' +
          fmt(tls.snr, 1) +
          ' · Tek/çift uyumsuzluğu ' +
          fmt(tls.oddEvenMismatch, 1) +
          ' σ · ' +
          tls.distinctTransits +
          ' geçiş</p><p class="lab-note">' +
          esc(tls.note) +
          '</p>'
        : '') +
      (mcmc
        ? '<h3>MCMC</h3>' +
          table(
            ['Parametre', 'Medyan ve %68 aralık'],
            [
              ['Rp/R★', pm(mcmc.posterior.rpRs)],
              ['b', pm(mcmc.posterior.impact)],
              ['a/R★', pm(mcmc.posterior.aRs)],
              ['ρ★ (g/cm³)', pm(mcmc.posterior.stellarDensity)],
              ['T14 (saat)', pm(mcmc.posterior.t14Hours)],
              ['Periyot (gün)', pm(mcmc.posterior.period)],
              ['u1, u2', fmt(mcmc.posterior.u1.median, 2) + ', ' + fmt(mcmc.posterior.u2.median, 2)]
            ].concat(mcmc.posterior.radiusEarth ? [['Rp (R⊕)', pm(mcmc.posterior.radiusEarth)]] : [])
          ) +
          '<p class="lab-note">Kabul oranı ' +
          fmt(mcmc.acceptance, 2) +
          ' · otokorelasyon ' +
          fmt(mcmc.autocorrTime, 0) +
          ' adım · sıyırma (b+Rp/R★>1) olasılığı ' +
          fmt(mcmc.grazing * 100, 0) +
          ' %' +
          (mcmc.densityTension != null ? ' · ρ★ gerilimi ' + fmt(mcmc.densityTension, 1) + ' σ' : '') +
          '</p>' +
          (mcmc.warning ? '<div class="notice">' + esc(mcmc.warning) + '</div>' : '') +
          '<p class="lab-note">' +
          esc(mcmc.method) +
          '</p>'
        : '') +
      (ttv
        ? '<h3>Geçiş zamanlaması</h3>' +
          (ttv.warning
            ? '<div class="notice">' + esc(ttv.warning) + '</div>'
            : '<p>P = ' +
              fmt(ttv.period, 6) +
              ' ± ' +
              fmt(ttv.periodError, 6) +
              ' gün · O−C rms ' +
              fmt(ttv.rmsMinutes, 1) +
              ' dk · χ²/sd ' +
              fmt(ttv.reducedChi2, 2) +
              ' · doğrusal efemeris p = ' +
              (ttv.pValueLinear == null ? '—' : ttv.pValueLinear.toExponential(1)) +
              '</p>' +
              table(
                ['Döngü', 'O−C (dk)', 'σ (dk)'],
                ttv.transits.map(v => [v.cycle, fmt(v.ocMinutes, 1), fmt(v.errorMinutes, 1)])
              ) +
              '<p class="lab-note">' +
              esc(ttv.note) +
              '</p>')
        : '') +
      (modshift
        ? '<h3>ModShift</h3><p>Birincil ' +
          fmt(modshift.primarySigma, 1) +
          ' σ · İkincil ' +
          fmt(modshift.secondarySigma, 1) +
          ' σ (faz ' +
          fmt(modshift.secondaryPhase, 3) +
          ') · Üçüncül ' +
          fmt(modshift.tertiarySigma, 1) +
          ' σ · Pozitif ' +
          fmt(modshift.positiveSigma, 1) +
          ' σ · F_red ' +
          fmt(modshift.fRed, 2) +
          '</p>' +
          '<div class="notice">' +
          (modshift.flags.length ? modshift.flags.map(esc).join('<br>') : 'ModShift ölçütlerinde uyarı yok.') +
          '</div><p class="lab-note">' +
          esc(modshift.note) +
          '</p>'
        : '') +
      (exofop
        ? '<h3>ExoFOP</h3><p>Görüntüleme ' +
          (exofop.counts.imaging ?? '—') +
          ' · Spektroskopi ' +
          (exofop.counts.spectroscopy ?? '—') +
          ' · Yer fotometrisi ' +
          (exofop.counts.photometry ?? '—') +
          ' · Yakın yıldız eşi ' +
          (exofop.counts.companions ?? '—') +
          '</p>' +
          (exofop.confirmedPlanets ? '<p>Doğrulanmış gezegenler: ' + esc(exofop.confirmedPlanets) + '</p>' : '') +
          (exofop.tois.length
            ? '<p>TOI: ' +
              exofop.tois.map(t => esc(t.toi) + (t.disposition ? ' (' + esc(t.disposition) + ')' : '')).join(', ') +
              '</p>'
            : '') +
          '<p class="lab-note"><a href="' +
          esc(exofop.url) +
          '" target="_blank" rel="noopener">ExoFOP sayfası</a> · ' +
          esc(exofop.note) +
          '</p>'
        : '')
  );
}
export function discoveryHTML(d, { label, options, selected, workspace, busy }) {
  const r = d.results,
    active = priority({ ...r, vet: d.vet }),
    rows = workspace?.candidates || [];
  const input = (k, l, t, e) => field(d, k, l, t, e);
  const status = k => (d.errors[k] ? '<div class="notice">' + esc(d.errors[k]) + '</div>' : '');
  const cat = r.catalog,
    gaia = r.gaia,
    fit = r.fit,
    grid = r.grid,
    plan = r.plan;
  const ranked = rows.map((c, i) => ({ c, i, p: priority(c.assessment || {}) })).sort((a, b) => b.p.score - a.p.score);
  return (
    '<div class="page-head"><div><h1>Keşif merkezi</h1><p>Kaynak kontrolü, fiziksel inceleme ve gözlem hazırlığı.</p></div></div>' +
    '<div class="toolbar" style="margin-bottom:16px">' +
    options +
    '<strong>' +
    esc(label) +
    '</strong></div>' +
    (busy && busy !== 'grid' ? '<button class="btn ghost" data-action="discover-cancel">İşlemi durdur</button>' : '') +
    '<p id="discoveryDirty" class="lab-note" hidden>Ayarlar değişti. İlgili analizleri yeniden çalıştırın.</p>' +
    (d.errors.vet ? '<div class="notice">' + esc(d.errors.vet) + '</div>' : '') +
    '<section class="panel lab-card" style="margin-bottom:16px"><h2>Hedef koordinatları</h2><p class="panel-description">ICRS derece cinsinden. TIC hedeflerinde koordinatlar MAST üzerinden alınabilir.</p>' +
    '<div class="discovery-fields">' +
    input('ra', 'RA (°)', 'number', 'step="any" min="0" max="360"') +
    input('dec', 'Dec (°)', 'number', 'step="any" min="-90" max="90"') +
    '</div>' +
    '<div class="toolbar">' +
    (d.tic ? button('coordinates', 'TIC koordinatlarını getir', busy) : '') +
    '</div>' +
    status('coordinates') +
    '</section>' +
    '<div class="lab-grid discovery-grid">' +
    card(
      1,
      'NASA katalog kontrolü',
      'PSCompPars ve TOI kayıtlarında konum ve periyot eşleşmesi arar.',
      button('catalog', 'Katalogları kontrol et', busy) +
        status('catalog') +
        (cat
          ? '<p class="lab-note">' +
            (cat.complete ? 'İki katalog sorgulandı.' : 'Kataloglardan biri sorgulanamadı.') +
            ' Arama yarıçapı 5″.</p>' +
            (cat.matches.length
              ? table(
                  ['Kayıt', 'Ayrım', 'Periyot'],
                  cat.matches.map(v => [
                    esc(v.name) + ' · ' + esc(v.catalog),
                    fmt(v.arcsec) + '″',
                    v.periodMatch ? (v.periodMatch.kind === 'period' ? 'Benzer' : 'Harmonik') : 'Farklı / bilinmiyor'
                  ])
                )
              : '<p>Eşleşme bulunamadı.</p>')
          : '')
    ) +
    card(
      2,
      'Gaia komşuları',
      'Gaia DR3 G bandında yakın yıldızları ve yaklaşık ışık karışımını gösterir.',
      '<div class="discovery-fields">' +
        input('aperture', 'Açıklık (yay saniyesi)', 'number', 'min="2" max="120" step="1"') +
        '</div>' +
        button('gaia', 'Gaia’yı sorgula', busy) +
        status('gaia') +
        (gaia
          ? '<p>Yaklaşık komşu ışığı ' +
            (gaia.blend == null ? 'hesaplanamadı' : fmt(gaia.blend * 100) + ' %') +
            '</p>' +
            (gaia.target
              ? '<p class="lab-note">Hedef Gaia ' + esc(gaia.target.source_id) + '</p>'
              : '<p class="lab-note">2″ içinde hedef eşleşmesi bulunamadı.</p>') +
            table(
              ['Gaia ID', 'Ayrım', 'G'],
              gaia.neighbors.slice(0, 12).map(v => [esc(v.source_id), fmt(v.arcsec) + '″', fmt(v.phot_g_mean_mag)])
            ) +
            '<p class="lab-note">G bandı ve dairesel açıklık yaklaşımı. TESS piksel yanıtı dahil değildir.' +
            (gaia.possiblyTruncated ? ' Sonuçlar 200 kaynakla sınırlı.' : '') +
            '</p>'
          : '')
    ) +
    card(
      3,
      'Fiziksel geçiş modeli',
      'Dairesel yörünge ve sabit kenar kararmasıyla batman uyumu.',
      button('fit', 'Modeli uydur', busy) +
        status('fit') +
        (fit
          ? curvePlot(fit) +
            '<p>Rp/R★ ' +
            fmt(fit.radiusRatio, 4) +
            ' · Eğiklik ' +
            fmt(fit.inclination) +
            '°</p><p>a/R★ ' +
            fmt(fit.aOverR) +
            ' · b ' +
            fmt(fit.impact) +
            '</p>' +
            '<p class="lab-note">' +
            (fit.converged ? 'Uyum yakınsadı.' : 'Uyum yakınsamadı, sonuçları dikkatle inceleyin.') +
            ' ' +
            esc(fit.assumptions) +
            '</p>'
          : '')
    ) +
    card(
      4,
      'Yanlış pozitif incelemesi',
      'Geçiş şekli, tek/çift derinlik ve ikincil tutulma işaretlerini karşılaştırır.',
      (fit
        ? '<p>Gezegen modeli ile sabit akı ΔBIC ' +
          fmt(fit.deltaBic, 1) +
          '</p><p>Çift yıldız − gezegen BIC ' +
          fmt(fit.binaryMinusPlanet, 1) +
          '</p><p>Yamuk şekil − gezegen BIC ' +
          fmt(fit.trapezoidMinusPlanet, 1) +
          '</p>'
        : '<p class="lab-note">Önce fiziksel modeli uydurun.</p>') +
        '<p>Tek/çift farkı ' +
        fmt(d.vet?.oddEvenSigma, 1) +
        ' σ · İkincil ' +
        fmt(d.vet?.secondarySigma, 1) +
        ' σ</p>' +
        '<p class="lab-note">Dairesel, seyreltilmiş ve düzgün parlaklıklı çift yıldız modeli kullanılır. Pozitif BIC farkı gezegen modelini destekler. Yaklaşık karşılaştırma FPP sağlamaz.</p>'
    ) +
    card(
      5,
      'Enjeksiyon haritası',
      'Periyot ve derinlik ızgarasında sentetik sinyallerin geri bulunmasını ölçer.',
      '<div class="discovery-fields">' +
        input('periods', 'Periyotlar (gün)', 'text') +
        input('depths', 'Derinlikler (ppm)', 'text') +
        input('repeats', 'Tekrar', 'number', 'min="1" max="5"') +
        '</div>' +
        button('grid', 'Izgara testini çalıştır', busy) +
        (busy === 'grid' ? '<button class="btn ghost" data-action="discover-cancel">Durdur</button>' : '') +
        (d.progress ? '<p id="gridProgress">' + esc(d.progress) + '</p>' : '') +
        status('grid') +
        (grid
          ? table(
              ['Periyot', 'Derinlik', 'Geri bulma', '%95 aralık'],
              grid.map(v => [
                fmt(v.period) + ' gün',
                fmt(v.depth * 1e6, 0) + ' ppm',
                '<span class="eff-cell" style="background:rgba(101,213,231,' +
                  (0.1 + (0.55 * v.recovered) / v.total) +
                  ')">' +
                  v.recovered +
                  '/' +
                  v.total +
                  '</span>',
                fmt(v.interval[0] * 100, 0) + '–' + fmt(v.interval[1] * 100, 0) + ' %'
              ])
            )
          : '') +
        '<p class="lab-note">Bilinen geçiş maskelenir. Az tekrar geniş belirsizlik oluşturur.</p>'
    ) +
    card(
      6,
      'Gözlem planlayıcı',
      'Konumunuza göre geçiş boyunca hedef ve Güneş yüksekliğini hesaplar.',
      '<div class="discovery-fields">' +
        input('lat', 'Enlem (°)', 'number', 'step="any" placeholder="41"') +
        input('lon', 'Boylam (°)', 'number', 'step="any" placeholder="29"') +
        input('start', 'Başlangıç (UTC)', 'date') +
        input('days', 'Gün', 'number', 'min="1" max="30"') +
        input('minAlt', 'En az hedef yüksekliği', 'number') +
        input('sunAlt', 'En çok Güneş yüksekliği', 'number') +
        '</div>' +
        '<p class="lab-note">İsteğe bağlı teleskop ölçütleri. Parlaklıkları aynı fotometrik bantta girin.</p>' +
        '<div class="discovery-fields">' +
        input('targetMag', 'Hedef kadri', 'number', 'step="any"') +
        input('limitMag', 'Sınır kadri', 'number', 'step="any"') +
        input('precisionPpm', 'Ölçüm hassasiyeti (ppm)', 'number', 'min="1"') +
        input('cadenceMinutes', 'Kadans (dk)', 'number', 'min="1"') +
        '</div>' +
        '<p class="lab-note">Efemeris belirsizliği (gün). TTV analizi çalıştırılırsa doğrusal efemeris hatalarıyla doldurulur.</p>' +
        '<div class="discovery-fields">' +
        input('periodError', 'Periyot hatası σP', 'number', 'step="any" min="0"') +
        input('epochError', 'Epok hatası σT0', 'number', 'step="any" min="0"') +
        '</div>' +
        button('plan', 'Planı hesapla', busy) +
        status('plan') +
        (plan
          ? '<p class="lab-note">' +
            esc(plan.note) +
            '</p>' +
            table(
              ['UTC merkez', '±σ (dk)', 'En az yükseklik', 'Gökyüzü uygun', 'Teleskop uygunluğu', 'SNR'],
              plan.events.map(v => [
                esc(v.utc),
                fmt(v.timingSigmaMinutes, 1),
                fmt(v.minAltitude, 1) + '°',
                v.visible ? 'Evet' : 'Hayır',
                v.telescopeOk == null ? 'Belirsiz' : v.telescopeOk ? 'Evet' : 'Hayır',
                fmt(v.estimatedSnr, 1)
              ])
            )
          : '') +
        (d.mission === 'LOCAL'
          ? '<p class="lab-note">Yerel CSV zaman sistemi bilinmediğinden planlama yapılamaz.</p>'
          : '')
    ) +
    advancedCard(d, r, busy, input, status) +
    card(
      7,
      'Keşif panosu',
      'İnceleme önceliği açıklanabilir kurallarla hesaplanır.',
      '<div class="model-score">' +
        active.score +
        ' <small>/ 100</small></div><p>' +
        active.reasons.map(esc).join(' · ') +
        '</p>' +
        button('save', 'İncelemeyi kaydet', busy) +
        status('save') +
        (d.saved ? '<p class="lab-note">İnceleme kaydedildi.</p>' : '') +
        (ranked.length
          ? table(
              ['Aday', 'Öncelik', 'Gerekçe', ''],
              ranked.map(({ c, i, p }) => [
                esc(c.label),
                p.score,
                p.reasons.map(esc).join(' · '),
                '<button class="btn ghost small" data-discovery-open="' + i + '">Aç</button>'
              ])
            )
          : '<p class="lab-note">Kaydedilen adaylar burada sıralanır.</p>') +
        '<p class="lab-note">Öncelik skoru keşif olasılığı değildir.</p>'
    ) +
    '</div>'
  );
}
