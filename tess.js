import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
export async function download(url) {
  const { stdout } = await exec(curl, ['--fail', '--silent', '--show-error', '--location', '--max-time', '55', url], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true
  });
  return stdout;
}
export async function mast(service, params) {
  const request = { service, params, format: 'json', pagesize: 500, page: 1 };
  const url = 'https://mast.stsci.edu/api/v0/invoke?' + new URLSearchParams({ request: JSON.stringify(request) });
  const data = JSON.parse((await download(url)).toString());
  if (data.status === 'ERROR') throw Error(data.msg || 'MAST sorgusu başarısız.');
  return data.data || [];
}
export async function tessObservations(tic) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC kimliği.');
  const obs = await mast('Mast.Caom.Filtered', {
    columns: '*',
    filters: [
      { paramName: 'obs_collection', values: ['TESS'] },
      { paramName: 'target_name', values: [String(tic)] },
      { paramName: 'dataproduct_type', values: ['timeseries'] }
    ]
  });
  return obs.map(o => ({
    obsid: String(o.obsid),
    id: o.obs_id,
    sector: o.sequence_number,
    exptime: o.t_exptime,
    ra: o.s_ra,
    dec: o.s_dec
  }));
}
export async function tessObservationsAll(tic) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC kimliği.');
  const rows = [];
  for (let page = 1; page <= 20; page++) {
    const request = {
      service: 'Mast.Caom.Filtered',
      params: {
        columns: 'obsid,obs_id,sequence_number,t_exptime,target_name,s_ra,s_dec',
        filters: [
          { paramName: 'obs_collection', values: ['TESS'] },
          { paramName: 'target_name', values: [String(tic)] },
          { paramName: 'dataproduct_type', values: ['timeseries'] }
        ]
      },
      format: 'json',
      pagesize: 500,
      page
    };
    const url = 'https://mast.stsci.edu/api/v0/invoke?' + new URLSearchParams({ request: JSON.stringify(request) });
    let data;
    try {
      data = JSON.parse((await download(url)).toString());
    } catch (e) {
      if (page !== 1) throw e;
      const fallback = await tessObservations(tic);
      return {
        rows: fallback.map(r => ({ sequence_number: r.sector, t_exptime: r.exptime, s_ra: r.ra, s_dec: r.dec })),
        truncated: fallback.length >= 500
      };
    }
    if (data.status === 'ERROR') throw Error(data.msg || 'MAST sorgusu başarısız.');
    const batch = data.data || [];
    rows.push(...batch);
    if (batch.length < 500) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}
export async function tessFiles(tic, sector, kind = 'lc') {
  if (!/^\d{1,12}$/.test(String(tic)) || !/^\d{1,4}$/.test(String(sector))) throw Error('Geçersiz TIC veya sektör.');
  const groups = String(tic).padStart(16, '0').match(/.{4}/g).join('/');
  const prefix = 'tess/public/tid/s' + String(sector).padStart(4, '0') + '/' + groups + '/';
  const url =
    'https://stpubdata.s3.amazonaws.com/?' + new URLSearchParams({ 'list-type': '2', prefix, 'max-keys': '1000' });
  const xml = (await download(url)).toString();
  if (!['lc', 'tp'].includes(kind)) throw Error('Geçersiz ürün türü.');
  return [...xml.matchAll(new RegExp('<Key>([^<]+_' + kind + '\\.fits(?:\\.gz)?)</Key>', 'g'))].map(m => ({
    key: m[1],
    filename: m[1].split('/').at(-1),
    source: 'https://stpubdata.s3.amazonaws.com/' + m[1]
  }));
}
// TESS-SPOC full-frame-image light curves (HLSP, Caldwell et al. 2020): many more stars and sectors than 2-min targets.
export async function tessSpocSectors(tic) {
  if (!/^\d{1,12}$/.test(String(tic))) throw Error('Geçersiz TIC kimliği.');
  const rows = await mast('Mast.Caom.Filtered', {
    columns: 'sequence_number,t_exptime,obs_id',
    filters: [
      { paramName: 'obs_collection', values: ['HLSP'] },
      { paramName: 'provenance_name', values: ['TESS-SPOC'] },
      { paramName: 'target_name', values: [String(tic)] }
    ]
  });
  return [...new Set(rows.map(r => +r.sequence_number).filter(n => n > 0))].sort((a, b) => a - b);
}
export function tessSpocSource(tic, sector) {
  const id = String(tic).padStart(16, '0'),
    s = String(sector).padStart(4, '0');
  const dir = `s${s}/target/${id.slice(0, 4)}/${id.slice(4, 8)}/${id.slice(8, 12)}/${id.slice(12, 16)}`;
  const file = `hlsp_tess-spoc_tess_phot_${id}-s${s}_tess_v1_lc.fits`;
  return `https://mast.stsci.edu/api/v0.1/Download/file?uri=mast:HLSP/tess-spoc/${dir}/${file}`;
}
