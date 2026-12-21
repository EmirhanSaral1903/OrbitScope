import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const file = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const csv = s => {
  const [head, ...lines] = s.trim().split(/\r?\n/);
  const keys = head.split(',');
  return lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [keys[i], v.replace(/^"|"$/g, '')])));
};
test('application views load real data and open a TESS target', async () => {
  const rows = csv(await file('data/koi.csv')),
    model = JSON.parse(await file('data/model.json'));
  const research = {
    model,
    advanced: JSON.parse(await file('data/advanced-model.json')),
    stars: csv(await file('data/stars.csv')),
    toi: csv(await file('data/toi-pc.csv'))
  };
  const kepler = JSON.parse(await file('data/curves/008013419.json'));
  const tess = JSON.parse(await file('data/tess/88863718-s34.json'));
  const elements = new Map(),
    listeners = {};
  let printed = false,
    printArea;
  const element = key => {
    if (
      ['#planet', '#lightChart', '#periodPlot', '#orbitPlot', '#skyPlot', '#printArea'].includes(key) ||
      key.startsWith('#pixel-')
    )
      return null;
    if (!elements.has(key))
      elements.set(key, { innerHTML: '', textContent: '', value: '88863718', classList: { add() {}, remove() {} } });
    return elements.get(key);
  };
  globalThis.document = {
    querySelector: element,
    addEventListener: (type, fn) => (listeners[type] = fn),
    createElement: () => ({}),
    body: { append: el => (printArea = el) }
  };
  globalThis.window = {
    scrollTo() {},
    print() {
      printed = true;
    }
  };
  globalThis.localStorage = {
    getItem() {
      return null;
    },
    setItem() {}
  };
  const workspace = { candidates: [], automation: { enabled: false, hour: 2, minScore: 7, targets: [], job: null } };
  globalThis.Worker = class {
    postMessage(data) {
      queueMicrotask(() =>
        this.onmessage({
          data: {
            result:
              data.type === 'injection'
                ? [{ truth: { period: 3 }, found: { period: 3 }, status: 'recovered' }]
                : { period: 3, depth: 0.01, duration: 3, epoch: 0.5, snr: 8 }
          }
        })
      );
    }
    terminate() {}
  };
  globalThis.fetch = async (url, options) => {
    let data;
    if (url === '/api/catalog') data = { rows, ready: 12 };
    else if (url === '/api/research') data = research;
    else if (url.startsWith('/api/curve?')) data = kepler;
    else if (url.startsWith('/api/tess/search?')) data = { sectors: [34], cached: true };
    else if (url.startsWith('/api/tess/curve?')) data = tess;
    else if (url === '/api/workspace' && options?.method === 'POST') {
      workspace.candidates.push({ ...JSON.parse(options.body).candidate, status: 'Yeni', notes: '' });
      data = { id: 'test' };
    } else if (url === '/api/workspace') data = workspace;
    else if (url === '/api/science/astropy') data = { period: 3, depth: 0.01 };
    else if (url.startsWith('/api/science/pixels?'))
      data = { inside: [[1]], outside: [[2]], difference: [[1]], nIn: 3, nOut: 4, offsetPixels: 0 };
    else if (url === '/api/discovery/catalog')
      data = {
        complete: true,
        matches: [{ name: 'TOI-1001.01', catalog: 'TOI', arcsec: 0, periodMatch: { kind: 'period' } }]
      };
    else if (url === '/api/discovery/gaia')
      data = {
        target: { source_id: '123' },
        neighbors: [{ source_id: '123', arcsec: 0, phot_g_mean_mag: 10 }],
        blend: 0
      };
    else if (url === '/api/discovery/fit')
      data = {
        model: [
          [-1, 1],
          [0, 0.99],
          [1, 1]
        ],
        bins: [[0, 0.99]],
        radiusRatio: 0.1,
        inclination: 89,
        aOverR: 10,
        impact: 0.2,
        converged: true,
        binaryMinusPlanet: 5,
        deltaBic: 12
      };
    else if (url === '/api/discovery/plan')
      data = { events: [{ utc: '2026-12-21T00:00:00Z', minAltitude: 40, visible: true }], note: 'Test' };
    else if (url === '/api/autonomy')
      data = {
        state: { config: { targets: [], hour: 2, enabled: false }, job: null },
        benchmark: null,
        benchmarkStatus: { status: 'idle' }
      };
    else if (url === '/api/science3')
      data = {
        manifestCount: 250,
        validation: {
          counts: { test: 200, development: 50 },
          methods: {},
          recovery: { periodRecovered: 72, test: 200 }
        },
        pilot: { status: 'idle', results: [] },
        candidates: []
      };
    else if (url === '/api/science4')
      data = { campaign: { status: 'idle', results: [] }, injection: { trials: 2400, hosts: 2, grid: [] } };
    else if (url === '/api/autonomy/field')
      data = {
        stars: [{ ra: 122, dec: -5, found: { period: 3 }, assessment: { candidate: true } }],
        source: 'https://mast.stsci.edu/'
      };
    else throw Error('Unexpected URL ' + url);
    return { ok: true, json: async () => data };
  };
  const click = dataset => listeners.click({ target: { closest: () => ({ dataset, matches: () => false }) } });
  const flush = () => new Promise(resolve => setTimeout(resolve, 30));
  await import('../public/app.js');
  await flush();
  assert.match(element('#main').innerHTML, /Gözlem paneli/);
  click({ nav: 'lab' });
  await flush();
  assert.match(element('#main').innerHTML, /BLS periodogramı/);
  assert.match(element('#main').innerHTML, /Model ile sıralama/);
  click({ nav: 'sky' });
  await flush();
  assert.match(element('#main').innerHTML, /Gökyüzü haritası/);
  click({ nav: 'tess' });
  click({ action: 'tess-search' });
  await flush();
  assert.match(element('#main').innerHTML, /Sektör 34/);
  click({ action: 'tess-open' });
  await flush();
  assert.match(element('#main').innerHTML, /TOI-1001.01/);
  assert.match(element('#main').innerHTML, /TESS fotometrisi/);
  click({ nav: 'lab' });
  await flush();
  assert.match(element('#main').innerHTML, /Geçiş takvimi/);
  assert.match(element('#main').innerHTML, /Belirsizlik aralıkları/);
  click({ action: 'inject' });
  await flush();
  assert.match(element('#main').innerHTML, /Geri bulundu/);
  click({ action: 'astropy' });
  await flush();
  assert.match(element('#main').innerHTML, /Astropy periyodu/);
  click({ action: 'pixels' });
  await flush();
  assert.match(element('#main').innerHTML, /Fark görüntüsü/);
  click({ action: 'save-candidate' });
  await flush();
  click({ action: 'print-report' });
  assert.ok(printed);
  assert.match(printArea.innerHTML, /Araştırma raporu/);
  click({ nav: 'archive' });
  click({ action: 'rank' });
  assert.match(element('#main').innerHTML, /ML skoru/);
  click({ nav: 'workspace' });
  await flush();
  assert.match(element('#main').innerHTML, /TOI-1001.01/);
  click({ nav: 'automation' });
  await flush();
  assert.match(element('#main').innerHTML, /Tarama ayarları/);
  click({ nav: 'discovery' });
  await flush();
  assert.match(element('#main').innerHTML, /Keşif merkezi/);
  click({ action: 'discover-catalog' });
  await flush();
  assert.match(element('#main').innerHTML, /TOI-1001.01/);
  click({ action: 'discover-gaia' });
  await flush();
  assert.match(element('#main').innerHTML, /Hedef Gaia 123/);
  click({ action: 'discover-fit' });
  await flush();
  assert.match(element('#main').innerHTML, /Çift yıldız − gezegen BIC/);
  listeners.input({ target: { dataset: { draft: 'lat' }, value: '41' } });
  listeners.input({ target: { dataset: { draft: 'lon' }, value: '29' } });
  click({ action: 'discover-plan' });
  await flush();
  assert.match(element('#main').innerHTML, /2026-12-21T00:00:00Z/);
  click({ nav: 'autonomy' });
  await flush();
  assert.match(element('#main').innerHTML, /Kör doğrulama/);
  click({ action: 'auto-field' });
  await flush();
  assert.match(element('#main').innerHTML, /Alandaki yıldızları tara/);
  assert.match(element('#main').innerHTML, /Aday/);
  click({ nav: 'science3' });
  await flush();
  assert.match(element('#main').innerHTML, /OrbitScope 3.0/);
  assert.match(element('#main').innerHTML, /200 test/);
  assert.match(element('#main').innerHTML, /Araştırma panosu/);
  click({ nav: 'science4' });
  await flush();
  assert.match(element('#main').innerHTML, /Uzun periyot araştırması/);
  assert.match(element('#main').innerHTML, /2400 deneme/);
});
