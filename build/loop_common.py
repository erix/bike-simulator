import json, math
LAT0, LON0 = 46.52, 11.875
KX = 111320 * math.cos(math.radians(LAT0)); KY = 111130
OVERLAP = 250  # metres of the next section kept beyond the end, so the road never just stops
CELL = 512
ORDER = ['campolongo', 'livinallongo', 'falzarego', 'valparola', 'labadia']
def dense(pts, step=10):
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        k = int(math.dist((ax, ay), (bx, by)) / step) + 1
        for j in range(k): yield ax + (bx - ax) * j / k, ay + (by - ay) * j / k
def sections(S):
    routes = json.load(open(S + '/tmp/routes.json'))
    out = {}
    for n, name in enumerate(ORDER):
        pts = [list(p) for p in routes[name]]
        length = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
        left = OVERLAP
        for a, b in zip(routes[ORDER[(n + 1) % len(ORDER)]], routes[ORDER[(n + 1) % len(ORDER)]][1:]):
            d = math.dist(a, b)
            if d >= left:
                pts.append([a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d]); break
            pts.append(list(b)); left -= d
        road = list(dense(pts))
        xs, ys = [p[0] for p in road], [p[1] for p in road]
        near = (math.floor((min(xs) - 1200) / CELL) * CELL, math.floor((min(ys) - 1200) / CELL) * CELL,
                math.ceil((max(xs) + 1200) / CELL) * CELL, math.ceil((max(ys) + 1200) / CELL) * CELL)
        cells = sorted({(math.floor((x + dx) / CELL), math.floor((y + dy) / CELL)) for x, y in road for dx in (-90, 0, 90) for dy in (-90, 0, 90)})
        # mid-distance photo squares of 2560 m on a fixed grid from (-2560, -3584)
        mids = sorted({(math.floor((x + dx + 2560) / 2560), math.floor((y + dy + 3584) / 2560)) for x, y in road[::20] for dx in (-1400, 0, 1400) for dy in (-1400, 0, 1400)})
        out[name] = dict(route=pts, length=length, near=near, cells=cells, mids=mids)
    return out
def far_box(secs):
    b = [s['near'] for s in secs.values()]
    T = 2048
    return (math.floor((min(v[0] for v in b) - 7000) / T) * T, math.floor((min(v[1] for v in b) - 7000) / T) * T,
            math.ceil((max(v[2] for v in b) + 7000) / T) * T, math.ceil((max(v[3] for v in b) + 7000) / T) * T)
