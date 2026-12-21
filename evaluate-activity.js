import { readFile, writeFile } from 'node:fs/promises';
import { prepare } from './public/science.js';
import { variability, evaluate } from './science3.js';
const read = async n => JSON.parse(await readFile('data/tess-benchmark/' + n + '.json', 'utf8'));
const [manifest, report] = await Promise.all([read('manifest'), read('results')]);
const byId = new Map(manifest.records.map(r => [r.tid, r])),
  rows = [];
for (const r of report.records) {
  const host = byId.get(r.tid);
  if (!host || !/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(host.cache)) throw Error('Geçersiz kayıt');
  const points = prepare(JSON.parse(await readFile(host.cache, 'utf8')).points);
  const activity = variability(points, r.found);
  rows.push({
    tid: r.tid,
    split: r.split,
    positive: r.positive,
    rules: r.rules,
    activity,
    exploratory: r.rules && !activity.flag
  });
}
const test = rows.filter(r => r.split === 'test');
const result = {
  created: new Date().toISOString(),
  method:
    'Exploratory post-hoc variability flag on the existing test set. Binned correlated variability may be instrumental; thresholds require a new independent test.',
  rules: evaluate(test, 'rules'),
  exploratory: evaluate(test, 'exploratory'),
  rows
};
await writeFile('data/tess-benchmark/activity.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify({ rules: result.rules, exploratory: result.exploratory }, null, 2));
