// ExoFOP-TESS follow-up summary for a TIC. ExoFOP collects the community
// follow-up record (imaging, spectroscopy, ground photometry, notes) for TESS
// targets: https://exofop.ipac.caltech.edu/tess/
// target.php?json layout (checked 2026-12-21): basic_info, coordinates, tois,
// ctois, planet_parameters, stellar_parameters, stellar_companions, imaging,
// spectroscopy, time_series, files, plus *_units tables. The layout is not
// formally versioned, so parsing is defensive: unknown sections are listed.
import { download } from './tess.js';
const SECTIONS = {
  imaging: ['imaging', 'imaging_obs'],
  spectroscopy: ['spectroscopy', 'spectroscopy_obs', 'spectra'],
  photometry: ['time_series', 'timeseries', 'photometry', 'tseries'],
  companions: ['stellar_companions'],
  tois: ['tois', 'toi'],
  ctois: ['ctois'],
  files: ['files']
};
const asArray = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
export function summarizeExofop(data, tic) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('ExoFOP yanıtı beklenen biçimde değil.');
  const keys = Object.keys(data),
    lower = new Map(keys.map(k => [k.toLowerCase(), k])),
    counts = {},
    used = new Set();
  for (const [name, aliases] of Object.entries(SECTIONS)) {
    const key = aliases.map(a => lower.get(a)).find(Boolean);
    if (key) {
      counts[name] = asArray(data[key]).length;
      used.add(key);
    } else counts[name] = null;
  }
  const tois = asArray(data[lower.get('tois') ?? lower.get('toi')])
    .map(t => ({
      toi: t.toi ?? t.TOI ?? null,
      // TFOPWG (community) disposition, falling back to the TESS project disposition.
      disposition: t.disp_tfop || t.disp_tess || t.tfopwg_disposition || null,
      tessDisposition: t.disp_tess || null
    }))
    .filter(t => t.toi != null);
  return {
    tic: String(tic),
    url: 'https://exofop.ipac.caltech.edu/tess/target.php?id=' + tic,
    counts,
    tois,
    confirmedPlanets: data.basic_info?.confirmed_planets || null,
    contaminationRatio: Number(data.basic_info?.tic_contamination_ratio) || null,
    otherSections: keys.filter(k => !used.has(k) && !k.endsWith('_units')),
    note: 'ExoFOP topluluk kayıtlarının sayısını gösterir. Kayıt olmaması gözlem yapılmadığını kanıtlamaz; ayrıntılar için bağlantıyı açın.'
  };
}
export async function exofopCheck(tic, fetchText = download) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC.');
  const raw = (await fetchText('https://exofop.ipac.caltech.edu/tess/target.php?id=' + tic + '&json')).toString();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error('ExoFOP JSON yanıtı okunamadı.');
  }
  return summarizeExofop(data, tic);
}
