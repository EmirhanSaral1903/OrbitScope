import { benchmark } from './autonomy-service.js';
import { writeFile } from 'node:fs/promises';
const report = await benchmark((done, total) => console.log(done + '/' + total));
if (process.argv.includes('--baseline'))
  await writeFile('data/benchmark/baseline.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.metrics, null, 2));
