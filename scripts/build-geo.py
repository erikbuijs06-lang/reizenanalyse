"""
Bouwt public/geo/places.json en public/geo/water.json voor het reizigersprofiel (stad, natuur, kust, ...).

Bronnen (open data):
  - GeoNames cities1000/cities5000 (CC BY 4.0) - plaatsen met inwonertal
  - Natural Earth 10m coastline en lakes (publiek domein) - kust en grote meren

Gebruik:
  python scripts/build-geo.py <map-met-cities1000.zip-cities5000.zip> <map-met-natural-earth-geojson>
"""
import io, json, math, sys, zipfile
from pathlib import Path

gn_dir, ne_dir = Path(sys.argv[1]), Path(sys.argv[2])
out = Path(__file__).resolve().parent.parent / 'public' / 'geo'
out.mkdir(parents=True, exist_ok=True)

def in_europe(lon, lat):
    return -25 <= lon <= 45 and 34 <= lat <= 72

# --- plaatsen: in Europa vanaf 1000 inwoners, elders vanaf 5000 ---
places = {}
def read(name, minpop, europe_only):
    with zipfile.ZipFile(gn_dir / f'{name}.zip') as z:
        with z.open(f'{name}.txt') as f:
            for line in io.TextIOWrapper(f, encoding='utf-8'):
                c = line.rstrip('\n').split('\t')
                gid, lat, lon, fcode, pop = c[0], float(c[4]), float(c[5]), c[7], int(c[14] or 0)
                if pop < minpop or fcode in ('PPLH', 'PPLQ', 'PPLW', 'PPLX'):
                    continue
                if europe_only != in_europe(lon, lat):
                    continue
                places[gid] = (round(lon * 1000), round(lat * 1000), pop)
read('cities1000', 1000, True)
read('cities5000', 5000, False)
rows = sorted(places.values(), key=lambda r: -r[2])
(out / 'places.json').write_text(json.dumps(rows, separators=(',', ':')))
print('plaatsen', len(rows))

# --- water: rastercellen langs kust en grote meren (0,02 graad in Europa, 0,1 elders; geen poolgebieden) ---
cells = {'eu': set(), 'world': set()}
def mark(lon, lat):
    if in_europe(lon, lat):
        cells['eu'].add((math.floor(lon / 0.02), math.floor(lat / 0.02)))
    elif -55 <= lat <= 66:
        cells['world'].add((math.floor(lon / 0.1), math.floor(lat / 0.1)))
def walk(coords):
    for (x0, y0), (x1, y1) in zip(coords, coords[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / 0.01))
        for k in range(n + 1):
            mark(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n)
for name in ('ne_10m_coastline', 'ne_10m_lakes'):
    d = json.loads((ne_dir / f'{name}.geojson').read_text())
    for f in d['features']:
        g = f['geometry']
        if g is None:
            continue
        t, cs = g['type'], g['coordinates']
        if t == 'LineString': walk(cs)
        elif t == 'MultiLineString': [walk(l) for l in cs]
        elif t == 'Polygon': [walk(r) for r in cs]
        elif t == 'MultiPolygon': [walk(r) for p in cs for r in p]
# Sleutel: (x + 20000) * 100000 + (y + 20000), zodat negatieve coördinaten niet botsen
key = lambda x, y: (x + 20000) * 100000 + (y + 20000)
water = {'eu': sorted(key(x, y) for x, y in cells['eu']), 'world': sorted(key(x, y) for x, y in cells['world'])}
# Opgeslagen als verschillen tussen opeenvolgende sleutels (veel kleiner); de app telt ze weer op
delta = lambda xs: [b - a for a, b in zip([0] + xs, xs)]
(out / 'water.json').write_text(json.dumps({k: delta(v) for k, v in water.items()}, separators=(',', ':')))
print('watercellen', len(water['eu']), len(water['world']))
