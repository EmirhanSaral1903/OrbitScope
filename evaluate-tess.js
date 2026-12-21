import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { recovery } from './public/validation.js';
import { train, predict, threshold, evaluate, hostSplit } from './science3.js';
const dir = '.cache/tess-benchmark';
const manifest = JSON.parse(await readFile('data/tess-benchmark/manifest.json', 'utf8'));
const records = [],
  errors = [],
  detections = new Array(manifest.records.length);
let cursor = 0,
  done = 0;
async function work() {
  const worker = new Worker(new URL('./tess-detect-worker.js', import.meta.url));
  try {
    while (cursor < manifest.records.length) {
      const index = cursor++,
        row = manifest.records[index];
      try {
        detections[index] = await new Promise((resolve, reject) => {
          const message = m => {
            cleanup();
            m.error ? reject(Error(m.error)) : resolve(m.result);
          };
          const error = e => {
            cleanup();
            reject(e);
          };
          function cleanup() {
            worker.off('message', message);
            worker.off('error', error);
          }
          worker.once('message', message);
          worker.once('error', error);
          worker.postMessage({ tid: row.tid, sector: row.sector, cache: row.cache });
        });
      } catch (e) {
        detections[index] = { error: e.message };
      }
      console.log(++done + '/' + manifest.records.length);
    }
  } finally {
    await worker.terminate();
  }
}
await Promise.all(Array.from({ length: 6 }, work));
for (const [index, row] of manifest.records.entries()) {
  try {
    if (row.split !== hostSplit(row.tid) || !/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(row.cache))
      throw Error('Geçersiz kayıt');
    const detection = detections[index];
    if (detection.error) throw Error(detection.error);
    const truth = { period: +row.pl_orbper, epoch: +row.pl_tranmid - 2457000, duration: +row.pl_trandurh };
    const match = recovery(detection.found, truth, detection.span);
    records.push({
      toi: row.toi,
      tid: row.tid,
      split: row.split,
      label: row.tfopwg_disp,
      positive: row.tfopwg_disp === 'CP',
      source: row.source,
      found: detection.found,
      nullSnr: detection.nullSnr ?? null,
      match,
      baseline: detection.diagnostic.baseline,
      rules: detection.diagnostic.rules,
      features: detection.diagnostic.features,
      flags: detection.diagnostic.vet.flags
    });
  } catch (e) {
    errors.push({ tid: row.tid, error: e.message });
  }
}
const dev = records.filter(r => r.split === 'development'),
  model = train(dev),
  cut = threshold(dev, model);
for (const r of records) {
  r.modelScore = predict(model, r.features);
  r.model = model ? r.modelScore >= cut : false;
}
// Same model plus the target's own null level: log(SNR / null SNR) as an extra feature.
const nullFeature = r => [
  ...r.features,
  r.found && r.nullSnr > 0 ? Math.log(Math.max(r.found.snr, 1e-3) / r.nullSnr) : NaN
];
const devNull = dev.filter(r => nullFeature(r).every(Number.isFinite)).map(r => ({ ...r, features: nullFeature(r) })),
  modelNull = train(devNull),
  cutNull = threshold(devNull, modelNull);
for (const r of records) {
  const score = predict(modelNull, nullFeature(r));
  r.modelNull = score != null && score >= cutNull;
  r.rulesNull = r.rules && !!r.found && r.nullSnr > 0 && r.found.snr >= 1.5 * r.nullSnr;
}
const test = records.filter(r => r.split === 'test');
const methods = Object.fromEntries(
  ['baseline', 'rules', 'rulesNull', 'model', 'modelNull'].map(k => [k, evaluate(test, k)])
);
const nullRatio = [1, 1.5, 2, 3].map(k => {
  const kept = test.filter(r => r.found && r.nullSnr > 0 && r.found.snr > k * r.nullSnr);
  return {
    factor: k,
    kept: kept.length,
    recoveredKept: kept.filter(r => r.match === 'recovered').length,
    otherKept: kept.filter(r => r.match !== 'recovered').length
  };
});
const report = {
  created: new Date().toISOString(),
  method:
    'TESS TOI CP/FP, one SPOC sector per TIC. Host-hash split. Thresholds fitted on development only. rulesNull: rules and SNR >= 1.5 x the target null SNR. modelNull: logistic model with log(SNR/null SNR) added. Metrics classify TFOPWG catalog labels (CP vs FP), not planet probability; period recovery reported separately.',
  counts: { total: records.length, development: dev.length, test: test.length, errors: errors.length },
  recovery: {
    test: test.length,
    periodRecovered: test.filter(r => r.match === 'recovered').length,
    confirmedRecovered: test.filter(r => r.positive && r.match === 'recovered').length
  },
  methods,
  nullRatio,
  model,
  threshold: cut,
  modelNull,
  thresholdNull: cutNull,
  errors,
  records
};
await mkdir('data/tess-benchmark', { recursive: true });
await writeFile('data/tess-benchmark/results.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ counts: report.counts, recovery: report.recovery, methods, nullRatio }, null, 2));
