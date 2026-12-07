#!/usr/bin/env python3
"""
Maakt gedetailleerde grenzen voor de kaartlaag "Gebieden" (public/regions/detail/), per land één bestand,
zodat de app alleen de landen laadt waar je bent geweest. (Het opzoeken van "waar lag dit punt" gebruikt
de compacte bestanden in public/regions/; deze bestanden zijn alleen om mooi te tekenen.)

Bronnen:
  - Landen en regio's in het buitenland: Natural Earth 1:10m (publiek domein)
  - Nederlandse gemeenten en provincies: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL), gekoppeld via
    de CBS-gemeentecode (ref:gemeentecode)

Gebruik:
  python3 scripts/build-regions-detail.py <map-met-natural-earth> [map-met-overpass-json-nl]
Vereist: pip install shapely
"""
import json, sys
from pathlib import Path
from shapely.geometry import shape, mapping, LineString, MultiPolygon, Polygon
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "regions" / "detail"
TOL = 0.0004        # ±30 m voor landen en buitenlandse regio's
TOL_NL = 0.00005    # ±4 m voor Nederlandse gemeenten en provincies
PROVINCES = {"NL-GR": "PV20", "NL-FR": "PV21", "NL-DR": "PV22", "NL-OV": "PV23", "NL-FL": "PV24", "NL-GE": "PV25",
             "NL-UT": "PV26", "NL-NH": "PV27", "NL-ZH": "PV28", "NL-ZE": "PV29", "NL-NB": "PV30", "NL-LI": "PV31"}


def rnd(geom, digits):
    def r(c):
        return [round(c[0], digits), round(c[1], digits)]
    g = mapping(geom)
    if g["type"] == "Polygon":
        g["coordinates"] = [[r(c) for c in ring] for ring in g["coordinates"]]
    elif g["type"] == "MultiPolygon":
        g["coordinates"] = [[[r(c) for c in ring] for ring in poly] for poly in g["coordinates"]]
    return g


def write(name, features):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")))


def countries_and_admin1(ne_dir):
    ne = Path(ne_dir)
    land = json.loads((ne / "ne_10m_admin_0_countries.geojson").read_text())["features"]
    sizes = []
    for f in land:
        p = f["properties"]
        code = p["ISO_A2_EH"] if p["ISO_A2_EH"] not in ("-99", None) else p["ADM0_A3"]
        if not f.get("geometry"):
            continue
        g = shape(f["geometry"]).simplify(TOL, preserve_topology=True)
        write(f"land-{code}.json", [{"type": "Feature", "properties": {"code": code, "name": p.get("NAME_NL") or p["NAME"]}, "geometry": rnd(g, 4)}])
        sizes.append((OUT / f"land-{code}.json").stat().st_size)
    print(f"landen: {len(sizes)} bestanden, samen {sum(sizes) // 1024} kB")

    # Regio's alleen voor Europa (zoals de app ze gebruikt; zie public/regions/regios-europa.json)
    europe = {f["properties"]["country"] for f in json.loads((ROOT / "public" / "regions" / "regios-europa.json").read_text())["features"]}
    per = {}
    for f in json.loads((ne / "ne_10m_admin_1_states_provinces.geojson").read_text())["features"]:
        p = f["properties"]
        if not f.get("geometry") or p.get("type_en") == "Overseas department" or p.get("iso_a2") not in europe:
            continue
        group = p.get("region") if p["iso_a2"] in ("FR", "IT", "ES", "GB", "BE", "PT", "IE") else None
        g = shape(f["geometry"]).simplify(TOL, preserve_topology=True)
        per.setdefault(p["iso_a2"], []).append({"type": "Feature", "properties": {
            "code": p.get("iso_3166_2") or p.get("adm1_code"), "name": p.get("name_nl") or p.get("name"), "country": p["iso_a2"],
            **({"group": group} if group else {})}, "geometry": rnd(g, 4)})
    total = 0
    for c, feats in per.items():
        write(f"regio-{c}.json", feats)
        total += (OUT / f"regio-{c}.json").stat().st_size
    print(f"regio's: {len(per)} landen, samen {total // 1024} kB")


def relation_polygon(rel):
    """Ringen van een OSM-relatie (buiten- en binnenranden) samenvoegen tot een (multi)polygoon."""
    outer, inner = [], []
    for m in rel.get("members", []):
        if m.get("type") != "way" or not m.get("geometry"):
            continue
        line = LineString([(g["lon"], g["lat"]) for g in m["geometry"] if g])
        (inner if m.get("role") == "inner" else outer).append(line)
    outs = list(polygonize(outer))
    if not outs:
        return None
    poly = unary_union(outs)
    ins = list(polygonize(inner))
    if ins:
        poly = poly.difference(unary_union(ins))
    return poly if not poly.is_empty else None


def netherlands(osm_dir):
    rels = {}
    for f in sorted(Path(osm_dir).glob("*.json")):
        for el in json.loads(f.read_text()).get("elements", []):
            if el["type"] == "relation":
                rels[el["id"]] = el  # dubbel uit verschillende vakken: één keer
    gem, prov = [], []
    for rel in rels.values():
        t = rel.get("tags", {})
        if t.get("admin_level") == "8" and t.get("ref:gemeentecode"):
            g = relation_polygon(rel)
            if g:
                gem.append({"type": "Feature", "properties": {"code": "GM" + t["ref:gemeentecode"].zfill(4), "name": t.get("name")},
                            "geometry": rnd(g.simplify(TOL_NL, preserve_topology=True), 5)})
        elif t.get("admin_level") == "4" and t.get("ISO3166-2") in PROVINCES:
            g = relation_polygon(rel)
            if g:
                prov.append({"type": "Feature", "properties": {"code": PROVINCES[t["ISO3166-2"]], "name": t.get("name")},
                             "geometry": rnd(g.simplify(TOL_NL, preserve_topology=True), 5)})
    write("nl-gemeenten.json", gem)
    write("nl-provincies.json", prov)
    print(f"Nederland: {len(gem)} gemeenten ({(OUT / 'nl-gemeenten.json').stat().st_size // 1024} kB), {len(prov)} provincies")


if __name__ == "__main__":
    countries_and_admin1(sys.argv[1])
    if len(sys.argv) > 2:
        netherlands(sys.argv[2])
