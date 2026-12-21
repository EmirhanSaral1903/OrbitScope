import http from 'node:http';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tessObservations, tessFiles, download } from './tess.js';
import { gunzipSync } from 'node:zlib';
import { scienceProcess, pixelAnalysis, readJSON } from './science-service.js';
import { exofopCheck } from './exofop.js';
import {
  workspace,
  saveCandidate,
  saveAssessment,
  updateCandidate,
  configureAutomation,
  startAutomation,
  stopAutomation,
  startScheduler
} from './research-store.js';
import { catalogCheck, gaiaCheck } from './discovery-service.js';
import { ffiSectors, ffiCurve } from './ffi-service.js';
import {
  compute,
  startBenchmark,
  benchmarkState,
  lastBenchmark,
  loadSectors,
  loadFfiSectors,
  analyzeSectors,
  surveyField
} from './autonomy-service.js';
import {
  autonomyState,
  configureAutonomy,
  startAutonomy,
  stopAutonomy,
  startAutonomyScheduler
} from './autonomy-store.js';
import { startTriceratops, triceratopsState } from './triceratops-service.js';
import { publication } from './publication.js';
import { combineSectors } from './autonomy-science.js';
import { startPilot } from './discovery3.js';
import { science3State, science3Model, science3Package } from './science3-service.js';
import { startCampaign4 } from './campaign4.js';
import { singlePosterior } from './science4.js';
import { science4State, science4Package } from './science4-service.js';
import { securityConfig, createSecurity } from './security.js';
import { campaignState } from './campaign4.js';
import { pilotState } from './discovery3.js';
const security = createSecurity(securityConfig());
let launchQueue = Promise.resolve();
function launchJob(start) {
  if (!security.config.enabled) return start();
  const result = launchQueue.then(async () => {
    const [campaign, pilot, autonomy, triceratops, work] = await Promise.all([
      campaignState(),
      pilotState(),
      autonomyState(),
      triceratopsState(),
      workspace()
    ]);
    if (
      [campaign, pilot, autonomy.job, triceratops, work.automation?.job, benchmarkState()].some(
        j => j?.status === 'running'
      )
    )
      throw Error('Bir araştırma işi zaten çalışıyor. Tamamlanmasını bekleyin.');
    return start();
  });
  launchQueue = result.catch(() => {});
  return result;
}
const exec = promisify(execFile);
const root = path.dirname(fileURLToPath(import.meta.url));
let autonomyDepsPromise;
function autonomyDeps() {
  return (autonomyDepsPromise ??= readFile(path.join(root, 'data', 'model.json'), 'utf8').then(s => ({
    model: JSON.parse(s),
    tessSearch,
    loadTess
  })));
}
const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
async function remote(url) {
  const { stdout } = await exec(curl, ['--fail', '--silent', '--show-error', '--location', '--max-time', '45', url], {
    encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true
  });
  return stdout;
}
export function readFits(raw) {
  if (!Buffer.isBuffer(raw) || raw.length < 2880 || raw.toString('ascii', 0, 8) !== 'SIMPLE  ')
    throw Error('Geçersiz FITS dosyası.');
  let offset = 0;
  while (offset < raw.length) {
    const start = offset,
      h = {};
    let ended = false;
    while (offset + 80 <= raw.length) {
      const card = raw.toString('ascii', offset, offset + 80);
      offset += 80;
      const key = card.slice(0, 8).trim();
      if (key === 'END') {
        ended = true;
        break;
      }
      if (card.slice(8, 10) === '= ') h[key] = card.slice(10).split('/')[0].trim().replace(/^'|'$/g, '').trim();
    }
    if (!ended) throw Error('Eksik FITS başlığı.');
    offset = start + Math.ceil((offset - start) / 2880) * 2880;
    let size = Number(h.NAXIS) > 0 ? Math.abs(Number(h.BITPIX)) / 8 : 0;
    for (let i = 1; i <= Number(h.NAXIS); i++) size *= Number(h['NAXIS' + i]);
    size += Number(h.PCOUNT || 0);
    if (!Number.isFinite(size) || size < 0 || offset + size > raw.length) throw Error('Geçersiz FITS veri boyutu.');
    if (h.XTENSION === 'BINTABLE') {
      const fields = {};
      let col = 0;
      const widths = { D: 8, E: 4, J: 4, K: 8, I: 2, B: 1, A: 1, L: 1, X: 1, C: 8, M: 16, P: 8, Q: 16 };
      for (let i = 1; i <= Number(h.TFIELDS); i++) {
        const m = /^(\d*)([A-Z])/.exec(h['TFORM' + i]);
        if (!m || !widths[m[2]]) throw Error('Desteklenmeyen FITS sütunu');
        fields[h['TTYPE' + i]] = { offset: col, type: m[2] };
        col += Number(m[1] || 1) * widths[m[2]];
      }
      if (fields.TIME && (fields.PDCSAP_FLUX || fields.SAP_FLUX)) {
        const read = (row, name) => {
          const f = fields[name];
          if (!f) return 0;
          const p = row + f.offset;
          const methods = { D: 'readDoubleBE', E: 'readFloatBE', J: 'readInt32BE', I: 'readInt16BE', B: 'readUInt8' };
          return methods[f.type] ? raw[methods[f.type]](p) : NaN;
        };
        const points = [];
        for (let i = 0; i < Number(h.NAXIS2); i++) {
          const row = offset + i * Number(h.NAXIS1),
            t = read(row, 'TIME'),
            f = read(row, fields.PDCSAP_FLUX ? 'PDCSAP_FLUX' : 'SAP_FLUX');
          const quality = fields.SAP_QUALITY ? 'SAP_QUALITY' : fields.QUALITY ? 'QUALITY' : null;
          if (Number.isFinite(t) && Number.isFinite(f) && f > 0 && (!quality || read(row, quality) === 0))
            points.push([t, f]);
        }
        return points;
      }
    }
    offset += Math.ceil(size / 2880) * 2880;
  }
  throw Error('FITS ışık eğrisi bulunamadı');
}
function csvRows(text) {
  const lines = text.trim().split(/\r?\n/);
  const split = s => s.match(/("(?:[^"]|"")*"|[^,]+|(?<=,)(?=,|$))/g)?.map(v => v.replace(/^"|"$/g, '')) || [];
  const keys = split(lines.shift().replace(/^\uFEFF/, ''));
  return lines.map(line => Object.fromEntries(split(line).map((v, i) => [keys[i], v])));
}
const columns = [
  'kepoi_name',
  'kepid',
  'koi_disposition',
  'koi_period',
  'koi_duration',
  'koi_depth',
  'koi_prad',
  'koi_model_snr',
  'koi_time0bk',
  'ra',
  'dec',
  'koi_srad',
  'koi_smass',
  'koi_steff'
];
const query =
  'select top 12 ' +
  columns.join(',') +
  " from cumulative where koi_disposition='CANDIDATE' and koi_prad between 1 and 6 and koi_depth between 500 and 7000 and koi_period between 3 and 20 and koi_duration between 1 and 6 order by koi_model_snr desc";
const tessCache = path.join(root, 'data', 'tess');
const downloadedTess = path.join(root, '.cache', 'tess');
async function cachedTess(tic, sector) {
  for (const dir of [tessCache, downloadedTess]) {
    try {
      return JSON.parse(await readFile(path.join(dir, tic + '-s' + sector + '.json'), 'utf8'));
    } catch {}
  }
  return null;
}
async function tessSearch(tic, live = false) {
  if (!/^\d{1,12}$/.test(tic)) throw Error('Geçersiz TIC kimliği.');
  const files = await readdir(tessCache);
  const cached = files
    .filter(f => f.startsWith(tic + '-s') && f.endsWith('.json'))
    .map(f => Number(f.match(/-s(\d+)/)?.[1]))
    .filter(Boolean);
  if (cached.length && !live) return { tic, sectors: cached.sort((a, b) => a - b), cached: true };
  const obs = await tessObservations(tic);
  return {
    tic,
    sectors: [...new Set(obs.filter(o => Number(o.exptime) >= 60).map(o => Number(o.sector)))]
      .filter(Boolean)
      .sort((a, b) => a - b),
    cached: false
  };
}
export async function loadTess(tic, sector) {
  if (!/^\d{1,12}$/.test(tic) || !/^\d{1,4}$/.test(sector)) throw Error('Geçersiz TIC veya sektör.');
  const saved = await cachedTess(tic, sector);
  if (saved) return saved;
  const files = await tessFiles(tic, sector);
  if (!files.length) throw Error('Bu sektörde SPOC ışık eğrisi bulunamadı.');
  const f = files[0],
    raw = await download(f.source);
  const points = readFits(f.filename.endsWith('.gz') ? gunzipSync(raw) : raw);
  const data = { tic, sector: Number(sector), source: f.source, filename: f.filename, points };
  await mkdir(downloadedTess, { recursive: true });
  await writeFile(path.join(downloadedTess, tic + '-s' + sector + '.json'), JSON.stringify(data));
  return data;
}
export async function curve(kic) {
  const id = String(kic).padStart(9, '0');
  if (!/^\d{9}$/.test(id)) throw Error('Geçersiz KIC kimliği');
  const file = path.join(root, 'data', 'curves', id + '.json');
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {}
  const base = 'https://archive.stsci.edu/missions/kepler/lightcurves/' + id.slice(0, 4) + '/' + id + '/';
  const listing = (await remote(base)).toString();
  const files = [...new Set(listing.match(new RegExp('kplr' + id + '-\\d+_llc\\.fits(?:\\.gz)?', 'g')) || [])].sort();
  if (!files.length) throw Error('Bu hedef için Kepler ışık eğrisi bulunamadı');
  const filename = files[Math.min(2, files.length - 1)],
    source = base + filename;
  const raw = await remote(source);
  const { gunzipSync } = await import('node:zlib');
  const points = readFits(filename.endsWith('.gz') ? gunzipSync(raw) : raw);
  const result = { source, filename, points };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(result));
  return result;
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};
export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (await security.guard(req, res, url)) return;
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'GET' && url.pathname === '/api/science4') return json(await science4State());
    if (req.method === 'POST' && url.pathname === '/api/science4/campaign') {
      const b = await readJSON(req);
      return json(await launchJob(() => startCampaign4(b, { loadTess })));
    }
    if (req.method === 'POST' && url.pathname === '/api/science4/single')
      return json(singlePosterior(await readJSON(req)));
    if (req.method === 'GET' && url.pathname === '/api/science4/package') {
      const data = await science4Package();
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="orbitscope-4-research.zip"'
      });
      return res.end(data);
    }
    if (req.method === 'GET' && url.pathname === '/api/science3') return json(await science3State());
    if (req.method === 'POST' && url.pathname === '/api/science3/pilot') {
      const b = await readJSON(req),
        { model, cut } = await science3Model();
      const base = (await autonomyDeps()).model;
      return json(await launchJob(() => startPilot(b.fields, base, model, cut)));
    }
    if (req.method === 'GET' && url.pathname === '/api/science3/package') {
      const data = await science3Package();
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="orbitscope-3-research.zip"'
      });
      return res.end(data);
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/autonomy/')) {
      const b = await readJSON(req),
        action = url.pathname.slice('/api/autonomy/'.length);
      if (action === 'benchmark') return json(await launchJob(() => startBenchmark()));
      if (action === 'configure') {
        if (security.config.enabled) return json({ error: 'Genel erişimde zamanlama kapalı.' }, 403);
        return json(await configureAutonomy(b));
      }
      if (action === 'start') return json(await launchJob(() => startAutonomy(!!b.resume)));
      if (action === 'stop') return json(await stopAutonomy());
      if (action === 'ffi-sectors') return json({ sectors: await ffiSectors(b.ra, b.dec) });
      if (action === 'ffi') {
        const c = await ffiCurve(b.ra, b.dec, b.sector);
        return json({
          ...c,
          points: c.points.filter((_, i) => i % Math.max(1, Math.ceil(c.points.length / 6000)) === 0)
        });
      }
      if (action === 'field') return json(await surveyField(b, (await autonomyDeps()).model));
      if (action === 'multi' || action === 'single') {
        const deps = await autonomyDeps();
        const sectors =
          b.mode === 'ffi'
            ? await loadFfiSectors(b.ra, b.dec, b.sectors || [b.sector])
            : await loadSectors(b.tic, b.sectors, deps);
        if (action === 'multi') return json(await analyzeSectors(sectors, deps.model));
        const result = await compute('sectors', { sectors });
        return json({
          singles: result.singles,
          isolated: result.isolated,
          sectors: sectors.map(s => ({ sector: s.sector, source: s.source })),
          points: result.points.filter((_, i) => i % Math.max(1, Math.ceil(result.points.length / 6000)) === 0)
        });
      }
      if (action === 'triceratops') return json(await launchJob(() => startTriceratops(b, loadTess)));
      if (action === 'report') {
        const snapshot = b.snapshot || {};
        if (snapshot.ephemeris?.tic && !snapshot.points) {
          const sectors = await loadSectors(snapshot.ephemeris.tic, snapshot.ephemeris.sectors, await autonomyDeps());
          const points = combineSectors(sectors),
            stride = Math.max(1, Math.ceil(points.length / 6000));
          snapshot.points = points.filter((_, i) => i % stride === 0);
          snapshot.source = sectors.map(s => ({ sector: s.sector, source: s.source }));
        }
        const data = publication(snapshot, await lastBenchmark(), (await autonomyState()).job);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="orbitscope-research.zip"'
        });
        return res.end(data);
      }
      throw Error('Bilinmeyen keşif hattı işlemi.');
    }
    if (req.method === 'GET' && url.pathname === '/api/autonomy') {
      return json({
        state: await autonomyState(),
        benchmark: await lastBenchmark(),
        benchmarkStatus: benchmarkState(),
        triceratops: await triceratopsState()
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/workspace') {
      const b = await readJSON(req);
      if (b.action === 'save') return json({ id: await saveCandidate(b.candidate) });
      if (b.action === 'assessment') return json({ id: await saveAssessment(b.candidate, b.assessment) });
      if (b.action === 'update') return json({ candidate: await updateCandidate(b.id, b.status, b.notes) });
      throw Error('Geçersiz aday işlemi.');
    }
    if (req.method === 'POST' && url.pathname === '/api/automation') {
      const b = await readJSON(req);
      if (b.action === 'configure') {
        if (security.config.enabled) return json({ error: 'Genel erişimde zamanlama kapalı.' }, 403);
        return json({ automation: await configureAutomation(b.config) });
      }
      if (b.action === 'start') return json({ job: await launchJob(() => startAutomation()) });
      if (b.action === 'stop') return json({ job: await stopAutomation() });
      throw Error('Geçersiz tarama işlemi.');
    }
    if (req.method === 'POST' && url.pathname === '/api/science/astropy') {
      const body = await readJSON(req);
      if (!Array.isArray(body.points) || body.points.length > 30000 || body.points.length < 30)
        throw Error('Geçersiz ölçüm dizisi.');
      return json(await scienceProcess('bls', body));
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/discovery/')) {
      const b = await readJSON(req),
        action = url.pathname.slice('/api/discovery/'.length);
      if (action === 'catalog') return json(await catalogCheck(b));
      if (action === 'gaia') return json(await gaiaCheck(b));
      if (action === 'coordinates') {
        if (!/^\d{1,12}$/.test(String(b.tic))) throw Error('Geçersiz TIC.');
        const obs = await tessObservations(String(b.tic)),
          v = obs.find(o => o.ra != null && o.dec != null);
        if (!v) throw Error('TESS hedef koordinatları bulunamadı.');
        return json({ ra: v.ra, dec: v.dec });
      }
      if (action === 'fit') {
        if (!Array.isArray(b.points) || b.points.length < 30 || b.points.length > 30000)
          throw Error('Geçersiz ölçüm dizisi.');
        return json(await scienceProcess('fit', b));
      }
      if (action === 'plan') return json(await scienceProcess('plan', b));
      if (['tls', 'mcmc', 'ttv', 'modshift'].includes(action)) {
        if (!Array.isArray(b.points) || b.points.length < 30 || b.points.length > 60000)
          throw Error('Geçersiz ölçüm dizisi.');
        if (action === 'mcmc' && b.steps != null && !(Number(b.steps) >= 500 && Number(b.steps) <= 20000))
          throw Error('MCMC adım sayısı 500–20000 olmalı.');
        return json(await scienceProcess(action, b));
      }
      if (action === 'exofop') return json(await exofopCheck(b.tic));
      throw Error('Bilinmeyen keşif işlemi.');
    }
    if (req.method !== 'GET') return json({ error: 'Yöntem desteklenmiyor' }, 405);
    if (url.pathname === '/api/catalog') {
      const ready = async rows => {
        const files = await readdir(path.join(root, 'data', 'curves'));
        return rows.filter(r => files.includes(String(r.kepid).padStart(9, '0') + '.json')).length;
      };
      if (url.searchParams.get('live') === '1') {
        const endpoint =
          'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'csv' });
        const rows = csvRows((await remote(endpoint)).toString());
        return json({ rows, ready: await ready(rows), source: 'NASA Exoplanet Archive', live: true });
      }
      const rows = csvRows(await readFile(path.join(root, 'data', 'koi.csv'), 'utf8'));
      return json({ rows, ready: await ready(rows), source: 'NASA Exoplanet Archive', live: false });
    }
    if (url.pathname === '/api/curve') return json(await curve(url.searchParams.get('kic') || ''));
    if (url.pathname === '/api/research') {
      const [model, stars, toi, advanced] = await Promise.all([
        readFile(path.join(root, 'data', 'model.json'), 'utf8'),
        readFile(path.join(root, 'data', 'stars.csv'), 'utf8'),
        readFile(path.join(root, 'data', 'toi-pc.csv'), 'utf8'),
        readFile(path.join(root, 'data', 'advanced-model.json'), 'utf8')
      ]);
      return json({
        model: JSON.parse(model),
        advanced: JSON.parse(advanced),
        stars: csvRows(stars),
        toi: csvRows(toi)
      });
    }
    if (url.pathname === '/api/workspace') return json(await workspace());
    if (url.pathname === '/api/tess/search')
      return json(await tessSearch(url.searchParams.get('tic') || '', url.searchParams.get('live') === '1'));
    if (url.pathname === '/api/tess/catalog') {
      const q =
        "select top 50 toi,tid,tfopwg_disp,pl_orbper,pl_tranmid,pl_trandurh,pl_trandep,pl_rade,st_rad,ra,dec,st_teff,st_dist from toi where tfopwg_disp='PC' and pl_orbper>1 and pl_trandep>100 order by toi";
      const endpoint =
        'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query: q, format: 'csv' });
      return json({ rows: csvRows((await remote(endpoint)).toString()) });
    }
    if (url.pathname === '/api/tess/curve')
      return json(await loadTess(url.searchParams.get('tic') || '', url.searchParams.get('sector') || ''));
    if (url.pathname === '/api/science/pixels')
      return json(
        await pixelAnalysis({
          tic: url.searchParams.get('tic'),
          sector: url.searchParams.get('sector'),
          period: Number(url.searchParams.get('period')),
          epoch: Number(url.searchParams.get('epoch')),
          duration: Number(url.searchParams.get('duration'))
        })
      );
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (
      ![
        'index.html',
        'app.js',
        'science.js',
        'research.js',
        'validation.js',
        'advanced.js',
        'discovery-core.js',
        'discovery-ui.js',
        'autonomy-ui.js',
        'autonomy-core.js',
        'science3-ui.js',
        'science4-ui.js',
        'lab-ui.js',
        'worker.js',
        'style.css'
      ].includes(name)
    )
      return json({ error: 'Bulunamadı' }, 404);
    const content = await readFile(path.join(root, 'public', name));
    res.writeHead(200, { 'Content-Type': mime[path.extname(name)] || 'application/octet-stream' });
    res.end(content);
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify(
        security.config.enabled
          ? { error: 'İşlem tamamlanamadı. Girdi ve sunucu durumunu kontrol edin.' }
          : { error: e.message || 'Veri alınamadı.', detail: e.message }
      )
    );
  }
});
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(Number(process.env.PORT || 3000), security.config.host, async () => {
    console.log('OrbitScope port ' + (process.env.PORT || 3000));
    if (security.config.enabled) return;
    const model = JSON.parse(await readFile(path.join(root, 'data', 'advanced-model.json'), 'utf8'));
    await startScheduler({ tessSearch, loadTess, model });
    await startAutonomyScheduler(await autonomyDeps());
  });
}
