import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { download } from './tess.js';
import { separation, contamination, comparePeriod } from './public/discovery-core.js';
const root = path.dirname(fileURLToPath(import.meta.url)),
  cache = path.join(root, '.cache', 'discovery');
export function parseCSV(text) {
  const rows = [];
  let row = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const keys = (rows.shift() || []).map(s => s.replace(/^\uFEFF/, '').trim());
  return rows.map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
}
async function cached(url) {
  const file = path.join(cache, createHash('sha256').update(url).digest('hex') + '.json');
  try {
    const v = JSON.parse(await readFile(file, 'utf8'));
    if (Date.now() - v.time < 86400000) return v.rows;
  } catch {}
  const raw = (await download(url)).toString('utf8');
  if (!/^(?:\uFEFF)?["\w]/.test(raw) || /^error/i.test(raw)) throw Error('Katalog sorgusu başarısız.');
  const rows = parseCSV(raw);
  await mkdir(cache, { recursive: true });
  await writeFile(file, JSON.stringify({ time: Date.now(), rows }));
  return rows;
}
function coord(ra, dec) {
  if (
    ra === null ||
    dec === null ||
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
function nasaURL(query) {
  return 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?' + new URLSearchParams({ query, format: 'csv' });
}
export async function knownEphemerides(tic, fetchRows = cached) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC.');
  const rows = await fetchRows(nasaURL('select toi,pl_orbper,pl_tranmid,pl_trandurh from toi where tid=' + tic));
  return rows
    .filter(
      r => r.pl_orbper !== '' && r.pl_tranmid !== '' && r.pl_trandurh !== '' && +r.pl_orbper > 0 && +r.pl_trandurh > 0
    )
    .map(r => ({ toi: r.toi, period: +r.pl_orbper, epoch: +r.pl_tranmid - 2457000, duration: +r.pl_trandurh }))
    .filter(r => [r.period, r.epoch, r.duration].every(Number.isFinite));
}
function bounds(ra, dec, arcsec) {
  const d = arcsec / 3600,
    spread = Math.min(180, d / Math.max(0.000001, Math.cos((dec * Math.PI) / 180)));
  const lo = (ra - spread + 360) % 360,
    hi = (ra + spread) % 360;
  const raClause =
    spread >= 180 ? '1=1' : lo <= hi ? 'ra between ' + lo + ' and ' + hi : '(ra >= ' + lo + ' or ra <= ' + hi + ')';
  return 'dec between ' + Math.max(-90, dec - d) + ' and ' + Math.min(90, dec + d) + ' and ' + raClause;
}
export async function catalogCheck({ ra, dec, tic, period }, fetchRows = cached) {
  [ra, dec] = coord(ra, dec);
  if (!(Number.isFinite(+period) && +period > 0)) throw Error('Geçerli periyot gerekli.');
  const b = bounds(ra, dec, 5),
    validTic = /^\d{1,12}$/.test(String(tic || '')) ? String(tic) : null;
  const queries = [
    'select top 200 pl_name,hostname,tic_id,ra,dec,pl_orbper from pscomppars where ' + b,
    'select top 200 toi,tid,tfopwg_disp,ra,dec,pl_orbper from toi where ' + (validTic ? 'tid=' + validTic : b)
  ];
  const results = await Promise.allSettled(queries.map(q => fetchRows(nasaURL(q))));
  if (results.every(r => r.status === 'rejected')) throw Error('NASA kataloglarına ulaşılamadı.');
  const matches = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    for (const row of r.value) {
      if (row.ra === '' || row.dec === '') continue;
      const arcsec = separation(ra, dec, +row.ra, +row.dec);
      if (arcsec > 5 && !(i === 1 && validTic && String(row.tid) === validTic)) continue;
      matches.push({
        catalog: i ? 'TOI' : 'PSCompPars',
        name: i ? 'TOI-' + row.toi : row.pl_name,
        disposition: i ? row.tfopwg_disp : 'Confirmed',
        arcsec,
        period: row.pl_orbper ? +row.pl_orbper : null,
        periodMatch: comparePeriod(+period, +row.pl_orbper)
      });
    }
  });
  return {
    matches,
    complete: results.every(r => r.status === 'fulfilled'),
    radiusArcsec: 5,
    source: 'https://exoplanetarchive.ipac.caltech.edu/'
  };
}
export async function gaiaCheck({ ra, dec, aperture = 21 }, fetchRows = cached) {
  [ra, dec] = coord(ra, dec);
  aperture = Number(aperture);
  if (!Number.isFinite(aperture) || aperture < 2 || aperture > 120) throw Error('Açıklık 2–120 yay saniyesi olmalı.');
  const radius = Math.max(aperture, 2) / 3600;
  const query =
    "SELECT TOP 200 source_id, ra, dec, phot_g_mean_mag, ruwe, DISTANCE(POINT('ICRS',ra,dec),POINT('ICRS'," +
    ra +
    ',' +
    dec +
    ")) AS ang_sep FROM gaiadr3.gaia_source WHERE 1=CONTAINS(POINT('ICRS',ra,dec),CIRCLE('ICRS'," +
    ra +
    ',' +
    dec +
    ',' +
    radius +
    ')) ORDER BY ang_sep';
  const url =
    'https://gea.esac.esa.int/tap-server/tap/sync?' +
    new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', QUERY: query });
  const rows = await fetchRows(url);
  const result = contamination(rows, ra, dec, aperture);
  return { ...result, aperture, possiblyTruncated: rows.length >= 200, source: 'https://gea.esac.esa.int/archive/' };
}
