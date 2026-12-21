const rad = Math.PI / 180;
export function separation(ra1, dec1, ra2, dec2) {
  const a = (dec2 - dec1) * rad,
    b = (ra2 - ra1) * rad;
  const h = Math.sin(a / 2) ** 2 + Math.cos(dec1 * rad) * Math.cos(dec2 * rad) * Math.sin(b / 2) ** 2;
  return ((2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))))) / rad) * 3600;
}
export function neighbors(rows, ra, dec, radius = 63) {
  return rows
    .map(r => ({ ...r, arcsec: separation(ra, dec, +r.ra, +r.dec) }))
    .filter(
      r => Number.isFinite(r.arcsec) && r.arcsec <= radius && r.phot_g_mean_mag !== null && r.phot_g_mean_mag !== ''
    )
    .sort((a, b) => a.arcsec - b.arcsec);
}
export function contamination(rows, ra, dec, aperture = 21) {
  const nearby = neighbors(rows, ra, dec, Math.max(aperture, 2));
  const target = nearby.find(v => v.arcsec <= 2);
  if (!target) return { target: null, neighbors: nearby, blend: null };
  const others = nearby.filter(v => v !== target && v.arcsec <= aperture);
  const ratio = others.reduce((s, v) => s + 10 ** (-0.4 * (+v.phot_g_mean_mag - +target.phot_g_mean_mag)), 0);
  return { target, neighbors: nearby, blend: ratio / (1 + ratio) };
}
export function comparePeriod(a, b) {
  if (!(a > 0 && b > 0)) return null;
  const match = [1, 0.5, 2, 1 / 3, 3]
    .map(f => ({ factor: f, error: Math.abs(a / (b * f) - 1) }))
    .sort((x, y) => x.error - y.error)[0];
  return match.error <= 0.01 ? { ...match, kind: match.factor === 1 ? 'period' : 'harmonic' } : null;
}
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96,
    p = k / n,
    d = 1 + (z * z) / n,
    c = (p + (z * z) / (2 * n)) / d,
    h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
export function priority(a = {}) {
  let score = 50;
  const reasons = [];
  const add = (n, s) => {
    score += n;
    reasons.push(s);
  };
  if (a.catalog?.matches?.some(v => v.periodMatch?.kind === 'period')) add(-35, 'NASA kataloğunda benzer periyot');
  else if (a.catalog?.matches?.length) add(-15, 'NASA kataloğunda yakın hedef veya harmonik');
  if (a.gaia?.blend != null && a.gaia.blend > 0.2) add(-15, 'Komşu yıldız ışığı önemli olabilir');
  if (a.vet?.oddEvenSigma >= 3) add(-15, 'Tek/çift geçiş farkı');
  if (a.vet?.secondarySigma >= 3) add(-15, 'İkincil tutulma işareti');
  if (a.fit?.binaryMinusPlanet != null && a.fit.binaryMinusPlanet < -6) add(-15, 'Çift yıldız modeli daha iyi uyuyor');
  if (a.fit?.deltaBic != null && a.fit.deltaBic > 6) add(10, 'Fiziksel model sabit akıdan daha iyi uyuyor');
  if (a.vet?.events >= 4) add(8, 'En az dört ölçülebilir geçiş');
  if (!reasons.length) reasons.push('Ek inceleme bekleniyor');
  return { score: Math.max(0, Math.min(100, score)), reasons };
}
