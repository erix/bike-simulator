# Packs each section of the loop: elevation grid, map features and photo list; plus the far terrain and the ride profiles.
import json, math, sys, os, glob, shutil, zlib, struct
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
from loop_common import *
S, OUT = sys.argv[1], sys.argv[2]
# PNG reading, writing and terrain sampling are shared with the first build
src = open(here + '/pack.py').read()
exec(src[src.index('def read_png'):src.index("os.makedirs(OUT+'/data'")], g := {'S': S + '/x', 'math': math, 'zlib': zlib, 'struct': struct, 'LAT0': LAT0, 'LON0': LON0, 'KX': KX, 'KY': KY})
read_png, write_png, cr_sample = g['read_png'], g['write_png'], g['sample']
tiles = {}
def tile(z, x, y):
    if (z, x, y) not in tiles: tiles[z, x, y] = read_png(f'{S}/dem/{z}_{x}_{y}.png')
    return tiles[z, x, y]
g['tile'] = tile
def grid(name, z, box, step):
    x0, y0, x1, y1 = box
    w, h = int(round((x1 - x0) / step)) + 1, int(round((y1 - y0) / step)) + 1
    rgb, vals = bytearray(), []
    for j in range(h):
        for i in range(w):
            v = max(0, min(65535, int(round(cr_sample(z, x0 + i * step, y0 + j * step) * 10))))
            rgb += bytes((v >> 8, v & 255, 0)); vals.append(v / 10)
    write_png(name, w, h, rgb)
    return dict(x0=x0, y0=y0, step=step, w=w, h=h), vals

def xy(lat, lon): return (round((lon - LON0) * KX, 1), round((lat - LAT0) * KY, 1))
def pts(gm): return [xy(p['lat'], p['lon']) for p in gm]
def rings(members):
    segs = [pts(m['geometry']) for m in members if m.get('role') == 'outer' and m.get('geometry')]
    out = []
    while segs:
        r = segs.pop(); grow = True
        while r[0] != r[-1] and grow:
            grow = False
            for i, s in enumerate(segs):
                if s[0] == r[-1]: r = r + s[1:]
                elif s[-1] == r[-1]: r = r + s[::-1][1:]
                else: continue
                segs.pop(i); grow = True; break
        out.append(r)
    return out
def simp(p, tol):
    if len(p) < 4: return p
    out = [p[0]]
    for q in p[1:-1]:
        if math.dist(q, out[-1]) >= tol: out.append(q)
    return out + [p[-1]]
def hits(p, box): return not (max(a for a, b in p) < box[0] or min(a for a, b in p) > box[2] or max(b for a, b in p) < box[1] or min(b for a, b in p) > box[3])
KIND = {'forest': 'forest', 'wood': 'forest', 'meadow': 'meadow', 'grass': 'meadow', 'grassland': 'meadow', 'scrub': 'scrub', 'scree': 'scree', 'bare_rock': 'rock', 'water': 'water'}
land, buildings, lifts, peaks, pylons, ways, streams = [], [], [], [], [], [], []
for e in json.load(open(S + '/osm/area.json'))['elements']:
    t = e.get('tags', {})
    k = KIND.get(t.get('natural')) or KIND.get(t.get('landuse'))
    if k:
        rs = [pts(e['geometry'])] if e['type'] == 'way' else rings(e.get('members', [])) if e['type'] == 'relation' else []
        land += [[k, simp(r, 6)] for r in rs if len(r) > 3]
    if e['type'] == 'way':
        # side roads, tracks, paths and streams, drawn onto the ground where there is no aerial photo
        if t.get('highway') in ('tertiary', 'unclassified', 'residential', 'service', 'track', 'path', 'cycleway'): ways.append([t['highway'], simp(pts(e['geometry']), 4)])
        if t.get('waterway') in ('stream', 'river'): streams.append(simp(pts(e['geometry']), 6))
        if 'building' in t:
            p = pts(e['geometry'])[:-1]
            if len(p) >= 3: buildings.append(dict(p=p, t=t['building'], l=t.get('building:levels'), n=t.get('name'), a=t.get('amenity')))
        if t.get('aerialway') in ('chair_lift', 'gondola', 'platter', 'drag_lift', 'mixed_lift'):
            lifts.append(dict(k=t['aerialway'], n=t.get('name'), p=pts(e['geometry'])))
    if e['type'] == 'node':
        if t.get('natural') == 'peak' and t.get('name') and t.get('ele'):
            try: peaks.append([t['name'], float(t['ele']), *xy(e['lat'], e['lon'])])
            except ValueError: pass
        if t.get('aerialway') == 'pylon': pylons.append(xy(e['lat'], e['lon']))

def gauss(a, sig):
    R = math.ceil(sig * 2.5); k = [math.exp(-i * i / (2 * sig * sig)) for i in range(-R, R + 1)]; n = len(a)
    return [sum(k[j + R] * a[min(n - 1, max(0, i + j))] for j in range(-R, R + 1)) / sum(k) for i in range(n)]

secs = sections(S)
os.makedirs(OUT + '/img', exist_ok=True); os.makedirs(OUT + '/data', exist_ok=True)
far, _ = grid(OUT + '/data/dem_far.png', 12, far_box(secs), 64)
white = os.path.getsize(f'{S}/img/c_20_-1.jpg')  # the photo server answers with a plain white square outside the province
def covered(path): return abs(os.path.getsize(path) - white) > 200
rides = {}
for name, s in secs.items():
    box = s['near']
    meta, vals = grid(f'{OUT}/data/{name}_dem.png', 14, box, 8)
    cells = [c for c in s['cells'] if covered(f'{S}/img/c_{c[0]}_{c[1]}.jpg')]
    mids = [m for m in s['mids'] if covered(f'{S}/img/m_{m[0]}_{m[1]}.jpg')]
    for i, j in cells: shutil.copy(f'{S}/img/c_{i}_{j}.jpg', OUT + '/img/')
    for i, j in mids: shutil.copy(f'{S}/img/m_{i}_{j}.jpg', OUT + '/img/')
    wide = (box[0] - 800, box[1] - 800, box[2] + 800, box[3] + 800)
    scene = dict(grids=dict(near=meta, far=far), route=[[round(a, 1), round(b, 1)] for a, b in s['route']], length=round(s['length']),
                 cells=cells, mids=mids,
                 ways=[w for w in ways if hits(w[1], wide)], streams=[w for w in streams if hits(w, wide)],
                 land=[l for l in land if hits(l[1], wide)], buildings=[b for b in buildings if hits(b['p'], box)],
                 lifts=[l for l in lifts if hits(l['p'], box)], pylons=[p for p in pylons if hits([p], box)],
                 peaks=[p for p in peaks if math.dist(((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), (p[2], p[3])) < 12000])
    # road height profile: the elevation data is coarse where the road is cut into a slope or crosses a gully,
    # so remove spikes, smooth, and hold the gradient to what a paved pass road really has
    road, carry = [], 0
    for (ax, ay), (bx, by) in zip(s['route'], s['route'][1:]):
        d = math.dist((ax, ay), (bx, by))
        while carry < d: road.append((ax + (bx - ax) * carry / d, ay + (by - ay) * carry / d)); carry += 2
        carry -= d
    def at(x, y):
        fx, fy = (x - meta['x0']) / 8, (y - meta['y0']) / 8; i, j = int(fx), int(fy); fx -= i; fy -= j; w = meta['w']; k = j * w + i
        return (vals[k] * (1 - fx) + vals[k + 1] * fx) * (1 - fy) + (vals[k + w] * (1 - fx) + vals[k + w + 1] * fx) * fy
    raw = [at(x, y) for x, y in road]
    med = [sorted(raw[max(0, i - 40):i + 41])[len(raw[max(0, i - 40):i + 41]) // 2] for i in range(len(raw))]
    h = gauss(med, 40)
    MAX = 0.12 * 2
    up, down = h[:], h[:]
    for i in range(1, len(h)): up[i] = min(max(up[i], up[i - 1] - MAX), up[i - 1] + MAX)
    for i in range(len(h) - 2, -1, -1): down[i] = min(max(down[i], down[i + 1] - MAX), down[i + 1] + MAX)
    h = gauss([(a + b) / 2 for a, b in zip(up, down)], 15)
    scene['h'] = [round(v, 2) for v in h[::5]]  # every 10 m
    json.dump(scene, open(f'{OUT}/data/{name}.json', 'w'), separators=(',', ':'))
    n = int(s['length'] / 2); h = h[:n]
    step = 25  # every 50 m
    prof = [round(h[i], 1) for i in range(0, n, step)] + [round(h[-1], 1)]
    climb = sum(max(0, b - a) for a, b in zip(prof, prof[1:]))
    grades = [(h[min(n - 1, i + 15)] - h[max(0, i - 15)]) / (2 * (min(n - 1, i + 15) - max(0, i - 15))) * 100 for i in range(0, n, 10)]
    rides[name] = dict(km=round(s['length'] / 1000, 2), climb=round(climb), top=round(max(h)), profile=prof)
    print(name, rides[name]['km'], 'km', rides[name]['climb'], 'm up, top', rides[name]['top'], 'grade', round(min(grades), 1), round(max(grades), 1),
          'share over 12%:', round(sum(abs(g) > 12 for g in grades) / len(grades), 3), 'cells', len(cells), 'mids', len(mids), 'buildings', len(scene['buildings']))
print('total', round(sum(r['km'] for r in rides.values()), 1), 'km', sum(r['climb'] for r in rides.values()), 'm')
json.dump(rides, open(OUT + '/data/rides.json', 'w'), separators=(',', ':'))
