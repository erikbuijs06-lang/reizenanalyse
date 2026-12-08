"""
Bouwt public/roads/nl-wegen.json: alle Nederlandse snelwegen (A) en N-wegen, per wegnummer.

Bron: Nationaal Wegenbestand (NWB) van Rijkswaterstaat via PDOK (open data, CC0).
Alleen hoofdrijbanen; bij gescheiden rijbanen alleen de rechter (de linker ligt er ±30 m naast).
Lijnen vereenvoudigd tot ±15 m en opgeslagen als gehele getallen (graden x 100000), per lijn als
verschillen tussen opeenvolgende punten (veel kleiner bestand).

Gebruik: python scripts/build-motorways.py   (vraagt ±100 pagina's op bij PDOK)
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path
from shapely.geometry import LineString, MultiLineString
from shapely.ops import linemerge

URL = 'https://service.pdok.nl/rws/nwbwegen/wfs/v1_0'
out = Path(__file__).resolve().parent.parent / 'public' / 'roads'
out.mkdir(parents=True, exist_ok=True)

def flt(beheerder):
    return ('<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:And>'
            f'<fes:PropertyIsEqualTo><fes:ValueReference>wegbehsrt</fes:ValueReference><fes:Literal>{beheerder}</fes:Literal></fes:PropertyIsEqualTo>'
            '<fes:PropertyIsEqualTo><fes:ValueReference>bstCode</fes:ValueReference><fes:Literal>HR</fes:Literal></fes:PropertyIsEqualTo>'
            '</fes:And></fes:Filter>')

def pages(beheerder):
    start = 0
    while True:
        q = urllib.parse.urlencode({
            'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeNames': 'nwbwegen:wegvakken',
            'outputFormat': 'application/json', 'srsName': 'EPSG:4326', 'count': 1000, 'startIndex': start, 'sortBy': 'objectid',
            'propertyName': 'objectid,wegnummer,routeltr,rpeCode,geom', 'filter': flt(beheerder)})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(f'{URL}?{q}', timeout=120) as r:
                    fs = json.load(r)['features']
                break
            except Exception as e:
                print('  opnieuw', e, file=sys.stderr); time.sleep(3 * (attempt + 1))
        else:
            raise SystemExit('PDOK reageert niet')
        yield fs
        print(f'  {beheerder}: {start + len(fs)}', file=sys.stderr)
        if len(fs) < 1000:
            return
        start += 1000

roads = {}
for beheerder in ('R', 'P'):
    for fs in pages(beheerder):
        for f in fs:
            p = f['properties']
            nr, letter, side = (p.get('wegnummer') or '').strip(), p.get('routeltr') or '', p.get('rpeCode') or '#'
            if not nr or side == 'L' or not f.get('geometry'):
                continue
            digits = ''.join(c for c in nr if c.isdigit())
            if not digits:
                continue
            letter = letter if letter in ('A', 'N') else ('N' if nr.upper().startswith('N') or beheerder == 'P' else 'A')
            name = f'{letter}{int(digits)}'
            g = f['geometry']
            lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
            roads.setdefault(name, []).extend(LineString(l) for l in lines if len(l) >= 2)

def encode(coords):
    pts = [(round(x * 1e5), round(y * 1e5)) for x, y in coords]
    flat, px, py = [], 0, 0
    for x, y in pts:
        flat += [x - px, y - py]; px, py = x, y
    return flat

result = []
for name, ls in roads.items():
    merged = linemerge(MultiLineString(ls))
    parts = list(merged.geoms) if merged.geom_type == 'MultiLineString' else [merged]
    lines = [encode(p.simplify(0.00015).coords) for p in parts if p.length > 0]
    km = sum(p.length for p in parts) * 111 * 0.62  # ruwe schatting, de app rekent precies
    result.append({'n': name, 'l': lines})
key = lambda r: (r['n'][0], int(r['n'][1:]))
result.sort(key=key)
(out / 'nl-wegen.json').write_text(json.dumps({'roads': result}, separators=(',', ':')))
print('wegen', len(result), 'A:', sum(r['n'][0] == 'A' for r in result), 'N:', sum(r['n'][0] == 'N' for r in result))
