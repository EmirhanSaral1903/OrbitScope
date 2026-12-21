import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeTarget, surveyField } from './autonomy-service.js';
import { saveAssessment } from './research-store.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const file = process.env.ORBITSCOPE_AUTONOMY_PATH || path.join(root, '.cache', 'autonomy', 'state.json');
let state,
  loading,
  queue = Promise.resolve(),
  running = false,
  stop = false,
  timer,
  deps;
const defaults = () => ({ config: { enabled: false, hour: 2, targets: [] }, lastDay: null, job: null });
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
export async function autonomyState() {
  await init();
  return state;
}
export function parseTargets(lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 20) throw Error('1–20 hedef gerekli.');
  return lines.map(line => {
    if (typeof line !== 'string') throw Error('Geçersiz hedef.');
    const s = line.trim(),
      ffi = /^(FFI|FIELD):([^,]+),([^,]+),(\d{1,4})$/i.exec(s);
    if (ffi) {
      const ra = Number(ffi[2]),
        dec = Number(ffi[3]),
        sector = +ffi[4];
      if (!Number.isFinite(ra) || !Number.isFinite(dec) || ra < 0 || ra >= 360 || Math.abs(dec) > 90 || sector < 1)
        throw Error('Geçersiz FFI koordinatı.');
      return { mode: ffi[1].toUpperCase() === 'FIELD' ? 'field' : 'ffi', ra, dec, sector };
    }
    const t = /^(\d{1,12})(?::(\d{1,4}(?:,\d{1,4})*))?$/.exec(s);
    if (!t) throw Error('TIC:sektör veya FFI:RA,Dec,sektör biçimi gerekli.');
    const sectors = t[2] ? [...new Set(t[2].split(',').map(Number))] : [];
    if (sectors.length > 8 || sectors.some(v => v < 1)) throw Error('En fazla 8 geçerli sektör girin.');
    return { mode: 'tess', tic: t[1], sectors };
  });
}
export async function configureAutonomy(c) {
  await init();
  if (c.enabled || c.targets?.length) parseTargets(c.targets);
  const hour = Number(c.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw Error('Geçersiz saat.');
  state.config = { enabled: !!c.enabled, hour, targets: (c.targets || []).map(v => v.trim()) };
  await persist();
  return state.config;
}
export async function startAutonomy(resume = false, scheduled = false) {
  await init();
  if (running) throw Error('Keşif hattı zaten çalışıyor.');
  const targets = resume && state.job?.targets ? state.job.targets : parseTargets(state.config.targets);
  const previous = resume && state.job ? state.job : null;
  const job = {
    status: 'running',
    started: previous?.started || new Date().toISOString(),
    targets,
    done: previous?.done || 0,
    results: previous?.results || [],
    stage: 'Başlatılıyor'
  };
  if (scheduled) state.lastDay = new Date().toLocaleDateString('sv-SE');
  state.job = job;
  running = true;
  stop = false;
  await persist();
  run(job);
  return job;
}
async function run(job) {
  try {
    for (let i = job.done; i < job.targets.length && !stop; i++) {
      const target = job.targets[i];
      try {
        if (target.mode === 'field') {
          const field = await surveyField(target, deps.model, s => {
            job.stage = s;
          });
          for (const v of field.stars) {
            if (!v.assessment?.candidate) continue;
            const f = v.found;
            v.id = await saveAssessment(
              {
                label: 'FFI ' + v.ra.toFixed(5) + ', ' + v.dec.toFixed(5),
                mission: 'TESS',
                ra: v.ra,
                dec: v.dec,
                sector: target.sector,
                period: f.period,
                epoch: f.epoch,
                duration: f.duration,
                depth: f.depth,
                score: v.assessment.score
              },
              { vet: v.assessment.vet }
            );
          }
          job.results.push({ target, field });
          job.done = i + 1;
          await persist();
          continue;
        }
        const analyze = deps.analyzeTarget || analyzeTarget;
        const a = await analyze(target, deps, s => {
          job.stage = s;
        });
        const { points, ...summary } = a;
        const entry = { target, ...summary };
        if (a.assessment.candidate) {
          const f = a.found,
            c = {
              label: target.tic ? 'TIC ' + target.tic + ' · Birleşik tarama' : 'FFI ' + target.ra + ', ' + target.dec,
              mission: 'TESS',
              tic: target.tic,
              sector: target.sector || a.sectors[0].sector,
              ra: target.ra,
              dec: target.dec,
              period: f.period,
              epoch: f.epoch,
              duration: f.duration,
              depth: f.depth,
              score: a.assessment.score
            };
          job.stage = 'Aday kaydediliyor';
          entry.id = await saveAssessment(c, { vet: a.assessment.vet });
        }
        job.results.push(entry);
      } catch (e) {
        job.results.push({ target, error: e.message });
      }
      job.done = i + 1;
      await persist();
    }
    job.status = stop ? 'stopped' : 'complete';
    job.stage = '';
    job.finished = new Date().toISOString();
    await persist();
  } catch (e) {
    job.status = 'error';
    job.stage = e.message;
    await persist().catch(() => {});
  } finally {
    running = false;
  }
}
export async function stopAutonomy() {
  await init();
  stop = true;
  return state.job;
}
export async function startAutonomyScheduler(d) {
  deps = d;
  await init();
  if (state.job?.status === 'running') {
    state.job.status = 'interrupted';
    state.job.stage = 'Sunucu yeniden başladı';
    await persist();
  }
  timer = setInterval(async () => {
    const now = new Date(),
      day = now.toLocaleDateString('sv-SE'),
      c = state.config;
    if (c.enabled && !running && now.getHours() === c.hour && state.lastDay !== day)
      await startAutonomy(false, true).catch(() => {});
  }, 30000);
  timer.unref();
}
export function stopAutonomyScheduler() {
  clearInterval(timer);
}
