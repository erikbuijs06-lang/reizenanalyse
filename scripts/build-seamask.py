#!/usr/bin/env python3
"""
Maakt public/water/zee.json: een raster van Europa (±2,5 km per vakje) met welk vakje land is en welk water.
De app zoekt daarop de kortste route over het water voor een bootrit zonder vaste veerbootlijn.

Bron: Natural Earth 10m land en kleine eilanden (publiek domein).
Opslag: per rij de lengtes van afwisselend water- en landstukken (begint altijd met water).
Gebruik: python3 scripts/build-seamask.py <map-met-natural-earth-geojson>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

BBOX = (-25.0, 34.0, 45.0, 72.0)  # west, zuid, oost, noord
RES = 0.025
ne = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public" / "water" / "zee.json"
w0, s0, e0, n0 = BBOX
W, H = round((e0 - w0) / RES), round((n0 - s0) / RES)
img = Image.new("1", (W, H), 0)
d = ImageDraw.Draw(img)
px = lambda x, y: ((x - w0) / RES, (n0 - y) / RES)
for name in ("ne_10m_land", "ne_10m_minor_islands"):
    for f in json.loads((ne / f"{name}.geojson").read_text())["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            outer = poly[0]
            xs = [p[0] for p in outer]; ys = [p[1] for p in outer]
            if max(xs) < w0 or min(xs) > e0 or max(ys) < s0 or min(ys) > n0:
                continue
            d.polygon([px(*p) for p in outer], fill=1)
            for hole in poly[1:]:  # grote meren in het land zijn water
                d.polygon([px(*p) for p in hole], fill=0)
px_data = img.load()
rows = []
for y in range(H):
    runs, cur, n = [], 0, 0
    for x in range(W):
        v = px_data[x, y]
        if v != cur:
            runs.append(n); cur, n = v, 0
        n += 1
    runs.append(n)
    rows.append(runs)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps({"bbox": BBOX, "res": RES, "w": W, "h": H, "rows": rows}, separators=(",", ":")))
print("raster", W, "x", H, out.stat().st_size // 1024, "kB")
