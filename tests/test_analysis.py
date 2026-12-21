"""Synthetic-signal tests for analysis-backend.py (TLS, MCMC, TTV, ModShift)."""

import importlib.util
import math
import unittest
from pathlib import Path
import numpy as np

spec = importlib.util.spec_from_file_location("analysis", Path(__file__).parents[1] / "analysis-backend.py")
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)


def box(t, p, e, dur, depth, ttv=None):
    y = np.ones_like(t)
    c = np.rint((t - e) / p)
    centre = e + c * p + (ttv(c) if ttv else 0)
    y -= depth * A._template(t - centre, dur, 0.15)
    return y


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(3)
        self.t = np.arange(0, 54, 10 / 1440)

    def points(self, y, noise=4e-4):
        return np.column_stack((self.t, y + noise * self.rng.standard_normal(len(y)))).tolist()

    def test_ttv_detects_sinusoidal_timing(self):
        amp = 20 / 1440
        y = box(self.t, 3.1, 1.0, 0.12, 0.01, ttv=lambda c: amp * np.sin(2 * math.pi * c / 9))
        r = A.ttv({"points": self.points(y, 5e-4), "period": 3.1, "epoch": 1.0, "duration": 0.12 * 24})
        self.assertGreater(len(r["transits"]), 10)
        self.assertLess(r["pValueLinear"], 1e-3)
        y0 = box(self.t, 3.1, 1.0, 0.12, 0.01)
        r0 = A.ttv({"points": self.points(y0, 5e-4), "period": 3.1, "epoch": 1.0, "duration": 0.12 * 24})
        self.assertGreater(r0["pValueLinear"], 1e-3)
        self.assertLess(r0["rmsMinutes"], 5)

    def test_modshift_flags_secondary_eclipse(self):
        y = box(self.t, 4.0, 1.0, 0.15, 0.01) + (box(self.t, 4.0, 3.0, 0.15, 0.004) - 1)
        r = A.modshift({"points": self.points(y), "period": 4.0, "epoch": 1.0, "duration": 0.15 * 24})
        self.assertLess(r["metrics"]["MS1"], 0)
        self.assertAlmostEqual(abs(r["secondaryPhase"]), 0.5, delta=0.02)
        self.assertTrue(any("ikincil" in f for f in r["flags"]))
        planet = A.modshift(
            {
                "points": self.points(box(self.t, 4.0, 1.0, 0.15, 0.01)),
                "period": 4.0,
                "epoch": 1.0,
                "duration": 0.15 * 24,
            }
        )
        self.assertFalse(any("ikincil" in f for f in planet["flags"]))

    def test_mcmc_recovers_radius_ratio(self):
        import batman

        params = batman.TransitParams()
        params.t0, params.per, params.rp, params.a, params.inc = 1.0, 3.5, 0.1, 10.5, 88.0
        params.ecc, params.w, params.u, params.limb_dark = 0.0, 90.0, [0.4, 0.25], "quadratic"
        y = batman.TransitModel(params, self.t).light_curve(params)
        r = A.mcmc(
            {
                "points": self.points(y, 1e-3),
                "period": 3.5,
                "epoch": 1.0,
                "duration": 3.0,
                "steps": 1500,
                "walkers": 24,
                "seed": 1,
            }
        )
        rp = r["posterior"]["rpRs"]
        self.assertLess(abs(rp["median"] - 0.1), 3 * max(rp["minus"], rp["plus"]) + 0.005)
        self.assertAlmostEqual(r["posterior"]["period"]["median"], 3.5, delta=5e-3)

    def test_tls_finds_period(self):
        y = box(self.t, 2.7, 0.4, 0.1, 0.003)
        r = A.tls({"points": self.points(y, 1e-3), "minPeriod": 1, "maxPeriod": 10, "threads": 1})
        self.assertAlmostEqual(r["period"], 2.7, delta=0.01)
        self.assertGreater(r["sde"], 9)


if __name__ == "__main__":
    unittest.main()
