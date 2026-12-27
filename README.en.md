# OrbitScope

[Türkçe](README.md) | **English**

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25551826.svg)](https://doi.org/10.5281/zenodo.25551826)

A web application for finding transiting-exoplanet candidates in NASA Kepler and TESS light curves. It searches for periodic dips, compares them with catalogs and builds a research report. Confirming a candidate as a planet requires independent observations.

**[Live demo and results](https://emirhansaral1903.github.io/OrbitScope/)** · [Technical report](docs/report-en.md) · [Two-page summary](docs/summary-en.md)

## What it does

- Period search with box least squares and red-noise scaling, TLS and multi-signal search
- Multi-sector search for long periods, from 2 to 300 days
- Pixel-level checks, Gaia neighbors, NASA catalog matching and TRICERATOPS
- MCMC transit fitting, transit timing (O−C) and observation planning
- Research package export as a ZIP file

## Results

| Experiment | Result |
| --- | --- |
| TESS validation | 200 test targets, 85 correct periods |
| Long-period injections | 2,400 trials, 973 observable, 210 correct periods |
| 30 known long-period planets | 13 of 30 recovered in a blind search, 15 of 30 within the top three signals, 0 of 3 at 100–300 days |
| Pre-registered blind search | 30 stars, no candidate found |
| False-positive separation | 500 TOIs, 5-fold cross-validated AUC 0.911 (partly circular, since it uses catalog features) |

The results do not generalize to all TESS stars, and the scores are not planet probabilities. Limitations are discussed in the [technical report](docs/report-en.md#4-limitations).

## Run locally

Requires Node.js 22 and Git. No extra Node packages are needed.

```sh
git clone https://github.com/EmirhanSaral1903/OrbitScope.git
cd OrbitScope
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Live NASA, MAST and Gaia queries need internet access and `curl`.

The scientific tools need Python:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-science.txt
```

The project was completed at version 4.8. No further method development is planned.

## License

Code is released under the [MIT license](LICENSE). Citation details are in `CITATION.cff`. Data derived from the NASA Exoplanet Archive, MAST and Gaia is subject to the terms of those sources.
