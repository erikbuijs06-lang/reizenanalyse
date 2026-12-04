#!/usr/bin/env python3
"""
Maakt public/stations/ voor de NS-import.

Bron (open data): Rijden de Treinen, https://www.rijdendetreinen.nl/open-data (CC BY 4.0)
  - stations-<versie>.csv:          alle stations met coördinaten
  - tariff-distances-<versie>.csv:  tariefafstanden (tariefeenheden ≈ km) tussen NS-stations

Gebruik:  python3 scripts/build-stations.py [stations-versie] [tarief-versie]
"""
import csv, io, json, sys, urllib.request
from pathlib import Path

SV = sys.argv[1] if len(sys.argv) > 1 else "2023-09"
TV = sys.argv[2] if len(sys.argv) > 2 else "2022-01"
BASE = "https://opendata.rijdendetreinen.nl/public"
OUT = Path(__file__).resolve().parent.parent / "public" / "stations"


def fetch(url):
    print("ophalen:", url)
    req = urllib.request.Request(url, headers={"User-Agent": "mijn-reizen-build-script"})
    with urllib.request.urlopen(req) as r:
        return r.read().decode("utf-8")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows = list(csv.DictReader(io.StringIO(fetch(f"{BASE}/stations/stations-{SV}.csv"))))
    stations = [
        {"code": r["code"], "name": r["name_long"], "medium": r["name_medium"], "short": r["name_short"],
         "country": r["country"], "type": r["type"], "lat": round(float(r["geo_lat"]), 5), "lng": round(float(r["geo_lng"]), 5)}
        for r in rows
    ]
    (OUT / "stations.json").write_text(json.dumps(stations, ensure_ascii=False, separators=(",", ":")))
    print(f"geschreven: stations.json ({len(stations)} stations)")

    t = list(csv.reader(io.StringIO(fetch(f"{BASE}/tariff-distances/tariff-distances-{TV}.csv"))))
    codes = t[0][1:]
    matrix = []
    for row in t[1:]:
        matrix.append([int(v) if v.strip().lstrip("-").isdigit() else -1 for v in row[1:]])
    rows_codes = [row[0] for row in t[1:]]
    assert rows_codes == codes, "rij- en kolomvolgorde van de tarieftabel verschillen"
    (OUT / "tariefafstanden.json").write_text(json.dumps({"codes": codes, "te": matrix}, separators=(",", ":")))
    print(f"geschreven: tariefafstanden.json ({len(codes)}×{len(codes)})")


if __name__ == "__main__":
    main()
