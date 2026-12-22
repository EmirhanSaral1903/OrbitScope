"""Gaia DR3 RUWE for the benchmark, real-long and blind-search stars.

TIC v8 stores Gaia DR2 source ids. They are mapped to DR3 with gaiadr3.dr2_neighbourhood
(the nearest DR3 counterpart by angular distance, then smallest magnitude difference) and
RUWE is read from gaiadr3.gaia_source. RUWE > 1.4 is the usual threshold for a poor
single-star astrometric fit, often caused by an unresolved companion (Lindegren et al. 2021).
"""

import json
import urllib.parse
import urllib.request
from pathlib import Path

TAP = "https://gea.esac.esa.int/tap-server/tap/sync"


def query(adql):
    body = urllib.parse.urlencode(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="json", QUERY=adql)).encode()
    with urllib.request.urlopen(urllib.request.Request(TAP, data=body), timeout=300) as r:
        data = json.loads(r.read())
    names = [c["name"] for c in data["metadata"]]
    return [dict(zip(names, row)) for row in data["data"]]


def mast_gaia(tics):
    """DR2 ids for TIC stars not in tic.json, from the MAST TIC catalogue (batches of 25)."""
    out = {}
    for i in range(0, len(tics), 25):
        params = dict(
            service="Mast.Catalogs.Filtered.Tic",
            format="json",
            params=dict(columns="ID,GAIA", filters=[dict(paramName="ID", values=tics[i : i + 25])]),
        )
        body = urllib.parse.urlencode(dict(request=json.dumps(params))).encode()
        req = urllib.request.Request("https://mast.stsci.edu/api/v0/invoke", data=body)
        with urllib.request.urlopen(req, timeout=300) as r:
            for row in json.loads(r.read())["data"]:
                out[str(row["ID"])] = row.get("GAIA")
    return out


def main():
    stars = json.loads(Path("data/tess-benchmark/tic.json").read_text(encoding="utf8"))["stars"]
    dr2 = {tic: s.get("gaiaDr2") for tic, s in stars.items()}
    extra = []
    for file in ("data/real-long/targets.json", "data/duo-search/targets.json"):
        extra += [str(t["tic"]) for t in json.loads(Path(file).read_text(encoding="utf8"))["targets"]]
    extra = sorted(set(extra) - set(dr2))
    dr2.update(mast_gaia(extra))
    ids = sorted({str(v) for v in dr2.values() if v})
    found = {}
    for i in range(0, len(ids), 200):
        chunk = ",".join(ids[i : i + 200])
        rows = query(
            "SELECT n.dr2_source_id, n.dr3_source_id, n.angular_distance, n.magnitude_difference, g.ruwe, "
            "g.non_single_star, g.ipd_frac_multi_peak FROM gaiadr3.dr2_neighbourhood AS n "
            f"JOIN gaiadr3.gaia_source AS g ON g.source_id = n.dr3_source_id WHERE n.dr2_source_id IN ({chunk})"
        )
        for r in rows:
            key = str(r["dr2_source_id"])
            rank = (r["angular_distance"], abs(r["magnitude_difference"] or 0))
            if key not in found or rank < found[key][0]:
                found[key] = (rank, r)
    out = {}
    for tic, g in dr2.items():
        r = found.get(str(g), (None, None))[1] if g else None
        out[tic] = (
            dict(
                gaiaDr2=str(g),
                gaiaDr3=str(r["dr3_source_id"]),
                ruwe=r["ruwe"],
                nonSingleStar=r["non_single_star"],
                ipdFracMultiPeak=r["ipd_frac_multi_peak"],
            )
            if r
            else None
        )
    Path("data/external").mkdir(exist_ok=True)
    Path("data/external/gaia-ruwe.json").write_text(
        json.dumps(dict(method=__doc__.strip(), stars=out), indent=1), encoding="utf8"
    )
    have = [v for v in out.values() if v and v["ruwe"] is not None]
    print(len(out), "stars,", len(have), "with RUWE,", sum(v["ruwe"] > 1.4 for v in have), "above 1.4")


if __name__ == "__main__":
    main()
