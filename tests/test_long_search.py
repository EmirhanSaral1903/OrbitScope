import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location("long_search", Path(__file__).resolve().parents[1] / "long-search.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class LongSearchTests(unittest.TestCase):
    def test_known_mask(self):
        a = np.array([[0, 1], [0.2, 1], [1, 1], [2, 1]], dtype=float)
        masked = module.remove_known(a, [dict(period=2, epoch=0, duration=2)])
        self.assertEqual(len(masked), 2)

    def test_sparse_recovery(self):
        rng = np.random.default_rng(5)
        period, epoch, duration = 83.2, 11.3, 0.24
        sectors = []
        for start in [0, 75, 160, 240, 330, 410, 490]:
            t = np.arange(start, start + 22, 0.02)
            phase = np.abs((t - epoch + period / 2) % period - period / 2)
            y = 1 + rng.normal(0, 0.00025, len(t)) - 0.01 * (phase < duration / 2)
            sectors.append(dict(points=np.column_stack((t, y)).tolist()))
        result = module.search(dict(sectors=sectors, minPeriod=10, maxPeriod=150))
        self.assertIsNotNone(result["found"])
        self.assertAlmostEqual(result["found"]["period"], period, delta=0.15)

    def test_second_signal_after_masking(self):
        rng = np.random.default_rng(8)
        sectors = []
        planets = [(23.7, 5.1, 0.2, 0.006), (61.3, 30.2, 0.3, 0.003)]
        for start in [0, 30, 60, 90, 120, 150, 180]:
            t = np.arange(start, start + 25, 0.02)
            y = 1 + rng.normal(0, 0.0003, len(t))
            for period, epoch, duration, depth in planets:
                phase = np.abs((t - epoch + period / 2) % period - period / 2)
                y -= depth * (phase < duration / 2)
            sectors.append(dict(points=np.column_stack((t, y)).tolist()))
        result = module.search(dict(sectors=sectors, minPeriod=10, maxPeriod=150, maxSignals=2, nullTest=True))
        periods = [s["period"] for s in result["signals"]]
        self.assertEqual(len(periods), 2)
        self.assertAlmostEqual(periods[0], 23.7, delta=0.1)
        self.assertTrue(any(abs(p - 61.3) < 0.2 for p in periods[1:]), periods)
        self.assertTrue(result["nullSnr"] is None or result["nullSnr"] < result["signals"][1]["snr"] / 2)

    def test_missing_event_veto(self):
        # Two dips 50 d apart, and a third, well-covered window 50 d later without a dip:
        # P = 50 d (and its aliases) predict an event that is not there.
        rng = np.random.default_rng(11)
        sectors = []
        for start in [0, 50, 100]:
            t = np.arange(start, start + 20, 0.02)
            y = 1 + rng.normal(0, 0.0003, len(t))
            if start < 100:
                y -= 0.004 * (np.abs(t - (start + 10)) < 0.12)
            sectors.append(dict(points=np.column_stack((t, y)).tolist()))
        req = dict(sectors=sectors, minPeriod=10, maxPeriod=150)
        plain = module.search(dict(req, eventConsistency=False))["found"]
        self.assertAlmostEqual(plain["period"], 50, delta=0.2)
        vetoed = module.search(dict(req, eventConsistency=True))["found"]
        self.assertTrue(vetoed is None or abs(vetoed["period"] - 50) > 0.5, vetoed)

    def test_folded_seeds_find_shallow_periodic_signal(self):
        # 20 transits of 0.12 d at P = 17.3 d, single-event SNR ~2.5: no event pair reaches SNR 5,
        # but the folded signal does.
        rng = np.random.default_rng(21)
        period, epoch, depth = 17.3, 3.1, 0.0012
        sectors = []
        for start in range(0, 360, 30):
            t = np.arange(start, start + 26, 0.02)
            phase = np.abs((t - epoch + period / 2) % period - period / 2)
            y = 1 + rng.normal(0, 0.0012, len(t)) - depth * (phase < 0.06)
            sectors.append(dict(points=np.column_stack((t, y)).tolist()))
        req = dict(sectors=sectors, minPeriod=10, maxPeriod=60)
        plain = module.search(dict(req, foldedSeeds=False))["found"]
        self.assertTrue(plain is None or abs(plain["period"] - period) > 0.1, plain)
        folded = module.search(dict(req, foldedSeeds=True))["found"]
        self.assertIsNotNone(folded)
        self.assertAlmostEqual(folded["period"], period, delta=0.05)

    def test_decimate_averages_instead_of_dropping(self):
        rng = np.random.default_rng(1)
        t = np.arange(0, 27, 2 / 1440)
        y = 1 + rng.normal(0, 1e-3, len(t))
        a = module.decimate(np.column_stack((t, y)), 8000)
        self.assertLessEqual(len(a), 8000)
        # averaging k points reduces per-point scatter by ~sqrt(k); striding does not
        k = int(np.ceil(len(t) / 8000))
        self.assertLess(np.std(a[:, 1]), 1e-3 / np.sqrt(k) * 1.2)
        self.assertAlmostEqual(float(np.mean(a[:, 1])), float(np.mean(y)), places=5)

    def test_biweight_keeps_transit_and_removes_rotation(self):
        # 7.2 h transit, 2 d window (~6.7 durations), 5 d rotation of 0.2 % amplitude.
        # A flat window cannot follow curvature exactly: at a rotation trough the
        # depth is biased by ~amp*(1-sinc), here ~25 %; this is a known limitation.
        t = np.arange(0, 27, 10 / 1440)
        trend = 1 + 0.002 * np.sin(2 * np.pi * t / 5.0)
        transit = np.where(np.abs(t - 13.5) < 0.15, -0.002, 0)
        y = trend + transit
        flat = y / module.biweight_trend(t, y, 2.0) - 1
        inside = np.abs(t - 13.5) < 0.1
        self.assertAlmostEqual(float(-np.median(flat[inside])), 0.002, delta=0.0006)
        away = ~(np.abs(t - 13.5) < 0.3)
        self.assertLess(float(np.std(flat[away])), float(np.std(y[away])) / 4)

    def test_red_noise_beta_at_least_one(self):
        rng = np.random.default_rng(2)
        t = np.arange(0, 27, 0.02)
        y = rng.normal(0, 1e-3, len(t)) + np.convolve(rng.normal(0, 1e-3, len(t)), np.ones(25) / 5, "same")
        beta = module.red_noise(t, y, np.full(len(t), 1e6))
        self.assertTrue(all(v >= 1 for v in beta.values()))
        self.assertGreater(beta[0.48], 1.5)

    def test_duo_transit_aliases_contain_true_period(self):
        rng = np.random.default_rng(4)
        period, epoch, duration = 40.0, 5.0, 0.2
        sectors = []
        for start in [0, 700]:
            t = np.arange(start, start + 25, 0.01)
            phase = np.abs((t - epoch + period / 2) % period - period / 2)
            y = 1 + rng.normal(0, 3e-4, len(t)) - 0.004 * (phase < duration / 2)
            sectors.append(dict(points=np.column_stack((t, y)).tolist()))
        found = module.search(dict(sectors=sectors, minPeriod=10, maxPeriod=300))["found"]
        aliases = found["aliases"]["periods"]
        self.assertTrue(found["aliases"]["ambiguous"])
        self.assertTrue(any(abs(q / period - 1) < 0.01 for q in aliases), aliases)
        ranked = found["aliases"]["ranked"]
        self.assertAlmostEqual(sum(a["weight"] for a in ranked), 1.0, places=6)
        self.assertEqual(sorted(a["period"] for a in ranked), sorted(aliases))
        self.assertAlmostEqual(found["aliases"]["durationHours"], duration * 24, delta=duration * 24 * 0.35)


if __name__ == "__main__":
    unittest.main()
