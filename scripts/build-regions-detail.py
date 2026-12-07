#!/usr/bin/env python3
"""
Maakt gedetailleerde grenzen voor de kaartlaag "Gebieden" (public/regions/detail/), per land één bestand,
zodat de app alleen de landen laadt waar je bent geweest. (Het opzoeken van "waar lag dit punt" gebruikt
de compacte bestanden in public/regions/; deze bestanden zijn alleen om mooi te tekenen.)

Bronnen:
  - Landen en regio's in het buitenland: Natural Earth 1:10m (publiek domein)
  - Nederlandse gemeenten en provincies: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL), gekoppeld via
    de CBS-gemeentecode (ref:gemeentecode)

Nauwkeuriger (aanbevolen): Eurostat GISCO, schaal 1:1 miljoen (© EuroGeographics voor de grenzen),
voor landen (wereldwijd) en voor regio's in landen waar de NUTS-indeling overeenkomt met de indeling
die de app gebruikt (bijv. Duitse deelstaten = NUTS 1, Belgische provincies = NUTS 2, Franse departementen = NUTS 3).

Gebruik:
  python3 scripts/build-regions-detail.py <map-met-natural-earth> [map-met-overpass-json-nl] [map-met-gisco]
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


# Per land: welk NUTS-niveau overeenkomt met de regio's in de app (Natural Earth admin-1)
NUTS_LEVEL = {"DE": 1, "BE": 2, "AT": 2, "DK": 2, "PL": 2, "GR": 2, "FR": 3, "CH": 3, "IT": 3, "ES": 3, "CZ": 3,
              "SE": 3, "FI": 3, "HR": 3, "SK": 3, "RO": 3, "BG": 3, "LT": 3}
GISCO_CODE = {"EL": "GR", "UK": "GB"}  # Eurostat gebruikt hier andere landcodes
TOL_GISCO = 0.00015  # ±12 m


def gisco(gisco_dir):
    from shapely.strtree import STRtree
    g = Path(gisco_dir)
    # Landen
    n = 0
    for f in json.loads((g / "landen.geojson").read_text())["features"]:
        p = f["properties"]
        code = GISCO_CODE.get(p["CNTR_ID"], p["CNTR_ID"])
        if not f.get("geometry"):
            continue
        name = None
        old = OUT / f"land-{code}.json"
        if old.exists():  # Nederlandse naam uit het bestaande bestand houden
            name = json.loads(old.read_text())["features"][0]["properties"]["name"]
        geom = shape(f["geometry"]).simplify(TOL_GISCO, preserve_topology=True)
        write(f"land-{code}.json", [{"type": "Feature", "properties": {"code": code, "name": name or p.get("NAME_ENGL")}, "geometry": rnd(geom, 5)}])
        n += 1
    print(f"landen (GISCO): {n}")

    # Regio's: elk NUTS-gebied koppelen aan de regio uit de app waarin het ligt, en per regio samenvoegen
    ne = json.loads((ROOT / "public" / "regions" / "regios-europa.json").read_text())["features"]
    levels = {lvl: json.loads((g / f"nuts{lvl}.geojson").read_text())["features"] for lvl in set(NUTS_LEVEL.values())}
    for country, lvl in NUTS_LEVEL.items():
        regions = [f for f in ne if f["properties"]["country"] == country]
        if not regions:
            continue
        shapes = [shape(f["geometry"]) for f in regions]
        tree = STRtree(shapes)
        parts = {}
        for f in levels[lvl]:
            if GISCO_CODE.get(f["properties"]["CNTR_CODE"], f["properties"]["CNTR_CODE"]) != country or not f.get("geometry"):
                continue
            geom = shape(f["geometry"])
            pt = geom.representative_point()
            hits = [i for i in tree.query(pt) if shapes[i].contains(pt)]
            if not hits:
                near = tree.nearest(pt)
                if shapes[near].distance(pt) > 0.2:  # ver weg (bijv. overzees gebied): overslaan
                    continue
                hits = [near]
            parts.setdefault(hits[0], []).append(geom)
        feats = []
        for i, f in enumerate(regions):
            if i in parts:
                geom = unary_union(parts[i]).simplify(TOL_GISCO, preserve_topology=True)
                feats.append({"type": "Feature", "properties": f["properties"], "geometry": rnd(geom, 5)})
            else:  # geen NUTS-gebied gevonden: de Natural Earth-grens houden
                old = OUT / f"regio-{country}.json"
                prev = {x["properties"]["code"]: x for x in json.loads(old.read_text())["features"]} if old.exists() else {}
                if f["properties"]["code"] in prev:
                    feats.append(prev[f["properties"]["code"]])
        write(f"regio-{country}.json", feats)
        print(f"  {country}: {len(parts)}/{len(regions)} regio's met GISCO-grenzen ({(OUT / f'regio-{country}.json').stat().st_size // 1024} kB)")


if __name__ == "__main__":
    countries_and_admin1(sys.argv[1])
    if len(sys.argv) > 2 and sys.argv[2] != "-":
        netherlands(sys.argv[2])
    if len(sys.argv) > 3:
        gisco(sys.argv[3])
