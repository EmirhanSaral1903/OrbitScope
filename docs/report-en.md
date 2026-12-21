# OrbitScope: technical report

This report describes the transit-search methods in OrbitScope 4.4 and the tests used to measure them. The Turkish research notes in [research.md](research.md) hold the full history, including earlier versions. All numbers below come from files under [data/](../data/) and can be regenerated with the commands in the last section.

OrbitScope is a research and teaching tool. Its scores are not calibrated planet probabilities or false-alarm probabilities, and no planet has been confirmed with it.

## 1. Scope

- **Input.** Kepler long-cadence and TESS SPOC 2-minute light curves (PDCSAP), and TESS FFI cut-outs.
- **Short-period search.** Runs in the browser and in Node.js, for periods from 0.5 to 20 d (up to the baseline in the app).
- **Long-period search.** Runs in Python on several sectors at once, for periods from 10 to 300 d, and detects single-transit pairs ("duos").
- **Vetting and follow-up tools.** Pixel difference images and centroids, TLS, a batman + emcee transit fit, TTV / O−C, ModShift-style metrics, ExoFOP follow-up summaries, Gaia dilution, TRICERATOPS and an ephemeris-based observation planner.

## 2. Methods

### 2.1 Short-period search (`public/science.js`)

- **Detrending.** A Tukey biweight location filter (c = 5) with a 1 d window. The box duration is capped at three times the central transit duration of a solar-like star, 3 × 13 h × (P / 365.25 d)^(1/3). The cap stops long boxes from fitting stellar-rotation residuals that the 1 d window leaves behind.
- **Cadence.** Points are averaged into 10-minute bins. Decimation uses group means rather than keeping every k-th point. The earlier stride decimation discarded 55–75 % of 2-minute data and lowered SNR by about √k.
- **Search.** A box least-squares search on the Ofir (2014) frequency grid, which is uniform in f^(1/3) and scales with the baseline. When the compute budget is exceeded, the grid is thinned and the result is flagged `grid.undersampled`.
- **Harmonic check.** P/3, P/2, 2P and 3P are compared with the best period, and a phase j/k depth test is applied.
- **Red noise.** For each box duration d, β(d) is the scatter of running box means divided by its white-noise expectation, with a minimum of 1 (after Pont et al. 2006). The SNR at duration d is divided by β(d).
- **Per-target null.** The detrended curve is inverted about its median and points more than 5σ above it are clipped. The same search is then run again. The ratio of the detection SNR to this null SNR is reported, and the UI warns when it is below 1.5.

### 2.2 Long-period search (`long-search.py`)

- **Detrending.** Biweight detrending per sector (2 d window), 0.02 d binning and β(d) per duration.
- **Candidate pairs.** Single events are found first. Each pair of events with separation Δ gives candidate periods Δ/n inside 10–300 d. Each candidate is rescored on the full data set and must have at least two supported events.
- **Aliases.** For a duo, every period Δ/n that the data coverage cannot exclude is reported as an alias.
- **Alias ranking.**
  - The event duration is measured, and its likelihood is computed against a duration distribution simulated for each alias period.
  - The simulation draws b ~ U(0, 1), e = 0.6u² and a uniform ω, and uses a log-normal stellar-density prior (from the host when it is known, otherwise solar with a broad width).
  - The likelihood is multiplied by a period prior P^α, with α = −5/3 by default.
  - The weights are a ranking, not probabilities. The flag `informative` is set only when the largest weight exceeds 2/N.

### 2.3 Other tools

The assumptions of each tool are listed in [research.md](research.md#araçların-varsayımları).

- **TLS.** Hippke & Heller (2019). Its FAP assumes white noise.
- **MCMC fit.** batman and emcee: circular orbit, Kipping (2013) limb-darkening parameters, supersampling over the exposure time and an autocorrelation-time convergence check.
- **TTV.** Each transit time is fitted with a trapezoid template that is itself fitted to the stacked transit and integrated over the exposure. Errors are scaled by √χ²_red. A fixed-template version produced a spurious TTV detection on a Kepler target (p = 3 × 10⁻²⁵); the fitted template gives p = 0.86.
- **ModShift.** A reimplementation of MS1–MS6 after Coughlin et al. (2016). It is not identical to the Kepler pipeline.

## 3. Validation

### 3.1 Synthetic short-period injections

Settings: 30-minute cadence, 300 ppm white noise, 80 ppm rotation at 4.7 d, depths of 200–800 ppm and P = 1–15 d. Both searches use the same injections and the same detrending.

| Baseline | Search in 4.1 | Search in 4.2 | Search in 4.3 (β-scaled) |
| --- | --- | --- | --- |
| 27 d | 34/40 | 37/40 | 37/37 |
| 360 d | 22/30 | 30/30 | 30/30 |
| 1400 d | 10/16 | 16/16 | — |

The 4.3 run used 37 trials at 27 d; the trial counts differ, so compare that column as a recovery rate.

### 3.2 TESS TOI benchmark (`data/tess-benchmark`)

- **Sample.** 500 TOIs with TFOPWG disposition CP or FP, P = 0.7–20 d and one SPOC sector per TIC.
- **Split.** The split is by a hash of the host. 100 targets are used for development and 400 for testing (200 CP and 200 FP). Thresholds are fitted on the development set only.
- **What is measured.** These numbers measure agreement with catalogue labels. They are not planet probabilities.

The search recovered the catalogue period for 167/400 test targets.

| Method | Recall (95 % CI) | FPR (95 % CI) | Precision |
| --- | --- | --- | --- |
| Rules | 0.46 (0.39–0.53) | 0.345 (0.28–0.41) | 0.57 |
| Rules + SNR ≥ 1.5 × null | 0.45 (0.38–0.52) | 0.335 (0.27–0.40) | 0.57 |
| Logistic model | 0.425 (0.36–0.49) | 0.225 (0.17–0.29) | 0.65 |
| Logistic model + log(SNR/null) | 0.42 (0.35–0.49) | 0.22 (0.17–0.28) | 0.66 |

The null ratio does not separate CP from FP. The median SNR/null ratio is 2.19 for CP and 2.36 for FP. A large part of the FP labels are real astrophysical signals, such as eclipsing binaries, so their null ratio is high.

The null ratio does separate correct periods from incorrect ones:

| Filter | Kept | Correct period kept (of 167) | Wrong period kept (of 233) |
| --- | --- | --- | --- |
| SNR > 1 × null | 359 | 163 | 196 |
| SNR > 1.5 × null | 289 | 147 | 142 |
| SNR > 2 × null | 222 | 122 | 100 |
| SNR > 3 × null | 136 | 83 | 53 |

In version 4.2 the logistic model was trained on only 50 development targets, and its test result was unstable: recall 0.86 and FPR 0.49. With 100 development targets it is better behaved. It is still not used for automatic decisions in the app.

### 3.3 Long-period injections

- **Long benchmark.** Two hosts, seven SPOC sectors and 973 observable trials (at least two transits in the data).
- **Independent-host study (validation5).** Eight further hosts and 190 observable trials.

| Experiment | Correct period | True period ranked first | True period in top 3 | True period in alias list |
| --- | --- | --- | --- | --- |
| Long benchmark (973) | 192 | 211 | 246 | 309 |
| validation5 (190) | 20 | 33 | 40 | 76 |

Long benchmark by period (first / top 3 / in alias list):

| Period | First | Top 3 | In alias list |
| --- | --- | --- | --- |
| 14 d | 146 | 146 | 146 |
| 30 d | 63 | 89 | 101 |
| 60 d | 2 | 3 | 39 |
| 100 d | 0 | 8 | 21 |

The alias ranking was identical for α = 0, −2/3 and −5/3. When b is unknown, the duration likelihood already falls with P. In practice the ranking therefore prefers the shortest allowed alias. It helps at 30 d but does almost nothing at 60–100 d.

### 3.4 Known long-period planets (`data/real-long`)

- **Selection.** 30 confirmed transiting planets from the NASA Exoplanet Archive `pscomppars` table, with P = 20–300 d, depth > 0.1 % and Tmag < 12. One planet per host, with at least two transits inside the first 14 SPOC sectors.
- **Use of the ephemeris.** The archive ephemeris is used only for selection and scoring. The search is blind.
- **Scoring.** A planet counts as recovered when the period agrees within 1 % and the epoch within max(0.5 d, 3 × the propagated archive timing error).

| Setting | Recovered | Other planet found | True period ranked first | True period in alias list |
| --- | --- | --- | --- | --- |
| Blind | 10/30 | 4/30 | 11/30 | 12/30 |
| Known siblings masked | 13/30 | — | 14/30 | 16/30 |

With siblings masked, results by period bin are:

| Period | Recovered | True period ranked first |
| --- | --- | --- |
| 20–40 d | 10/17 | 11/17 |
| 40–100 d | 3/10 | 3/10 |
| 100–300 d | 0/3 | 0/3 |

Causes of failure:

- **No candidate (5 targets).** These are Kepler-field stars with Tmag 11.6–11.9 and depths of 0.12–0.18 %.
- **A stronger short-period sibling (4 targets, blind setting only).** The search reports the strongest two-event signal, which here belongs to another planet in the system.
- **TOI-1338 b.** The search returns the 14.6 d eclipsing binary that this circumbinary planet orbits.
- **GJ 143 b.** On this bright host a 289.6 d pair of systematic events wins, with SNR 48.5.
- **Kepler-1515 b.** The search returns a different event pair: its period is 0.5 % off and its epoch is off by 24 d. This counts as a miss.

The sample is small, so the confidence intervals are wide. It is selected by brightness, depth and alphabetical order, and it includes planets that TESS itself discovered.

### 3.5 Null tests

- **Short null test.** 69 inverted Kepler and TESS curves.
- **Long null test.** 10 stars with 210 inverted and sector-shifted realizations.

| Search | Median | 90th percentile | Maximum |
| --- | --- | --- | --- |
| Short, white-noise SNR (4.2) | 6.9 | 17.4 | 59.9 |
| Short, β-scaled SNR (4.3) | 6.1 | 9.7 | 20.1 |
| Long, β-scaled SNR | — | 9.4 | 33.3 |

The null level depends strongly on the star. A fixed SNR threshold is therefore not a false-alarm probability. This is why the app reports a per-target null.

### 3.6 Pixel-level check of the largest short null (pi Men, sector 4)

The largest β-scaled null detection is π Mensae (TIC 261136679, V ≈ 5.7) in sector 4, with SNR 20.1 at P = 9.087 d.

- **One event dominates.** Of its three events, one carries almost all the signal: a 2059 ppm brightening at BTJD 1421.42, against 94 and 220 ppm for the other two.
- **Timing.** That event is 0.21 d after data resumed following the sector-4 instrument interruption (BTJD 1418.49–1421.21). PDCSAP flux rises by about 6000 ppm within 0.15 d and decays over about 1 d.

In the target pixel file (`data/pimen/sector4.json`):

- **Saturation.** The brightest pixel is 1.11 × 10⁵ e⁻/s, and 10 pixels exceed 10⁵ e⁻/s, so the star is saturated. The aperture covers 43 pixels, 8 columns by 8 rows.
- **Pointing.** In the 1.2 d after the restart, aperture flux correlates with centroid position and POS_CORR (r = 0.77–0.80). The centroid moves by 0.4–0.5 px.
- **Difference image.** The in-event minus out-of-event image is a dipole, +37.7k and −36.1k e⁻/s inside the aperture. That is the signature of a PSF shift, not of a change in the star's brightness.

**Conclusion.** This null detection is a systematic from post-interruption thermal and pointing settling on a saturated star.

Masking 1 d after each data gap lowers this curve's null SNR from 20.1 to 8.2. Applied to all 69 curves, the same mask lowered the maximum only to 18.0, with the new maximum on a different (Kepler) star. The 90th percentile fell from 9.7 to 8.8. The mask was therefore not made a default.

## 4. Limitations

- Neither search models stellar variability explicitly. The biweight filter can distort transits longer than about a third of its window.
- The search reports the strongest two-event signal. A second planet in a system is found only after the first is masked.
- Duo-transit periods remain degenerate. The alias list is the honest output; the ranking adds little above about 40 d.
- The benchmarks use catalogue labels and single sectors. Recall and FPR depend on how the sample was selected, and they should not be extrapolated to blind TESS searches.
- Null distributions come from tens of curves and correlated systematics. They are descriptive, not calibrated false-alarm probabilities.
- ModShift metrics were not yet added to the benchmark feature set.

## 5. Reproducing the results

```sh
npm test
python -m unittest discover -s tests -p "test_*.py"
node null-test-short.js
python null-test.py
TESS_BENCH_PER_CLASS=250 node prepare-tess-benchmark.js
node evaluate-tess.js
python long-injections.py --repeats 100 --workers 6
python validation5.py
node prepare-real-long.js
python real-long.py
python pimen-pixels.py
```

Raw light curves are cached under `.cache/` and are not committed. The data preparation scripts pin source URLs and recreate the cache. They need network access to the NASA Exoplanet Archive and MAST.

## References

- Coughlin, J. L. et al. 2016, ApJS 224, 12 — Kepler DR24 Robovetter (ModShift)
- Hippke, M. & Heller, R. 2019, A&A 623, A39 — Transit Least Squares
- Hippke, M. et al. 2019, AJ 158, 143 — wotan detrending
- Kipping, D. M. 2013, MNRAS 435, 2152 — limb-darkening parameterisation
- Kovács, G., Zucker, S. & Mazeh, T. 2002, A&A 391, 369 — BLS
- Ofir, A. 2014, A&A 561, A138 — optimal frequency sampling
- Pont, F., Zucker, S. & Queloz, D. 2006, MNRAS 373, 231 — red noise in transit searches
- Giacalone, S. et al. 2021, AJ 161, 24 — TRICERATOPS
