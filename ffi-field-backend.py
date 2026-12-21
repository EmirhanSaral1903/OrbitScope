"""Find bright local peaks in a TESSCut field and extract aperture curves."""

import io
import json
import sys
import zipfile
import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from scipy.ndimage import maximum_filter


def run(req):
    with zipfile.ZipFile(req["file"]) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".fits")]
        if not names or z.getinfo(names[0]).file_size > 300_000_000:
            raise ValueError("Geçersiz alan kesiti.")
        with fits.open(io.BytesIO(z.read(names[0])), memmap=False) as h:
            table = h[1].data
            t = np.asarray(table["TIME"], float)
            cube = np.asarray(table["FLUX"], float)
            quality = np.asarray(table["QUALITY"]) if "QUALITY" in table.names else np.zeros(len(t))
            good = np.isfinite(t) & (quality == 0)
            t, cube = t[good], cube[good]
            if cube.ndim != 3 or len(t) < 20:
                raise ValueError("Yetersiz alan ölçümü.")
            image = np.nanmedian(cube, axis=0)
            finite = image[np.isfinite(image)]
            if not len(finite):
                raise ValueError("Alan görüntüsü boş.")
            base = np.median(finite)
            noise = max(1e-9, 1.4826 * np.median(np.abs(finite - base)))
            img = np.where(np.isfinite(image), image, -np.inf)
            peaks = (img == maximum_filter(img, size=5, mode="constant", cval=-np.inf)) & (img > base + 5 * noise)
            peaks[:5, :] = False
            peaks[-5:, :] = False
            peaks[:, :5] = False
            peaks[:, -5:] = False
            yy, xx = np.nonzero(peaks)
            order = np.argsort(img[yy, xx])[::-1][: min(12, int(req.get("limit", 6)))]
            w = WCS(h[2].header).celestial
            gy, gx = np.indices(image.shape)
            stars = []
            for i in order:
                x, y = int(xx[i]), int(yy[i])
                dist = np.hypot(gx - x, gy - y)
                ap = dist <= 2
                ann = (dist >= 3) & (dist <= 4.5)
                bg = np.nanmedian(cube[:, ann], axis=1)
                flux = np.nansum(cube[:, ap] - bg[:, None], axis=1)
                valid = np.isfinite(flux) & (flux > 0)
                p = np.column_stack([t[valid], flux[valid]])
                if len(p) < 30:
                    continue
                if len(p) > 6000:
                    p = p[np.linspace(0, len(p) - 1, 6000, dtype=int)]
                ra, dec = w.pixel_to_world_values(x, y)
                if not np.isfinite([ra, dec]).all():
                    continue
                stars.append(
                    {
                        "ra": float(ra),
                        "dec": float(dec),
                        "pixel": [x, y],
                        "peak": float(img[y, x]),
                        "points": p.tolist(),
                    }
                )
            return {"stars": stars, "method": "5×5 yerel maksimum, 5 MAD eşiği, 2 piksel açıklık"}


if __name__ == "__main__":
    try:
        print(
            json.dumps(run(json.loads(sys.stdin.buffer.read().decode("utf-8"))), allow_nan=False, separators=(",", ":"))
        )
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
