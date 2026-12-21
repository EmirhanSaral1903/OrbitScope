import { triceratops } from '../triceratops-service.js';
import { loadTess } from '../server.js';
import assert from 'node:assert/strict';
const r = await triceratops(
  { tic: '88863718', sectors: [34], period: 1.9316462, epoch: 2230.747478, duration: 3.166, samples: 10000 },
  loadTess
);
assert.ok(r.fpp >= 0 && r.fpp <= 1 && r.nfpp >= 0 && r.nfpp <= 1 && r.scenarios.length);
console.log(JSON.stringify({ fpp: r.fpp, nfpp: r.nfpp, scenarios: r.scenarios.length, samples: r.samples }));
