#!/usr/bin/env python3
"""
Maakt de grensbestanden voor de achievements (public/regions/).

Bronnen (open data):
  - Gemeenten en provincies: CBS/PDOK, vereenvoudigd door https://github.com/cartomap/nl
  - Landen: Natural Earth 1:50m, https://www.naturalearthdata.com (publiek domein)

Gebruik:  python3 scripts/build-regions.py [jaar]     (standaard 2026)
Alleen de standaardbibliotheek van Python is nodig.
"""
import json, math, sys, urllib.request
from pathlib import Path

YEAR = sys.argv[1] if len(sys.argv) > 1 else "2026"
OUT = Path(__file__).resolve().parent.parent / "public" / "regions"
NL = f"https://raw.githubusercontent.com/cartomap/nl/gh-pages/wgs84/{{}}_{YEAR}.geojson"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson"

CONTINENTS = {
    "Africa": "Afrika", "Antarctica": "Antarctica", "Asia": "Azië", "Europe": "Europa",
    "North America": "Noord-Amerika", "South America": "Zuid-Amerika", "Oceania": "Oceanië",
    "Seven seas (open ocean)": "Oceanen",
}


def fetch(url):
    print("ophalen:", url)
    with urllib.request.urlopen(url) as r:
        return json.load(r)


def simplify(ring, tol):
    """Douglas-Peucker voor één ring."""
    if len(ring) <= 4:
        return ring
    keep = [False] * len(ring)
    keep[0] = keep[-1] = True
    stack = [(0, len(ring) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = ring[a], ring[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = ring[i]
            t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2)) if l2 else 0.0
            ex, ey = ax + t * dx - px, ay + t * dy - py
            d = ex * ex + ey * ey
            if d > best:
                best, idx = d, i
        if best > tol * tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(ring, keep) if k]


def polygons(geom):
    return [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]


def compact(geom, tol, digits, min_ring=4):
    out = []
    for poly in polygons(geom):
        rings = []
        for ring in poly:
            r = [[round(x, digits), round(y, digits)] for x, y in simplify(ring, tol)]
            if len(r) >= min_ring:
                rings.append(r)
        if rings:
            out.append(rings)
    return {"type": "MultiPolygon", "coordinates": out}


def inside(pt, geom):
    x, y = pt
    for poly in polygons(geom):
        hit = False
        for ring in poly:
            j = len(ring) - 1
            for i in range(len(ring)):
                xi, yi = ring[i]
                xj, yj = ring[j]
                if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                    hit = not hit
                j = i
        if hit:
            return True
    return False


def centroid(geom):
    """Een punt dat zeker binnen de (grootste) polygoon ligt: zwaartepunt, of anders een hoekpunt-middelpunt."""
    poly = max(polygons(geom), key=lambda p: len(p[0]))
    ring = poly[0]
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        f = x0 * y1 - x1 * y0
        a += f
        cx += (x0 + x1) * f
        cy += (y0 + y1) * f
    if a:
        c = (cx / (3 * a), cy / (3 * a))
        if inside(c, geom):
            return c
    # terugval: midden van twee willekeurige hoekpunten die binnen ligt
    for i in range(0, len(ring), max(1, len(ring) // 50)):
        for j in range(i + 2, len(ring), max(1, len(ring) // 50)):
            c = ((ring[i][0] + ring[j][0]) / 2, (ring[i][1] + ring[j][1]) / 2)
            if inside(c, geom):
                return c
    return ring[0]


def write(name, features):
    path = OUT / name
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")))
    print(f"geschreven: {path.name} ({len(features)} gebieden, {path.stat().st_size // 1024} kB)")


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    provs = fetch(NL.format("provincie"))["features"]
    gems = fetch(NL.format("gemeente"))["features"]
    prov_out = [
        {"type": "Feature", "properties": {"code": p["properties"]["statcode"], "name": p["properties"]["statnaam"]},
         "geometry": compact(p["geometry"], 0.0002, 5)}
        for p in provs
    ]
    gem_out = []
    for g in gems:
        c = centroid(g["geometry"])
        prov = next((p["properties"]["code"] for p in prov_out if inside(c, p["geometry"])), None)
        if prov is None:  # eiland of kustgemeente die net buiten de vereenvoudigde provinciegrens valt
            prov = min(prov_out, key=lambda p: min(math.dist(c, v) for poly in p["geometry"]["coordinates"] for v in poly[0]))["properties"]["code"]
        gem_out.append({"type": "Feature",
                        "properties": {"code": g["properties"]["statcode"], "name": g["properties"]["statnaam"], "prov": prov},
                        "geometry": compact(g["geometry"], 0.0002, 5)})
    write("nl-provincies.json", prov_out)
    write("nl-gemeenten.json", gem_out)

    countries = []
    for f in fetch(NE)["features"]:
        p = f["properties"]
        code = p["ISO_A2_EH"] if p["ISO_A2_EH"] not in ("-99", None) else p["ADM0_A3"]
        countries.append({"type": "Feature",
                          "properties": {"code": code, "name": p.get("NAME_NL") or p["NAME"],
                                         "continent": CONTINENTS.get(p["CONTINENT"], p["CONTINENT"])},
                          "geometry": compact(f["geometry"], 0.01, 3)})
    write("landen.json", countries)


if __name__ == "__main__":
    main()
