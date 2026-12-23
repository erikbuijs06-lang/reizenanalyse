#!/usr/bin/env python3
"""
Kentekenregio's voor de rest van Europa: codelijsten (src/plates/regions-europe.json) en kaartgrenzen
(public/plates/<land>.json) voor Slowakije, Servië, Kosovo, Slovenië, Noord-Macedonië en Montenegro.
Turkije, Bulgarije, Oekraïne, Wit-Rusland en Kroatië gebruiken op de kaart de bestaande regiogrenzen
(zie src/plates/map.ts); hier komen alleen hun codelijsten vandaan.

Bronnen:
  - Grenzen: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL) voor SK (okresy), RS (steden en gemeenten) en
    XK (districten, met license_plate_code); Natural Earth (publiek domein) voor SI, MK, ME en de rest
  - Codes per gebied: Wikipedia (CC BY-SA) voor SK, RS, MK en SI; de overige landen staan hieronder

Gebruik:
  python3 scripts/build-plates-europe.py <map-met-overpass-json> scripts/data/plates-wikipedia.json
  (overpass: SK.json (admin_level 6), RS7.json, RS8.json, XK.json; parsed.json: tabellen uit Wikipedia)
"""
import json, re, sys, unicodedata
from pathlib import Path
from shapely.geometry import LineString, mapping, shape
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "plates"
DETAIL = ROOT / "public" / "regions" / "detail"
TOL = 0.003

# ---------- vaste lijsten (eenvoudige, bekende systemen) ----------
HR = [("BJ", "Bjelovar"), ("BM", "Beli Manastir"), ("ČK", "Čakovec"), ("DA", "Daruvar"), ("DE", "Delnice"), ("DJ", "Đakovo"), ("DU", "Dubrovnik"),
      ("GS", "Gospić"), ("IM", "Imotski"), ("KA", "Karlovac"), ("KC", "Koprivnica"), ("KR", "Krapina"), ("KT", "Kutina"), ("KŽ", "Križevci"),
      ("MA", "Makarska"), ("NA", "Našice"), ("NG", "Nova Gradiška"), ("OG", "Ogulin"), ("OS", "Osijek"), ("PU", "Pula"), ("PŽ", "Požega"),
      ("RI", "Rijeka"), ("SB", "Slavonski Brod"), ("SK", "Sisak"), ("SL", "Slatina"), ("ST", "Split"), ("ŠI", "Šibenik"), ("VK", "Vinkovci"),
      ("VT", "Virovitica"), ("VU", "Vukovar"), ("VŽ", "Varaždin"), ("ZD", "Zadar"), ("ZG", "Zagreb"), ("ŽU", "Županja")]
MNE = [("AN", "Andrijevica"), ("BR", "Bar"), ("BA", "Berane"), ("BP", "Bijelo Polje"), ("BD", "Budva"), ("CT", "Cetinje"), ("DG", "Danilovgrad"),
       ("HN", "Herceg Novi"), ("KL", "Kolašin"), ("KO", "Kotor"), ("MK", "Mojkovac"), ("NK", "Nikšić"), ("PL", "Plav"), ("PV", "Pljevlja"),
       ("PŽ", "Plužine"), ("PG", "Podgorica"), ("RO", "Rožaje"), ("ŠN", "Šavnik"), ("TV", "Tivat"), ("UL", "Ulcinj"), ("ŽB", "Žabljak")]
RKS = [("01", "Prishtinë"), ("02", "Mitrovicë"), ("03", "Pejë"), ("04", "Prizren"), ("05", "Ferizaj"), ("06", "Gjilan"), ("07", "Gjakovë")]
BY = {"BR": ("1", "Brest"), "VI": ("2", "Vitebsk"), "HO": ("3", "Homel"), "HR": ("4", "Hrodna"), "MI": ("5", "Minsk (oblast)"), "MA": ("6", "Mahiljow"), "HM": ("7", "Minsk (stad)")}
BG = {"01": ["E"], "02": ["A"], "03": ["B"], "04": ["BT"], "05": ["BH"], "06": ["BP"], "07": ["EB"], "08": ["TX"], "09": ["K"], "10": ["KH"], "11": ["OB"],
      "12": ["M"], "13": ["PA"], "14": ["PK"], "15": ["EH"], "16": ["PB"], "17": ["PP"], "18": ["P"], "19": ["CC"], "20": ["CH"], "21": ["CM"],
      "22": ["C", "CA", "CB"], "23": ["CO"], "24": ["CT"], "25": ["T"], "26": ["X"], "27": ["H"], "28": ["Y"]}
UA = {"05": ["AB", "KB"], "07": ["AC", "KC"], "09": ["BB", "HB"], "12": ["AE", "KE"], "14": ["AH", "KH"], "18": ["AM", "KM"], "21": ["AO", "KO"],
      "23": ["AP", "KP"], "26": ["AT", "KT"], "30": ["AA", "KA"], "32": ["AI", "KI"], "35": ["BA", "HA"], "40": ["CH", "IH"], "43": ["AK", "KK"],
      "46": ["BC", "HC"], "48": ["BE", "HE"], "51": ["BH", "HH"], "53": ["BI", "HI"], "56": ["BK", "HK"], "59": ["BM", "HM"], "61": ["BO", "HO"],
      "63": ["AX", "KX"], "65": ["BT", "HT"], "68": ["BX", "HX"], "71": ["CA", "IA"], "74": ["CB", "IB"], "77": ["CE", "IE"]}
UA_NAMES = {"30": "Kyiv (stad)", "40": "Sebastopol", "43": "Krim"}
# Kroatische codes per provincie (voor de kaart: een provincie is "deels" zolang je niet alle codes hebt)
HR_COUNTY = {"Zagreb": ["ZG"], "Krapina": ["KR"], "Sisak": ["SK", "KT"], "Karlovac": ["KA", "OG"], "Varaždin": ["VŽ"], "Koprivnica": ["KC", "KŽ"],
             "Bjelovar": ["BJ", "DA"], "Primorje": ["RI", "DE"], "Lika": ["GS"], "Virovitica": ["VT", "SL"], "Brod": ["SB", "NG"], "Požega": ["PŽ"],
             "Zadar": ["ZD"], "Osijek": ["OS", "BM", "DJ", "NA"], "Šibenik": ["ŠI"], "Vukovar": ["VU", "VK", "ŽU"], "Split": ["ST", "MA", "IM"],
             "Istri": ["PU"], "Dubrovnik": ["DU"], "Međimurje": ["ČK"]}


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b(okres|grad|gradska|opstina|opcina|obcina|municipality|of|the)\b", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def relation_polygon(rel):
    outer, inner = [], []
    for m in rel.get("members", []):
        if m.get("type") == "way" and m.get("geometry"):
            (inner if m.get("role") == "inner" else outer).append(LineString([(g["lon"], g["lat"]) for g in m["geometry"] if g]))
    outs = list(polygonize(outer))
    if not outs:
        return None
    poly = unary_union(outs)
    ins = list(polygonize(inner))
    return poly.difference(unary_union(ins)) if ins else poly


def rnd(geom):
    g = mapping(geom.simplify(TOL, preserve_topology=True))
    r = lambda c: [round(c[0], 3), round(c[1], 3)]
    if g["type"] == "Polygon":
        g["coordinates"] = [[r(c) for c in ring] for ring in g["coordinates"]]
    elif g["type"] == "MultiPolygon":
        g["coordinates"] = [[[r(c) for c in ring] for ring in poly] for poly in g["coordinates"]]
    return g


def write(country, feats):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{country}.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")))
    print(f"{country}: {len(feats)} gebieden, {(OUT / f'{country}.json').stat().st_size // 1024} kB")


def by_code(parts):
    """Gebieden met dezelfde code samenvoegen tot één vlak."""
    groups = {}
    for codes, name, geom in parts:
        key = tuple(codes)
        g = groups.setdefault(key, {"name": name, "geoms": []})
        g["geoms"].append(geom)
    return [{"type": "Feature", "properties": {"codes": list(k), "name": v["name"]}, "geometry": rnd(unary_union(v["geoms"]))} for k, v in groups.items()]


def osm_units(*files):
    out = []
    for f in files:
        for rel in json.load(open(f))["elements"]:
            t = rel.get("tags", {})
            poly = relation_polygon(rel)
            if poly is not None and not poly.is_empty:
                out.append((t, t.get("name:sr-Latn") or t.get("name:sk") or t.get("name", ""), poly, t.get("admin_level")))
    return out


def ne(country):
    return [(f["properties"]["code"], f["properties"]["name"], shape(f["geometry"])) for f in json.load(open(DETAIL / f"regio-{country}.json"))["features"]]


def main(osm, parsed_path):
    osm = Path(osm)
    parsed = json.load(open(parsed_path))
    lists = {}

    # Slowakije: districten (Bratislava I–V en Košice I–IV vallen onder de stadscodes)
    sk_units = osm_units(osm / "SK.json")
    parts, missing = [], []
    for e in parsed["SK"]:
        n = norm(e["name"])
        hits = [u for u in sk_units if norm(u[1]) == n or norm(u[1]).startswith(n + " ")]
        if not hits:
            missing.append(e["name"])
        for u in hits:
            parts.append((e["codes"], e["name"], u[2]))
    write("SK", by_code(parts)); print("  SK zonder grens:", missing)
    lists["SK"] = [[c, e["name"], ""] for e in parsed["SK"] for c in e["codes"]]

    # Servië: per code de gemeenten (OSM-niveau 8 heeft voorrang boven 7, zodat steden niet dubbel tellen)
    rs_units = osm_units(osm / "RS7.json", osm / "RS8.json")
    parts, missing = [], []
    for e in parsed["SRB"]:
        for m in e["munis"]:
            n = norm(m)
            hits = [u for u in rs_units if norm(u[1]) == n]
            hits = [u for u in hits if u[3] == "8"] or hits
            if not hits:
                missing.append(m)
            for u in hits[:1]:
                parts.append((e["codes"], e["name"], u[2]))
    write("SRB", by_code(parts)); print("  SRB zonder grens:", missing)
    lists["SRB"] = [[e["codes"][0], e["name"], ""] for e in parsed["SRB"]]

    # Kosovo: districten met de code in OSM
    xk = [(split_codes(t.get("license_plate_code")), name, poly) for t, name, poly, _ in osm_units(osm / "XK.json")]
    write("RKS", by_code([(c, n, p) for c, n, p in xk if c]))
    lists["RKS"] = [[c, n, ""] for c, n in RKS]

    # Slovenië: elke gemeente bij de dichtstbijzijnde hoofdplaats van een bestuurlijke eenheid (bij benadering)
    si = ne("SI")
    seats = []
    for e in parsed["SLO"]:
        for ue in e["munis"]:
            n = norm(ue)
            hit = (next((g for c, name, g in si if norm(name) == n), None)
                   or next((g for c, name, g in si if n.startswith(norm(name) + " ") or norm(name).startswith(n + " ")), None))
            if hit is not None:
                seats.append((e["codes"], e["name"], hit.representative_point()))
            else:
                print("  SLO geen gemeente voor", ue)
    parts = []
    for c, name, g in si:
        p = g.representative_point()
        codes, rname, _ = min(seats, key=lambda s: s[2].distance(p))
        parts.append((codes, rname, g))
    write("SLO", by_code(parts))

    # Noord-Macedonië: per code de gemeenten
    mk = ne("MK")
    parts, used = [], set()
    # Natural Earth schrijft enkele namen anders (en in het Nederlands)
    alias = {"mavrovo and rostusa": "mavrovo en rostusa", "berovo": "berevo", "kocani": "kotsjani"}
    for e in parsed["NMK"]:
        for m in e["munis"]:
            n = alias.get(norm(m), norm(m))
            hits = [x for x in mk if norm(x[1]) == n or norm(x[1]).replace(" ", "") == n.replace(" ", "")]
            if not hits:
                print("  NMK geen gemeente voor", m)
            for code, name, g in hits[:1]:
                used.add(code)
                parts.append((e["codes"], e["name"], g))
    # Skopje: de stadsdelen vallen onder SK; oude gemeenten die in Kičevo opgingen onder KI
    extra = {"SK": ["Gorče Petrov", "Saraj", "Karpoš", "Šuto Orizari", "Butel", "Čair", "Centar", "Gazi Baba", "Aerodrom", "Kisela Voda"],
             "KI": ["Oslomej", "Zajas", "Drugovo", "Vraneštica"]}
    for code, names in extra.items():
        e = next(x for x in parsed["NMK"] if x["codes"][0] == code)
        for nm in names:
            for c, name, g in mk:
                if norm(name) == norm(nm) and c not in used:
                    used.add(c)
                    parts.append((e["codes"], e["name"], g))
    print("  NMK gemeenten zonder code:", [name for code, name, g in mk if code not in used])
    write("NMK", by_code(parts))
    lists["NMK"] = [[e["codes"][0], e["name"], ""] for e in parsed["NMK"]]

    # Montenegro: per gemeente één code
    me = ne("ME")
    code_by_name = {norm(n): c for c, n in MNE}
    parts = []
    for code, name, g in me:
        c = code_by_name.get(norm(name))
        if c:
            parts.append(([c], name, g))
        else:
            print("  MNE geen code voor", name)
    write("MNE", by_code(parts))
    lists["MNE"] = [[c, n, ""] for c, n in MNE]

    # Landen die op de kaart de bestaande regiogrenzen gebruiken: alleen de codelijst
    # Italië niet: sinds 1994 staat de provincie niet meer op het kenteken (een provinciesticker mag, maar zie je zelden)
    lists["TR"] = sorted([[c.split("-")[1], n, ""] for c, n, g in ne("TR")])
    bg_names = {c.split("-")[1]: n for c, n, g in ne("BG")}
    lists["BG"] = [[code, bg_names.get(k, k), ""] for k, codes in BG.items() for code in codes]
    ua_names = {c.split("-")[1]: n for c, n, g in ne("UA")}
    lists["UA"] = [[code, UA_NAMES.get(k) or ua_names.get(k, k), ""] for k, codes in UA.items() for code in codes]
    lists["BY"] = [[d, n, ""] for d, n in BY.values()]
    lists["HR"] = [[c, n, ""] for c, n in HR]
    (ROOT / "src" / "plates" / "regions-europe.json").write_text(json.dumps(lists, ensure_ascii=False, separators=(",", ":")))
    print({k: len(v) for k, v in lists.items()})


def split_codes(v):
    return [c.strip() for c in re.split(r"[;,]", v or "") if c.strip()]


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
