// ExoFOP-TESS follow-up summary for a TIC. ExoFOP collects the community
// follow-up record (imaging, spectroscopy, ground photometry, notes) for TESS
// targets: https://exofop.ipac.caltech.edu/tess/
// The JSON layout of target.php is not formally versioned, so parsing is
// defensive: unknown sections are listed by name and counted, never guessed.
import { download } from './tess.js';
const SECTIONS = {
  imaging: ['imaging', 'imaging_obs'],
  spectroscopy: ['spectroscopy', 'spectroscopy_obs', 'spectra'],
  photometry: ['time_series', 'timeseries', 'photometry', 'tseries'],
  notes: ['obsnotes', 'observing_notes', 'notes'],
  tois: ['tois', 'toi'],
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
      toi: t.toi ?? t.TOI ?? t.toi_name ?? null,
      disposition: t.tfopwg_disposition ?? t.tfopwg_disp ?? t.disposition ?? t['TFOPWG Disposition'] ?? null,
      period: Number(t.period ?? t.orbital_period ?? t['Period (days)']) || null
    }))
    .filter(t => t.toi != null);
  return {
    tic: String(tic),
    url: 'https://exofop.ipac.caltech.edu/tess/target.php?id=' + tic,
    counts,
    tois,
    otherSections: keys.filter(k => !used.has(k)),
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
