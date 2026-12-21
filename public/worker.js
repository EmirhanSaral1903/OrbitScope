import { searchTransits, nullSearch } from './science.js';
import { inject, recovery, random } from './validation.js';
import { wilson } from './discovery-core.js';
self.onmessage = ({ data }) => {
  try {
    if (data.type === 'grid') {
      const rng = random(731),
        points = data.points,
        span = points.at(-1)[0] - points[0][0],
        cells = [];
      const periods = data.periods.filter(p => p >= 0.5 && p * 1.15 < span / 3 && p * 1.15 < data.options.maxPeriod);
      if (!periods.length) throw Error('Gözlem aralığı yetersiz.');
      let done = 0;
      const total = periods.length * data.depths.length * data.repeats;
      for (const center of periods)
        for (const depth of data.depths) {
          let recovered = 0,
            harmonic = 0;
          for (let j = 0; j < data.repeats; j++) {
            const period = center * (0.9 + 0.2 * rng()),
              duration = Math.min(period * 24 * 0.08, 2.2 * Math.cbrt(period / 3));
            const truth = { period, duration, depth, epoch: points[0][0] + rng() * period };
            const found = searchTransits(inject(points, period, truth.epoch, duration, depth), data.options);
            const status = recovery(found, truth, span);
            if (status === 'recovered') recovered++;
            if (status === 'harmonic') harmonic++;
            self.postMessage({ progress: ++done, total });
          }
          cells.push({
            period: center,
            depth,
            recovered,
            harmonic,
            total: data.repeats,
            interval: wilson(recovered, data.repeats)
          });
        }
      self.postMessage({ result: cells });
      return;
    }
    if (data.type === 'injection') {
      const rng = random(data.seed || 42),
        results = [],
        p = data.points,
        span = p.at(-1)[0] - p[0][0];
      const max = Math.min(data.options.maxPeriod, span / 3),
        min = data.options.minPeriod;
      if (max <= min) throw Error('Enjeksiyon için gözlem aralığı yetersiz.');
      for (let i = 0; i < data.count; i++) {
        const period = min + (max - min) * rng(),
          duration = Math.min(period * 24 * 0.08, 2.2 * Math.cbrt(period / 3));
        const truth = { period, duration, epoch: p[0][0] + rng() * period, depth: data.depth };
        const found = searchTransits(inject(p, period, truth.epoch, duration, data.depth), data.options);
        results.push({ truth, found, status: recovery(found, truth, span) });
        self.postMessage({ progress: i + 1, total: data.count });
      }
      self.postMessage({ result: results });
    } else {
      const result = searchTransits(data.points, data.options);
      // Same search on the inverted curve: what this star's noise alone produces.
      let nullSnr = null;
      try {
        nullSnr = nullSearch(data.points, data.options).snr;
      } catch {}
      self.postMessage({ result: { ...result, nullSnr } });
    }
  } catch (e) {
    self.postMessage({ error: e.message || 'Tarama tamamlanamadı.' });
  }
};
