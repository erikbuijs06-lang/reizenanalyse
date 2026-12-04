#!/usr/bin/env python3
"""
Maakt public/rail/spoornet.json: een routeerbaar spoornetwerk zodat treinreizen het echte spoor volgen.

Bron: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL), opgehaald via de Overpass-API.
Gebied: Nederland plus een rand België/Duitsland (Antwerpen, Brussel, Aken, Keulen, Ruhrgebied).

Gebruik:
  python3 scripts/build-rail.py [map-met-overpass-json]
Zonder map wordt de data opgehaald (in vakken, want het is veel).
"""
import json, math, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "rail" / "spoornet.json"
OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
BBOX = (50.6, 3.2, 53.75, 7.4)
SKIP_USAGE = {"industrial", "military", "tourism", "test", "freight"}
SNAP_M = 400        # station maximaal zo ver van het spoor
SIMPLIFY_DEG = 0.00012  # ~10 m
HEAL_M = 60         # doodlopend spoor zo dicht bij ander spoor: verbinden (wissel die als zijspoor in de data staat)


def fetch_tile(s, w, n, e, depth=0):
    # Sporen zonder "service" (dus geen zijsporen/emplacementen) plus overloopwissels om van spoor te wisselen
    q = (f'[out:json][timeout:110];(way["railway"="rail"][!"service"]({s},{w},{n},{e});'
         f'way["railway"="rail"]["service"="crossover"]({s},{w},{n},{e}););(._;>;);out body qt;')
    for attempt in range(4):
        try:
            req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "mijn-reizen-build-script"})
            with urllib.request.urlopen(req, timeout=130) as r:
                return [json.load(r)]
        except Exception as ex:  # meestal een time-out bij drukke vakken
            print(f"  vak {s},{w} poging {attempt + 1} mislukt: {ex}")
            time.sleep(5)
    if depth > 2:
        raise RuntimeError("Overpass blijft weigeren")
    ms, mw = (s + n) / 2, (w + e) / 2
    return [d for (a, b, c, d2) in [(s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)] for d in fetch_tile(a, b, c, d2, depth + 1)]


def load(src):
    if src:
        return [json.loads(p.read_text()) for p in sorted(Path(src).glob("*.json"))]
    s0, w0, n0, e0 = BBOX
    parts = []
    for i in range(3):
        for j in range(4):
            s, n = s0 + (n0 - s0) * i / 3, s0 + (n0 - s0) * (i + 1) / 3
            w, e = w0 + (e0 - w0) * j / 4, w0 + (e0 - w0) * (j + 1) / 4
            print(f"ophalen vak {i * 4 + j + 1}/12")
            parts += fetch_tile(round(s, 3), round(w, 3), round(n, 3), round(e, 3))
    return parts


def dist(a, b):
    lon1, lat1 = a
    lon2, lat2 = b
    p = math.pi / 180
    h = math.sin((lat2 - lat1) * p / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lon2 - lon1) * p / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def simplify(pts, tol):
    if len(pts) <= 2:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2)) if l2 else 0.0
            d = (ax + t * dx - px) ** 2 + (ay + t * dy - py) ** 2
            if d > best:
                best, idx = d, i
        if best > tol * tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def main():
    parts = load(sys.argv[1] if len(sys.argv) > 1 else None)
    coords, ways = {}, {}
    for d in parts:
        for el in d["elements"]:
            if el["type"] == "node":
                coords[el["id"]] = (el["lon"], el["lat"])
            elif el["type"] == "way":
                t = el.get("tags", {})
                if t.get("usage") in SKIP_USAGE or t.get("railway:preserved") == "yes":
                    continue
                ways[el["id"]] = el["nodes"]
    ways = {k: [n for n in v if n in coords] for k, v in ways.items()}
    ways = {k: v for k, v in ways.items() if len(v) >= 2}
    print(f"{len(ways)} sporen, {len(coords)} punten")

    # Gaatjes dichten: een spoor dat doodloopt vlak naast ander spoor is daar in werkelijkheid (bijna altijd) mee verbonden.
    deg, ways_of = defaultdict(int), defaultdict(set)
    for wid, nodes in ways.items():
        for a, b in zip(nodes, nodes[1:]):
            deg[a] += 1
            deg[b] += 1
        for n in nodes:
            ways_of[n].add(wid)
    cell = defaultdict(list)
    for n in deg:
        cell[(int(coords[n][0] * 200), int(coords[n][1] * 200))].append(n)
    healed = 0
    for n in [n for n, d in deg.items() if d == 1]:
        gx, gy = int(coords[n][0] * 200), int(coords[n][1] * 200)
        best, bestd = None, HEAL_M
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in cell[(gx + dx, gy + dy)]:
                    if m != n and not (ways_of[m] & ways_of[n]):
                        d = dist(coords[n], coords[m])
                        if d < bestd:
                            best, bestd = m, d
        if best is not None:
            ways[f"heal{healed}"] = [n, best]
            healed += 1
    print(f"{healed} gaatjes gedicht")

    use = defaultdict(int)
    for nodes in ways.values():
        for n in nodes:
            use[n] += 1
        use[nodes[0]] += 1
        use[nodes[-1]] += 1

    # Stations koppelen: een virtueel stationspunt, verbonden met het dichtstbijzijnde punt van elk spoor
    # binnen SNAP_M. Zo kun je (net als in het echt) op een station van elke lijn naar elke lijn.
    ways_of = defaultdict(set)
    for wid, nodes in ways.items():
        for n in nodes:
            ways_of[n].add(wid)
    grid = defaultdict(list)
    for n in use:
        x, y = coords[n]
        grid[(int(x * 100), int(y * 100))].append(n)
    stations = json.loads((ROOT / "public" / "stations" / "stations.json").read_text())
    s0, w0, n0, e0 = BBOX
    snapped = {}
    for st in stations:
        if not (s0 <= st["lat"] <= n0 and w0 <= st["lng"] <= e0):
            continue
        p = (st["lng"], st["lat"])
        gx, gy = int(p[0] * 100), int(p[1] * 100)
        per_way = {}
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for n in grid.get((gx + dx, gy + dy), []):
                    d = dist(p, coords[n])
                    if d > SNAP_M:
                        continue
                    for wid in ways_of[n]:
                        if wid not in per_way or d < per_way[wid][0]:
                            per_way[wid] = (d, n)
        if not per_way:
            continue
        nearest = sorted(per_way.values())
        limit = max(150, nearest[0][0] * 2)  # vooral de sporen van het station zelf, niet een lijn verderop
        vid = f"st:{st['code']}"
        coords[vid] = p
        linked = set()
        for d, n in nearest:
            if d <= limit and n not in linked and len(linked) < 12:
                ways[f"link:{st['code']}:{n}"] = [vid, n]
                use[n] += 2
                linked.add(n)
        use[vid] = 2 + len(linked)
        snapped[st["code"]] = vid
    print(f"{len(snapped)} stations aan het spoor gekoppeld")

    # Sporen opknippen bij knooppunten (kruisingen, wissels, eindpunten, stations)
    is_vertex = lambda n: use[n] >= 2
    edges = []
    for nodes in ways.values():
        seg = [nodes[0]]
        for n in nodes[1:]:
            seg.append(n)
            if is_vertex(n):
                if len(seg) >= 2 and seg[0] != seg[-1]:
                    edges.append(seg)
                seg = [n]

    # Opeenvolgende stukken via knooppunten met precies twee buren (geen station) samenvoegen
    station_nodes = set(snapped.values())
    ends = defaultdict(set)  # knooppunt → stukken die daar beginnen of eindigen
    for i, e in enumerate(edges):
        ends[e[0]].add(i)
        ends[e[-1]].add(i)
    alive = [True] * len(edges)
    for n in list(ends):
        lst = list(ends[n])
        if len(lst) != 2 or n in station_nodes:
            continue
        i, j = lst
        a, b = edges[i], edges[j]
        if a[0] == a[-1] or b[0] == b[-1] or {a[0], a[-1]} == {b[0], b[-1]}:
            continue  # lusjes en dubbele sporen tussen dezelfde punten laten we zo
        a = a if a[-1] == n else a[::-1]
        b = b if b[0] == n else b[::-1]
        merged = a + b[1:]
        for k in (i, j):
            ends[edges[k][0]].discard(k)
            ends[edges[k][-1]].discard(k)
        edges[i] = merged
        alive[j] = False
        ends[merged[0]].add(i)
        ends[merged[-1]].add(i)
    edges = [e for e, ok in zip(edges, alive) if ok]

    # Alleen de delen van het netwerk bewaren waar stations aan liggen
    vadj = defaultdict(set)
    for e in edges:
        vadj[e[0]].add(e[-1])
        vadj[e[-1]].add(e[0])
    keep, todo = set(), list(station_nodes)
    while todo:
        n = todo.pop()
        if n in keep:
            continue
        keep.add(n)
        todo += [m for m in vadj[n] if m not in keep]
    edges = [e for e in edges if e[0] in keep]

    vertices = sorted({e[0] for e in edges} | {e[-1] for e in edges} | station_nodes, key=str)
    vidx = {n: i for i, n in enumerate(vertices)}
    q = lambda v: int(round(v * 1e5))
    out_nodes = []
    for n in vertices:
        x, y = coords[n]
        out_nodes += [q(x), q(y)]
    out_edges = []
    total = 0
    for e in edges:
        pts = [coords[n] for n in e]
        length = sum(dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
        total += length
        inner = simplify(pts, SIMPLIFY_DEG)[1:-1]
        # tussenpunten als verschillen t.o.v. het vorige punt (compact)
        flat, px, py = [], q(pts[0][0]), q(pts[0][1])
        for x, y in inner:
            qx, qy = q(x), q(y)
            flat += [qx - px, qy - py]
            px, py = qx, qy
        out_edges.append([vidx[e[0]], vidx[e[-1]], round(length), flat])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "bron": "© OpenStreetMap-bijdragers (ODbL)",
        "nodes": out_nodes, "edges": out_edges,
        "stations": {code: vidx[n] for code, n in snapped.items() if n in vidx},
    }, separators=(",", ":")))
    print(f"geschreven: {OUT.name}: {len(vertices)} knooppunten, {len(out_edges)} stukken spoor, {total / 1000:.0f} km, {OUT.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
