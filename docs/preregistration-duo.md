# Pre-registration: blind long-period search in the southern TESS continuous viewing zone

This file was written and committed **before** the search below was run. The commit timestamp is the record. Any change after the run is listed under "Deviations" with a reason.

## Question

Does OrbitScope's long-period search (10–300 d) find two-or-more-event transit candidates in well-observed, bright dwarf stars that have no TOI and no known planet? How many of the candidates survive its own null and systematics checks?

This is a methods exercise. A candidate is not a planet, and no candidate will be reported as one.

## Target selection (fixed)

1. **Pool.** TIC v8 stars from MAST `Mast.Catalogs.Filtered.Tic` with `lumclass = DWARF`, 8 ≤ Tmag ≤ 10.5 and ecliptic latitude ≤ −80°. The pool is the first 500 rows MAST returns.
2. **Order.** Stars are sorted by the SHA-256 hash of the TIC ID.
3. **Exclusions.** Any TIC that appears in the NASA Exoplanet Archive `toi` table (any disposition) or in `pscomppars` is removed.
4. **Data requirement.** The first 30 stars in hash order with at least 15 TESS-SPOC FFI light-curve sectors are kept.

Script: `prepare-duo-search.js`. Output: `data/duo-search/targets.json`.

## Data

TESS-SPOC FFI light curves (HLSP, PDCSAP flux), every available sector. 2-min SPOC data are not used, so that all stars are treated alike.

## Search (fixed)

`long-search.py` with these settings:

- period range 10–300 d
- `maxSignals = 3`
- `nullTest = true`
- default detrending (biweight, 2 d window)
- stellar density from TIC `rho`, used only when it lies between 0.01 and 50 g/cm³; the density fraction is `e_rho / rho`, with a minimum of 0.1

`event-systematics.py` runs on every reported signal.

Script: `duo-search.py`. Output: `data/duo-search/results.json`.

## Candidate criteria (all must hold)

1. SNR ≥ 10. The long-search null test gave a 90th percentile of 9.4.
2. SNR ≥ 1.5 × the star's own inverted-curve null SNR. A star with no null detection passes.
3. At least two supported events.
4. The event-level check does not mark the signal as systematic.
5. Depth ≤ 3 %. Deeper signals are listed separately as "EB-like".

## What will be reported

- Every signal, with the reason it passed or failed.
- For each candidate: ephemeris, alias list and ranking, null SNR, event checks and phase-folded depth.
- Candidates are then compared with the TOI table and `pscomppars` again at the time of the run. The TESS eclipsing-binary catalogue (Prša et al. 2022) is not reachable from this environment and is not checked; this will be stated.

## Expected false alarms

The null tests are descriptive, not calibrated. With 30 stars and up to 3 signals each, a few candidates from noise or systematics are expected even after the checks. A candidate count of zero or a handful is therefore not evidence for or against planets in this sample.

## Deviations

All deviations were made after the first run (commit `11dfbfd` is the registration). The first run is reported as well.

1. **Bug fix in the data-gap check.** `event-systematics.py` measured gaps with the TIME column only. Quality-flagged cadences (e.g. scattered light) have a time but no usable flux, so those gaps were invisible. Gaps are now measured in usable data (QUALITY = 0 and finite flux). The fix was found while vetting a candidate (TIC 40897656) and it changes the result: 4 → 1 candidate. The same fix changed the known-planet validation (see research.md, 4.5).
2. **Depth-consistency test added** to the event check (chi-square of per-event depths and a count of "missing" events). It is reported for information only and is not a selection criterion.
3. **Post-hoc vetting not in the plan:** implied radius from the TIC radius, per-event depths, ExoFOP lookup and a TESSCut difference image for TIC 40897656.

## Later analyses (not registered)

These were added after the registered analysis and do not change it. `data/duo-search/results.json` stays the registered analysis (with deviation 1).

- **Missing-event veto (OrbitScope 4.7).** The long search can now reject a period whose well-covered predicted events show clearly less than half the mean depth. Run with it (`python duo-search.py --pipeline 4.7`, output `results-veto.json`), the candidate list is the same: TIC 141026959 only.
- **Folded BLS seeds (OrbitScope 4.8).** `python duo-search.py --pipeline current` (output `results-current.json`) adds folded seeds and accepts three or more covered events in the event criterion. 87 signals; the candidate list is the same. Each row now also reports the 6 h noise and a `searchable` flag; 6 of 30 stars, TIC 141026959 among them, are not searchable.
- **Completeness.** `completeness.py` injects transits into the same light curves and applies the registered criteria unchanged, with the 4.7 search (`completeness-4.7.json`) and the 4.8 search (`completeness.json`).
- **External catalogues.** None of the 30 stars is in the TESS eclipsing-binary catalogue (Prša et al. 2022, sectors 1–26), TIC 141026959 included. Gaia DR3 RUWE is in `data/external/gaia-ruwe.json`.

## Result

See [research.md](research.md), sections 4.6 and 4.7, and [data/duo-search](../data/duo-search/).
