import { parentPort, workerData } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { blindRecord, metrics, singleTransits, combineSectors } from './autonomy-science.js';
import { prepare } from './public/science.js';
import { searchTransits } from './public/science.js';
try {
  const { type } = workerData;
  if (type === 'benchmark') {
    const { records } = JSON.parse(await readFile(new URL('./data/benchmark/manifest.json', import.meta.url), 'utf8'));
    const model = JSON.parse(await readFile(new URL('./data/model.json', import.meta.url), 'utf8')),
      results = [];
    for (const truth of records) {
      try {
        if (!/^data\/curves\/\d{9}\.json$/.test(truth.curve)) throw Error('Geçersiz eğri yolu.');
        const raw = JSON.parse(await readFile(new URL('./' + truth.curve, import.meta.url), 'utf8'));
        results.push({ ...blindRecord(raw.points, truth, model), source: truth.source });
      } catch (e) {
        results.push({ id: truth.kepoi_name, label: truth.koi_disposition, error: e.message });
      }
      parentPort.postMessage({ progress: results.length, total: records.length });
    }
    const valid = results.filter(r => !r.error);
    parentPort.postMessage({
      result: {
        created: new Date().toISOString(),
        metrics: metrics(valid),
        results,
        method:
          'Etiketler yalnızca tarama ve sabit eşiklerle değerlendirme tamamlandıktan sonra karşılaştırılır. Yüksek SNR seçkisi temsilî değildir.'
      }
    });
  } else if (type === 'sectors') {
    const points = combineSectors(workerData.sectors);
    const events = singleTransits(points);
    parentPort.postMessage({
      result: {
        points,
        isolated: events.length === 1 ? events[0] : null,
        singles: workerData.sectors.map(s => ({ sector: s.sector, events: singleTransits(combineSectors([s])) }))
      }
    });
  } else if (type === 'single') {
    parentPort.postMessage({ result: singleTransits(prepare(workerData.points)) });
  } else if (type === 'scan') {
    parentPort.postMessage({ result: searchTransits(workerData.points, { minPeriod: 0.5, maxPeriod: 20 }) });
  } else throw Error('Bilinmeyen işlem.');
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
