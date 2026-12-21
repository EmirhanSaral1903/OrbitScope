import { readFile, writeFile } from 'node:fs/promises';
import { knownEphemerides } from './discovery-service.js';
const file = 'data/validation5/hosts.json',
  manifest = JSON.parse(await readFile(file, 'utf8'));
for (const h of manifest.hosts) {
  h.known = await knownEphemerides(h.tic);
  console.log(h.tic, h.known.length);
}
await writeFile(file, JSON.stringify(manifest, null, 2));
