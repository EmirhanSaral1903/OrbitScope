# OrbitScope: measuring a long-period transit search on TESS data

Two-page summary of OrbitScope 4.8. Full methods and every number: [technical report](report-en.md). All results are regenerated with `node reproduce.js`. Software DOI: [10.5281/zenodo.25551826](https://doi.org/10.5281/zenodo.25551826).

## What was built

OrbitScope is a web application and a set of Python/Node pipelines that search TESS and Kepler light curves for transiting planets. This summary covers the long-period part (10–300 d), where a planet may show only two or three transits in years of data.

- **Search.** Per-sector biweight detrending, 0.02 d bins and a red-noise factor β per duration (Pont et al. 2006). Periods come from two sources: pairs of individually detected events (P = Δ/n), and the 20 strongest peaks of a box least squares periodogram of the folded light curve (Kovács et al. 2002). Each candidate period is rescored on all data.
- **Checks on every signal.**
  - A missing-event veto: a period is rejected if its well-covered predicted events are clearly shallower than half the mean depth.
  - A per-star null: the same search on the inverted light curve.
  - An event-level check on the TESS pixel-centroid, quality and gap columns.
  - An alias list for two-event signals.
  - A noise-based searchability flag.
- **False-positive features.** A logistic model on light-curve, catalogue (TIC) and Gaia DR3 features, evaluated on 500 TESS objects of interest.

## How it was measured

Every claim is tied to one of these tests, and every test is in the repository:

| Test | Size | Purpose |
| --- | --- | --- |
| Injections into real TESS curves | 973 + 190 observable trials, 10 hosts | Period recovery and alias ranking |
| Known planets | 30 confirmed planets, P = 20–300 d | Recovery on real signals, blind and with siblings masked |
| Null tests | 10 stars, 210 inverted or time-shifted realisations | Which SNR occurs without a planet |
| Pre-registered blind search | 30 bright dwarfs, 31–35 sectors each, no known planet | Does it produce candidates, and how many survive? |
| Completeness of the blind search | 1440 injections into the same 30 stars | What an empty result excludes |

The blind search was written down and committed before it was run ([pre-registration](preregistration-duo.md)). Later changes are listed there as deviations or as separate analyses; the registered result is kept unchanged.

## Results

**Known planets** (all available sectors). The blind search finds the right period for 13 of 30 planets, and 15 of 30 when three signals are searched in turn. With other known planets masked it finds 16 of 30. It finds none of the three planets with P > 100 d.

**Blind search.** No planet candidate. The registered criteria were passed by four signals in the first run. Vetting them showed:

- three were artefacts (scattered light at data gaps, and periods with missing events);
- one was an eclipsing binary (event depths of 1.4–5.6 %, implied radius about 45 R⊕).

Vetting one artefact exposed a bug in the gap check, which was fixed and recorded as a deviation; after the fix all three artefacts are rejected and only the binary passes the criteria. The two artefacts whose periods predicted transits that were not there led to the missing-event veto.

**Completeness.** The empty result is only as informative as the search is sensitive:

![Completeness of the blind search](figures/completeness.png)

On the 24 stars the search marks as searchable, a 6 R⊕ planet at 25 d would have been found with about 88 % probability, and at 100 d with about 62 %. For 2–3 R⊕ planets the probability is at most 20 %. So the null result says almost nothing about sub-Neptunes.

The completeness test also changed the method. Before version 4.8, recovery followed the SNR of a single transit: with a single-transit SNR below 3, none of 726 injections was found. The reason was structural: periods were built only from pairs of events that each reached SNR 5. Adding folded-search seeds raised recovery where expected (25 d, 3–6 R⊕: +8 trials of 90 in each cell). The gain was smaller than the extra detections, because the fixed thresholds (SNR ≥ 10 and SNR ≥ 1.5 × the star's null) now reject most of them.

**False positives.** Classifying TESS objects of interest as confirmed planet or false positive:

| Features | 5-fold cross-validated AUC |
| --- | --- |
| Light curve only | 0.67 |
| Plus TIC contamination, implied radius and Tmag | 0.86 |
| Plus Gaia RUWE | 0.91 |

Almost all of the separation comes from catalogue information that the human dispositions also use, so part of it is circular.

## What did not work, and why that matters

- **Long periods.** Recovery at P > 100 d stays near zero on real planets: two transits in a noisy light curve rarely beat systematics.
- **Alias ranking.** Ranking duo-transit aliases by transit duration adds little above 40 d. The list of allowed aliases is the honest output.
- **Missing-event penalty.** A soft penalty based on the scatter of event depths cost real planets, because red noise makes real transit depths scatter by four to five times their formal errors. Only a hard veto on clearly missing events was kept.
- **Variable stars.** 6 of the 30 blind-search stars are variable or binaries, and the search is blind on them. It now marks such stars instead of reporting on them.
- **Reproducibility.** Running the whole pipeline end to end exposed a test whose input set silently grew with the local cache. Its input list is now pinned.

## Reproducing

```sh
npm test
python -m unittest discover -s tests -p "test_*.py"
node reproduce.js --stage all
```

The prepare stage needs network access to the NASA Exoplanet Archive, MAST and the Gaia archive. It freezes the target lists, and later runs reuse them. The analysis stage runs offline and writes a log with the SHA-256 of every output.

## Scope

This is a methods project, not a discovery claim. No new planet was found, and the scores are rankings, not calibrated planet probabilities. Its value is that the method's limits are measured and stated. The next step would not be more tuning on these 30 stars but a new pre-registered search with thresholds calibrated per star from many null realisations.
