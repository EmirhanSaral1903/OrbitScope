import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tessFiles } from './tess.js';
import { publicOrigin } from './security.js';
const root = path.dirname(fileURLToPath(import.meta.url)),
  exec = promisify(execFile);
const localPython = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python =
  process.env.ORBITSCOPE_PYTHON ||
  (existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3');
export function scienceProcess(mode, request) {
  if (
    ![
      'bls',
      'pixels',
      'fit',
      'plan',
      'ffi',
      'multi',
      'field',
      'long',
      'tls',
      'mcmc',
      'ttv',
      'modshift',
      'systematics'
    ].includes(mode)
  )
    throw Error('Geçersiz bilimsel işlem.');
  return new Promise((resolve, reject) => {
    const script = ['tls', 'mcmc', 'ttv', 'modshift'].includes(mode)
      ? 'analysis-backend.py'
      : mode === 'long'
        ? 'long-search.py'
        : mode === 'systematics'
          ? 'event-systematics.py'
          : mode === 'field'
            ? 'ffi-field-backend.py'
            : mode === 'ffi'
              ? 'ffi-backend.py'
              : mode === 'multi'
                ? 'multi-backend.py'
                : ['fit', 'plan'].includes(mode)
                  ? 'discovery-backend.py'
                  : 'science-backend.py';
    const child = spawn(python, [path.join(root, script), mode], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let out = '',
      err = '',
      done = false;
    const timer = setTimeout(
      () => {
        child.kill();
        finish(Error('Bilimsel işlem zaman aşımına uğradı.'));
      },
      ['long', 'mcmc', 'tls'].includes(mode) ? 600000 : 180000
    );
    function finish(error, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    }
    child.stdout.on('data', d => {
      out += d;
      if (out.length > 8 * 1024 * 1024) {
        child.kill();
        finish(Error('Çıktı sınırı aşıldı.'));
      }
    });
    child.stderr.on('data', d => {
      if (err.length < 4000) err += d;
    });
    child.on('error', () => finish(Error('Python bulunamadı. Bilimsel ortam kurulumunu kontrol edin.')));
    child.on('close', code => {
      try {
        const data = JSON.parse(out);
        if (code !== 0 || data.error) throw Error(data.error || err);
        finish(null, data);
      } catch (e) {
        finish(
          Error(
            err.includes('No module named')
              ? 'Astropy kurulu değil. requirements-science.txt dosyasını kurun.'
              : e.message
          )
        );
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(request));
  });
}
export async function pixelProduct(tic, sector) {
  if (!/^\d{1,12}$/.test(String(tic)) || !/^\d{1,4}$/.test(String(sector))) throw Error('Geçersiz TIC veya sektör.');
  const files = await tessFiles(tic, sector, 'tp');
  if (!files.length) throw Error('Bu sektörde hedef piksel dosyası bulunamadı.');
  const f = files[0],
    dir = path.join(root, '.cache', 'pixels'),
    file = path.join(dir, f.filename);
  await mkdir(dir, { recursive: true });
  if (!existsSync(file)) {
    const temp = file + '.' + Date.now() + '.part';
    try {
      await exec(
        process.platform === 'win32' ? 'curl.exe' : 'curl',
        [
          '--fail',
          '--silent',
          '--show-error',
          '--location',
          '--max-time',
          '150',
          '--max-filesize',
          '262144000',
          '--output',
          temp,
          f.source
        ],
        { windowsHide: true }
      );
      await rename(temp, file);
    } catch (e) {
      await unlink(temp).catch(() => {});
      throw Error('Piksel dosyası indirilemedi.');
    }
  }
  return { file, source: f.source };
}
export async function pixelAnalysis({ tic, sector, period, epoch, duration }) {
  if (
    ![period, epoch, duration].every(Number.isFinite) ||
    period <= 0 ||
    duration <= 0 ||
    duration >= (period * 24) / 2
  )
    throw Error('Geçersiz piksel analizi parametreleri.');
  const { file, source } = await pixelProduct(tic, sector);
  return { ...(await scienceProcess('pixels', { file, period, epoch, duration })), source };
}
export async function readJSON(req, limit = 4 * 1024 * 1024) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw Error('JSON içerik gerekli.');
  const origin = process.env.ORBITSCOPE_PUBLIC === '1' ? publicOrigin() : 'http://' + req.headers.host;
  if (req.headers.origin && req.headers.origin !== origin) throw Error('Geçersiz kaynak.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error('İstek boyutu sınırı aşıldı.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
