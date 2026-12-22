import importlib.util
import unittest
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location("eventsys", Path(__file__).resolve().parents[1] / "event-systematics.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def columns(flagged_before=False, centroid_dip=False):
    rng = np.random.default_rng(3)
    t = np.arange(0, 3, 10 / 1440)
    f = 1e4 * (1 + rng.normal(0, 2e-4, len(t)))
    inside = np.abs(t - 1.5) < 0.1
    c1 = rng.normal(0, 1e-3, len(t))
    if centroid_dip:
        c1[inside] += 0.05
        f -= 1e4 * 0.02 * (c1 - c1.mean())
    else:
        f[inside] *= 1 - 2e-3
    q = np.zeros(len(t), dtype=int)
    if flagged_before:
        q[(t > 0.5) & (t < 1.3)] = 4096  # e.g. scattered light: TIME exists, flux unusable
        f[q != 0] = np.nan
    return {
        "TIME": t,
        "PDCSAP_FLUX": f,
        "QUALITY": q,
        "MOM_CENTR1": 100 + c1,
        "MOM_CENTR2": 100 + rng.normal(0, 1e-3, len(t)),
    }


class EventSystematicsTests(unittest.TestCase):
    def test_clean_transit_not_flagged(self):
        r = module.event(columns(), 1.5, 4.8)
        self.assertFalse(r["flag"])
        self.assertAlmostEqual(r["dip"], 2e-3, delta=3e-4)
        self.assertGreater(r["dipError"], 0)

    def test_flagged_cadences_count_as_gap(self):
        r = module.event(columns(flagged_before=True), 1.5, 4.8)
        self.assertLess(r["gapEdgeDays"], 0.5)
        self.assertTrue(r["flag"])

    def test_centroid_driven_dip_flagged(self):
        r = module.event(columns(centroid_dip=True), 1.5, 4.8)
        self.assertGreater(r["explained"], 0.5)
        self.assertTrue(r["flag"])

    def test_consistency_counts_missing_events(self):
        events = [dict(dip=1e-3, dipError=5e-5), dict(dip=1.05e-3, dipError=5e-5), dict(dip=0.0, dipError=5e-5)]
        c = module.consistency(events)
        self.assertEqual(c["missing"], 1)
        self.assertLess(c["p"], 1e-6)


if __name__ == "__main__":
    unittest.main()
