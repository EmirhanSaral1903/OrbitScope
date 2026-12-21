import { vet, periodogram, classify, radiusEarth, nextTransits, toJulian } from './research.js';
import { uncertainty } from './validation.js';
import { advancedScore } from './advanced.js';
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const fmt = (v, n = 2) =>
  v !== null && v !== undefined && Number.isFinite(+v)
    ? (+v).toLocaleString('tr-TR', { maximumFractionDigits: n })
    : '—';
const m = r => ({ p: +r.koi_period, d: +r.koi_depth / 1e6, h: +r.koi_duration, e: +r.koi_time0bk });
const card = (title, sub, body) =>
  '<section class="panel lab-card"><h2>' +
  title +
  '</h2><p class="panel-description">' +
  sub +
  '</p>' +
  body +
  '</section>';
const metric = (label, value) => '<div class="metric"><span>' + label + '</span><strong>' + value + '</strong></div>';
export function analyze(r, points, model, star, advanced = null) {
  const { p, d, h, e } = m(r),
    sample = points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 5000)) === 0);
  return {
    vet: vet(points, p, e, h),
    periods: periodogram(sample, Math.max(0.5, p / 3), Math.max(20, p * 2), 500),
    score: classify(model, p, d, h),
    radius: radiusEarth(d, +star?.radius),
    star,
    model,
    advanced: advancedScore(advanced, points, p, e, h, d),
    advancedModel: advanced,
    uncertainty: uncertainty(points, p, e, h, +star?.radius)
  };
}
export function labHTML(r, a, multi = [], validation = {}) {
  const { p, d, h, e } = m(r),
    v = a.vet;
  const now = Date.now() / 86400000 + 2440587.5 - (r.mission === 'TESS' ? 2457000 : 2454833);
  const times = r.mission === 'LOCAL' ? [] : nextTransits(p, e, now, 4);
  const dates = times.map(t =>
    new Date((toJulian(t, r.mission) - 2440587.5) * 86400000).toLocaleString('tr-TR', {
      timeZone: 'UTC',
      dateStyle: 'medium',
      timeStyle: 'short'
    })
  );
  const radius = a.radius === null ? '—' : fmt(a.radius) + ' R⊕';
  const model = a.model;
  const interval = (v, factor = 1, unit = '') =>
    v ? fmt(v[0] * factor, 4) + ' – ' + fmt(v[1] * factor, 4) + unit : 'Yetersiz veri';
  return (
    '<div class="lab-grid">' +
    card(
      'Geçiş kontrolleri',
      'Tek/çift geçiş ve ikincil tutulma incelemesi.',
      '<div class="metrics">' +
        metric('Tek geçiş derinliği', fmt(v.odd === null ? null : v.odd * 100, 3) + ' %') +
        metric('Çift geçiş derinliği', fmt(v.even === null ? null : v.even * 100, 3) + ' %') +
        metric('Tek/çift farkı', fmt(v.oddEvenSigma, 1) + ' σ') +
        metric('İkincil sinyal', fmt(v.secondarySigma, 1) + ' σ') +
        metric('Ölçülebilen geçiş', v.events) +
        metric('Geçişler arası saçılım', fmt(v.depthScatter === null ? null : v.depthScatter * 100, 3) + ' %') +
        '</div>' +
        '<div class="notice">' +
        (v.flags.length ? v.flags.map(esc).join('<br>') : 'Bu kaba kontrollerde eşik aşılmadı.') +
        '</div><p class="lab-note">σ değerleri bağımsız gürültü varsayımına dayalı yaklaşık göstergelerdir.</p>'
    ) +
    card(
      'BLS periodogramı',
      'Kutu biçimli geçiş gücünün periyoda göre değişimi.',
      '<canvas class="period-canvas" id="periodPlot" aria-label="BLS periodogramı"></canvas>'
    ) +
    card(
      'Gezegen özellikleri',
      'Yıldız yarıçapı ve geçiş derinliğinden yaklaşık hesap.',
      '<div class="metrics">' +
        metric('Tahmini yarıçap', radius) +
        metric('Yıldız yarıçapı', fmt(a.star?.radius) + ' R☉') +
        metric(
          'Yörünge uzaklığı',
          a.star?.mass > 0 ? fmt(Math.cbrt(a.star.mass * (p / 365.25) ** 2), 3) + ' AB' : '—'
        ) +
        metric('Yıldız sıcaklığı', a.star?.teff ? fmt(a.star.teff, 0) + ' K' : '—') +
        '</div>' +
        '<p class="lab-note">Yarıçap, √derinlik × yıldız yarıçapı yaklaşımıdır. Yörünge uzaklığı Kepler yasası ve katalog yıldız kütlesini kullanır.</p>'
    ) +
    card(
      'Model ile sıralama',
      'NASA KOI etiketleriyle eğitilmiş lojistik regresyon.',
      (r.mission === 'TESS'
        ? '<div class="model-score">— <small>/ 100</small></div>' +
          '<p class="lab-note">TESS adayları için gösterilmez. Bu model yalnızca Kepler KOI verisiyle eğitildi ve TESS verisinde doğrulanmadı. TESS sınıflandırma sonuçları için OrbitScope 3.0 deneyine bakın.</p>'
        : '<div class="model-score">' +
          (a.score === null ? '—' : fmt(a.score * 100, 1)) +
          ' <small>/ 100</small></div><div class="score-bar"><i style="width:' +
          Math.round((a.score || 0) * 100) +
          '%"></i></div>' +
          '<p class="lab-note">Arşivdeki CONFIRMED / FALSE POSITIVE ayrımına benzerlik. Gezegen olasılığı olarak yorumlanmamalıdır.</p>') +
        '<p class="lab-note">Yıldız bazlı test · ' +
        model.test +
        ' kayıt · AUC ' +
        fmt(model.auc, 3) +
        ' · ' +
        model.train +
        ' eğitim kaydı</p>'
    ) +
    card(
      'İki görünümlü sınıflandırma',
      'Katlanmış eğri ve tek geçiş profilini kullanan sinir ağı.',
      '<div class="model-score">' +
        (a.advanced === null ? '—' : fmt(a.advanced * 100, 1)) +
        ' <small>/ 100</small></div>' +
        '<p class="lab-note">Sentetik geçişler ve yapay girişimler üzerinde eğitildi. Gerçek gezegen olasılığı olarak yorumlanamaz.</p>' +
        (a.advancedModel
          ? '<p class="lab-note">Ayrılmış yıldızlarda sentetik test AUC ' + fmt(a.advancedModel.heldOut.auc, 3) + '</p>'
          : '')
    ) +
    card(
      'Belirsizlik aralıkları',
      'Geçiş bazlı bootstrap ile yaklaşık %95 aralıkları.',
      '<div class="metrics">' +
        metric('Periyot', interval(a.uncertainty.period, 1, ' gün')) +
        metric('Derinlik', interval(a.uncertainty.depth, 100, ' %')) +
        metric('Yarıçap', interval(a.uncertainty.radius, 1, ' R⊕')) +
        metric('Geçiş sayısı', a.uncertainty.events) +
        '</div>' +
        '<p class="lab-note">Yıldız yarıçapı ve sistematik hata belirsizlikleri dahil değildir. En az dört ölçülebilir geçiş gerekir.</p>'
    ) +
    card(
      'Yörünge simülasyonu',
      'Dairesel yörüngenin perspektif görünümü.',
      '<canvas id="orbitPlot" class="orbit-canvas" aria-label="Üç boyutlu yörünge görünümü"></canvas><div class="toolbar"><button class="btn ghost small" data-action="orbit-play" id="orbitPlay">Oynat</button>' +
        '<label class="slider-label">Eğim <input id="inclination" type="range" min="0" max="90" value="78"></label>' +
        '<label class="slider-label">Faz <input id="orbitPhase" type="range" min="0" max="360" value="90"></label></div><p class="lab-note">Şematik görünüm. Yıldız ve gezegen boyutları ölçekli değildir.</p>'
    ) +
    card(
      'Geçiş takvimi',
      'Mevcut efemeristen sonraki dört tahmini geçiş.',
      '<div class="schedule">' +
        (dates.length
          ? dates.map((s, i) => '<div><span>0' + (i + 1) + '</span><strong>' + esc(s) + ' UTC</strong></div>').join('')
          : '<p class="lab-note">Yerel CSV zaman başlangıcı bilinmediği için UTC takvimi oluşturulamadı.</p>') +
        '</div>' +
        '<p class="lab-note">BJD tabanlı yaklaşık zamanlar. Işık zamanı ve efemeris belirsizliği düzeltilmemiştir.</p>'
    ) +
    validationHTML(r, validation) +
    '<section class="panel lab-card wide"><h2>Çoklu gezegen araması</h2><p class="panel-description">Bilinen geçiş pencerelerini çıkarıp kalan akıda iki ek sinyal arayın.</p>' +
    '<button class="btn ghost" data-action="multi" ' +
    (multi.running ? 'disabled' : '') +
    '> ' +
    (multi.running ? 'Arama sürüyor…' : 'Ek sinyal ara') +
    '</button>' +
    (multi.items || [])
      .map(
        (v, i) =>
          '<div class="history-item"><div><strong>Ek sinyal ' +
          (i + 1) +
          '</strong><small>' +
          fmt(v.period) +
          ' gün · derinlik ' +
          fmt(v.depth * 100, 3) +
          ' % · skor ' +
          fmt(v.snr, 1) +
          '</small></div></div>'
      )
      .join('') +
    (multi.error ? '<p class="lab-note">' + esc(multi.error) + '</p>' : '') +
    '</section>' +
    '<section class="panel lab-card wide"><h2>Araştırma raporu</h2><p class="panel-description">Parametreleri, kontrolleri ve yöntem notlarını içeren çıktı oluşturun.</p>' +
    '<div class="toolbar"><button class="btn primary" data-action="print-report">PDF olarak yazdır</button><button class="btn ghost" data-action="download-report">HTML indir</button></div></section></div>'
  );
}
function validationHTML(r, v) {
  const inj = v.injection,
    astro = v.astropy,
    pix = v.pixels;
  return (
    '<section class="panel lab-card wide"><h2>Bilimsel doğrulama</h2><p class="panel-description">Sentetik geçişleri geri bulma, bağımsız BLS ve piksel kontrolleri.</p>' +
    '<div class="toolbar" style="margin-top:12px"><label class="slider-label">Deneme <input class="field compact" id="injCount" type="number" min="1" max="12" value="3"></label>' +
    '<label class="slider-label">Derinlik (ppm) <input class="field compact" id="injDepth" type="number" min="100" max="50000" value="2000"></label>' +
    '<button class="btn ghost" data-action="inject" ' +
    (v.running ? 'disabled' : '') +
    '>Enjeksiyon testi</button>' +
    '<button class="btn ghost" data-action="astropy" ' +
    (v.running ? 'disabled' : '') +
    '>Astropy ile karşılaştır</button>' +
    (r.mission === 'TESS'
      ? '<button class="btn ghost" data-action="pixels" ' +
        (v.running ? 'disabled' : '') +
        '>Pikselleri incele</button>'
      : '') +
    (v.running ? '<button class="btn ghost" data-action="cancel-validation">Durdur</button>' : '') +
    '</div>' +
    (v.running ? '<p class="lab-note" id="validationProgress">' + esc(v.progress || 'İşlem sürüyor…') + '</p>' : '') +
    (v.error ? '<div class="notice">' + esc(v.error) + '</div>' : '') +
    (inj
      ? '<div class="notice">Enjeksiyon · ' +
        inj.filter(x => x.status === 'recovered').length +
        ' / ' +
        inj.length +
        ' tam geri bulma · ' +
        inj.filter(x => x.status === 'harmonic').length +
        ' harmonik. Küçük örneklemde yaklaşık sonuç.</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Eklenen</th><th>Bulunan</th><th>Sonuç</th></tr></thead><tbody>' +
        inj
          .map(
            x =>
              '<tr><td>' +
              fmt(x.truth.period, 4) +
              ' gün</td><td>' +
              fmt(x.found.period, 4) +
              ' gün</td><td>' +
              { recovered: 'Geri bulundu', harmonic: 'Harmonik', missed: 'Kaçırıldı' }[x.status] +
              '</td></tr>'
          )
          .join('') +
        '</tbody></table></div>'
      : '') +
    (astro
      ? '<div class="metrics">' +
        metric('Astropy periyodu', fmt(astro.reference.period, 5) + ' gün') +
        metric('Yerel periyot', fmt(astro.local.period, 5) + ' gün') +
        metric('Fark', fmt(Math.abs(astro.reference.period - astro.local.period), 5) + ' gün') +
        metric('Astropy derinliği', fmt(astro.reference.depth * 100, 3) + ' %') +
        '</div>'
      : '') +
    (pix
      ? '<div class="pixel-grid">' +
        ['outside', 'inside', 'difference']
          .map(
            (k, i) =>
              '<div><strong>' +
              ['Geçiş dışı', 'Geçiş içi', 'Fark'][i] +
              '</strong><canvas class="pixel-canvas" id="pixel-' +
              k +
              '" aria-label="Piksel görüntüsü"></canvas></div>'
          )
          .join('') +
        '</div>' +
        '<p class="lab-note">Fark görüntüsü merkez kayması ' +
        fmt(pix.offsetPixels, 2) +
        ' piksel · ' +
        pix.nIn +
        ' iç / ' +
        pix.nOut +
        ' dış ölçüm. Pozitif fark akısı ağırlıklı yaklaşık merkez.</p>'
      : '') +
    '</section>'
  );
}
export function drawPixels(pix) {
  if (!pix) return;
  for (const key of ['outside', 'inside', 'difference']) {
    const canvas = document.querySelector('#pixel-' + key);
    if (!canvas) continue;
    const a = pix[key],
      s = setup(canvas);
    if (!s || !a?.length) continue;
    const { c, w, h } = s,
      rows = a.length,
      cols = a[0].length,
      cell = Math.min(w / cols, h / rows),
      ox = (w - cols * cell) / 2,
      oy = (h - rows * cell) / 2;
    const values = a.flat().sort((x, y) => x - y),
      lo = values[0],
      hi = values.at(-1);
    c.fillStyle = '#0b1020';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const v = Math.max(0, Math.min(1, (a[y][x] - lo) / (hi - lo || 1)));
        c.fillStyle = 'hsl(' + (260 - v * 210) + ',75%,' + (12 + v * 65) + '%)';
        c.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
        if (pix.aperture?.[y]?.[x]) {
          c.strokeStyle = '#65d5e7aa';
          c.strokeRect(ox + x * cell + 0.5, oy + y * cell + 0.5, cell - 2, cell - 2);
        }
      }
  }
}
function setup(canvas) {
  const rect = canvas.getBoundingClientRect(),
    w = rect.width,
    h = rect.height,
    d = Math.min(2, devicePixelRatio || 1);
  if (!w || !h) return null;
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext('2d');
  c.scale(d, d);
  return { c, w, h };
}
export function drawPeriod(canvas, rows) {
  if (!canvas || !rows.length) return;
  const s = setup(canvas);
  if (!s) return;
  const { c, w, h } = s;
  const l = 40,
    r = w - 12,
    t = 14,
    b = h - 30,
    min = rows[0][0],
    max = rows.at(-1)[0],
    ymax = Math.max(1, ...rows.map(v => v[1]));
  const X = x => l + ((x - min) / (max - min)) * (r - l),
    Y = y => b - (y / ymax) * (b - t);
  c.font = '10px Segoe UI';
  c.fillStyle = '#929cb4';
  c.strokeStyle = '#293044';
  for (let i = 0; i <= 4; i++) {
    const y = (ymax * i) / 4;
    c.beginPath();
    c.moveTo(l, Y(y));
    c.lineTo(r, Y(y));
    c.stroke();
    c.textAlign = 'right';
    c.fillText(y.toFixed(0), l - 5, Y(y) + 3);
  }
  for (let i = 0; i <= 4; i++) {
    const x = min + ((max - min) * i) / 4;
    c.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
    c.fillText(x.toFixed(1), X(x), b + 14);
  }
  c.beginPath();
  rows.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
  c.strokeStyle = '#aa91ff';
  c.lineWidth = 1.8;
  c.stroke();
  c.textAlign = 'center';
  c.fillText('Periyot (gün)', (l + r) / 2, h - 3);
}
export function orbitController(canvas) {
  if (!canvas) return () => {};
  let playing = false,
    frame = 0,
    angle = Math.PI / 2,
    prev = 0;
  const phase = document.querySelector('#orbitPhase'),
    inc = document.querySelector('#inclination'),
    button = document.querySelector('#orbitPlay');
  function draw() {
    if (!canvas.isConnected) {
      cancelAnimationFrame(frame);
      return;
    }
    const s = setup(canvas);
    if (!s) return;
    const { c, w, h } = s,
      cx = w / 2,
      cy = h / 2,
      R = Math.min(w * 0.34, h * 0.39),
      i = (+inc.value * Math.PI) / 180;
    const proj = a => {
      const x = Math.cos(a),
        y = Math.sin(a) * Math.cos(i),
        z = Math.sin(a) * Math.sin(i),
        k = 4 / (4 - z);
      return [cx + R * x * k, cy + R * y * k, z, k];
    };
    c.fillStyle = '#0d1222';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#52457a';
    c.lineWidth = 1;
    c.beginPath();
    for (let j = 0; j <= 180; j++) {
      const [x, y] = proj((j / 180) * Math.PI * 2);
      j ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
    const [px, py, z, k] = proj(angle);
    const sphere = (x, y, r, colors) => {
      const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
      g.addColorStop(0, colors[0]);
      g.addColorStop(1, colors[1]);
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    };
    const planet = () => sphere(px, py, R * 0.085 * k, ['#bdefff', '#4561c1']);
    if (z < 0) planet();
    c.shadowColor = '#ffae5c';
    c.shadowBlur = 18;
    sphere(cx, cy, R * 0.19, ['#fff2a8', '#e88139']);
    c.shadowBlur = 0;
    if (z >= 0) planet();
  }
  function tick(t) {
    if (!playing) return;
    if (prev) angle = (angle + (t - prev) * 0.0007) % (Math.PI * 2);
    prev = t;
    phase.value = (angle * 180) / Math.PI;
    draw();
    frame = requestAnimationFrame(tick);
  }
  button.onclick = () => {
    playing = !playing;
    button.textContent = playing ? 'Duraklat' : 'Oynat';
    prev = 0;
    if (playing) frame = requestAnimationFrame(tick);
    else cancelAnimationFrame(frame);
  };
  phase.oninput = () => {
    angle = (+phase.value * Math.PI) / 180;
    draw();
  };
  inc.oninput = draw;
  draw();
  return () => {
    playing = false;
    cancelAnimationFrame(frame);
  };
}
export function skyHTML(targets) {
  return (
    '<section class="panel lab-card"><h2>Gökyüzü haritası</h2><p class="panel-description">Ekvatoryal koordinatlarda Kepler ve TESS hedefleri.</p>' +
    '<canvas id="skyPlot" class="sky-canvas" aria-label="Hedeflerin gökyüzü konumları"></canvas>' +
    '<div class="legend"><span><i class="legend-dot"></i>Kepler</span><span><i class="legend-line"></i>TESS</span></div>' +
    '<label class="slider-label">Hedef seç <select class="field" id="skySelect">' +
    targets.map((t, i) => '<option value="' + i + '">' + esc(t.label) + '</option>').join('') +
    '</select></label> <button class="btn ghost" data-action="sky-open">Hedefi aç</button></section>'
  );
}
export function drawSky(canvas, targets, open) {
  if (!canvas) return;
  const s = setup(canvas);
  if (!s) return;
  const { c, w, h } = s,
    l = 36,
    r = w - 13,
    t = 12,
    b = h - 28;
  const X = ra => l + ((360 - ra) / 360) * (r - l),
    Y = dec => b - ((dec + 90) / 180) * (b - t);
  c.fillStyle = '#0c1120';
  c.fillRect(0, 0, w, h);
  c.font = '10px Segoe UI';
  c.strokeStyle = '#293249';
  c.fillStyle = '#929cb4';
  for (let ra = 0; ra <= 360; ra += 60) {
    const x = X(ra);
    c.beginPath();
    c.moveTo(x, t);
    c.lineTo(x, b);
    c.stroke();
    c.textAlign = 'center';
    c.fillText(ra + '°', x, b + 15);
  }
  for (let de = -90; de <= 90; de += 30) {
    const y = Y(de);
    c.beginPath();
    c.moveTo(l, y);
    c.lineTo(r, y);
    c.stroke();
    c.textAlign = 'right';
    c.fillText(de + '°', l - 4, y + 3);
  }
  const pos = targets.map(t => [X(t.ra), Y(t.dec)]);
  pos.forEach(([x, y], i) => {
    c.fillStyle = targets[i].mission === 'TESS' ? '#ac91ff' : '#65d5e7';
    c.beginPath();
    c.arc(x, y, 4, 0, Math.PI * 2);
    c.fill();
  });
  canvas.onclick = e => {
    const box = canvas.getBoundingClientRect(),
      x = e.clientX - box.left,
      y = e.clientY - box.top;
    let best = -1,
      dist = 12;
    pos.forEach(([a, b], i) => {
      const d = Math.hypot(a - x, b - y);
      if (d < dist) {
        best = i;
        dist = d;
      }
    });
    if (best >= 0) open(best);
  };
}
export function reportHTML(r, a) {
  const v = a.vet,
    { p, d, h, e } = m(r);
  return (
    '<article class="report"><h1>OrbitScope · Araştırma raporu</h1><h2>' +
    esc(r.label || r.kepoi_name) +
    '</h2>' +
    '<p>Oluşturulma ' +
    esc(new Date().toISOString()) +
    '</p><table><tbody>' +
    [
      ['Görev', r.mission || 'Kepler'],
      ['Periyot', fmt(p) + ' gün'],
      ['Geçiş süresi', fmt(h) + ' sa'],
      ['Derinlik', fmt(d * 100, 3) + ' %'],
      ['Referans zaman', fmt(e, 5)],
      ['Yarıçap tahmini', a.radius ? fmt(a.radius) + ' R⊕' : 'Veri yok'],
      ['Model skoru', a.score === null ? 'Veri yok' : fmt(a.score * 100, 1)],
      ['Tek/çift farkı', fmt(v.oddEvenSigma, 1) + ' σ'],
      ['İkincil sinyal', fmt(v.secondarySigma, 1) + ' σ'],
      ['Geçiş sayısı', v.events]
    ]
      .map(([k, x]) => '<tr><th>' + esc(k) + '</th><td>' + esc(x) + '</td></tr>')
      .join('') +
    '</tbody></table>' +
    '<h2>Yöntem ve sınırlamalar</h2><p>Yerel medyan düzeltmesi, kutu geçiş araması ve yaklaşık gürültü tabanlı kontroller kullanıldı. Model NASA KOI sınıflarıyla eğitildi. Sonuçlar gezegen doğrulaması içermez.</p>' +
    '<p>Kontrol notları: ' +
    esc(v.flags.join('; ') || 'Eşik aşımı saptanmadı') +
    '</p><p>Kaynak: NASA Exoplanet Archive ve MAST.</p>' +
    (r.sourceUrl ? '<p>FITS: ' + esc(r.sourceUrl) + '</p>' : '') +
    '</article>'
  );
}
