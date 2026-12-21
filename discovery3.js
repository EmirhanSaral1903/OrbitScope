import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { surveyField } from './autonomy-service.js';
import { catalogCheck } from './discovery-service.js';
import { saveAssessment, workspace } from './research-store.js';
import { predict } from './science3.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const folder = path.join(root, '.cache', 'orbitscope3'),
  file = path.join(folder, 'pilot.json');
let state,
  loading,
  running = false;
export function validateFields(fields) {
  if (!Array.isArray(fields) || !fields.length || fields.length > 20) throw Error('1–20 alan gerekli.');
  return fields.map(f => {
    const { ra, dec, sector } = f || {};
    if (
      ![ra, dec, sector].every(v => v !== null && v !== '' && Number.isFinite(Number(v))) ||
      +ra < 0 ||
      +ra >= 360 ||
      Math.abs(+dec) > 90 ||
      !Number.isInteger(+sector) ||
      +sector < 1 ||
      +sector > 9999
    )
      throw Error('Geçersiz alan.');
    return { ra: +ra, dec: +dec, sector: +sector, limit: 12 };
  });
}
export function triage(star, catalog, model = null, cut = 0.5) {
  if (star.error || !star.found || !star.diagnostics) return { status: 'incomplete', score: null };
  const score = predict(model, star.diagnostics.features);
  if (catalog?.complete && catalog.matches.length) return { status: 'known-host', score };
  if (!star.diagnostics.rules) return { status: 'screened-out', score };
  if (!catalog?.complete) return { status: 'catalog-incomplete', score };
  return { status: 'review', score, aboveThreshold: score == null ? null : score >= cut };
}
export async function pilotState() {
  if (state) return state;
  if (!loading)
    loading = (async () => {
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
        if (state.status === 'running') state.status = 'interrupted';
      } catch {
        try {
          state = JSON.parse(await readFile(path.join(root, 'data', 'tess-benchmark', 'pilot.json'), 'utf8'));
        } catch {
          state = { status: 'idle', results: [] };
        }
      }
      return state;
    })();
  return loading;
}
async function persist() {
  await mkdir(folder, { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(state, null, 2));
  await rename(file + '.tmp', file);
}
export async function startPilot(
  fields,
  model,
  validationModel = null,
  cut = 0.5,
  deps = { surveyField, catalogCheck, saveAssessment }
) {
  await pilotState();
  if (running) throw Error('Keşif pilotu zaten çalışıyor.');
  fields = validateFields(fields);
  state = { status: 'running', started: new Date().toISOString(), fields, done: 0, results: [] };
  running = true;
  try {
    await persist();
  } catch (e) {
    running = false;
    throw e;
  }
  const job = state;
  (async () => {
    try {
      for (const field of fields) {
        try {
          const data = await deps.surveyField(field, model);
          for (const star of data.stars) {
            let catalog = null;
            if (star.found) {
              try {
                catalog = await deps.catalogCheck({ ra: star.ra, dec: star.dec, period: star.found.period });
              } catch (e) {
                catalog = { complete: false, matches: [], error: e.message };
              }
            }
            star.triage = triage(star, catalog, validationModel, cut);
            star.catalog = catalog;
            if (star.triage.status === 'review') {
              const f = star.found;
              star.id = await deps.saveAssessment(
                {
                  label: 'Pilot ' + star.ra.toFixed(5) + ', ' + star.dec.toFixed(5),
                  mission: 'TESS',
                  ra: star.ra,
                  dec: star.dec,
                  sector: field.sector,
                  period: f.period,
                  epoch: f.epoch,
                  duration: f.duration,
                  depth: f.depth,
                  score: star.triage.score
                },
                { catalog, vet: star.diagnostics.vet }
              );
            }
          }
          data.stars.sort(
            (a, b) =>
              Number(b.triage.status === 'review') - Number(a.triage.status === 'review') ||
              (b.triage.score ?? 0) - (a.triage.score ?? 0) ||
              (b.found?.snr ?? 0) - (a.found?.snr ?? 0)
          );
          job.results.push({ field, source: data.source, stars: data.stars });
        } catch (e) {
          job.results.push({ field, error: e.message });
        }
        job.done++;
        await persist();
      }
      job.status = 'complete';
      job.finished = new Date().toISOString();
      await persist();
    } catch (e) {
      job.status = 'error';
      job.error = e.message;
      await persist().catch(() => {});
    } finally {
      running = false;
    }
  })();
  return job;
}
export async function reviewBoard() {
  const [pilot, ws] = await Promise.all([pilotState(), workspace()]);
  return { pilot, candidates: ws.candidates.filter(c => c.label.startsWith('Pilot ')) };
}
