"""Fetch public Kepler light curves from MAST; Python standard library only."""

import csv
import json
import struct
import urllib.parse
import subprocess
import re
import gzip
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def download(url, body=None):
    command = [
        shutil.which("curl.exe") or shutil.which("curl") or "curl",
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--max-time",
        "90",
    ]
    if body is not None:
        command += ["--data-binary", "@-"]
    return subprocess.run(command + [url], input=body, stdout=subprocess.PIPE, check=True).stdout


def fits_curve(raw):
    offset = 0
    while offset < len(raw):
        header = {}
        start = offset
        while True:
            card = raw[offset : offset + 80].decode("ascii", errors="replace")
            offset += 80
            key = card[:8].strip()
            if key == "END":
                break
            if card[8:10] == "= ":
                header[key] = card[10:].split("/")[0].strip().strip("'").strip()
        offset = start + ((offset - start + 2879) // 2880) * 2880
        axes = int(header.get("NAXIS", 0))
        size = abs(int(header.get("BITPIX", 8))) // 8 if axes else 0
        for i in range(1, axes + 1):
            size *= int(header.get(f"NAXIS{i}", 0))
        size += int(header.get("PCOUNT", 0))
        if header.get("XTENSION") == "BINTABLE":
            fields, width = {}, 0
            for i in range(1, int(header["TFIELDS"]) + 1):
                import re

                match = re.fullmatch(r"(\d*)([A-Z])", header[f"TFORM{i}"])
                if not match:
                    raise ValueError("Unsupported FITS column")
                count, typ = int(match[1] or 1), match[2]
                fields[header[f"TTYPE{i}"]] = (width, typ)
                width += (
                    count
                    * {"D": 8, "E": 4, "J": 4, "K": 8, "I": 2, "B": 1, "A": 1, "L": 1, "X": 1, "C": 8, "M": 16}[typ]
                )
            if "TIME" in fields and ("PDCSAP_FLUX" in fields or "SAP_FLUX" in fields):

                def read(row, name):
                    pos, typ = fields[name]
                    return struct.unpack_from(
                        ">" + {"D": "d", "E": "f", "J": "i", "K": "q", "I": "h", "B": "B"}[typ], raw, row + pos
                    )[0]

                import math

                points = []
                for n in range(int(header["NAXIS2"])):
                    row = offset + n * int(header["NAXIS1"])
                    t, f = read(row, "TIME"), read(row, "PDCSAP_FLUX" if "PDCSAP_FLUX" in fields else "SAP_FLUX")
                    if (
                        math.isfinite(t)
                        and math.isfinite(f)
                        and f > 0
                        and ("SAP_QUALITY" not in fields or read(row, "SAP_QUALITY") == 0)
                    ):
                        points.append([round(t, 6), round(f, 5)])
                return points
        offset += ((size + 2879) // 2880) * 2880
    raise ValueError("No light curve table")


def main():
    with (ROOT / "data/koi.csv").open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    (ROOT / "data/curves").mkdir(exist_ok=True)
    for row in rows:
        kic = str(row["kepid"]).zfill(9)
        if (ROOT / f"data/curves/{kic}.json").exists():
            continue
        base = f"https://archive.stsci.edu/missions/kepler/lightcurves/{kic[:4]}/{kic}/"
        listing = download(base).decode("utf-8", errors="replace")
        files = sorted(set(re.findall(r"kplr" + kic + r"-\d+_llc\.fits(?:\.gz)?", listing)))
        if not files:
            print("No files", kic, flush=True)
            continue
        filename = files[min(2, len(files) - 1)]
        url = base + filename
        raw = download(url)
        points = fits_curve(gzip.decompress(raw) if filename.endswith(".gz") else raw)
        result = {"source": url, "filename": filename, "points": points}
        (ROOT / f"data/curves/{kic}.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
        print(kic, len(points), flush=True)


if __name__ == "__main__":
    main()
