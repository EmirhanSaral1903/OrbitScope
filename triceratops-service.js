import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { combineSectors } from './autonomy-science.js';
import { pixelProduct } from './science-service.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const local = path.join(root, '.venv-triceratops', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.ORBITSCOPE_TRICERATOPS_PYTHON || (existsSync(local) ? local : null);
let running = false;
let job, jobLoading;
const jobDir = path.join(root, '.cache', 'autonomy'),
  jobFile = path.join(jobDir, 'triceratops.json');
export async function triceratopsState() {
  if (job) return job;
  if (!jobLoading)
    jobLoading = (async () => {
      try {
        job = JSON.parse(await readFile(jobFile, 'utf8'));
        if (job.status === 'running') job.status = 'interrupted';
      } catch {
        job = { status: 'idle' };
      }
      return job;
    })();
  return jobLoading;
}
async function persistJob() {
  await mkdir(jobDir, { recursive: true });
  await writeFile(jobFile, JSON.stringify(job, null, 2));
}
export async function startTriceratops(input, loadTess) {
  await triceratopsState();
  if (job.status === 'running') throw Error('Bir TRICERATOPS işlemi zaten çalışıyor.');
  const req = validateTess(input);
  if (!python) throw Error('TRICERATOPS ortamı kurulmadı. README kurulumunu uygulayın.');
  job = { status: 'running', input: req, started: new Date().toISOString() };
  await persistJob();
  triceratops(req, loadTess)
    .then(
      async result => {
        job = { ...job, status: 'complete', result, finished: new Date().toISOString() };
        await persistJob();
      },
      async e => {
        job = { ...job, status: 'error', error: e.message, finished: new Date().toISOString() };
        await persistJob();
      }
    )
    .catch(() => {});
  return job;
}
export function validateTess({ tic, sectors, period, epoch, duration, samples = 10000 }) {
  if (
    !/^\d{1,12}$/.test(String(tic)) ||
    !Array.isArray(sectors) ||
    !sectors.length ||
    sectors.length > 8 ||
    sectors.some(s => !Number.isInteger(+s) || +s < 1 || +s > 9999) ||
    ![period, epoch, duration].every(Number.isFinite) ||
    period <= 0 ||
    duration <= 0 ||
    duration >= period * 12 ||
    !Number.isInteger(samples) ||
    samples < 10000 ||
    samples > 200000
  )
    throw Error('Geçersiz TRICERATOPS parametreleri.');
  return { tic: String(tic), sectors: sectors.map(Number), period, epoch, duration, samples };
}
export async function triceratops(input, loadTess) {
  const req = validateTess(input);
  if (running) throw Error('Bir TRICERATOPS işlemi zaten çalışıyor.');
  running = true;
  try {
    if (!python) throw Error('TRICERATOPS ortamı kurulmadı. README kurulumunu uygulayın.');
    const curves = [];
    for (const s of req.sectors) curves.push(await loadTess(req.tic, String(s)));
    req.points = combineSectors(curves);
    req.apertureFiles = [];
    for (const s of req.sectors) req.apertureFiles.push((await pixelProduct(req.tic, s)).file);
    req.cache = path.join(root, '.cache', 'triceratops');
    await mkdir(req.cache, { recursive: true });
    return await new Promise((resolve, reject) => {
      const child = spawn(python, [path.join(root, 'triceratops-backend.py')], {
        cwd: req.cache,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, MPLBACKEND: 'Agg' }
      });
      let out = '',
        err = '',
        done = false;
      const finish = (e, v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        e ? reject(e) : resolve(v);
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(Error('TRICERATOPS zaman aşımına uğradı.'));
      }, 1200000);
      child.stdout.on('data', d => {
        out += d;
        if (out.length > 1000000) {
          child.kill();
          finish(Error('Çıktı sınırı aşıldı.'));
        }
      });
      child.stderr.on('data', d => {
        err = (err + d).slice(-3000);
      });
      child.on('error', () => finish(Error('TRICERATOPS Python ortamı başlatılamadı.')));
      child.on('close', code => {
        try {
          const r = JSON.parse(out);
          if (code !== 0 || r.error) throw Error(r.error || err);
          finish(null, r);
        } catch (e) {
          finish(
            Error(
              process.env.ORBITSCOPE_TRICERATOPS_DEBUG
                ? err
                : err.includes('No module named')
                  ? 'TRICERATOPS bağımlılıklarını kurun.'
                  : e.message
            )
          );
        }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(req));
    });
  } finally {
    running = false;
  }
}
