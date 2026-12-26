# Elevation tiles (AWS Terrain Tiles) and aerial photos (South Tyrol WMS, CC BY 4.0) for the loop.
import json, math, sys, os, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from loop_common import *
S = sys.argv[1]
def get(url, path):
    if os.path.exists(path): return
    for attempt in range(4):
        try:
            rq = urllib.request.Request(url, headers={'User-Agent': 'terrain-drive-build/1.0'})
            with urllib.request.urlopen(rq, timeout=90) as r: data = r.read()
            open(path, 'wb').write(data); return
        except Exception:
            if attempt == 3: raise
            time.sleep(2 * (attempt + 1))
def tx(lon, z): return int((lon + 180) / 360 * 2 ** z)
def ty(lat, z): return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z)
secs = sections(S)
jobs = []
def tiles(z, box):
    x0, y0, x1, y1 = box
    for x in range(tx(LON0 + (x0 - 100) / KX, z), tx(LON0 + (x1 + 100) / KX, z) + 1):
        for y in range(ty(LAT0 + (y1 + 100) / KY, z), ty(LAT0 + (y0 - 100) / KY, z) + 1):
            jobs.append((f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', f'{S}/dem/{z}_{x}_{y}.png'))
for s in secs.values(): tiles(14, s['near'])
tiles(12, far_box(secs))
R = 6378137
def wms(x0, y0, size, path):
    mx = lambda x: R * math.radians(LON0 + x / KX)
    my = lambda y: R * math.log(math.tan(math.pi / 4 + math.radians(LAT0 + y / KY) / 2))
    jobs.append(('https://geoservices.buergernetz.bz.it/mapproxy/ows?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0'
        '&LAYERS=p_bz-Orthoimagery:Aerial-2023-RGB&STYLES=&CRS=EPSG:3857'
        f'&BBOX={mx(x0):.2f},{my(y0):.2f},{mx(x0 + size):.2f},{my(y0 + size):.2f}&WIDTH=1024&HEIGHT=1024&FORMAT=image/jpeg', path))
for i, j in sorted({tuple(c) for s in secs.values() for c in s['cells']}): wms(i * CELL, j * CELL, CELL, f'{S}/img/c_{i}_{j}.jpg')
for i, j in sorted({tuple(c) for s in secs.values() for c in s['mids']}): wms(-2560 + i * 2560, -3584 + j * 2560, 2560, f'{S}/img/m_{i}_{j}.jpg')
jobs = list(dict((p, u) for u, p in jobs).items())
print('files', len(jobs))
with ThreadPoolExecutor(4) as ex: list(ex.map(lambda j: get(j[1], j[0]), jobs))
for name, s in secs.items(): print(name, 'cells', len(s['cells']), 'mids', len(s['mids']), 'area km', (s['near'][2] - s['near'][0]) / 1000, (s['near'][3] - s['near'][1]) / 1000)
