# OrbitScope: technical report

This report describes the transit-search methods in OrbitScope 4.8 and the tests used to measure them. The Turkish research notes in [research.md](research.md) hold the full history, including earlier versions. All numbers below come from files under [data/](../data/) and can be regenerated with the commands in the last section.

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
- **Multiple signals.** With `maxSignals` > 1, each signal is masked and the search repeated (campaigns use 3).
- **Per-target null.** With `nullTest`, the search is repeated on the inverted curve of the same star.
- **Event-level check** (`event-systematics.py`). Uses SPOC or TESS-SPOC light-curve columns for each predicted event. An event is flagged when any of these holds:
  - centroid motion explains more than half of the dip, from a regression of out-of-event flux on time and MOM_CENTR;
  - the event lies within 0.5 d of a gap in usable data;
  - most in-event cadences carry quality flags;
  - no dip remains.

  A signal is marked systematic when at least half of its events are flagged. The check also reports a χ² test of per-event depths and the number of predicted events with no dip.
- **Folded seeds** (`foldedSeeds`, on by default since 4.8). Once per call, astropy BLS runs on 0.04 d bins for periods with at least three transits in the baseline (step: the epoch drifts by 25 % of a Sun-like central duration over the baseline; about 74,000 periods and 18 s for 35 sectors). The 20 strongest distinct peaks join the pair seeds and go through the same scoring, veto and refinement. With folded seeds, a signal with at least three covered events is accepted even if fewer than two single events reach 3σ.
- **Searchability.** The result reports the 6 h noise (bin scatter × red-noise β at 0.24 d) and `searchable` (≤ 500 ppm). The threshold is a rounded value from the 4.7 completeness test, in which no injection was recovered on the six stars above 600 ppm; it is not calibrated.
- **Missing-event veto** (`eventConsistency`, on by default since 4.7). A predicted event is well covered when it has at least 3 points and at least half the median event coverage. Well-covered events shallower than half the mean depth are combined; if their combined depth lies more than 3σ (red-noise errors) below half the mean depth, the period is rejected. Partly covered events are ignored, because a box fitted to a partial event is biased.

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

All numbers in 3.3 and 3.4 are with the missing-event veto (4.7) and folded seeds (4.8). With the veto only (4.7) they were 199 / 219 / 260 / 333 and 20 / 32 / 39 / 75 in the first table; before the veto, 192 / 211 / 246 / 309 and 20 / 33 / 40 / 76. In validation5 the drop in "ranked first" (32 → 24) comes from one host (TIC 374829238, 30 d): 4.7 also missed those injections but reported a pair at 30.2 d with the wrong epoch, which the alias metric counted; 4.8 reports a 30.39 d, 2.2 h systematic pair (SNR 9.4) there.

- **Long benchmark.** Two hosts, seven SPOC sectors and 973 observable trials (at least two transits in the data).
- **Independent-host study (validation5).** Eight further hosts and 190 observable trials.

| Experiment | Correct period | True period ranked first | True period in top 3 | True period in alias list |
| --- | --- | --- | --- | --- |
| Long benchmark (973) | 210 | 220 | 261 | 342 |
| validation5 (190) | 23 | 24 | 30 | 86 |

Long benchmark by period (first / top 3 / in alias list):

| Period | First | Top 3 | In alias list |
| --- | --- | --- | --- |
| 14 d | 153 | 153 | 153 |
| 30 d | 64 | 97 | 113 |
| 60 d | 3 | 4 | 45 |
| 100 d | 0 | 7 | 29 |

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
- **TOI-1246 e.** With the veto only (4.7) it was found at three times its period; with folded seeds (4.8) it is recovered again when siblings are masked.

The sample is small, so the confidence intervals are wide. It is selected by brightness, depth and alphabetical order, and it includes planets that TESS itself discovered.

### 3.5 Null tests

- **Short null test.** 69 inverted Kepler and TESS curves.
- **Long null test.** 10 stars with 210 inverted and sector-shifted realizations.

| Search | Median | 90th percentile | Maximum |
| --- | --- | --- | --- |
| Short, white-noise SNR (4.2) | 6.9 | 17.4 | 59.9 |
| Short, β-scaled SNR (4.3) | 6.1 | 9.7 | 20.1 |
| Long, β-scaled SNR (4.3) | — | 9.4 | 33.3 |
| Long, β-scaled SNR, missing-event veto (4.7) | — | 8.9 | 15.8 |
| Long, veto and folded seeds (4.8) | — | 9.6 | 17.7 |

With the veto, the 99th percentile of the long null falls from 28.0 to 11.1; the 33.3 null on π Men disappears (its largest null is now 7.0). Folded seeds raise it again to 13.7; the largest value (17.7) comes from TIC 374829238, which has a strong 30.39 d systematic pair.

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

### 3.7 Multiple signals, event checks and all sectors (`data/real-long`)

Same 30 known planets as in 3.4, with the missing-event veto and folded seeds (4.8).

**Searching again after masking** (first 14 sectors, blind):

| Measure | One signal | Three signals |
| --- | --- | --- |
| Correct period | 10/30 | 12/30 |
| True period ranked first among aliases | 11/30 | 13/30 |

Three signals reach about the result of masking known siblings by hand with one signal (13/30). The cost is extra signals: of the 45 second and third signals, 14 match a known planet.

**Filters** on the 75 signals of the blind three-signal run. A signal "matches" when its period is within 1 % of ½, 1, 2 or 3 times a known planet's period; epochs are not checked.

| Filter | Matching a known planet (31) | Not matching (44) |
| --- | --- | --- |
| SNR > 1.5 × null | 18 | 10 |
| Event check clean | 27 | 16 |
| Both | 17 | 6 |

**All sectors.** All available sectors were used: SPOC 2-min where it exists, otherwise TESS-SPOC FFI light curves (HLSP; Caldwell et al. 2020).

| Setting | First 14 sectors | All sectors |
| --- | --- | --- |
| Blind, first signal | 10/30 | 13/30 |
| Blind, any of 3 signals | 12/30 | 15/30 |
| Siblings masked | 13/30 | 16/30 |

Two of the three gains (KOI-319 b and TIC 245076932 b) come from targets whose number of observed transits increased: from 3 to 7 and from 2 to 5. The third, Kepler-522 b (6 transits in both), is recovered with all sectors only since folded seeds were added. Recovery at 100–300 d stays at 0/3.

### 3.8 False-positive features (`data/tess-benchmark/fp-features.json`)

Features added to the six detection features:

- ModShift MS1–MS6
- transit shape (inner-half depth divided by full depth)
- log depth
- implied planet radius from the TIC v8 stellar radius
- TIC contamination ratio
- Tmag

The model is an L2-regularised logistic regression. Gaia DR3 RUWE and the `non_single_star` flag were added in 4.7 (`prepare-gaia-ruwe.py`): TIC v8 Gaia DR2 ids are mapped to DR3 with `gaiadr3.dr2_neighbourhood` (nearest match, then smallest magnitude difference). 552 of 557 stars have a RUWE value.

| Features | Fixed split AUC (95 % CI) | Recall / FPR | 5-fold CV AUC (20 repeats) |
| --- | --- | --- | --- |
| Detection (6) | 0.700 (0.65–0.75) | 0.465 / 0.230 | 0.670 ± 0.006 |
| + ModShift | 0.676 (0.62–0.73) | 0.535 / 0.295 | 0.674 ± 0.008 |
| + shape, depth | 0.685 (0.63–0.73) | 0.505 / 0.215 | 0.696 ± 0.006 |
| + star (radius, contamination, Tmag) | 0.847 (0.81–0.88) | 0.770 / 0.285 | 0.863 ± 0.003 |
| All | 0.845 (0.81–0.88) | 0.770 / 0.265 | 0.870 ± 0.004 |
| + star + Gaia (log RUWE, non_single_star) | 0.888 (0.85–0.92) | 0.755 / 0.195 | 0.906 ± 0.003 |
| All + Gaia | 0.887 (0.85–0.92) | 0.815 / 0.175 | 0.911 ± 0.003 |

AUC of single features: contamination 0.758, implied radius 0.739, log RUWE 0.609, Tmag 0.602, non_single_star 0.571, depth 0.565, shape 0.544. RUWE > 1.4 occurs for 15/250 CP hosts (6 %) and 62/246 FP hosts (25 %); 36 of the 37 stars with a Gaia non-single-star solution are FP.

**TESS eclipsing-binary catalogue** (Prša et al. 2022, sectors 1–26, 4578 stars; downloaded from the MAST HLSP `tess-ebs`). It contains 13/250 CP and 21/250 FP hosts of the benchmark, so membership alone separates poorly and it is not a model feature.

The median contamination ratio is 0.0095 for CP and 0.097 for FP. The contamination ratio is missing for 65 FP but only 6 CP. On the 427 complete cases, AUC still rises from 0.638 to 0.856, so the effect is not driven by missing values.

TFOPWG dispositions themselves consider contamination, plausible radius and Gaia binarity, so this separation is partly circular. The model is not used for automatic decisions.

### 3.9 Pre-registered blind search (`docs/preregistration-duo.md`, `data/duo-search`)

The rules were committed before the search was run:

- **Targets.** 30 dwarfs with Tmag 8–10.5 in the southern continuous viewing zone (ecliptic latitude ≤ −80°), with no TOI and no known planet, each with 31–35 TESS-SPOC FFI sectors.
- **Search.** 10–300 d, three signals, per-target null and the event check.
- **Candidate criteria.** SNR ≥ 10, SNR ≥ 1.5 × null, at least two events, a clean event check and depth ≤ 3 %.

The first run produced 51 signals, of which 4 met the criteria. Vetting them exposed a bug: the gap check looked only at the TIME column, which is defined for quality-flagged cadences too, so gaps caused by scattered light were invisible. After the fix (a recorded deviation), 1 of the 51 signals met the criteria.

Post-hoc vetting of the four:

| TIC | P (d) | SNR | Finding |
| --- | --- | --- | --- |
| 141026959 | 53.13 | 203.5 | Event depths 1.4–5.6 %. With R★ = 2.68 R☉, the implied radius is about 45 R⊕. An eclipsing binary. It passed the 3 % depth limit only because the 23 h box averages the eclipse. |
| 40802388 | 143.74 | 12.8 | Two of the four predicted events show no dip. The two dips disagree (3607 ± 53 and 1527 ± 63 ppm). |
| 294979328 | 217.10 | 11.0 | Two of the four predicted events show no dip. Effectively a single event (1632 ppm). |
| 40897656 | 295.55 | 11.5 | Both events are at the first usable cadences after about 1 d of quality-flagged scattered light. The background is 1.3× and 4.2× its value at the event time and falling. TESSCut aperture flux shows 6 % and 35 % trends around the events. A systematic. |

None of the four has a TOI, CTOI or follow-up entry in ExoFOP, and none is in the TESS eclipsing-binary catalogue (Prša et al. 2022; sectors 1–26 only). TIC 141026959 has RUWE 1.05; the eclipsing-binary reading rests on its event depths and implied radius. TIC 40802388 (143.7 d) has RUWE 5.9, consistent with, but not proof of, an unresolved companion.

**Conclusion.** The search produced no planet candidate. This does not mean these stars have no planets; 3.10 gives the completeness.

### 3.10 Completeness of the blind search (`completeness.py`, `data/duo-search/completeness*.json`)

Transits were injected into the same TESS-SPOC light curves of the 30 blind-search stars, and the registered criteria (`criteria()` in `duo-search.py`) were applied unchanged. The event check reads the FITS flux with the same transit multiplied in.

- Grid: P = 25, 50, 100, 200 d; R = 2, 3, 4, 6 R⊕; three trials per star and cell (1440 trials). Depth (R/R★)² with the TIC radius; duration = central duration × √(1 − b²), b ~ U(0, 0.9), TIC density; uniform epoch.
- A trial is recovered when one of the three reported signals matches the period (1 %) and epoch and passes every criterion. The null SNR is the star's uninjected value from the same pipeline.
- Two pipelines were measured with the same trials: 4.7 (veto, event pairs only) and 4.8 (veto and folded seeds; the event criterion accepts three or more covered events). The registered pipeline was not measured separately; all three give the same candidate list on these stars.

Recovered / 90 trials (4.7 → 4.8):

| P \ R | 2 R⊕ | 3 R⊕ | 4 R⊕ | 6 R⊕ |
| --- | --- | --- | --- | --- |
| 25 d | 0 → 3 | 6 → 14 | 30 → 38 | 55 → 63 |
| 50 d | 1 → 3 | 9 → 9 | 22 → 24 | 57 → 57 |
| 100 d | 1 → 1 | 6 → 6 | 14 → 14 | 52 → 45 |
| 200 d | 0 → 0 | 4 → 3 | 8 → 7 | 30 → 28 |

Median depths are 114, 257, 457 and 1029 ppm for 2, 3, 4 and 6 R⊕.

![Completeness of the blind search](figures/completeness.png)

Recovery by expected single-event SNR (bin noise of the uninjected curve, red-noise β, number of 0.02 d bins per event), 4.7 → 4.8:

| Single-event SNR | Observable | Recovered | Found but rejected |
| --- | --- | --- | --- |
| < 3 | 726 | 0 → 5 | 0 → 42 |
| 3–5 | 217 | 10 → 28 | 4 → 59 |
| 5–7 | 119 | 34 → 39 | 18 → 26 |
| 7–10 | 137 | 80 → 75 | 28 → 36 |
| 10–20 | 151 | 104 → 101 | 20 → 25 |
| ≥ 20 | 89 | 67 → 67 | 10 → 15 |

- In 4.7, completeness followed the single-event SNR: periods were built only from pairs of events that each reach SNR 5. Folded seeds lift recovery where it was expected, at 25 d for 3–6 R⊕ (+8 trials per cell); the total rises from 295 to 315.
- The gain is capped by the registered thresholds, not by detection. Trials found but rejected rise from 80 to 203 (SNR < 1.5 × null 198, SNR < 10 73). The folded search also finds stronger dips in the inverted curves, so the median null rises from 7.5 to 9.2; in 4.7, 12 stars had no null at all. This costs 7 trials at 100 d, 6 R⊕.
- Six of the 30 stars have a 6 h noise of 640–5900 ppm (variable stars and the eclipsing binary TIC 141026959) and are now marked not searchable. Almost no injection is recovered on them.
- **Upper limit.** On the 24 searchable stars, the empty result excludes 6 R⊕ planets at 25 d with about 88 % probability per star (63/72), at 100 d with about 62 %, and says little about 2–3 R⊕ planets (≤ 20 %). With 72–90 trials per cell the uncertainty is about ±10 percentage points.

## 4. Limitations

- Neither search models stellar variability explicitly. The biweight filter can distort transits longer than about a third of its window.
- The search reports the strongest two-event signal. A second planet in a system is found only after the first is masked.
- Duo-transit periods remain degenerate. The alias list is the honest output; the ranking adds little above about 40 d.
- The benchmarks use catalogue labels and single sectors. Recall and FPR depend on how the sample was selected, and they should not be extrapolated to blind TESS searches.
- Null distributions come from tens of curves and correlated systematics. They are descriptive, not calibrated false-alarm probabilities.
- In the TESS benchmark, catalogue features (contamination ratio, implied radius) carry almost all of the CP/FP separation. Light-curve features, ModShift included, add little. TFOPWG uses the same quantities, so part of the separation is circular.
- The missing-event veto ignores partly covered events. Predicted events at gap edges can therefore still be missing without penalty (TIC 294979328 in the blind search). A softer penalty based on the scatter of event depths cost known planets (13 → 10 of 30), because red noise makes real event depths scatter by 4–5 times their formal errors.
- Scattered light and data-gap edges are the dominant source of false long-period signals in the blind search.
- Before 4.8 the long search needed each event to reach SNR 5 on its own. Folded seeds remove that limit, but the fixed SNR ≥ 10 and 1.5 × null thresholds now reject most of the extra detections. Per-star thresholds were not calibrated: the completeness rows do not store the SNR of rejected detections, and each star has a single null realisation, so a calibration on these 30 stars would be tuned on the same data it is meant to judge. Doing it properly needs many null realisations per star and a new pre-registered search on different stars.
- Variable stars are not modelled; the search only marks them (`searchable`).

## 5. Reproducing the results

```sh
npm test
python -m unittest discover -s tests -p "test_*.py"
pip install -r requirements-figures.txt  # only for the figure step
node reproduce.js --stage all
```

`reproduce.js` runs every step in order and writes `data/reproduce-log.json` with the commit, the duration and the SHA-256 of every output. `--list` shows the steps, `--only a,b` runs a subset and `--dry-run` prints the commands.

- **Prepare stage** (network: NASA Exoplanet Archive, MAST, Gaia archive). Builds the frozen target lists and fills `.cache/` with light curves. A step is skipped when its output exists, because re-running it can pick up new TESS sectors and change the sample. `--force` rebuilds.
- **Analysis stage** (default, offline once the cache is filled). Null tests, the TESS benchmark, long-period injections, validation5, known planets, false-positive features, the blind search (registered, 4.7 and 4.8 pipelines), completeness (4.7 and 4.8), catalogue cross-matches, the site and the completeness figure.

The full 4.7 analysis stage was run end to end in this environment (the 4.8 outputs were regenerated step by step with the same commands): 11 of 12 outputs were identical, and `evaluate-tess.js` differed only in its timestamp. The short null test used to read every curve in `.cache/tess`, so its sample grew with the cache (69 → 464 curves); its curve list is now pinned in `data/null-test/short-curves.json`.

Raw light curves are cached under `.cache/` and are not committed. Interrupted injection and completeness runs resume from their caches. `pimen-pixels.py` needs the sector-4 target pixel file under `.cache/pixels` and is not part of the runner.

## 6. Status and citation

The project is finished at version 4.8. No further methods work is planned; the open problem (thresholds calibrated per star) needs a new pre-registered search rather than more tuning on these data.

Cite the software with its Zenodo concept DOI, which resolves to the latest version: [10.5281/zenodo.25551826](https://doi.org/10.5281/zenodo.25551826). Version 4.8.0 is [10.5281/zenodo.25551827](https://doi.org/10.5281/zenodo.25551827). `CITATION.cff` holds the full record.

## References

- Coughlin, J. L. et al. 2016, ApJS 224, 12 — Kepler DR24 Robovetter (ModShift)
- Hippke, M. & Heller, R. 2019, A&A 623, A39 — Transit Least Squares
- Hippke, M. et al. 2019, AJ 158, 143 — wotan detrending
- Kipping, D. M. 2013, MNRAS 435, 2152 — limb-darkening parameterisation
- Gaia Collaboration, Vallenari, A. et al. 2023, A&A 674, A1 — Gaia DR3
- Kovács, G., Zucker, S. & Mazeh, T. 2002, A&A 391, 369 — BLS
- Lindegren, L. et al. 2021, A&A 649, A2 — Gaia EDR3 astrometric solution (RUWE)
- Ofir, A. 2014, A&A 561, A138 — optimal frequency sampling
- Pont, F., Zucker, S. & Queloz, D. 2006, MNRAS 373, 231 — red noise in transit searches
- Caldwell, D. A. et al. 2020, RNAAS 4, 201 — TESS-SPOC FFI light curves
- Giacalone, S. et al. 2021, AJ 161, 24 — TRICERATOPS
- Prša, A. et al. 2022, ApJS 258, 16 — TESS eclipsing binaries (sectors 1–26)
