import { prepare, median, fold, searchTransits } from './public/science.js';
import { vet, classify } from './public/research.js';
import { recovery } from './public/validation.js';
import { wilson } from './public/discovery-core.js';
const mad = a => {
  const m = median(a);
  return 1.4826 * median(a.map(v => Math.abs(v - m)));
};
export function singleTransits(points) {
  if (points.length < 30) return [];
  const flux = points.map(v => v[1]),
    base = median(flux);
  // First differences reduce sensitivity to slow stellar variability.
  const dif = flux.slice(1).map((v, i) => v - flux[i]);
  const noise = Math.max(1e-7, mad(dif) / Math.sqrt(2));
  const gaps = points
    .slice(1)
    .map((v, i) => v[0] - points[i][0])
    .filter(v => v > 0);
  const cadence = median(gaps),
    groups = [];
  let group = [];
  for (let i = 0; i < points.length; i++) {
    const [t, f] = points[i],
      low = f < base - 3 * noise;
    if (group.length && (t - points[group.at(-1)][0] > 3 * cadence || i - group.at(-1) > 2)) {
      groups.push(group);
      group = [];
    }
    if (low) group.push(i);
  }
  if (group.length) groups.push(group);
  return groups
    .filter(g => g.length >= 3)
    .map(g => {
      const start = points[g[0]][0],
        end = points[g.at(-1)][0],
        hours = (end - start + cadence) * 24;
      const depth = base - median(g.map(i => points[i][1]));
      const snr = (depth / noise) * Math.sqrt(g.length);
      return {
        epoch: (start + end) / 2,
        duration: hours,
        depth: depth / base,
        snr,
        count: g.length,
        edge: g[0] < 3 || g.at(-1) > points.length - 4
      };
    })
    .filter(v => v.duration >= 0.5 && v.duration <= 24 && v.snr >= 7)
    .sort((a, b) => b.snr - a.snr)
    .slice(0, 10);
}
export function combineSectors(sectors) {
  const seen = new Set(),
    out = [];
  for (const sector of sectors) {
    for (const [t, f] of prepare(sector.points)) {
      const key = t.toFixed(8);
      if (!seen.has(key)) {
        seen.add(key);
        out.push([t, f]);
      }
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
export function screen(points, found, model) {
  const v = vet(points, found.period, found.epoch, found.duration);
  const score = classify(model, found.period, found.depth, found.duration);
  const candidate = found.snr >= 8 && v.events >= 3 && v.flags.length === 0;
  return { vet: v, score, candidate };
}
export function blindRecord(raw, truth, model) {
  const points = prepare(raw),
    stride = Math.max(1, Math.ceil(points.length / 6000));
  const sample = points.filter((_, i) => i % stride === 0);
  const found = searchTransits(sample, { minPeriod: 0.5, maxPeriod: 10 });
  // Detection and screening only receive measurements and the frozen model.
  const assessment = screen(points, found, model);
  const span = points.at(-1)[0] - points[0][0];
  const match = recovery(
    found,
    { period: +truth.koi_period, epoch: +truth.koi_time0bk, duration: +truth.koi_duration },
    span
  );
  return {
    id: truth.kepoi_name,
    label: truth.koi_disposition,
    found,
    match,
    predicted: assessment.candidate,
    score: assessment.score,
    flags: assessment.vet.flags
  };
}
export function metrics(records) {
  const c = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const r of records) {
    const positive = r.label === 'CONFIRMED';
    c[positive ? (r.predicted ? 'tp' : 'fn') : r.predicted ? 'fp' : 'tn']++;
  }
  const div = (a, b) => (b ? a / b : null);
  return {
    ...c,
    accuracy: div(c.tp + c.tn, records.length),
    precision: div(c.tp, c.tp + c.fp),
    recall: div(c.tp, c.tp + c.fn),
    falsePositiveRate: div(c.fp, c.fp + c.tn),
    intervals: {
      accuracy: wilson(c.tp + c.tn, records.length),
      recall: wilson(c.tp, c.tp + c.fn),
      falsePositiveRate: wilson(c.fp, c.fp + c.tn)
    },
    periodRecovered: records.filter(r => r.match === 'recovered').length,
    total: records.length
  };
}
