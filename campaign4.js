import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tessObservationsAll } from './tess.js';
import { scienceProcess, pixelAnalysis } from './science-service.js';
import { catalogCheck, gaiaCheck, knownEphemerides } from './discovery-service.js';
import { prepare, fold } from './public/science.js';
import { vet } from './public/research.js';
import {
  observationWindows,
  singlePosterior,
  bestPixelSector,
  vetSummary,
  maskKnownPoints,
  decimate
} from './science4.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const folder = process.env.ORBITSCOPE_CAMPAIGN4_DIR || path.join(root, '.cache', 'campaign4');
const file = path.join(folder, 'state.json');
let state,
  loading,
  running = false;
export function validateCampaign4(input) {
  if (!Array.isArray(input?.targets) || !input.targets.length || input.targets.length > 20)
    throw Error('1–20 TIC hedefi gerekli.');
  const targets = input.targets.map(t => {
    if (!/^\d{1,12}$/.test(String(t.tic))) throw Error('Geçersiz TIC.');
    const sectors = t.sectors?.length ? [...new Set(t.sectors.map(Number))].sort((a, b) => a - b) : null;
    if (sectors && (sectors.length > 150 || sectors.some(s => !Number.isInteger(s) || s < 1 || s > 9999)))
      throw Error('Geçersiz sektör.');
    const density = t.density == null ? 1.408 : Number(t.density);
    if (!Number.isFinite(density) || density <= 0 || density > 1000) throw Error('Geçersiz yıldız yoğunluğu.');
    const ra = t.ra == null ? null : Number(t.ra),
      dec = t.dec == null ? null : Number(t.dec);
    if (
      (ra === null) !== (dec === null) ||
      (ra !== null && (!Number.isFinite(ra) || ra < 0 || ra >= 360 || !Number.isFinite(dec) || Math.abs(dec) > 90))
    )
      throw Error('Geçersiz koordinat.');
    return { tic: String(t.tic), sectors, density, ra, dec };
  });
  if (new Set(targets.map(t => t.tic)).size !== targets.length) throw Error('TIC hedefleri benzersiz olmalı.');
  const min = Number(input.minPeriod ?? 10),
    max = Number(input.maxPeriod ?? 300);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 2 || max > 300 || max <= min)
    throw Error('Geçersiz periyot aralığı.');
  return { targets, minPeriod: min, maxPeriod: max, vet: input.vet !== false };
}
export async function campaignState() {
  if (state) return state;
  if (!loading)
    loading = (async () => {
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
        if (state.status === 'running') state.status = 'interrupted';
      } catch {
        try {
          state = JSON.parse(await readFile(path.join(root, 'data', 'long-benchmark', 'campaign-auto.json'), 'utf8'));
        } catch {
          try {
            state = JSON.parse(await readFile(path.join(root, 'data', 'long-benchmark', 'campaign.json'), 'utf8'));
          } catch {
            state = { status: 'idle', results: [] };
          }
        }
      }
      if (state.status === 'complete' && !state.reviewQueue) state.reviewQueue = rankCampaign(state.results || []);
      return state;
    })();
  return loading;
}
export function rankCampaign(results) {
  const queue = [];
  for (const r of results) {
    const found = r.search?.found,
      checks = r.checks;
    if (!found || r.maskWarning || !checks?.catalog?.complete || checks.catalog.matches.length) continue;
    const flags = checks.summary?.flags || [];
    queue.push({
      tic: r.tic,
      period: found.period,
      epoch: found.epoch,
      duration: found.duration,
      snr: found.snr,
      events: found.events,
      flags,
      priority: (found.snr * Math.sqrt(found.events)) / (1 + flags.length)
    });
  }
  return queue.sort((a, b) => b.priority - a.priority);
}
async function persist() {
  await mkdir(folder, { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(state, null, 2));
  await rename(file + '.tmp', file);
}
export async function analyzeLongTarget(target, config, deps, progress = () => {}) {
  progress('MAST sektörleri sorgulanıyor');
  let obs;
  if (target.sectors && target.ra !== null)
    obs = { rows: [], truncated: false, error: 'Sabit sektör ve koordinatlar kullanıldı.' };
  else
    try {
      obs = await (deps.observations || tessObservationsAll)(target.tic);
    } catch (e) {
      if (!target.sectors) throw Error('MAST sektör sorgusu başarısız. ' + e.message);
      obs = { rows: [], truncated: true, error: 'MAST sorgusu başarısız; yalnızca istenen sektörler kullanıldı.' };
    }
  const rows = obs.rows.filter(r => Number(r.sequence_number) > 0);
  const available = [...new Set(rows.map(r => +r.sequence_number))].sort((a, b) => a - b);
  const requested = target.sectors || available;
  if (!requested.length) throw Error('TESS sektörü bulunamadı.');
  const sectors = [],
    errors = [];
  let cursor = 0,
    done = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, requested.length) }, async () => {
      while (cursor < requested.length) {
        const sector = requested[cursor++];
        try {
          const curve = await deps.loadTess(target.tic, String(sector));
          if (curve.points.length < 100) throw Error('Ölçüm yetersiz.');
          sectors.push({ ...curve, sector, points: decimate(curve.points, 8000) });
        } catch (e) {
          errors.push({ sector, error: e.message });
        }
        progress('Sektörler ' + ++done + ' / ' + requested.length);
      }
    })
  );
  sectors.sort((a, b) => a.sector - b.sector);
  if (!sectors.length) throw Error('Kullanılabilir SPOC ışık eğrisi yok.');
  progress('Uzun periyot araması');
  let known = [],
    maskWarning = null;
  try {
    known = await (deps.knownEphemerides || knownEphemerides)(target.tic);
  } catch (e) {
    maskWarning = 'Bilinen geçişler sorgulanamadı. ' + e.message;
  }
  const search = await scienceProcess('long', {
    sectors: sectors.map(s => ({ sector: s.sector, points: s.points })),
    minPeriod: config.minPeriod,
    maxPeriod: config.maxPeriod,
    maxSignals: 3,
    nullTest: true,
    known
  });
  // Event-level centroid / data-gap check for each reported signal (needs the SPOC light-curve files).
  const spans = sectors
    .filter(s => s.source && s.points.length)
    .map(s => ({ sector: s.sector, source: s.source, start: s.points[0][0], end: s.points.at(-1)[0] }));
  if (config.vet && spans.length)
    for (const s of search.signals || []) {
      try {
        s.systematics = await (deps.science || scienceProcess)('systematics', { sectors: spans, signal: s });
      } catch (e) {
        s.systematics = { error: e.message };
      }
    }
  const windows = observationWindows(sectors),
    found = search.found;
  const singles = search.events
    .filter(
      e =>
        e.depth > 0 &&
        e.depth < 0.25 &&
        (!found || Math.abs(fold(e.epoch, found.period, found.epoch)) > (found.duration / 24 + e.duration) / 2)
    )
    .slice(0, 5)
    .map(e => ({
      ...e,
      posterior: singlePosterior({
        duration: e.duration * 24,
        depth: e.depth,
        epoch: e.epoch,
        windows,
        density: target.density,
        maxPeriod: config.maxPeriod
      })
    }));
  let checks = null;
  const ra = target.ra ?? rows.find(r => r.s_ra != null)?.s_ra,
    dec = target.dec ?? rows.find(r => r.s_dec != null)?.s_dec;
  if (found && config.vet) {
    progress('Piksel, Gaia ve katalog kontrolleri');
    const points = maskKnownPoints(
      sectors
        .flatMap(s => prepare(s.points, { window: Math.max(1, (found.duration / 24) * 3) }))
        .sort((a, b) => a[0] - b[0]),
      known
    );
    const v = vet(points, found.period, found.epoch, found.duration);
    const selected = bestPixelSector(sectors, found),
      issues = [];
    const safe = async (name, fn) => {
      try {
        return await fn();
      } catch (e) {
        issues.push({ name, error: e.message });
        return null;
      }
    };
    const [pixels, gaia, catalog] = await Promise.all([
      selected?.count >= 3
        ? safe('pixels', () => pixelAnalysis({ tic: target.tic, sector: selected.sector, ...found }))
        : null,
      ra != null && dec != null ? safe('gaia', () => gaiaCheck({ ra, dec })) : null,
      ra != null && dec != null
        ? safe('catalog', () => catalogCheck({ ra, dec, tic: target.tic, period: found.period }))
        : null
    ]);
    checks = {
      sector: selected?.sector,
      pixels: pixels
        ? { offsetPixels: pixels.offsetPixels, nIn: pixels.nIn, nOut: pixels.nOut, source: pixels.source }
        : null,
      gaia: gaia ? { blend: gaia.blend, neighbors: gaia.neighbors?.length, source: gaia.source } : null,
      catalog,
      vet: v,
      summary: vetSummary({ pixels, gaia, catalog, vet: v }),
      issues
    };
  }
  return {
    tic: target.tic,
    ra,
    dec,
    available,
    requested,
    truncated: obs.truncated,
    observationWarning: obs.error,
    sectors: sectors.map(s => ({ sector: s.sector, source: s.source, points: s.points.length })),
    errors,
    known,
    maskWarning,
    windows,
    search,
    singles,
    checks
  };
}
export async function startCampaign4(input, deps) {
  await campaignState();
  if (running) throw Error('Kampanya zaten çalışıyor.');
  const config = validateCampaign4(input);
  state = { status: 'running', config, started: new Date().toISOString(), done: 0, stage: 'Başlıyor', results: [] };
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
      for (const target of config.targets) {
        try {
          job.results.push(
            await analyzeLongTarget(target, config, deps, s => {
              job.stage = target.tic + ' · ' + s;
            })
          );
        } catch (e) {
          job.results.push({ tic: target.tic, error: e.message });
        }
        job.done++;
        await persist();
      }
      job.reviewQueue = rankCampaign(job.results);
      job.status = 'complete';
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
  })();
  return job;
}
