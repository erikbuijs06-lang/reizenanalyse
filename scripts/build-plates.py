#!/usr/bin/env python3
"""
Grenzen van de kentekenregio's voor de nummerbordenkaart (public/plates/DE.json en AT.json).

Bronnen:
  - Grenzen van Duitse Kreise en Oostenrijkse Bezirke: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL),
    via Overpass (admin_level 6; Berlijn en Hamburg op admin_level 4)
  - Kentekencodes: Duitsland uit OSM (license_plate_code), Oostenrijk uit Wikidata (P395, publiek domein),
    aangevuld op naam uit openpotato/kfz-kennzeichen

Frankrijk, Polen, Tsjechië, Roemenië, Ierland en Zwitserland gebruiken de bestaande regiogrenzen
(public/regions/detail/regio-XX.json); de koppeling staat in src/plates/map.ts.

Gebruik:
  python3 scripts/build-plates.py <map-met-overpass-json> <map-met-openpotato-src>
  (in de map: DE-<deelstaat>.json, DE-cities.json, AT.json en AT-codes.json)
Vereist: pip install shapely
"""
import csv, json, re, sys
from pathlib import Path
from shapely.geometry import LineString, mapping
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "plates"
TOL = 0.004  # ±300 m: genoeg voor een kaart van een heel land


def relation_polygon(rel):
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


def rnd(geom):
    g = mapping(geom)
    r = lambda c: [round(c[0], 3), round(c[1], 3)]
    if g["type"] == "Polygon":
        g["coordinates"] = [[r(c) for c in ring] for ring in g["coordinates"]]
    else:
        g["coordinates"] = [[[r(c) for c in ring] for ring in poly] for poly in g["coordinates"]]
    return g


def core(name):
    """'Landkreis München' / 'Bezirk Leoben' / 'Wolfsburg, Stadt' → 'münchen' / 'leoben' / 'wolfsburg'"""
    n = re.sub(r"^(Landkreis|Kreis|Stadtkreis|Regionalverband|Bezirk|Stadt|Statutarstadt|Freie und Hansestadt|Hansestadt)\s+", "", name)
    n = re.split(r"\s+[–-]\s+|/", n)[0]  # 'Leoben – Stadt', 'Leoben/Umgebung' → 'Leoben'
    return re.sub(r",\s*(Stadt|Land)$", "", n).strip().lower()


def build(country, files, codes_for, extra_names, rows):
    feats, seen = [], set()
    for f in files:
        for rel in json.load(open(f))["elements"]:
            t = rel.get("tags", {})
            if rel["id"] in seen:
                continue
            seen.add(rel["id"])
            codes = codes_for(t)
            if not codes:
                codes = extra_names.get(core(t.get("name", "")), [])
            if not codes:
                print("  geen code:", t.get("name"))
                continue
            poly = relation_polygon(rel)
            if poly is None:
                print("  geen vlak:", t.get("name"))
                continue
            feats.append({"type": "Feature", "properties": {"codes": codes, "name": t.get("name", "")},
                          "geometry": rnd(poly.simplify(TOL, preserve_topology=True))})
    # Extra codes (bijv. oude Duitse kentekens die weer uitgegeven worden, zoals AIB binnen Rosenheim):
    # via de naam van de Kreis/Bezirk in de kentekenlijst; bij twijfel tussen stad en (land)kreis de kreis
    mapped = {c for f in feats for c in f["properties"]["codes"]}
    for code, names in rows:
        if code in mapped:
            continue
        for part in names:
            hits = [f for f in feats if core(f["properties"]["name"]) == core(part)]
            if len(hits) > 1:
                hits = [f for f in hits if re.match(r"(Landkreis|Kreis|Bezirk)\b", f["properties"]["name"])] or hits
            for f in hits:
                if code not in f["properties"]["codes"]:
                    f["properties"]["codes"].append(code)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{country}.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")))
    print(country, len(feats), "gebieden,", (OUT / f"{country}.json").stat().st_size // 1024, "kB")
    return feats


def main(osm, src):
    osm, src = Path(osm), Path(src)
    # Namen uit de kentekenlijsten, voor gebieden zonder code in OSM/Wikidata
    by_name = {"DE": {}, "AT": {}}
    for r in csv.DictReader(open(src / "de" / "kennzeichen.csv", encoding="utf-8")):
        for part in re.split(r",\s*", r["StadtOderKreis"]):
            if part not in ("Stadt", "Land", "Kreis"):
                by_name["DE"].setdefault(core(part), []).append(r["Unterscheidungszeichen"])
    for r in csv.DictReader(open(src / "at" / "kennzeichen.csv", encoding="utf-8")):
        by_name["AT"].setdefault(core(r["Zulassungsbezirk"]), []).append(r["Unterscheidungszeichen"])
    rows_de = [(r["Unterscheidungszeichen"], [p for p in re.split(r",\s*", r["StadtOderKreis"]) if p not in ("Stadt", "Land", "Kreis")])
               for r in csv.DictReader(open(src / "de" / "kennzeichen.csv", encoding="utf-8"))]
    rows_at = [(r["Unterscheidungszeichen"], [r["Zulassungsbezirk"]]) for r in csv.DictReader(open(src / "at" / "kennzeichen.csv", encoding="utf-8"))]
    split = lambda v: [c.strip() for c in re.split(r"[;,]", v or "") if c.strip()]
    de = build("DE", sorted(osm.glob("DE-*.json")), lambda t: split(t.get("license_plate_code")), by_name["DE"], rows_de)
    at_codes = json.load(open(osm / "AT-codes.json"))
    at = build("AT", [osm / "AT.json", osm / "AT-wien.json"], lambda t: at_codes.get(t.get("wikidata", ""), []), by_name["AT"], rows_at)
    # Controle: welke codes uit de lijst staan niet op de kaart?
    for country, feats, path in (("DE", de, src / "de" / "kennzeichen.csv"), ("AT", at, src / "at" / "kennzeichen.csv")):
        mapped = {c for f in feats for c in f["properties"]["codes"]}
        listed = {r["Unterscheidungszeichen"] for r in csv.DictReader(open(path, encoding="utf-8"))}
        print(country, "codes op de kaart:", len(listed & mapped), "van", len(listed), "· niet op de kaart:", sorted(listed - mapped)[:40])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
