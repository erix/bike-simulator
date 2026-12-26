import json,math,sys,zlib,struct,shutil,os,glob
S=sys.argv[1]; OUT=sys.argv[2]
LAT0,LON0=46.52,11.875
KX=111320*math.cos(math.radians(LAT0)); KY=111130
def xy(lat,lon): return (round((lon-LON0)*KX,1),round((lat-LAT0)*KY,1))
def read_png(p):
    b=open(p,'rb').read(); i=8; idat=b''
    while i<len(b):
        n=struct.unpack('>I',b[i:i+4])[0]; t=b[i+4:i+8]; d=b[i+8:i+8+n]; i+=12+n
        if t==b'IHDR': w,h,bd,ct=struct.unpack('>IIBB',d[:10]); assert bd==8 and ct in(2,6) and d[12]==0
        if t==b'IDAT': idat+=d
    bpp=3 if ct==2 else 4; raw=zlib.decompress(idat); st=w*bpp; prev=bytearray(st); rows=[]
    k=0
    for y in range(h):
        f=raw[k]; line=bytearray(raw[k+1:k+1+st]); k+=1+st
        for x in range(st):
            a=line[x-bpp] if x>=bpp else 0; u=prev[x]; c=prev[x-bpp] if x>=bpp else 0
            if f==1: line[x]=(line[x]+a)&255
            elif f==2: line[x]=(line[x]+u)&255
            elif f==3: line[x]=(line[x]+((a+u)>>1))&255
            elif f==4:
                pp=a+u-c; pa=abs(pp-a); pb=abs(pp-u); pc=abs(pp-c)
                line[x]=(line[x]+(a if pa<=pb and pa<=pc else u if pb<=pc else c))&255
        rows.append([line[x*bpp]*256+line[x*bpp+1]+line[x*bpp+2]/256-32768 for x in range(w)]); prev=line
    return rows
def write_png(p,w,h,rgb):
    def ch(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    raw=bytearray()
    for y in range(h):
        row=rgb[y*w*3:(y+1)*w*3]
        raw.append(1); raw+=bytes((row[i]-(row[i-3] if i>=3 else 0))&255 for i in range(len(row)))
    open(p,'wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(bytes(raw),9))+ch(b'IEND',b''))
tiles={}
def tile(z,x,y):
    k=(z,x,y)
    if k not in tiles: tiles[k]=read_png(f'{S}/dl/dem/{z}_{x}_{y}.png')
    return tiles[k]
def sample(z,x,y):
    lon=LON0+x/KX; lat=LAT0+y/KY; n=2**z*256
    px=(lon+180)/360*n-0.5; py=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n-0.5
    ix,iy=math.floor(px),math.floor(py); fx,fy=px-ix,py-iy
    def at(a,b): return tile(z,a>>8,b>>8)[b&255][a&255]
    def cr(p0,p1,p2,p3,t): return p1+0.5*t*(p2-p0+t*(2*p0-5*p1+4*p2-p3+t*(3*(p1-p2)+p3-p0)))
    return cr(*[cr(*[at(ix+i,iy+j) for i in(-1,0,1,2)],fx) for j in(-1,0,1,2)],fy)
os.makedirs(OUT+'/data',exist_ok=True); os.makedirs(OUT+'/img',exist_ok=True)
grids={}
for name,z,(x0,y0,x1,y1),step in (('near',14,(-2560,-3584,2560,4096),8),('far',12,(-10240,-12288,10240,12288),48)):
    w=int(round((x1-x0)/step))+1; h=int(round((y1-y0)/step))+1
    rgb=bytearray()
    for j in range(h):
        for i in range(w):
            v=max(0,min(65535,int(round(sample(z,x0+i*step,y0+j*step)*10))))
            rgb+=bytes((v>>8,v&255,0))
    write_png(f'{OUT}/data/dem_{name}.png',w,h,rgb)
    grids[name]=dict(x0=x0,y0=y0,step=step,w=w,h=h)
els=json.load(open(S+'/dl/osm/area.json'))['elements']
def pts(g): return [xy(p['lat'],p['lon']) for p in g]
def rings(members):
    segs=[pts(m['geometry']) for m in members if m.get('role')=='outer' and m.get('geometry')]
    out=[]
    while segs:
        r=segs.pop()
        grow=True
        while r[0]!=r[-1] and grow:
            grow=False
            for i,s in enumerate(segs):
                if s[0]==r[-1]: r=r+s[1:]
                elif s[-1]==r[-1]: r=r+s[::-1][1:]
                else: continue
                segs.pop(i); grow=True; break
        out.append(r)
    return out
def simp(p,tol):
    if len(p)<4: return p
    out=[p[0]]
    for q in p[1:-1]:
        if math.dist(q,out[-1])>=tol: out.append(q)
    return out+[p[-1]]
sc=dict(grids=grids,land=[],buildings=[],roads=[],streams=[],lifts=[],peaks=[],places=[])
KIND={'forest':'forest','wood':'forest','meadow':'meadow','grass':'meadow','grassland':'meadow','scrub':'scrub','scree':'scree','bare_rock':'rock','water':'water'}
for e in els:
    t=e.get('tags',{})
    k=KIND.get(t.get('natural')) or KIND.get(t.get('landuse'))
    if k:
        rs=[pts(e['geometry'])] if e['type']=='way' else rings(e.get('members',[])) if e['type']=='relation' else []
        for r in rs:
            if len(r)>3: sc['land'].append([k,simp(r,6)])
    if e['type']=='way':
        if 'building' in t:
            p=pts(e['geometry'])[:-1]
            if len(p)>=3: sc['buildings'].append(dict(p=p,t=t['building'],l=t.get('building:levels'),n=t.get('name'),a=t.get('amenity')))
        if t.get('highway') in('track','residential','service','unclassified','path','primary','cycleway'):
            sc['roads'].append([t['highway'],simp(pts(e['geometry']),4)])
        if t.get('waterway') in('stream','river'): sc['streams'].append(simp(pts(e['geometry']),6))
        if t.get('aerialway') in('chair_lift','gondola','platter','drag_lift','mixed_lift'):
            sc['lifts'].append(dict(k=t['aerialway'],n=t.get('name'),p=pts(e['geometry'])))
    if e['type']=='node':
        if t.get('natural')=='peak' and t.get('name') and t.get('ele'):
            try: sc['peaks'].append([t['name'],float(t['ele']),*xy(e['lat'],e['lon'])])
            except ValueError: pass
sc['pylons']=[xy(e['lat'],e['lon']) for e in els if e['type']=='node' and e.get('tags',{}).get('aerialway')=='pylon']
sc['route']=[[round(a,1),round(b,1)] for a,b in json.load(open(S+'/tmp/route_raw.json'))]
# photo coverage: the server returns a flat white square outside the province
sc['cells']=[]
for i,j in json.load(open(S+'/tmp/cells.json')):
    src=f'{S}/dl/img/c_{i}_{j}.jpg'
    if os.path.getsize(src)>20000: shutil.copy(src,OUT+'/img/'); sc['cells'].append([i,j])
for f in glob.glob(S+'/dl/img/m_*.jpg'): shutil.copy(f,OUT+'/img/')
json.dump(sc,open(OUT+'/data/scene.json','w'),separators=(',',':'))
print({k:len(v) for k,v in sc.items()})
