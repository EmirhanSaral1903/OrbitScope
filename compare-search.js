// Compare the current short-period search with an older version on identical
// synthetic injections. Usage:
//   git show 6295acf:public/science.js > /tmp/science-4.1.js   (or any commit)
//   node compare-search.js <baselineDays> <trials> <seed> /tmp/science-4.1.js
// Both searches use the current prepare() so only the search code differs.
import * as NEW from './public/science.js';
if (!process.argv[5]) throw Error('Usage: node compare-search.js <days> <trials> <seed> <old science.js>');
const OLD = await import(new URL(process.argv[5], 'file://' + process.cwd() + '/').href);
const [span, N, seed] = process.argv.slice(2).map(Number);
let s = seed;
const r = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  },
  g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
const res = { old: 0, new: 0, oldH: 0, newH: 0 };
for (let i = 0; i < N; i++) {
  const P = 1 + r() * Math.min(14, span / 3 - 1),
    e = r() * P,
    dur = Math.min(0.08 * P * 24, 2.5 * Math.cbrt(P / 3)) / 24,
    depth = (200 + r() * 600) * 1e-6,
    pts = [];
  for (let t = 0; t < span; t += 1 / 48) {
    const ph = Math.abs(((((t - e + P / 2) % P) + P) % P) - P / 2);
    pts.push([t, 1 + 300e-6 * g() + 80e-6 * Math.sin((t * 2 * Math.PI) / 4.7) - (ph < dur / 2 ? depth : 0)]);
  }
  const p = NEW.prepare(pts);
  for (const [k, M] of [
    ['old', OLD],
    ['new', NEW]
  ]) {
    const x = M.searchTransits(p, { minPeriod: 0.5, maxPeriod: 20 });
    const q = x.period / P;
    if (Math.abs(q - 1) < 0.01) res[k]++;
    else if ([0.5, 2, 1 / 3, 3, 0.25, 4].some(h => Math.abs(q / h - 1) < 0.01)) res[k + 'H']++;
  }
}
console.log('span', span, 'N', N, JSON.stringify(res));
