import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { startCampaign4, campaignState } from './campaign4.js';
import { loadTess } from './server.js';
const config = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : {
      targets: [
        { tic: '88863718', sectors: [34, 61, 88, 99], ra: 122.580465, dec: -5.513852 },
        { tic: '261136679', sectors: [1, 4, 27], ra: 84.29928, dec: -80.464604 }
      ],
      minPeriod: 10,
      maxPeriod: 300,
      vet: true
    };
await startCampaign4(config, { loadTess });
let state;
do {
  await new Promise(r => setTimeout(r, 5000));
  state = await campaignState();
  console.log(state.status, state.done + '/' + state.config.targets.length, state.stage);
} while (state.status === 'running');
await mkdir('data/long-benchmark', { recursive: true });
await writeFile(process.argv[3] || 'data/long-benchmark/campaign.json', JSON.stringify(state, null, 2));
if (state.status !== 'complete' || state.results.some(r => r.error)) process.exitCode = 1;
