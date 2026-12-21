import { mkdir, rename, unlink, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { download } from './tess.js';
import { scienceProcess } from './science-service.js';
const exec = promisify(execFile),
  root = path.dirname(fileURLToPath(import.meta.url));
let queue = Promise.resolve();
function coordinates(ra, dec) {
  if (
    ra == null ||
    dec == null ||
    ra === '' ||
    dec === '' ||
    !Number.isFinite(+ra) ||
    !Number.isFinite(+dec) ||
    +ra < 0 ||
    +ra >= 360 ||
    Math.abs(+dec) > 90
  )
    throw Error('Geçerli RA ve Dec gerekli.');
  return [+ra, +dec];
}
export async function ffiSectors(ra, dec) {
  [ra, dec] = coordinates(ra, dec);
  const url = 'https://mast.stsci.edu/tesscut/api/v0.1/sector?' + new URLSearchParams({ ra, dec });
  const data = JSON.parse((await download(url)).toString('utf8'));
  return (data.results || []).map(r => ({ sector: +r.sector, camera: +r.camera, ccd: +r.ccd }));
}
export async function ffiCurve(ra, dec, sector) {
  [ra, dec] = coordinates(ra, dec);
  if (!/^\d{1,4}$/.test(String(sector)) || +sector < 1) throw Error('Geçersiz TESS sektörü.');
  const dir = path.join(root, '.cache', 'ffi'),
    key = ra.toFixed(6) + '-' + dec.toFixed(6) + '-s' + Number(sector);
  const resultFile = path.join(dir, key + '.json'),
    file = path.join(dir, key + '.zip');
  try {
    return JSON.parse(await readFile(resultFile, 'utf8'));
  } catch {}
  const work = async () => {
    await mkdir(dir, { recursive: true });
    const url =
      'https://mast.stsci.edu/tesscut/api/v0.1/astrocut?' + new URLSearchParams({ ra, dec, sector, x: 9, y: 9 });
    if (!existsSync(file)) {
      const temp = file + '.part';
      try {
        await exec(
          process.platform === 'win32' ? 'curl.exe' : 'curl',
          [
            '--fail',
            '--silent',
            '--show-error',
            '--location',
            '--max-time',
            '180',
            '--max-filesize',
            '200000000',
            '--output',
            temp,
            url
          ],
          { windowsHide: true }
        );
        await rename(temp, file);
      } catch (e) {
        await unlink(temp).catch(() => {});
        throw Error('TESSCut kesiti indirilemedi. MAST hizmetini ve sektörü kontrol edin.');
      }
    }
    const data = {
      ...(await scienceProcess('ffi', { file, ra, dec })),
      ra,
      dec,
      sector: +sector,
      source: url,
      mission: 'TESS'
    };
    await (await import('node:fs/promises')).writeFile(resultFile, JSON.stringify(data));
    return data;
  };
  const result = queue.catch(() => {}).then(work);
  queue = result.then(
    () => {},
    () => {}
  );
  return result;
}
export async function ffiField(ra, dec, sector, limit = 6) {
  [ra, dec] = coordinates(ra, dec);
  if (!/^\d{1,4}$/.test(String(sector)) || +sector < 1 || !Number.isInteger(+limit) || +limit < 1 || +limit > 12)
    throw Error('Geçersiz alan sektörü veya hedef sınırı.');
  const dir = path.join(root, '.cache', 'ffi'),
    file = path.join(dir, ra.toFixed(6) + '-' + dec.toFixed(6) + '-s' + Number(sector) + '-field21.zip');
  const url =
    'https://mast.stsci.edu/tesscut/api/v0.1/astrocut?' + new URLSearchParams({ ra, dec, sector, x: 21, y: 21 });
  const work = async () => {
    await mkdir(dir, { recursive: true });
    if (!existsSync(file)) {
      const temp = file + '.part';
      try {
        await exec(
          process.platform === 'win32' ? 'curl.exe' : 'curl',
          [
            '--fail',
            '--silent',
            '--show-error',
            '--location',
            '--max-time',
            '180',
            '--max-filesize',
            '200000000',
            '--output',
            temp,
            url
          ],
          { windowsHide: true }
        );
        await rename(temp, file);
      } catch {
        await unlink(temp).catch(() => {});
        throw Error('TESSCut alanı indirilemedi.');
      }
    }
    return { ...(await scienceProcess('field', { file, limit: +limit })), sector: +sector, source: url };
  };
  const result = queue.catch(() => {}).then(work);
  queue = result.then(
    () => {},
    () => {}
  );
  return result;
}
