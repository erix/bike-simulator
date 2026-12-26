# Routes the Dolomites Bike Day loop over the mapped main roads and cuts it into sections.
import json, math, heapq, sys
S = sys.argv[1]
LAT0, LON0 = 46.52, 11.875
KX = 111320 * math.cos(math.radians(LAT0)); KY = 111130
def xy(lat, lon): return ((lon - LON0) * KX, (lat - LAT0) * KY)
G = {}
for e in json.load(open(S + '/osm/area.json'))['elements']:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('highway') in ('primary', 'secondary', 'tertiary'):
        ids, g = e['nodes'], e['geometry']
        for i in range(len(ids) - 1):
            a, b = ids[i], ids[i + 1]
            pa, pb = xy(g[i]['lat'], g[i]['lon']), xy(g[i + 1]['lat'], g[i + 1]['lon'])
            d = math.dist(pa, pb)
            G.setdefault(a, {'p': pa, 'n': []})['n'].append((b, d))
            G.setdefault(b, {'p': pb, 'n': []})['n'].append((a, d))
# the short link between the two roads at Passo Falzarego is a road class that was not downloaded
a, b = 907808706, 907808713
d = math.dist(G[a]['p'], G[b]['p']); assert d < 80
G[a]['n'].append((b, d)); G[b]['n'].append((a, d))
def near(lat, lon):
    p = xy(lat, lon); k = min(G, key=lambda k: math.dist(G[k]['p'], p))
    print('  waypoint', lat, lon, 'snapped', round(math.dist(G[k]['p'], p)), 'm'); return k
def path(a, b):
    D = {a: 0}; P = {}; q = [(0, a)]
    while q:
        d, u = heapq.heappop(q)
        if u == b: break
        if d > D[u]: continue
        for v, w in G[u]['n']:
            if d + w < D.get(v, 1e18): D[v] = d + w; P[v] = u; heapq.heappush(q, (d + w, v))
    r = [b]
    while r[-1] != a: r.append(P[r[-1]])
    return r[::-1]
def length(p): return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))
# each section: id, waypoints
SECTIONS = [
    ('campolongo', [(46.5505, 11.8745), (46.51386, 11.87237), (46.4973, 11.8742)]),
    ('livinallongo', [(46.4973, 11.8742), (46.4777, 11.9527), (46.4790, 11.9880)]),
    ('falzarego', [(46.4790, 11.9880), (46.5190, 12.0090), (46.5315, 11.9895)]),
    ('valparola', [(46.5315, 11.9895), (46.5705, 11.9335)]),
    ('labadia', [(46.5705, 11.9335), (46.5830, 11.9030), (46.5505, 11.8745)]),
]
out = {}
for name, way in SECTIONS:
    n = [near(*w) for w in way]
    ids = [n[0]]
    for a, b in zip(n, n[1:]): ids += path(a, b)[1:]
    out[name] = [G[i]['p'] for i in ids]
    print(name, round(length(out[name]) / 1000, 2), 'km')
print('total', round(sum(map(length, out.values())) / 1000, 2), 'km')
json.dump(out, open(S + '/tmp/routes.json', 'w'))
