// Cross-matches the benchmark, known-planet and blind-search stars with the TESS EB catalogue
// (Prša et al. 2022, sectors 1-26, MAST HLSP tess-ebs) and Gaia DR3 RUWE (prepare-gaia-ruwe.py).
// Output: data/external/checks.json
import fs from 'node:fs';
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const lines = fs.readFileSync('data/external/tess-ebs.csv', 'utf8').trim().split('\n');
const head = lines[0].split(',');
const ebs = new Map();
for (const line of lines.slice(1)) {
  const c = line.split(',');
  const row = Object.fromEntries(head.map((h, i) => [h, c[i]]));
  if (!ebs.has(row.tess_id)) ebs.set(row.tess_id, { period: Number(row.period), morph: Number(row.morph_coeff) });
}
const gaia = read('data/external/gaia-ruwe.json').stars;
const bench = read('data/tess-benchmark/results.json').records;
const summary = rows => ({
  n: rows.length,
  inEbCatalogue: rows.filter(r => ebs.has(r.tic)).length,
  ruweAbove14: rows.filter(r => gaia[r.tic]?.ruwe > 1.4).length,
  withRuwe: rows.filter(r => gaia[r.tic]?.ruwe != null).length
});
const toi = bench.map(r => ({ tic: String(r.tid), positive: r.positive }));
const blind = read('data/duo-search/results.json').rows;
const out = {
  method: 'TESS EB catalogue v1.0 (sectors 1-26) and Gaia DR3 RUWE > 1.4.',
  benchmark: { confirmed: summary(toi.filter(r => r.positive)), falsePositive: summary(toi.filter(r => !r.positive)) },
  realLong: summary(read('data/real-long/targets.json').targets.map(t => ({ tic: String(t.tic) }))),
  blindSearch: blind.map(r => ({
    tic: r.tic,
    ebCatalogue: ebs.get(r.tic) ?? null,
    ruwe: gaia[r.tic]?.ruwe ?? null,
    candidates: r.signals.filter(s => s.status === 'candidate').map(s => s.period)
  }))
};
fs.writeFileSync('data/external/checks.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify({ benchmark: out.benchmark, realLong: out.realLong }, null, 1));
