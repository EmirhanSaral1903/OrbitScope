import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { startPilot, pilotState } from './discovery3.js';
const fields = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : [{ ra: 122.580465, dec: -5.513852, sector: 34 }];
const oldModel = JSON.parse(await readFile('data/model.json', 'utf8'));
await startPilot(fields, oldModel);
let state;
do {
  await new Promise(r => setTimeout(r, 5000));
  state = await pilotState();
  console.log(state.status, state.done + '/' + state.fields.length);
} while (state.status === 'running');
await mkdir('data/tess-benchmark', { recursive: true });
await writeFile('data/tess-benchmark/pilot.json', JSON.stringify(state, null, 2));
if (state.status !== 'complete' || state.results.some(r => r.error)) process.exitCode = 1;
