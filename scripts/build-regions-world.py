#!/usr/bin/env python3
"""
Regio's (staten, provincies, oblasten, ...) voor alle landen buiten Europa, per land een bestand:
  public/regions/admin1/XX.json        compact, om op te zoeken in welke regio een punt ligt
  public/regions/detail/regio-XX.json  gedetailleerder, om mooi te tekenen
De app laadt alleen de landen waar je echt bent geweest.

Bron: Natural Earth 1:10m admin-1 (publiek domein).
Gebruik: python3 scripts/build-regions-world.py <pad-naar-ne_10m_admin_1_states_provinces.geojson>
"""
import importlib.util, json, sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("reg", HERE / "build-regions.py")
reg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reg)

ROOT = HERE.parent / "public" / "regions"
europe = {f["properties"]["country"] for f in json.loads((ROOT / "regios-europa.json").read_text())["features"]} | {"NL"}
by_country = defaultdict(list)
for f in json.loads(Path(sys.argv[1]).read_text())["features"]:
    p, g = f["properties"], f.get("geometry")
    c = p.get("iso_a2")
    if not g or not c or c in ("-1", "-99") or c in europe:
        continue
    by_country[c].append((p, g))

(ROOT / "admin1").mkdir(exist_ok=True)
total_c = total_d = 0
for c, items in sorted(by_country.items()):
    if len(items) < 2:
        continue  # land zonder echte indeling
    def feats(tol, digits):
        out = []
        for p, g in items:
            geom = reg.compact(g, tol, digits)
            if not geom["coordinates"]:
                continue
            out.append({"type": "Feature", "properties": {"code": p.get("iso_3166_2") or p.get("adm1_code"), "name": p.get("name_nl") or p.get("name"), "country": c}, "geometry": geom})
        return out
    lookup = feats(0.006, 3)
    (ROOT / "admin1" / f"{c}.json").write_text(json.dumps({"type": "FeatureCollection", "features": lookup}, separators=(",", ":")))
    (ROOT / "detail" / f"regio-{c}.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats(0.0015, 4)}, separators=(",", ":")))
    total_c += (ROOT / "admin1" / f"{c}.json").stat().st_size
    total_d += (ROOT / "detail" / f"regio-{c}.json").stat().st_size
print(f"{len(by_country)} landen; opzoeken {total_c // 1024} kB, tekenen {total_d // 1024} kB")
for c in ("CA", "KZ", "US", "UZ", "CN", "RU"):
    f = ROOT / "admin1" / f"{c}.json"
    if f.exists():
        print(c, len(json.loads(f.read_text())["features"]), f.stat().st_size // 1024, "kB")
