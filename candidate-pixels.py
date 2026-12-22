"""Difference-image check of single events in TESSCut FFI cut-outs (post-hoc vetting of duo-search candidates)."""

import json
import sys
from pathlib import Path

import numpy as np
from astropy.io import fits
from astropy.wcs import WCS


def analyse(file, ra, dec, epoch, hours):
    with fits.open(file, memmap=False) as h:
        d = h[1].data
        t, cube, q = np.asarray(d["TIME"], float), np.asarray(d["FLUX"], float), np.asarray(d["QUALITY"])
        bkg = np.asarray(d["FLUX_BKG"], float) if "FLUX_BKG" in d.names else None
        x0, y0 = WCS(h[2].header).world_to_pixel_values(ra, dec)
    good = np.isfinite(t) & (q == 0) & np.isfinite(cube).all(axis=(1, 2))
    half = hours / 48
    inside = good & (np.abs(t - epoch) <= half)
    outside = good & (np.abs(t - epoch) > 2 * half) & (np.abs(t - epoch) < 1.0)
    yy, xx = np.indices(cube.shape[1:])
    ap = np.hypot(xx - x0, yy - y0) <= 1.5
    flux = cube[:, ap].sum(1)
    # Local linear baseline around the event for the aperture flux.
    c = np.polyfit(t[outside] - epoch, flux[outside], 1)
    resid = flux - np.polyval(c, t - epoch)
    depth = float(-np.mean(resid[inside]) / np.median(flux[outside]))
    err = float(np.std(resid[outside]) / np.sqrt(inside.sum()) / np.median(flux[outside]))
    diff = np.nanmean(cube[outside], 0) - np.nanmean(cube[inside], 0)
    noise = np.nanstd(cube[outside], 0) / np.sqrt(inside.sum())
    snr = diff / noise
    w = np.where(snr > 0, diff, 0)
    w[np.hypot(xx - x0, yy - y0) > 4] = 0
    cx, cy = (w * xx).sum() / w.sum(), (w * yy).sum() / w.sum()
    peak = np.unravel_index(np.nanargmax(snr), snr.shape)
    return dict(
        file=Path(file).name,
        epoch=epoch,
        nIn=int(inside.sum()),
        nOut=int(outside.sum()),
        apertureDepthPpm=depth * 1e6,
        apertureDepthErrorPpm=err * 1e6,
        targetPixel=[float(x0), float(y0)],
        differenceCentroid=[float(cx), float(cy)],
        offsetPixels=float(np.hypot(cx - x0, cy - y0)),
        peakPixel=[int(peak[1]), int(peak[0])],
        peakSnr=float(snr[peak]),
        peakDistancePixels=float(np.hypot(peak[1] - x0, peak[0] - y0)),
        backgroundChange=(
            float(np.nanmean(bkg[inside]) - np.nanmean(bkg[outside])) if bkg is not None and bkg.ndim == 1 else None
        ),
    )


if __name__ == "__main__":
    req = json.loads(sys.argv[1])
    out = [analyse(e["file"], req["ra"], req["dec"], e["epoch"], req["hours"]) for e in req["events"]]
    print(json.dumps(out, indent=1))
