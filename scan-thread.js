import { parentPort, workerData } from 'node:worker_threads';
import { searchTransits } from './public/science.js';
try {
  parentPort.postMessage({ result: searchTransits(workerData.points, workerData.options) });
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
