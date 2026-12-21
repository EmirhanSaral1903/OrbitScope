"""Extract a simple aperture light curve from a MAST TESSCut archive."""

import io
import json
import sys
import zipfile
import numpy as np
from astropy.io import fits
from astropy.wcs import WCS


def extract(req):
    with zipfile.ZipFile(req["file"]) as archive:
        files = [n for n in archive.namelist() if n.lower().endswith(".fits")]
        if not files:
            raise ValueError("TESSCut FITS dosyası bulunamadı.")
        info = archive.getinfo(files[0])
        if info.file_size > 300_000_000:
            raise ValueError("FITS boyutu sınırı aşıldı.")
        with fits.open(io.BytesIO(archive.read(files[0])), memmap=False) as hdus:
            table = hdus[1].data
            t = np.asarray(table["TIME"], float)
            cube = np.asarray(table["FLUX"], float)
            quality = np.asarray(table["QUALITY"]) if "QUALITY" in table.names else np.zeros(len(t))
            if cube.ndim != 3:
                raise ValueError("Geçersiz piksel küpü.")
            ny, nx = cube.shape[1:]
            x, y = (nx - 1) / 2, (ny - 1) / 2
            try:
                w = WCS(hdus[2].header)
                xx, yy = w.world_to_pixel_values(float(req["ra"]), float(req["dec"]))
                if np.isfinite(xx) and np.isfinite(yy) and 2 <= xx < nx - 2 and 2 <= yy < ny - 2:
                    x, y = xx, yy
            except Exception:
                pass
            gy, gx = np.indices((ny, nx))
            distance = np.hypot(gx - x, gy - y)
            aperture = distance <= 2
            annulus = (distance >= 3) & (distance <= 4.5)
            if not annulus.any():
                raise ValueError("Arka plan halkası yetersiz.")
            background = np.nanmedian(cube[:, annulus], axis=1)
            flux = np.nansum(cube[:, aperture] - background[:, None], axis=1)
            good = np.isfinite(t) & np.isfinite(flux) & (flux > 0) & (quality == 0)
            points = np.column_stack((t[good], flux[good]))
            if len(points) < 20:
                raise ValueError("Yeterli kaliteli FFI ölçümü yok.")
            if len(points) > 18000:
                points = points[np.linspace(0, len(points) - 1, 18000, dtype=int)]
            return {
                "points": points.tolist(),
                "aperturePixels": int(aperture.sum()),
                "center": [float(x), float(y)],
                "method": "2 piksel yarıçap, 3–4,5 piksel arka plan halkası",
            }


if __name__ == "__main__":
    try:
        print(
            json.dumps(
                extract(json.loads(sys.stdin.buffer.read().decode("utf-8"))), allow_nan=False, separators=(",", ":")
            )
        )
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
