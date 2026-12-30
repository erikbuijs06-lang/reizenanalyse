#!/usr/bin/env python3
"""
Koppelt elk gebied in de app aan zijn Wikidata-nummer, voor de regio-informatie (vlag, wapen, inwoners, tekst).
De informatie zelf haalt de app pas op als je op een gebied tikt; hier alleen de nummers.

  python3 scripts/build-region-info.py <map-met-sparql-json> <map-met-overpass-json>

sparql-map: iso2.json (P300 → ISO 3166-2), gem.json (P382, huidige gemeenten), land.json (P297)
overpass-map: de dumps van build-plates*.py (DE-*.json, AT*.json, SK.json, RS7/RS8.json, XK.json)
Uit: public/regions/wikidata.json  { "land:DE": "Q183", "regio:DE-BY": "Q980", "gem:GM0014": "Q749", "plate:D|Kaufbeuren": "Q14805", … }
"""
import glob, json, sys, unicodedata
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sparql, osm = Path(sys.argv[1]), Path(sys.argv[2])
q = lambda b: b['item']['value'].rsplit('/', 1)[1]
rows = lambda f: json.load(open(sparql / f))['results']['bindings']
out = {}

iso = {}
for b in rows('iso2.json'): iso.setdefault(b['code']['value'], q(b))
codes = set()
for f in [root / 'public/regions/regios-europa.json', *glob.glob(str(root / 'public/regions/admin1/*.json')), *glob.glob(str(root / 'public/regions/detail/regio-*.json'))]:
    for ft in json.load(open(f))['features']: codes.add(ft['properties']['code'])
for c in sorted(codes):
    if c in iso: out[f'regio:{c}'] = iso[c]

for b in rows('land.json'): out.setdefault(f"land:{b['code']['value']}", q(b))
gems = {f['properties']['code'] for f in json.load(open(root / 'public/regions/nl-gemeenten.json'))['features']}
for b in rows('gem.json'):
    c = f"GM{b['code']['value'].zfill(4)}"
    if c in gems: out[f'gem:{c}'] = q(b)

PROV = {'PV20': 'NL-GR', 'PV21': 'NL-FR', 'PV22': 'NL-DR', 'PV23': 'NL-OV', 'PV24': 'NL-FL', 'PV25': 'NL-GE', 'PV26': 'NL-UT',
        'PV27': 'NL-NH', 'PV28': 'NL-ZH', 'PV29': 'NL-ZE', 'PV30': 'NL-NB', 'PV31': 'NL-LI'}
for f in json.load(open(root / 'public/regions/nl-provincies.json'))['features']:
    c = f['properties']['code']
    if PROV.get(c) in iso: out[f'prov:{c}'] = iso[PROV[c]]

# Kentekengebieden met een eigen kaart: op naam, via de wikidata-tag van OpenStreetMap
ascii_ = lambda s: unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower().strip()
PREFIX = ('okres ', 'bezirk ', 'landkreis ', 'kreis ', 'grad ', 'gradska opstina ', 'opstina ', 'stadt ')
def short(s):
    s = ascii_(s)
    for pre in PREFIX:
        if s.startswith(pre): return s[len(pre):]
    return s
exact, loose = {}, {}
for f in glob.glob(str(osm / '*.json')):
    try: els = json.load(open(f)).get('elements', [])
    except Exception: continue
    for e in els:
        t = e.get('tags') or {}
        if t.get('wikidata') and t.get('name'):
            for n in {t['name'], t.get('name:sr-Latn', ''), t.get('name:sl', ''), t.get('name:de', '')} - {''}:
                exact.setdefault(ascii_(n), t['wikidata'])
                loose.setdefault(short(n), set()).add(t['wikidata'])
# Samengevoegde okresy (Bratislava I-V, Kosice I-IV): de stad zelf
exact.update({'bratislava': 'Q1780', 'kosice': 'Q25409'})
def by_name(name):
    if ascii_(name) in exact: return exact[ascii_(name)]
    hits = loose.get(short(name), set())
    return next(iter(hits)) if len(hits) == 1 else None  # alleen als het eenduidig is (Landkreis München ≠ München)
miss = []
for country, file in {'D': 'DE', 'A': 'AT', 'SK': 'SK', 'SRB': 'SRB', 'RKS': 'RKS', 'SLO': 'SLO', 'NMK': 'NMK', 'MNE': 'MNE'}.items():
    for f in json.load(open(root / f'public/plates/{file}.json'))['features']:
        name = f['properties']['name']
        qid = by_name(name)
        if qid: out[f'plate:{country}|{name}'] = qid
        else: miss.append(f'{country}|{name}')

(root / 'public/regions/wikidata.json').write_text(json.dumps(out, separators=(',', ':'), ensure_ascii=False))
kinds = {}
for k in out: kinds[k.split(':')[0]] = kinds.get(k.split(':')[0], 0) + 1
print(kinds, f'regio-codes zonder nummer: {len(codes) - kinds.get("regio", 0)}', f'kentekengebieden zonder: {len(miss)}', miss[:20])
