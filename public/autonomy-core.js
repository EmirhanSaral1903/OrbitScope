export function fieldGrid(ra, dec, sector, radius) {
  if ([ra, dec, sector, radius].some(v => v == null || String(v).trim() === ''))
    throw Error('Koordinat, sektör ve yarıçap gerekli.');
  [ra, dec, sector, radius] = [ra, dec, sector, radius].map(Number);
  if (
    ![ra, dec, sector, radius].every(Number.isFinite) ||
    ra < 0 ||
    ra >= 360 ||
    Math.abs(dec) > 89 ||
    !Number.isInteger(sector) ||
    sector < 1 ||
    sector > 9999 ||
    radius <= 0 ||
    radius > 0.13
  )
    throw Error('Geçerli koordinat, sektör ve 0–0,13° yarıçap gerekli.');
  const step = (10 * 21) / 3600,
    n = Math.ceil(radius / step),
    cos = Math.cos((dec * Math.PI) / 180),
    out = [];
  for (let y = -n; y <= n; y++)
    for (let x = -n; x <= n; x++) {
      if (Math.hypot(x * step, y * step) > radius + step * 0.1) continue;
      const d = dec + y * step,
        r = (ra + (x * step) / cos + 360) % 360;
      if (Math.abs(d) > 90) continue;
      out.push('FIELD:' + r.toFixed(6) + ',' + d.toFixed(6) + ',' + sector);
    }
  if (out.length > 20) throw Error('Alan 20 hedef sınırını aşıyor. Yarıçapı küçültün.');
  return out;
}
