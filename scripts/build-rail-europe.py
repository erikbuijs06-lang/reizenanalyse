#!/usr/bin/env python3
"""
Maakt public/rail/spoornet-europa.json: de hoofdlijnen van het spoor in een groot deel van Europa
(Duitsland, Polen, Benelux, Frankrijk, Zwitserland, Oostenrijk, Tsjechië, Denemarken, Noord-Italië, …),
zodat ook treinreizen in het buitenland over het spoor getekend worden.

Bron: OpenStreetMap (© OpenStreetMap-bijdragers, ODbL): sporen met usage=main of highspeed=yes.
Er zijn geen stations: de app koppelt begin en eind van een reis aan het dichtstbijzijnde punt op het spoor.

Gebruik:
  python3 scripts/build-rail-europe.py ophalen <map>      haalt de data op (vakken van 2×2 graden, duurt ±30 min)
  python3 scripts/build-rail-europe.py <map>              bouwt public/rail/spoornet-europa.json
Gebied: breedtegraad 43–55, lengtegraad -2–24; in Zwitserland ook smalspoor en zijlijnen (pas BBOX aan om uit te breiden, bijv. naar Scandinavië of Italië).
"""
import json, math, os, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "rail" / "spoornet-europa.json"
HEAL_M = 80
BRIDGE_M = 500  # losse netten (smalspoor) koppelen als ze zo dicht bij het grote net liggen
SIMPLIFY_DEG = 0.0003   # ±25 m: genoeg voor een kaart van heel Europa
MIN_COMPONENT_KM = 30   # losse stukjes spoor zonder verbinding weglaten


OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
BBOX = (43.0, -2.0, 55.0, 24.0)  # zuid, west, noord, oost


def fetch_tile(folder, s, w, n, e, depth=0):
    """Eén vak ophalen; lukt het niet (te druk), dan in vier kleinere vakken."""
    name = Path(folder) / f"t_{s}_{w}_{n}_{e}.json"
    if name.exists():
        return
    q = (f'[out:json][timeout:110];(way["railway"="rail"]["usage"="main"][!"service"]({s},{w},{n},{e});'
         f'way["railway"="rail"]["highspeed"="yes"][!"service"]({s},{w},{n},{e}););out geom qt;')
    for _ in range(3):
        try:
            req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "mijn-reizen-build-script"})
            with urllib.request.urlopen(req, timeout=130) as r:
                data = r.read()
            json.loads(data)
            name.write_bytes(data)
            print("vak", s, w, "ok", flush=True)
            return
        except Exception as ex:
            print("vak", s, w, "mislukt:", str(ex)[:60], flush=True)
            time.sleep(4)
    if depth >= 3:
        raise RuntimeError(f"vak {s},{w} blijft mislukken")
    ms, mw = round((s + n) / 2, 3), round((w + e) / 2, 3)
    for a in [(s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)]:
        fetch_tile(folder, *a, depth + 1)


def download(folder):
    os.makedirs(folder, exist_ok=True)
    s0, w0, n0, e0 = BBOX
    lat = s0
    while lat < n0:
        lon = w0
        while lon < e0:
            fetch_tile(folder, lat, lon, lat + 2, lon + 2)
            lon += 2
        lat += 2


def dist(a, b):
    p = math.pi / 180
    h = math.sin((b[1] - a[1]) * p / 2) ** 2 + math.cos(a[1] * p) * math.cos(b[1] * p) * math.sin((b[0] - a[0]) * p / 2) ** 2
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
    coords, ways = {}, {}
    for f in sorted(Path(sys.argv[1]).glob("*.json")):
        for el in json.loads(f.read_text()).get("elements", []):
            if el["type"] != "way" or "geometry" not in el:
                continue
            ns = el["nodes"]
            for n, g in zip(ns, el["geometry"]):
                if g:
                    coords[n] = (g["lon"], g["lat"])
            ways[el["id"]] = [n for n in ns if n in coords]
    ways = {k: v for k, v in ways.items() if len(v) >= 2}
    print(f"{len(ways)} sporen, {len(coords)} punten")

    # Gaatjes dichten (zelfde aanpak als het Nederlandse spoornet)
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

    # Losse netten (bijv. smalspoor als de Rhätische Bahn) koppelen aan het grote net waar ze vlakbij liggen
    # (overstappen op hetzelfde station): per los net de dichtstbijzijnde knoop binnen BRIDGE_M.
    parent = {}
    def find(x):
        while parent.get(x, x) != x:
            parent[x] = parent.get(parent[x], parent[x])
            x = parent[x]
        return x
    for nodes in ways.values():
        r = find(nodes[0])
        for n in nodes[1:]:
            rn = find(n)
            if rn != r:
                parent[rn] = r
    size = defaultdict(int)
    for nodes in ways.values():
        for n in nodes:
            size[find(n)] += 1
    bridged = 0
    for _round in range(3):
        main_root = max(size, key=size.get)
        grid = defaultdict(list)
        for n in coords:
            if n in ways_of and find(n) == main_root:
                grid[(int(coords[n][0] / 0.005), int(coords[n][1] / 0.005))].append(n)
        best = {}
        for n in coords:
            if n not in ways_of:
                continue
            r = find(n)
            if r == main_root or size[r] < 20:
                continue
            gx, gy = int(coords[n][0] / 0.005), int(coords[n][1] / 0.005)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for m in grid[(gx + dx, gy + dy)]:
                        d = dist(coords[n], coords[m])
                        if d < BRIDGE_M and d < best.get(r, (None, None, BRIDGE_M))[2]:
                            best[r] = (n, m, d)
        if not best:
            break
        for r, (n, m, d) in best.items():
            ways[f"bridge{bridged}"] = [n, m]
            ways_of[n].add(f"bridge{bridged}"); ways_of[m].add(f"bridge{bridged}")
            parent[find(r)] = main_root
            bridged += 1
        size = defaultdict(int)
        for nodes in ways.values():
            for n in nodes:
                size[find(n)] += 1
    print(f"{bridged} losse netten gekoppeld")

    use = defaultdict(int)
    for nodes in ways.values():
        for n in nodes:
            use[n] += 1
        use[nodes[0]] += 1
        use[nodes[-1]] += 1
    edges = []
    for nodes in ways.values():
        seg = [nodes[0]]
        for n in nodes[1:]:
            seg.append(n)
            if use[n] >= 2:
                if seg[0] != seg[-1]:
                    edges.append(seg)
                seg = [n]

    # Doorgaande stukken samenvoegen
    ends = defaultdict(set)
    for i, e in enumerate(edges):
        ends[e[0]].add(i)
        ends[e[-1]].add(i)
    alive = [True] * len(edges)
    for n in list(ends):
        lst = list(ends[n])
        if len(lst) != 2:
            continue
        i, j = lst
        a, b = edges[i], edges[j]
        if a[0] == a[-1] or b[0] == b[-1] or {a[0], a[-1]} == {b[0], b[-1]}:
            continue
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

    # Losse stukjes weglaten
    lengths = [sum(dist(coords[e[k]], coords[e[k + 1]]) for k in range(len(e) - 1)) for e in edges]
    vadj = defaultdict(list)
    for i, e in enumerate(edges):
        vadj[e[0]].append(i)
        vadj[e[-1]].append(i)
    comp_of, comps = {}, []
    for start in vadj:
        if start in comp_of:
            continue
        cid, stack, total, members = len(comps), [start], 0.0, set()
        while stack:
            v = stack.pop()
            if v in comp_of:
                continue
            comp_of[v] = cid
            for i in vadj[v]:
                if i not in members:
                    members.add(i)
                    total += lengths[i]
                for w in (edges[i][0], edges[i][-1]):
                    if w not in comp_of:
                        stack.append(w)
        comps.append(total)
    keep = [i for i, e in enumerate(edges) if comps[comp_of[e[0]]] >= MIN_COMPONENT_KM * 1000]

    vertices = sorted({edges[i][0] for i in keep} | {edges[i][-1] for i in keep}, key=str)
    vidx = {n: i for i, n in enumerate(vertices)}
    q = lambda v: int(round(v * 1e5))
    out_nodes = []
    for n in vertices:
        x, y = coords[n]
        out_nodes += [q(x), q(y)]
    out_edges, total = [], 0
    for i in keep:
        e = edges[i]
        pts = [coords[n] for n in e]
        total += lengths[i]
        inner = simplify(pts, SIMPLIFY_DEG)[1:-1]
        flat, px, py = [], q(pts[0][0]), q(pts[0][1])
        for x, y in inner:
            qx, qy = q(x), q(y)
            flat += [qx - px, qy - py]
            px, py = qx, qy
        out_edges.append([vidx[e[0]], vidx[e[-1]], round(lengths[i]), flat])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"bron": "© OpenStreetMap-bijdragers (ODbL)", "nodes": out_nodes, "edges": out_edges, "stations": {}}, separators=(",", ":")))
    print(f"geschreven: {OUT.name}: {len(vertices)} knooppunten, {len(out_edges)} stukken, {total / 1000:.0f} km, {OUT.stat().st_size // 1024} kB")


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "ophalen":
        download(sys.argv[2])
    else:
        main()
