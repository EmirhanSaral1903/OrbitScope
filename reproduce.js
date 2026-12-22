// Reproduces the 4.3-4.8 measurements with one command.
//
//   node reproduce.js                 analysis stage (needs the caches the prepare stage fills)
//   node reproduce.js --stage all     prepare (network) + analysis
//   node reproduce.js --only fp-features,duo-search
//   node reproduce.js --list
//
// Prepare steps write frozen target lists and are skipped when their output already exists:
// re-running them can pick up new TESS sectors or catalogue changes and so change the sample.
// Use --force to rebuild them anyway. Prepare steps also fill .cache/ with the light curves
// the analysis steps read, so on a fresh clone run `--stage all` once.
// A log with the git commit, durations and SHA-256 of every output is written to
// data/reproduce-log.json.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';

const python = process.env.PYTHON || (existsSync('.venv/bin/python') ? '.venv/bin/python' : 'python');
const workers = String(Math.max(1, Math.min(6, os.cpus().length - 1)));
const ebUrl =
  'https://mast.stsci.edu/api/v0.1/Download/file?uri=mast:HLSP/tess-ebs/hlsp_tess-ebs_tess_lcf-ffi_s0001-s0026_tess_v1.0_cat.csv';

const steps = [
  // Prepare: network, frozen outputs.
  {
    name: 'long-hosts',
    stage: 'prepare',
    cmd: ['node', 'prepare-long-hosts.js'],
    out: ['data/long-benchmark/hosts.json']
  },
  {
    name: 'tess-benchmark',
    stage: 'prepare',
    cmd: ['node', 'prepare-tess-benchmark.js'],
    env: { TESS_BENCH_PER_CLASS: '250' },
    out: ['data/tess-benchmark/manifest.json']
  },
  {
    name: 'validation5-hosts',
    stage: 'prepare',
    cmd: ['node', 'prepare-validation5.js'],
    out: ['data/validation5/hosts.json']
  },
  {
    name: 'real-long-targets',
    stage: 'prepare',
    cmd: ['node', 'prepare-real-long.js'],
    out: ['data/real-long/targets.json']
  },
  {
    name: 'real-long-all-targets',
    stage: 'prepare',
    cmd: ['node', 'prepare-real-long-all.js'],
    out: ['data/real-long/targets-all.json']
  },
  {
    name: 'tic-params',
    stage: 'prepare',
    cmd: ['node', 'prepare-tic-params.js'],
    out: ['data/tess-benchmark/tic.json']
  },
  {
    name: 'duo-targets',
    stage: 'prepare',
    cmd: ['node', 'prepare-duo-search.js'],
    out: ['data/duo-search/targets.json']
  },
  { name: 'gaia-ruwe', stage: 'prepare', cmd: [python, 'prepare-gaia-ruwe.py'], out: ['data/external/gaia-ruwe.json'] },
  {
    name: 'tess-ebs',
    stage: 'prepare',
    cmd: ['curl', '-sSfL', '--max-time', '300', '-o', 'data/external/tess-ebs.csv', ebUrl],
    out: ['data/external/tess-ebs.csv']
  },
  // Cache fill: idempotent, needs the network only for files not yet cached.
  { name: 'validation5-curves', stage: 'prepare', cmd: ['node', 'fetch-validation5.js'], out: [], always: true },
  // Analysis: offline once the caches are filled.
  { name: 'null-short', stage: 'analysis', cmd: ['node', 'null-test-short.js'], out: ['data/null-test/short.json'] },
  {
    name: 'null-long',
    stage: 'analysis',
    cmd: [python, 'null-test.py', '--shifts', '20'],
    out: ['data/null-test/long.json']
  },
  {
    name: 'tess-benchmark-eval',
    stage: 'analysis',
    cmd: ['node', 'evaluate-tess.js'],
    out: ['data/tess-benchmark/results.json']
  },
  {
    name: 'long-injections',
    stage: 'analysis',
    cmd: [python, 'long-injections.py', '--repeats', '100', '--workers', workers],
    out: ['data/long-benchmark/injections.json']
  },
  {
    name: 'validation5',
    stage: 'analysis',
    cmd: [python, 'validation5.py', '--workers', workers],
    out: ['data/validation5/results.json']
  },
  {
    name: 'real-long',
    stage: 'analysis',
    cmd: [python, 'real-long.py', '--systematics', '--workers', workers],
    out: ['data/real-long/results.json']
  },
  {
    name: 'real-long-all',
    stage: 'analysis',
    cmd: [
      python,
      'real-long.py',
      '--targets',
      'data/real-long/targets-all.json',
      '--out',
      'data/real-long/results-all.json',
      '--workers',
      workers
    ],
    out: ['data/real-long/results-all.json']
  },
  {
    name: 'fp-features',
    stage: 'analysis',
    cmd: [python, 'fp-features.py', '--workers', workers],
    out: ['data/tess-benchmark/fp-features.json']
  },
  {
    name: 'duo-search',
    stage: 'analysis',
    cmd: [python, 'duo-search.py', '--workers', workers],
    out: ['data/duo-search/results.json']
  },
  {
    name: 'duo-search-4.7',
    stage: 'analysis',
    cmd: [python, 'duo-search.py', '--pipeline', '4.7', '--workers', workers],
    out: ['data/duo-search/results-veto.json']
  },
  {
    name: 'duo-search-current',
    stage: 'analysis',
    cmd: [python, 'duo-search.py', '--pipeline', 'current', '--workers', workers],
    out: ['data/duo-search/results-current.json']
  },
  {
    name: 'completeness-4.7',
    stage: 'analysis',
    cmd: [python, 'completeness.py', '--pipeline', '4.7', '--workers', workers],
    out: ['data/duo-search/completeness-4.7.json']
  },
  {
    name: 'completeness',
    stage: 'analysis',
    cmd: [python, 'completeness.py', '--workers', workers],
    out: ['data/duo-search/completeness.json']
  },
  {
    name: 'external-checks',
    stage: 'analysis',
    cmd: ['node', 'external-checks.js'],
    out: ['data/external/checks.json']
  },
  { name: 'site', stage: 'analysis', cmd: ['node', 'build-site.js'], out: [] },
  // Needs requirements-figures.txt (matplotlib).
  { name: 'figures', stage: 'analysis', cmd: [python, 'make-figures.py'], out: ['docs/figures/completeness.png'] }
];

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const value = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const stage = value('--stage', 'analysis');
const only = value('--only', '').split(',').filter(Boolean);
const unknown = only.filter(n => !steps.some(s => s.name === n));
if (unknown.length) throw Error('Unknown steps: ' + unknown.join(', '));
const selected = steps.filter(s => (only.length ? only.includes(s.name) : stage === 'all' || s.stage === stage));

if (flag('--list')) {
  for (const s of steps) console.log(`${s.stage.padEnd(9)} ${s.name.padEnd(22)} ${s.cmd.slice(0, 2).join(' ')}`);
  process.exit(0);
}

const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const git = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
const log = { commit: git, started: new Date().toISOString(), python, steps: [] };
for (const s of selected) {
  const frozen = s.stage === 'prepare' && !s.always && s.out.length && s.out.every(existsSync);
  if (frozen && !flag('--force') && !only.includes(s.name)) {
    console.log(`= ${s.name}: output exists, skipped (frozen sample; --force to rebuild)`);
    log.steps.push({ name: s.name, skipped: true });
    continue;
  }
  console.log(`> ${s.name}: ${s.cmd.join(' ')}`);
  if (flag('--dry-run')) continue;
  const t0 = Date.now();
  const r = spawnSync(s.cmd[0], s.cmd.slice(1), { stdio: 'inherit', env: { ...process.env, ...s.env } });
  const entry = { name: s.name, command: s.cmd.join(' '), seconds: (Date.now() - t0) / 1000, status: r.status };
  entry.outputs = Object.fromEntries(s.out.filter(existsSync).map(f => [f, sha(f)]));
  log.steps.push(entry);
  if (r.status !== 0) {
    log.failed = s.name;
    break;
  }
}
log.finished = new Date().toISOString();
if (!flag('--dry-run')) writeFileSync('data/reproduce-log.json', JSON.stringify(log, null, 1) + '\n');
if (log.failed) {
  console.error(`Step ${log.failed} failed; see data/reproduce-log.json`);
  process.exit(1);
}
