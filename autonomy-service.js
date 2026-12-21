import { Worker } from 'node:worker_threads';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scienceProcess } from './science-service.js';
import { ffiCurve, ffiField } from './ffi-service.js';
import { prepare } from './public/science.js';
import { screen } from './autonomy-science.js';
import { diagnostics } from './science3.js';
const root = path.dirname(fileURLToPath(import.meta.url)),
  dir = path.join(root, '.cache', 'autonomy');
export function compute(type, data = {}, progress = () => {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./autonomy-worker.js', import.meta.url), { workerData: { type, ...data } });
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      worker.terminate();
      err ? reject(err) : resolve(value);
    };
    worker.on('message', m => {
      if (m.progress != null) progress(m.progress, m.total);
      else if (m.error) finish(Error(m.error));
      else if ('result' in m) finish(null, m.result);
    });
    worker.on('error', e => finish(e));
    worker.on('exit', code => {
      if (!done) finish(Error('İş parçacığı durdu (' + code + ').'));
    });
  });
}
export async function benchmark(progress) {
  const report = await compute('benchmark', {}, progress);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'benchmark.json'), JSON.stringify(report, null, 2));
  return report;
}
export async function lastBenchmark() {
  for (const file of [path.join(dir, 'benchmark.json'), path.join(root, 'data', 'benchmark', 'baseline.json')]) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch {}
  }
  return null;
}
let benchmarkStatus = { status: 'idle' };
export function benchmarkState() {
  return benchmarkStatus;
}
export function startBenchmark() {
  if (benchmarkStatus.status === 'running') throw Error('Kör doğrulama zaten çalışıyor.');
  benchmarkStatus = { status: 'running', done: 0, total: 0 };
  benchmark((done, total) => Object.assign(benchmarkStatus, { done, total })).then(
    () => {
      benchmarkStatus.status = 'complete';
    },
    e => {
      benchmarkStatus = { status: 'error', error: e.message };
    }
  );
  return benchmarkStatus;
}
export async function analyzeSectors(sectors, model, progress = () => {}) {
  if (!Array.isArray(sectors) || !sectors.length || sectors.length > 8) throw Error('1–8 sektör gerekli.');
  progress('Sektörler birleştiriliyor');
  const combined = await compute('sectors', { sectors });
  const points = combined.points,
    stride = Math.max(1, Math.ceil(points.length / 12000));
  progress('Birleşik BLS araması');
  const found = await scienceProcess('multi', {
    points: points.filter((_, i) => i % stride === 0),
    minPeriod: 0.5,
    maxPeriod: 30
  });
  const assessment = screen(points, found, model);
  return {
    found,
    assessment,
    singles: combined.singles,
    isolated: combined.isolated,
    sectors: sectors.map(s => ({ sector: s.sector, source: s.source, points: s.points.length })),
    span: points.at(-1)[0] - points[0][0],
    points: points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 6000)) === 0)
  };
}
export async function loadSectors(tic, requested, deps) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC.');
  const sectors = requested?.length ? requested : (await deps.tessSearch(String(tic), true)).sectors.slice(-4);
  if (!sectors.length || sectors.length > 8 || sectors.some(s => !Number.isInteger(+s) || +s < 1 || +s > 9999))
    throw Error('Geçersiz sektör listesi.');
  const out = [];
  for (const s of [...new Set(sectors.map(Number))]) {
    const c = await deps.loadTess(String(tic), String(s));
    out.push({ ...c, sector: s });
  }
  return out;
}
export async function loadFfiSectors(ra, dec, sectors) {
  if (
    !Array.isArray(sectors) ||
    !sectors.length ||
    sectors.length > 8 ||
    sectors.some(s => !Number.isInteger(+s) || +s < 1 || +s > 9999)
  )
    throw Error('1–8 geçerli FFI sektörü gerekli.');
  const out = [];
  for (const s of [...new Set(sectors.map(Number))]) out.push(await ffiCurve(ra, dec, s));
  return out;
}
export async function surveyField(target, model, progress = () => {}) {
  progress('21 × 21 FFI alanı indiriliyor');
  const field = await ffiField(
    target.ra,
    target.dec,
    target.sector,
    Math.min(12, Math.max(1, Number(target.limit) || 6))
  );
  const results = [];
  for (const star of field.stars) {
    progress('Alan hedefi ' + (results.length + 1) + ' / ' + field.stars.length);
    try {
      const points = prepare(star.points),
        found = await compute('scan', { points });
      results.push({
        ra: star.ra,
        dec: star.dec,
        pixel: star.pixel,
        found,
        assessment: screen(points, found, model),
        diagnostics: diagnostics(points, found)
      });
    } catch (e) {
      results.push({ ra: star.ra, dec: star.dec, error: e.message });
    }
  }
  return {
    sector: field.sector,
    source: field.source,
    method: field.method,
    stars: results.sort((a, b) => (b.found?.snr || 0) - (a.found?.snr || 0))
  };
}
export async function analyzeTarget(target, deps, progress = () => {}) {
  let sectors;
  if (target.mode === 'ffi') {
    progress('TESSCut kesiti indiriliyor');
    sectors = [await ffiCurve(target.ra, target.dec, target.sector)];
  } else {
    progress('TESS eğrileri indiriliyor');
    sectors = await loadSectors(target.tic, target.sectors, deps);
  }
  return analyzeSectors(sectors, deps.model, progress);
}
