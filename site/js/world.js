// Height field, road profile and terrain meshes. World axes: x east, y up, z south.
import * as THREE from './three.js';

export const CELL = 512;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const hash = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), fx), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
}

// A few downloads at a time, with retries: a small local server behind a proxy drops
// connections when dozens arrive at once, and the proxy then answers with an empty error.
let downloading = 0;
const queue = [];
async function download(url) {
  while (downloading >= 4) await new Promise(r => queue.push(r));
  downloading++;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.size) throw new Error('empty file');
        return blob;
      } catch (e) {
        if (attempt === 5) throw new Error(`Could not download ${url}: ${e.message}`);
        await new Promise(r => setTimeout(r, attempt * 600));
      }
    }
  } finally {
    downloading--;
    queue.shift()?.();
  }
}
export async function loadImage(url) {
  return createImageBitmap(await download(url), { colorSpaceConversion: 'none' });
}
export function pixels(img, w = img.width, h = img.height) {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

async function loadGrid(meta, url) {
  const d = pixels(await loadImage(url)), v = new Float32Array(meta.w * meta.h);
  for (let i = 0; i < v.length; i++) v[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10;
  return { ...meta, v };
}
function sampleGrid(g, x, y) {
  const px = clamp((x - g.x0) / g.step, 0, g.w - 1.001), py = clamp((y - g.y0) / g.step, 0, g.h - 1.001);
  const i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i, v = g.v;
  return lerp(lerp(v[k], v[k + 1], fx), lerp(v[k + g.w], v[k + g.w + 1], fx), fy);
}

// ---------- land use mask over the near area ----------
const LAND = { forest: [1, '#010000'], meadow: [2, '#020000'], scrub: [3, '#030000'], scree: [4, '#040000'], rock: [5, '#050000'], water: [6, '#060000'] };
function landMask(scene) {
  const g = scene.grids.near, res = 3, x1 = g.x0 + (g.w - 1) * g.step, y1 = g.y0 + (g.h - 1) * g.step;
  const w = Math.round((x1 - g.x0) / res), h = Math.round((y1 - g.y0) / res);
  const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  const order = ['meadow', 'scrub', 'scree', 'rock', 'forest', 'water'];
  const polys = [...scene.land].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  for (const [kind, p] of polys) {
    ctx.fillStyle = LAND[kind][1]; ctx.beginPath();
    p.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo']((x - g.x0) / res, (y - g.y0) / res));
    ctx.fill();
  }
  const d = ctx.getImageData(0, 0, w, h).data;
  return (x, y) => {
    const i = Math.floor((x - g.x0) / res), j = Math.floor((y - g.y0) / res);
    return i < 0 || j < 0 || i >= w || j >= h ? 0 : d[(j * w + i) * 4];
  };
}

// ---------- road profile ----------
function gauss(arr, sigma) {
  const r = Math.ceil(sigma * 2.5), k = [], out = new Float32Array(arr.length);
  for (let i = -r; i <= r; i++) k.push(Math.exp(-i * i / (2 * sigma * sigma)));
  for (let i = 0; i < arr.length; i++) {
    let s = 0, n = 0;
    for (let j = -r; j <= r; j++) { const w = k[j + r]; s += w * arr[clamp(i + j, 0, arr.length - 1)]; n += w; }
    out[i] = s / n;
  }
  return out;
}
function buildRoad(route, heights) {
  const STEP = 2, xs = [], ys = [];
  let carry = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const [ax, ay] = route[i], [bx, by] = route[i + 1], len = Math.hypot(bx - ax, by - ay);
    for (; carry < len; carry += STEP) { xs.push(ax + (bx - ax) * carry / len); ys.push(ay + (by - ay) * carry / len); }
    carry -= len;
  }
  const x = gauss(xs, 2.2), y = gauss(ys, 2.2), n = x.length;
  // the profile is prepared with the data (build/loop_pack.py), one height every 10 m
  const h = Float32Array.from({ length: n }, (_, i) => {
    const f = clamp(i * STEP / 10, 0, heights.length - 1.001), k = f | 0;
    return lerp(heights[k], heights[k + 1], f - k) + 0.25;
  });
  const tx = new Float32Array(n), ty = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dx = x[b] - x[a], dy = y[b] - y[a], l = Math.hypot(dx, dy) || 1;
    tx[i] = dx / l; ty[i] = dy / l;
  }
  const hashCells = new Map();
  for (let i = 0; i < n; i++) {
    const key = Math.floor(x[i] / 32) + ',' + Math.floor(y[i] / 32);
    if (!hashCells.has(key)) hashCells.set(key, []);
    hashCells.get(key).push(i);
  }
  // nearest road sample within ~45 m, or null
  function near(px, py) {
    const cx = Math.floor(px / 32), cy = Math.floor(py / 32);
    let best = 2100, bi = -1;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const l = hashCells.get((cx + i) + ',' + (cy + j));
      if (l) for (const s of l) { const d = (x[s] - px) ** 2 + (y[s] - py) ** 2; if (d < best) { best = d; bi = s; } }
    }
    return bi < 0 ? null : { d: Math.sqrt(best), i: bi };
  }
  // highest the ground may be here without spilling onto any stretch of road nearby, such as the lower bend of a hairpin
  function ceiling(px, py) {
    const cx = Math.floor(px / 32), cy = Math.floor(py / 32);
    let top = Infinity;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const l = hashCells.get((cx + i) + ',' + (cy + j));
      if (l) for (const s of l) {
        const bed = h[s] - 0.42;
        if (bed < top) top = Math.min(top, bed + Math.max(0, Math.sqrt((x[s] - px) ** 2 + (y[s] - py) ** 2) - 8) * 1.6);
      }
    }
    return top;
  }
  // position at distance s along the road, offset metres to the right of travel
  function at(s, off = 0, out = new THREE.Vector3()) {
    const f = clamp(s / STEP, 0, n - 1.001), i = f | 0, t = f - i;
    const dx = lerp(tx[i], tx[i + 1], t), dy = lerp(ty[i], ty[i + 1], t);
    return out.set(lerp(x[i], x[i + 1], t) + dy * off, lerp(h[i], h[i + 1], t), -(lerp(y[i], y[i + 1], t) - dx * off));
  }
  return { STEP, n, x, y, h, tx, ty, near, ceiling, at, length: (n - 1) * STEP };
}

// ---------- terrain material ----------
const TERRAIN_GLSL = /* glsl */`
  varying vec3 vW; varying float vRock; varying float vVerge; varying float vPaved;
  uniform sampler2D photo, grain, grassTex, gravelTex, rockTex; uniform vec3 grassMean, gravelMean, rockMean; uniform vec3 photoBox; uniform float hasPhoto;
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1)),f.x), f.y); }
`;
export function terrainMaterial(tex, photo, box) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = { photo: { value: photo }, grain: { value: tex.grain },
    grassTex: { value: tex.grass.t }, gravelTex: { value: tex.gravel.t }, rockTex: { value: tex.rock.t },
    grassMean: { value: tex.grass.mean }, gravelMean: { value: tex.gravel.mean }, rockMean: { value: tex.rock.mean }, photoBox: { value: new THREE.Vector3(...(box || [0, 0, 1])) }, hasPhoto: { value: photo ? 1 : 0 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'attribute float rock, verge, paved; varying vec3 vW; varying float vRock, vVerge, vPaved;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz; vRock=rock; vVerge=verge; vPaved=paved;');
    sh.fragmentShader = TERRAIN_GLSL + sh.fragmentShader.replace('#include <color_fragment>', /* glsl */`
      float dist = distance(vW, cameraPosition);
      float big = vn(vW.xz*0.013), mid = vn(vW.xz*0.09), fine = vn(vW.xz*0.6);
      vec3 col = vColor.rgb * (0.72 + 0.28*big + 0.22*mid + 0.12*fine);
      // banded, streaked dolomite on steep ground
      float strata = vn(vec2(vW.y*0.09 + vn(vW.xz*0.01)*3., 0.5));
      float streak = vn(vec2((vW.x+vW.z)*0.07, vW.y*0.008)) * vn(vec2((vW.x-vW.z)*0.23, vW.y*0.02));
      col *= mix(1.0, 0.62 + 0.55*strata + 0.45*streak, vRock);
      if (hasPhoto > .5) {
        vec2 uv = vec2((vW.x - photoBox.x)/photoBox.z, (-vW.z - photoBox.y)/photoBox.z);
        vec3 p = texture2D(photo, uv).rgb;
        float blank = smoothstep(0.80, 0.93, min(p.r, min(p.g, p.b)));
        p *= 1.0 + 0.45*vRock*(strata-0.5);
        col = mix(p*1.06, col, blank);
      }
      vec3 grassD = texture2D(grassTex, vW.xz*0.45).rgb / grassMean;
      vec3 gravelD = texture2D(gravelTex, vW.xz*0.4).rgb / gravelMean;
      float near = 1.0 - smoothstep(20.0, 230.0, dist);
      float paved = vPaved * vVerge;
      if (vVerge > 0.001) {
        vec3 grass = mix(vec3(0.085,0.145,0.03), vec3(0.23,0.25,0.075), vn(vW.xz*0.11)) * (0.85 + 0.3*fine);
        col = mix(col, mix(grass, vec3(0.19,0.18,0.16), paved), vVerge*0.9);
      }
      // close-up surface detail keeps the underlying colour
      vec3 detail = mix(mix(vec3(1.0), grassD, 0.85), gravelD, paved);
      detail = mix(detail, vec3(1.0), vRock);
      col *= mix(vec3(1.0), detail, near);
      // cliffs: rock photographed face-on, projected from the sides at two sizes
      if (vRock > 0.01) {
        vec3 r1 = (texture2D(rockTex, vW.xy/23.0).rgb + texture2D(rockTex, vW.zy/23.0).rgb) / (2.0*rockMean);
        vec3 r2 = (texture2D(rockTex, vW.xy/170.0).rgb + texture2D(rockTex, vW.zy/170.0).rgb) / (2.0*rockMean);
        float fade = 1.0 - smoothstep(500.0, 3000.0, dist);
        col *= mix(vec3(1.0), mix(vec3(1.0), r1, fade*0.6) * mix(vec3(1.0), r2, 0.75), vRock);
      }
      float g2 = texture2D(grain, vW.xz*0.047).r;
      col *= mix(1.0, 0.75 + 0.5*g2, near);
      diffuseColor.rgb = col;
    `);
  };
  m.customProgramCacheKey = () => 'terrain';
  return m;
}

let farGrid = null; // the same for every section
export async function buildWorld(id) {
  const scene = JSON.parse(await (await download(`./data/${id}.json`)).text());
  farGrid ||= await loadGrid(scene.grids.far, './data/dem_far.png');
  const gf = farGrid, gn = await loadGrid(scene.grids.near, `./data/${id}_dem.png`);
  const nx1 = gn.x0 + (gn.w - 1) * gn.step, ny1 = gn.y0 + (gn.h - 1) * gn.step;
  const base = (x, y) => {
    const edge = Math.min(x - gn.x0, nx1 - x, y - gn.y0, ny1 - y);
    if (edge <= 0) return sampleGrid(gf, x, y);
    return edge >= 300 ? sampleGrid(gn, x, y) : lerp(sampleGrid(gf, x, y), sampleGrid(gn, x, y), edge / 300);
  };
  const land = landMask(scene);
  const road = buildRoad(scene.route, scene.h);
  // coarse map of the ground within about a kilometre of the road
  const wide = new Set();
  for (let i = 0; i < road.n; i += 50) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (a * a + b * b <= 18) wide.add((Math.floor(road.x[i] / 256) + a) + ',' + (Math.floor(road.y[i] / 256) + b));
  const inReach = (x, y) => wide.has(Math.floor(x / 256) + ',' + Math.floor(y / 256));
  const beside = new Set();
  for (let i = 0; i < road.n; i += 25) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a * a + b * b <= 9) beside.add((Math.floor(road.x[i] / 128) + a) + ',' + (Math.floor(road.y[i] / 128) + b));
  const isBeside = (x, y) => beside.has(Math.floor(x / 128) + ',' + Math.floor(y / 128));

  // natural ground plus small-scale relief that the elevation data cannot resolve
  function natural(x, y) {
    const h = base(x, y);
    const steep = smooth((Math.hypot(base(x + 24, y) - base(x - 24, y), base(x, y + 24) - base(x, y - 24)) / 48 - 0.55) / 0.6);
    const ridged = 1 - Math.abs(noise(x / 55, y / 55) * 2 - 1), crag = 1 - Math.abs(noise(x / 19, y / 19) * 2 - 1);
    return h + (noise(x / 14, y / 14) - 0.5) * 0.7 + steep * ((ridged - 0.5) * 16 + (crag - 0.5) * 6);
  }
  function height(x, y) {
    const r = road.near(x, y);
    if (!r || r.d > 38) return natural(x, y);
    const bed = road.h[r.i] - 0.42;
    return Math.min(r.d < 7.5 ? bed : lerp(bed, natural(x, y), smooth((r.d - 7.5) / 30)), road.ceiling(x, y));
  }
  return { id, scene, base, natural, height, land, road, inReach, isBeside, village: () => false, near: { x0: gn.x0, y0: gn.y0, x1: nx1, y1: ny1 }, far: gf };
}

const srgb = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
const C = {
  meadow: srgb(112, 134, 62), meadow2: srgb(143, 147, 80), forest: srgb(46, 66, 38), scrub: srgb(78, 98, 50),
  scree: srgb(178, 172, 158), rock: srgb(172, 163, 149), water: srgb(52, 112, 118), high: srgb(128, 134, 88), village: srgb(128, 138, 90)
};
function colorAt(world, x, y, h, slope, out) {
  let kind = world.land(x, y), rock = smooth((slope - 0.85) / 0.45);
  const n = noise(x / 170, y / 170), m = noise(x / 37, y / 37);
  if (kind === 1) out.copy(C.forest);
  else if (kind === 2) out.copy(C.meadow).lerp(C.meadow2, smooth(n * 2 - 0.5));
  else if (kind === 3) out.copy(C.scrub);
  else if (kind === 4) { out.copy(C.scree); rock = Math.max(rock, 0.4); }
  else if (kind === 5) { out.copy(C.rock); rock = 1; }
  else if (kind === 6) { out.copy(C.water); rock = 0; }
  else {
    // unmapped ground: classify from altitude and slope
    if (h < 2080 + n * 120 && n * 0.6 + m * 0.4 + slope * 0.35 > 0.62) out.copy(C.forest);
    else out.copy(C.meadow).lerp(C.meadow2, smooth(n * 2 - 0.5));
    out.lerp(C.high, smooth((h - 2050) / 250));
    out.lerp(C.scree, smooth((h - 2300 + (m - 0.5) * 250) / 300));
    rock = Math.max(rock, smooth((h - 2450) / 300) * 0.7);
  }
  out.lerp(C.rock, smooth((slope - 0.85) / 0.45));
  return rock;
}

// a w x h metre square of terrain; `skirt` hides cracks against coarser neighbours
export function terrainGeometry(world, x0, y0, w, h, step, heightFn) {
  const nx = Math.round(w / step), ny = Math.round(h / step), dx = w / nx, dy = h / ny;
  const W = nx + 3, H = ny + 3, pos = new Float32Array(W * H * 3), nor = new Float32Array(W * H * 3), col = new Float32Array(W * H * 3), rk = new Float32Array(W * H), vg = new Float32Array(W * H), pv = new Float32Array(W * H);
  const hs = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) hs[j * W + i] = heightFn(x0 + (i - 1) * dx, y0 + (j - 1) * dy);
  const c = new THREE.Color();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, ci = clamp(i, 1, nx + 1), cj = clamp(j, 1, ny + 1), ck = cj * W + ci, skirt = ci !== i || cj !== j;
    const x = x0 + (ci - 1) * dx, y = y0 + (cj - 1) * dy;
    const gx = (hs[ck + 1] - hs[ck - 1]) / (2 * dx), gy = (hs[ck + W] - hs[ck - W]) / (2 * dy), l = Math.hypot(gx, gy, 1);
    pos.set([x, hs[ck] - (skirt ? step * 1.5 : 0), -y], k * 3);
    nor.set([-gx / l, 1 / l, gy / l], k * 3);
    rk[k] = colorAt(world, x, y, hs[ck], Math.hypot(gx, gy), c);
    col.set([c.r, c.g, c.b], k * 3);
    const rd = step < 5 && world.road.near(x, y);
    vg[k] = rd ? smooth((15 - rd.d) / 7) : 0;
    pv[k] = rd && world.village(rd.i * world.road.STEP) ? 1 : 0;
  }
  const idx = [];
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + 1, d = a + W + 1, e = a + W;
    idx.push(a, b, d, a, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('rock', new THREE.BufferAttribute(rk, 1));
  g.setAttribute('verge', new THREE.BufferAttribute(vg, 1));
  g.setAttribute('paved', new THREE.BufferAttribute(pv, 1));
  g.setIndex(idx);
  return g;
}
