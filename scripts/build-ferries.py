#!/usr/bin/env python3
"""
Maakt public/water/veerboten.json: alle veerbootlijnen in Europa (route=ferry in OpenStreetMap), als netwerk
zoals het spoornet. Zo gaat een ingetekende bootrit (bijv. Hirtshals - Bergen) over de echte vaarroute.

Bron: © OpenStreetMap-bijdragers (ODbL).
Gebruik:
  python3 scripts/build-ferries.py ophalen <map>     haalt de data op (vakken van 5×5 graden)
  python3 scripts/build-ferries.py <map>             bouwt public/water/veerboten.json
"""
import importlib.util, json, sys, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("rail", HERE / "build-rail-europe.py")
rail = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rail)

OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
BBOX = (34.0, -25.0, 72.0, 45.0)  # zuid, west, noord, oost: heel Europa


def fetch(folder, s, w, n, e, depth=0):
    name = Path(folder) / f"f_{s}_{w}_{n}_{e}.json"
    if name.exists():
        return
    q = f'[out:json][timeout:170];way["route"="ferry"]({s},{w},{n},{e});out geom qt;'
    for _ in range(3):
        try:
            req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "mijn-reizen-build-script"})
            data = urllib.request.urlopen(req, timeout=190).read()
            json.loads(data)
            name.write_bytes(data)
            print("vak", s, w, "ok", len(data), flush=True)
            return
        except Exception as ex:
            print("vak", s, w, "mislukt:", str(ex)[:60], flush=True)
            time.sleep(5)
    if depth >= 2:
        print("vak", s, w, "overgeslagen", flush=True)
        return
    ms, mw = (s + n) / 2, (w + e) / 2
    for a in [(s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)]:
        fetch(folder, *a, depth=depth + 1)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "ophalen":
        Path(sys.argv[2]).mkdir(parents=True, exist_ok=True)
        s0, w0, n0, e0 = BBOX
        lat = s0
        while lat < n0:
            lon = w0
            while lon < e0:
                fetch(sys.argv[2], lat, lon, min(lat + 5, n0), min(lon + 5, e0))
                lon += 5
            lat += 5
    else:
        rail.OUT = HERE.parent / "public" / "water" / "veerboten.json"
        rail.MIN_COMPONENT_KM = 1   # ook korte pontjes
        rail.BRIDGE_M = 300         # lijnen die bij dezelfde haven beginnen aan elkaar koppelen
        rail.SIMPLIFY_DEG = 0.0005
        rail.main()
