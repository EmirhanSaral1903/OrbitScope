import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { prepare } from './public/science.js';
import { advancedScore } from './public/advanced.js';
const root = path.dirname(fileURLToPath(import.meta.url)),
  file = process.env.ORBITSCOPE_STATE_PATH || path.join(root, 'data', 'workspace.json');
const defaults = () => ({
  candidates: [],
  automation: { enabled: false, hour: 2, targets: [], minScore: 7, lastRunDate: null, job: null }
});
let state,
  loading,
  queue = Promise.resolve(),
  running = false,
  stop = false,
  timer,
  dependencies;
async function init() {
  if (state) return state;
  if (!loading)
    loading = (async () => {
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        state = defaults();
      }
      return state;
    })();
  return loading;
}
function persist() {
  const snapshot = JSON.stringify(state, null, 2);
  queue = queue
    .catch(() => {})
    .then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file + '.tmp', snapshot);
      await rename(file + '.tmp', file);
    });
  return queue;
}
export async function workspace() {
  await init();
  return state;
}
function candidateId(c) {
  const origin = c.tic
    ? 'TIC-' + c.tic + '-s' + c.sector
    : c.kepid
      ? 'KIC-' + c.kepid
      : Number.isFinite(c.ra) && Number.isFinite(c.dec)
        ? 'ICRS-' + c.ra.toFixed(5) + '-' + c.dec.toFixed(5) + '-s' + c.sector
        : 'LOCAL-' + String(c.label).slice(0, 70);
  return origin + '-p' + Number(c.period).toFixed(3);
}
const statuses = ['Yeni', 'İnceleniyor', 'Takip', 'Elendi'];
export async function saveCandidate(c, automatic = false) {
  await init();
  if (
    !c ||
    typeof c.label !== 'string' ||
    !(Number(c.period) > 0) ||
    !(Number(c.depth) > 0) ||
    !(Number(c.duration) > 0) ||
    !Number.isFinite(Number(c.epoch))
  )
    throw Error('Geçersiz aday.');
  const id = candidateId(c),
    old = state.candidates.find(v => v.id === id);
  const clean = {
    id,
    label: c.label.slice(0, 100),
    mission: ['TESS', 'Kepler', 'LOCAL'].includes(c.mission) ? c.mission : 'LOCAL',
    tic: /^\d{1,12}$/.test(String(c.tic)) ? String(c.tic) : null,
    sector: /^\d{1,4}$/.test(String(c.sector)) ? Number(c.sector) : null,
    kepid: /^\d{1,9}$/.test(String(c.kepid)) ? String(c.kepid) : null,
    ra: typeof c.ra === 'number' && Number.isFinite(c.ra) ? c.ra : null,
    dec: typeof c.dec === 'number' && Number.isFinite(c.dec) ? c.dec : null,
    period: Number(c.period),
    epoch: Number(c.epoch),
    duration: Number(c.duration),
    depth: Number(c.depth),
    score: Number.isFinite(c.score) ? c.score : null,
    updated: new Date().toISOString()
  };
  if (old) Object.assign(old, clean);
  else state.candidates.unshift({ ...clean, status: 'Yeni', notes: '', created: clean.updated, automatic });
  await persist();
  return id;
}
export async function updateCandidate(id, status, notes) {
  await init();
  const c = state.candidates.find(v => v.id === id);
  if (!c || !statuses.includes(status) || typeof notes !== 'string') throw Error('Geçersiz aday güncellemesi.');
  c.status = status;
  c.notes = notes.slice(0, 5000);
  c.updated = new Date().toISOString();
  await persist();
  return c;
}
export async function saveAssessment(candidate, a) {
  const id = await saveCandidate(candidate);
  const c = state.candidates.find(v => v.id === id);
  const number = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  c.assessment = {
    catalog: a?.catalog
      ? {
          complete: !!a.catalog.complete,
          matches: (Array.isArray(a.catalog.matches) ? a.catalog.matches : []).slice(0, 30).map(m => ({
            name: String(m.name || '').slice(0, 80),
            catalog: String(m.catalog || '').slice(0, 20),
            periodMatch: m.periodMatch ? { kind: m.periodMatch.kind === 'period' ? 'period' : 'harmonic' } : null
          }))
        }
      : null,
    gaia: a?.gaia ? { blend: number(a.gaia.blend) } : null,
    fit: a?.fit ? { deltaBic: number(a.fit.deltaBic), binaryMinusPlanet: number(a.fit.binaryMinusPlanet) } : null,
    vet: a?.vet
      ? {
          oddEvenSigma: number(a.vet.oddEvenSigma),
          secondarySigma: number(a.vet.secondarySigma),
          events: number(a.vet.events)
        }
      : null,
    updated: new Date().toISOString()
  };
  await persist();
  return id;
}
export function threadScan(points, options) {
  const stride = Math.max(1, Math.ceil(points.length / 6000));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan-thread.js', import.meta.url), {
      workerData: { points: points.filter((_, i) => i % stride === 0), options }
    });
    worker.once('message', m => (m.error ? reject(Error(m.error)) : resolve(m.result)));
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code) reject(Error('Tarama iş parçacığı durdu.'));
    });
  });
}
export async function configureAutomation(config) {
  await init();
  const a = state.automation;
  const targets = Array.isArray(config.targets)
    ? [
        ...new Set(
          config.targets
            .map(String)
            .map(s => s.trim())
            .filter(Boolean)
        )
      ]
    : [];
  if (targets.length > 200 || targets.some(v => !/^\d{1,12}(?::\d{1,4})?$/.test(v)))
    throw Error('En fazla 200 geçerli TIC veya TIC:sektör girin.');
  const hour = Number(config.hour),
    minScore = Number(config.minScore);
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isFinite(minScore) ||
    minScore < 0 ||
    minScore > 10000
  )
    throw Error('Geçersiz zamanlama veya eşik.');
  Object.assign(a, { enabled: !!config.enabled && targets.length > 0, hour, minScore, targets });
  await persist();
  return a;
}
export async function startAutomation(scheduled = false) {
  await init();
  const a = state.automation;
  if (running) throw Error('Tarama zaten çalışıyor.');
  if (!a.targets.length) throw Error('Önce hedef listesini kaydedin.');
  if (scheduled) a.lastRunDate = new Date().toLocaleDateString('sv-SE');
  a.job = {
    status: 'running',
    started: new Date().toISOString(),
    targets: [...a.targets],
    done: 0,
    found: 0,
    errors: []
  };
  await persist();
  runJob();
  return a.job;
}
export async function stopAutomation() {
  await init();
  stop = true;
  return state.automation.job;
}
async function runJob(resume = false) {
  if (running) return;
  running = true;
  stop = false;
  const a = state.automation,
    j = a.job;
  try {
    for (let i = j.done; i < j.targets.length && !stop; i++) {
      const [tic, requested] = j.targets[i].split(':');
      try {
        const sectors = requested ? [Number(requested)] : (await dependencies.tessSearch(tic)).sectors;
        if (!sectors.length) throw Error('Sektör bulunamadı.');
        const sector = sectors.at(-1),
          curve = await dependencies.loadTess(tic, String(sector));
        const points = prepare(curve.points),
          result = await threadScan(points, { minPeriod: 0.5, maxPeriod: 20 });
        if (result.snr >= a.minScore) {
          const score = advancedScore(
            dependencies.model,
            points,
            result.period,
            result.epoch,
            result.duration,
            result.depth
          );
          await saveCandidate(
            {
              label: 'TIC ' + tic + ' · Tarama',
              mission: 'TESS',
              tic,
              sector,
              period: result.period,
              epoch: result.epoch,
              duration: result.duration,
              depth: result.depth,
              score
            },
            true
          );
          j.found++;
        }
      } catch (e) {
        j.errors.push({ target: j.targets[i], error: e.message });
      }
      j.done = i + 1;
      await persist();
    }
    j.status = stop ? 'stopped' : 'complete';
    j.finished = new Date().toISOString();
    await persist();
  } catch (e) {
    j.status = 'error';
    j.errors.push({ error: e.message });
    await persist().catch(() => {});
  } finally {
    running = false;
  }
}
export async function startScheduler(deps) {
  dependencies = deps;
  await init();
  if (state.automation.job?.status === 'running') runJob(true);
  const tick = async () => {
    const a = state.automation,
      now = new Date(),
      day = now.toLocaleDateString('sv-SE');
    if (a.enabled && !running && now.getHours() === a.hour && a.lastRunDate !== day)
      await startAutomation(true).catch(() => {});
  };
  timer = setInterval(tick, 30000);
  timer.unref();
  await tick();
}
export function stopScheduler() {
  clearInterval(timer);
}
