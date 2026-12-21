"""Pixel-level check of the strongest short-search null detection (pi Men, TIC 261136679, sector 4)."""

import json
import sys
from pathlib import Path

import numpy as np
from astropy.io import fits

TPF = sys.argv[1] if len(sys.argv) > 1 else ".cache/pixels/tess2018292075959-s0004-0000000261136679-0124-s_tp.fits"
EVENT, HALF = 1421.4239, 0.75 / 48  # inverted-curve null detection, hours -> half-width in days
with fits.open(TPF, memmap=False) as h:
    tab, ap = h[1].data, (np.asarray(h[2].data, dtype=int) & 2) != 0
    t = np.asarray(tab["TIME"], float)
    cube = np.asarray(tab["FLUX"], float)
    q = np.asarray(tab["QUALITY"])
    pc1, pc2 = np.asarray(tab["POS_CORR1"], float), np.asarray(tab["POS_CORR2"], float)
    hdr = h[1].header
good = np.isfinite(t) & (q == 0) & np.isfinite(cube[:, ap].sum(1))
sap = np.nansum(cube[:, ap], axis=1)
yy, xx = np.indices(ap.shape)
w = np.where(ap, np.maximum(np.nan_to_num(cube), 0), 0)
with np.errstate(invalid="ignore"):
    cx, cy = (w * xx).sum((1, 2)) / w.sum((1, 2)), (w * yy).sum((1, 2)) / w.sum((1, 2))
inside = good & (np.abs(t - EVENT) < HALF)
after = good & (t > 1421.2) & (t < 1422.4)
outside = good & (np.abs(t - EVENT) > 3 * HALF) & (np.abs(t - EVENT) < 0.3)
base = good & (t > 1424.6)  # orbit 2, after the downlink
med = np.nanmedian(cube[base], axis=0)
peak = float(np.nanmax(med))
diff = np.nanmean(cube[inside], 0) - np.nanmean(cube[outside], 0)
cols = np.where(ap.any(0))[0]
rows = np.where(ap.any(1))[0]


def corr(a, b, m):
    return float(np.corrcoef(a[m], b[m])[0, 1])


in_ap = float(np.nansum(diff[ap]))
report = dict(
    tic="261136679",
    sector=4,
    file=Path(TPF).name,
    event=dict(time=EVENT, durationHours=0.75, note="brightening in the original curve (dip in the inverted curve)"),
    gap=dict(start=1418.487, end=1421.213, eventAfterGapDays=round(EVENT - 1421.213, 3)),
    aperture=dict(pixels=int(ap.sum()), columns=int(len(cols)), rows=int(len(rows))),
    saturation=dict(
        brightestPixelEPerS=round(peak, 1),
        note="2 s exposures: about 2e5 e- per exposure at 1e5 e-/s, near the approximate full well; pixels above that are saturated and bleed along columns",
        pixelsAbove1e5=int((med > 1e5).sum()),
    ),
    afterGap=dict(
        sapFluxVsCentroidRow=corr(sap, cy, after),
        sapFluxVsCentroidColumn=corr(sap, cx, after),
        sapFluxVsPosCorr1=corr(sap, pc1, after & np.isfinite(pc1)),
        sapFluxVsPosCorr2=corr(sap, pc2, after & np.isfinite(pc2)),
        centroidRowRangePixels=float(np.ptp(cy[after])),
        centroidColumnRangePixels=float(np.ptp(cx[after])),
        sapRangePpm=float(np.ptp(sap[after]) / np.median(sap[after]) * 1e6),
    ),
    differenceImage=dict(
        insideAperture=in_ap,
        insidePositive=float(np.nansum(np.clip(diff[ap], 0, None))),
        insideNegative=float(np.nansum(np.clip(diff[ap], None, 0))),
        outsideAperture=float(np.nansum(diff[~ap])),
        image=np.where(np.isfinite(diff), diff, 0).round(1).tolist(),
        aperture=ap.astype(int).tolist(),
    ),
)
Path("data/pimen/sector4.json").write_text(json.dumps(report, indent=1), encoding="utf8")
print(json.dumps({k: v for k, v in report.items() if k != "differenceImage"}, indent=1))
print({k: v for k, v in report["differenceImage"].items() if k not in ("image", "aperture")})
