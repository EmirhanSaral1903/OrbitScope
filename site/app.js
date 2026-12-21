const response = await fetch('./data.json');
if (!response.ok) throw Error('Deney verileri yüklenemedi.');
const data = await response.json();
const metrics = document.querySelector('#metrics');
for (const [value, label] of [
  [data.validation.total, 'TESS doğrulama hedefi'],
  [data.long.trials, 'Uzun periyot denemesi'],
  [data.long.hosts, 'Uzun periyot yıldızı']
]) {
  const card = document.createElement('div');
  card.className = 'metric';
  const number = document.createElement('strong');
  number.textContent = value.toLocaleString('tr-TR');
  const text = document.createElement('span');
  text.textContent = label;
  card.append(number, text);
  metrics.append(card);
}
const grid = document.querySelector('#grid'),
  detail = document.querySelector('#detail');
const periods = [...new Set(data.long.grid.map(r => r.period))],
  depths = [...new Set(data.long.grid.map(r => r.depth))];
grid.style.gridTemplateColumns = `minmax(56px,1fr) repeat(${periods.length},minmax(44px,1fr))`;
function label(t) {
  const el = document.createElement('span');
  el.className = 'label';
  el.textContent = t;
  grid.append(el);
}
label('ppm / gün');
periods.forEach(p => label(p));
for (const d of depths) {
  label(Math.round(d * 1e6));
  for (const p of periods) {
    const r = data.long.grid.find(v => v.period === p && v.depth === d);
    const b = document.createElement('button');
    if (!r) {
      b.disabled = true;
      b.textContent = '—';
    } else {
      b.textContent = Math.round(r.rate * 100) + '%';
      b.style.background = `rgb(${Math.round(38 + 30 * r.rate)},${Math.round(52 + 85 * r.rate)},${Math.round(82 + 70 * r.rate)})`;
      b.setAttribute('aria-label', `${p} gün, ${Math.round(d * 1e6)} ppm, ${r.recovered}/${r.n}`);
      b.addEventListener('click', () => {
        detail.textContent = `${p} gün · ${Math.round(d * 1e6)} ppm · ${r.recovered}/${r.n} geri bulundu · ${r.observable} gözlenebilir.`;
      });
    }
    grid.append(b);
  }
}
if (data.liveUrl) {
  const link = document.querySelector('#live');
  link.href = data.liveUrl;
  link.hidden = false;
}
if (data.independent) {
  const p = document.querySelector('#independent');
  p.hidden = false;
  p.textContent = `Ek bağımsız hedef çalışması: ${data.independent.hosts} yıldız, ${data.independent.trials} enjeksiyon, ${data.independent.summary.recovered} doğru periyot. Aynı yıldızdaki denemeler bağımsız değildir.`;
}
