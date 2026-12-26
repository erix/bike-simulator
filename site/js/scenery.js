// Road surface, forests, grass, buildings, lifts, roadside furniture and traffic.
import * as THREE from './three.js';
import * as TX from './tex.js';
import { CELL, clamp, lerp, rng, pixels } from './world.js';
import { makeCyclist } from './rider.js';

const lambert = o => new THREE.MeshLambertMaterial(o);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// growable triangle soup
export class Soup {
  constructor() { this.p = []; this.u = []; this.c = []; }
  tri(a, b, c, ua = [0, 0], ub = [0, 0], uc = [0, 0], col) {
    this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); this.u.push(...ua, ...ub, ...uc);
    if (col) for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b);
  }
  quad(a, b, c, d, ua, ub, uc, ud, col) { this.tri(a, b, c, ua, ub, uc, col); this.tri(a, c, d, ua, uc, ud, col); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    return g;
  }
}

// ---------- road ----------
export function addRoad(scene, world, tex) {
  const { road } = world;
  const strip = (offA, offB, liftA, liftB, mat, vLen) => {
    for (let start = 0; start < road.n - 1; start += 100) {
      const s = new Soup(), end = Math.min(road.n - 1, start + 100);
      for (let i = start; i < end; i++) {
        const q = (k, off, lift) => { const p = road.at(k * road.STEP, off); p.y += lift; return p; };
        const v0 = i * road.STEP / vLen, v1 = (i + 1) * road.STEP / vLen;
        s.quad(q(i, offA, liftA), q(i, offB, liftB), q(i + 1, offB, liftB), q(i + 1, offA, liftA), [0, v0], [1, v0], [1, v1], [0, v1]);
      }
      const m = new THREE.Mesh(s.geometry(), mat); m.receiveShadow = true; scene.add(m);
    }
  };
  const nor = tex.asphaltNormal.t;
  nor.wrapS = nor.wrapT = THREE.RepeatWrapping; nor.repeat.set(6.8 / 3, 12 / 3);
  const asphalt = lambert({ map: TX.asphalt(tex.asphalt.img), normalMap: nor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const gravel = lambert({ map: TX.gravel(tex.gravel.img), side: THREE.DoubleSide });
  strip(-3.4, 3.4, 0, 0, asphalt, 12);
  strip(-4.5, -3.35, -0.45, -0.015, gravel, 6);
  strip(3.35, 4.5, -0.015, -0.45, gravel, 6);
  // stone retaining walls wherever the road stands above the ground, as on the upper bends of a hairpin
  const wall = new Soup();
  for (const side of [-4.5, 4.5]) for (let s = 0; s < road.length - 4; s += 4) {
    const a = road.at(s, side), b = road.at(s + 4, side);
    a.y -= 0.45; b.y -= 0.45;
    const ga = world.height(a.x, -a.z), gb = world.height(b.x, -b.z);
    if (a.y - ga < 0.5 && b.y - gb < 0.5) continue;
    wall.quad(a, b, V(b.x, Math.min(b.y, gb - 0.4), b.z), V(a.x, Math.min(a.y, ga - 0.4), a.z), [s / 3, 0], [(s + 4) / 3, 0], [(s + 4) / 3, (b.y - gb) / 3], [s / 3, (a.y - ga) / 3]);
  }
  if (wall.p.length) {
    tex.rock.t.wrapS = tex.rock.t.wrapT = THREE.RepeatWrapping;
    const m = new THREE.Mesh(wall.geometry(), lambert({ map: tex.rock.t, color: '#e4ded2', emissive: '#ffffff', emissiveMap: tex.rock.t, emissiveIntensity: 0.18, side: THREE.DoubleSide }));
    m.receiveShadow = true; scene.add(m);
  }
}

// ---------- vegetation ----------
function upLit(mat) {
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); };
  mat.customProgramCacheKey = () => 'uplit';
  return mat;
}
function spruceNearGeometry() {
  const s = new Soup(), r = rng(77), col = new THREE.Color();
  const tiers = 13;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = 0.1 + f * 0.82, len = lerp(0.27, 0.06, f), n = f < 0.7 ? 7 : 5, phase = r() * 6;
    for (let k = 0; k < n; k++) {
      const a = phase + k / n * Math.PI * 2 + (r() - 0.5) * 0.5, ca = Math.cos(a), sa = Math.sin(a), l = len * (0.8 + r() * 0.4), wd = l * 0.4;
      const droop = l * (0.25 + r() * 0.25), rise = l * 0.28;
      col.setScalar(0.65 + f * 0.45 + r() * 0.25);
      s.quad(V(-sa * wd * 0.35, y + rise, ca * wd * 0.35), V(ca * l - sa * wd, y - droop, sa * l + ca * wd),
        V(ca * l + sa * wd, y - droop, sa * l - ca * wd), V(sa * wd * 0.35, y + rise, -ca * wd * 0.35), [0, 0.3], [1, 0], [1, 1], [0, 0.7], col);
    }
  }
  // inner core keeps the crown opaque against the sky
  col.setScalar(0.55);
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2, b = (k + 1) / 6 * Math.PI * 2;
    s.tri(V(Math.cos(a) * 0.09, 0.13, Math.sin(a) * 0.09), V(0, 1, 0), V(Math.cos(b) * 0.09, 0.13, Math.sin(b) * 0.09), [0.2, 0.45], [0.3, 0.5], [0.2, 0.55], col);
  }
  const g = s.geometry();
  // soft, upward-biased normals so the crown shades like a volume
  const p = g.attributes.position, nr = g.attributes.normal, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) { v.set(p.getX(i), 0, p.getZ(i)).normalize().multiplyScalar(0.75); v.y = 0.65; v.normalize(); nr.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
function crossGeometry(w, h) {
  const s = new Soup();
  for (const a of [0, Math.PI / 2]) {
    const x = Math.cos(a) * w / 2, z = Math.sin(a) * w / 2;
    s.quad(V(-x, 0, -z), V(x, 0, z), V(x, h, z), V(-x, h, -z), [0, 0], [1, 0], [1, 1], [0, 1]);
  }
  const g = s.geometry(), nr = g.attributes.normal;
  for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
  return g;
}

// trees come from the dark crowns in the aerial photo; elsewhere from mapped forest
export function placeTrees(world, photos) {
  const out = [], r = rng(1234), { road } = world;
  const blocked = world.buildingGrid;
  const covered = new Set();
  const consider = (x, y, density) => {
    const rd = road.near(x, y);
    if (rd && rd.d < 8.5) return;
    if (blocked.has(Math.round(x / 6) + ',' + Math.round(y / 6))) return;
    if (r() > density) return;
    out.push([x, y, rd ? rd.d : 99, r()]);
  };
  for (const [i, j, img] of photos) {
    const d = pixels(img, 512, 512); covered.add(i + ',' + j);
    for (let gy = 0; gy < CELL; gy += 4.6) for (let gx = 0; gx < CELL; gx += 4.6) {
      const x = i * CELL + gx + (r() - 0.5) * 3, y = j * CELL + gy + (r() - 0.5) * 3;
      const px = clamp((x - i * CELL) | 0, 1, 510), py = clamp((CELL - (y - j * CELL)) | 0, 1, 510);
      let R = 0, G = 0, B = 0;
      for (const [ox, oy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) { const k = ((py + oy) * 512 + px + ox) * 4; R += d[k] / 5; G += d[k + 1] / 5; B += d[k + 2] / 5; }
      if (R > 245 && G > 245 && B > 245) { if (world.land(x, y) === 1) consider(x, y, 0.8); continue; }
      const lum = 0.3 * R + 0.6 * G + 0.1 * B;
      if (lum > 28 && lum < 82 && G > B * 1.02 && G > R * 1.02) consider(x, y, 0.95);
    }
  }
  // cells without a photo, and a wider band around the road
  const n = world.near;
  for (let y = n.y0 + 60; y < n.y1 - 60; y += 8.5) for (let x = n.x0 + 60; x < n.x1 - 60; x += 8.5) {
    const X = x + (r() - 0.5) * 7, Y = y + (r() - 0.5) * 7;
    if (covered.has(Math.floor(X / CELL) + ',' + Math.floor(Y / CELL)) || !world.inReach(X, Y)) continue;
    const k = world.land(X, Y);
    if (k === 1) consider(X, Y, world.isBeside(X, Y) ? 0.9 : 0.25); // thinner far from the road, to spare the graphics chip
    else if (k === 3) consider(X, Y, 0.2);
    else if (k === 2 || k === 0) {
      // a ragged forest edge, and the odd tree standing alone in a meadow
      const edge = [[18, 0], [-18, 0], [0, 18], [0, -18]].some(([a, b]) => world.land(X + a, Y + b) === 1);
      consider(X, Y, edge ? 0.22 : 0.006);
    }
  }
  return out;
}

export function addTrees(scene, world, trees) {
  const nearGeo = spruceNearGeometry(), farGeo = crossGeometry(0.52, 1.02);
  const nearMat = upLit(lambert({ map: TX.bough(), alphaTest: 0.35, side: THREE.DoubleSide, vertexColors: true }));
  const farMat = upLit(lambert({ map: TX.spruce(), alphaTest: 0.45, side: THREE.DoubleSide }));
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: nearMat.map, alphaTest: 0.35, side: THREE.DoubleSide });
  const groups = new Map();
  for (const t of trees) {
    const k = Math.floor(t[0] / 192) + ',' + Math.floor(t[1] / 192);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const chunks = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), r = rng(88);
  for (const list of groups.values()) {
    const near = new THREE.InstancedMesh(nearGeo, nearMat, list.length), far = new THREE.InstancedMesh(farGeo, farMat, list.length);
    let cx = 0, cy = 0;
    list.forEach(([x, y, , v], i) => {
      const h = 7 + v * v * 17, w = h * (0.82 + r() * 0.35);
      q.setFromAxisAngle(V(0, 1, 0), r() * 6.28);
      m.compose(V(x, world.height(x, y) - 0.3, -y), q, V(w, h, w));
      near.setMatrixAt(i, m); far.setMatrixAt(i, m);
      col.setRGB(0.85 + r() * 0.3, 0.9 + r() * 0.3, 0.85 + r() * 0.2);
      if (r() < 0.07) col.setRGB(1.5, 1.45, 0.9); // larches
      near.setColorAt(i, col); far.setColorAt(i, col);
      cx += x / list.length; cy += y / list.length;
    });
    near.computeBoundingSphere(); far.computeBoundingSphere();
    near.castShadow = near.receiveShadow = true; near.customDepthMaterial = depth;
    near.visible = false;
    scene.add(near, far);
    chunks.push({ x: cx, z: -cy, near, far });
  }
  return cam => {
    for (const c of chunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      c.near.visible = d < 330; c.far.visible = d >= 330 && d < 3200;
    }
  };
}

export function addGrass(scene, world, village) {
  const { road } = world, r = rng(55);
  const geo = crossGeometry(1.1, 0.55);
  const mat = upLit(lambert({ map: TX.tuft(), alphaTest: 0.3, side: THREE.DoubleSide, color: '#e4e8d0' }));
  const chunks = [], m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const LEN = 120;
  for (let s0 = 0; s0 < road.length; s0 += LEN) {
    const N = 2200, mesh = new THREE.InstancedMesh(geo, mat, N);
    let n = 0;
    for (let k = 0; k < N; k++) {
      const s = s0 + r() * LEN;
      if (world.village(s)) continue; // paved village frontage
      const side = r() < 0.5 ? -1 : 1, off = side * (4.1 + r() * r() * 11);
      if (village(s) && Math.abs(off) < 7) continue;
      const p = road.at(s, off), rd = road.near(p.x, -p.z);
      if (rd && rd.d < 3.9) continue;
      if (world.buildingGrid.has(Math.round(p.x / 6) + ',' + Math.round(-p.z / 6))) continue;
      p.y = Math.max(world.height(p.x, -p.z), Math.abs(off) < 4.5 ? road.at(s).y - 0.4 : -1e9) - 0.04;
      q.setFromAxisAngle(V(0, 1, 0), r() * 3.14);
      const sc = 0.3 + r() * 0.55;
      m.compose(p, q, V(sc, sc * (Math.abs(off) < 5.2 ? 0.55 : 1), sc));
      mesh.setMatrixAt(n++, m);
    }
    mesh.count = n; mesh.computeBoundingSphere(); mesh.receiveShadow = true; scene.add(mesh);
    chunks.push({ s: s0 + LEN / 2, mesh });
  }
  return s => { for (const c of chunks) c.mesh.visible = Math.abs(c.s - s) < 330; };
}

// ---------- ski lifts ----------
export function addLifts(scene, world) {
  const steel = lambert({ color: '#8d949a' }), dark = lambert({ color: '#2c3238' });
  const poles = [], cables = [], chairPaths = [];
  for (const lift of world.scene.lifts) {
    const [a, b] = [lift.p[0], lift.p[lift.p.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 60) continue;
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len, big = lift.k !== 'platter' && lift.k !== 'drag_lift', H = big ? 9 : 4.5;
    const ts = [0, ...world.scene.pylons.map(([x, y]) => ({ t: (x - a[0]) * dx + (y - a[1]) * dy, off: Math.abs((x - a[0]) * dy - (y - a[1]) * dx) })).filter(p => p.off < 4 && p.t > 8 && p.t < len - 8).map(p => p.t), len].sort((x, y) => x - y);
    for (let t = 90; t < len && ts.length < 3; t += 90) ts.splice(ts.length - 1, 0, t);
    for (const side of [-2.4, 2.4]) {
      const pts = [];
      ts.forEach((t, i) => {
        const x = a[0] + dx * t + dy * side, y = a[1] + dy * t - dx * side, p = V(x, world.height(x, y) + H, -y);
        if (i) { const q = pts[pts.length - 1]; for (let k = 1; k <= 6; k++) { const f = k / 6, v = q.clone().lerp(p, f); if (k < 6) { const g = world.height(v.x, -v.z) + 3.5; v.y = Math.max(g, v.y - Math.sin(f * Math.PI) * 1.2); } pts.push(v); } }
        else pts.push(p);
      });
      for (let i = 1; i < pts.length; i++) cables.push(pts[i - 1], pts[i]);
      if (big) chairPaths.push({ pts: side > 0 ? pts : pts.slice().reverse(), gondola: lift.k === 'gondola' });
    }
    ts.forEach(t => { const x = a[0] + dx * t, y = a[1] + dy * t; poles.push({ x, y, H, a: Math.atan2(dy, dx) }); });
  }
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.35, 1, 8), steel, poles.length);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.35, 5.6), steel, poles.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  poles.forEach((p, i) => {
    const g = world.height(p.x, p.y);
    q.identity(); pole.setMatrixAt(i, m.compose(V(p.x, g + p.H / 2, -p.y), q, V(1, p.H + 0.4, 1)));
    q.setFromAxisAngle(V(0, 1, 0), p.a); arm.setMatrixAt(i, m.compose(V(p.x, g + p.H + 0.2, -p.y), q, V(1, 1, 1)));
  });
  pole.castShadow = true; scene.add(pole, arm);
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cables), new THREE.LineBasicMaterial({ color: '#30343a' })));
  // chairs hang from the cables and circulate
  const chairs = [];
  for (const c of chairPaths) {
    const acc = [0]; for (let i = 1; i < c.pts.length; i++) acc.push(acc[i - 1] + c.pts[i].distanceTo(c.pts[i - 1]));
    const total = acc[acc.length - 1];
    for (let s = 0; s < total - 10; s += c.gondola ? 55 : 32) chairs.push({ c, acc, total, s });
  }
  const s = new Soup();
  const box = (w, h, d, y) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(0, y, 0); return g; };
  const merge = gs => { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal']) g.setAttribute(k, new THREE.Float32BufferAttribute(gs.flatMap(x => Array.from(x.attributes[k].array)), 3)); return g; };
  const chairGeo = merge([box(0.12, 3, 0.12, -1.5), box(0.7, 0.1, 2.2, -3), box(0.1, 0.8, 2.2, -2.6).translate(-0.35, 0, 0)]);
  const mesh = new THREE.InstancedMesh(chairGeo, dark, chairs.length);
  mesh.frustumCulled = false; scene.add(mesh);
  const v = V(0, 0, 0);
  return time => {
    chairs.forEach((ch, i) => {
      const d = (ch.s + time * 2.2) % ch.total; let k = 1; while (ch.acc[k] < d) k++;
      const p = ch.c.pts[k - 1], n = ch.c.pts[k];
      v.lerpVectors(p, n, (d - ch.acc[k - 1]) / (ch.acc[k] - ch.acc[k - 1] || 1));
      q.setFromAxisAngle(V(0, 1, 0), Math.atan2(-(n.z - p.z), n.x - p.x));
      mesh.setMatrixAt(i, m.compose(v, q, V(1, 1, 1)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// ---------- roadside furniture ----------
export function addFurniture(scene, world, boards, place) {
  const { road } = world, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
  const heading = s => { const i = clamp(Math.round(s / road.STEP), 0, road.n - 1); return Math.atan2(road.ty[i], road.tx[i]); };
  const posts = [], rail = new Soup(), railPosts = [];
  for (const side of [-1, 1]) {
    let prev = null;
    for (let s = 0; s < road.length - 4; s += 4) {
      const out = road.at(s, side * 13), here = road.at(s, side * 4.3);
      const i = clamp(Math.round(s / road.STEP), 0, road.n - 1);
      const drop = road.h[i] - world.base(out.x, -out.z);
      const rd = road.near(here.x, -here.z);
      const clear = rd && rd.d > 3.8 && !world.buildingGrid.has(Math.round(here.x / 6) + ',' + Math.round(-here.z / 6));
      if (drop > 3.2 && clear) {
        if (prev) {
          const Y = (p, y) => V(p.x, p.y + y, p.z);
          rail.quad(Y(prev, 0.42), Y(here, 0.42), Y(here, 0.74), Y(prev, 0.74));
        }
        railPosts.push(here.clone()); prev = here.clone();
      } else {
        prev = null;
        if (clear && s % 24 === 0) posts.push({ p: here.clone(), a: heading(s) });
      }
    }
  }
  const inst = (geo, mat, list, dy) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((o, i) => { const p = o.p || o; q.setFromAxisAngle(up, o.a || 0); mesh.setMatrixAt(i, m.compose(V(p.x, p.y + dy, p.z), q, V(1, 1, 1))); });
    mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
  };
  inst(new THREE.BoxGeometry(0.1, 0.8, 0.12), lambert({ color: '#e8e8e2' }), posts, 0.3);
  inst(new THREE.BoxGeometry(0.11, 0.2, 0.13), lambert({ color: '#161616' }), posts, 0.8);
  inst(new THREE.BoxGeometry(0.12, 0.09, 0.05), lambert({ color: '#c2341c', emissive: '#4a1006' }), posts, 0.79);
  inst(new THREE.BoxGeometry(0.09, 0.95, 0.09), lambert({ color: '#70767b' }), railPosts, 0.2);
  scene.add(new THREE.Mesh(rail.geometry(), lambert({ color: '#b9bec3', side: THREE.DoubleSide })));

  const post = lambert({ color: '#6d7276' });
  const board = (s, side, tex, w = 2.2) => {
    const p = road.at(s, side * 5), g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), lambert({ map: tex }));
    face.position.y = 2.1; face.castShadow = true; g.add(face);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), post); back.position.set(0, 2.1, -0.01); back.rotation.y = Math.PI; g.add(back);
    for (const x of [-w * 0.35, w * 0.35]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), post); l.position.set(x, 0.9, -0.03); g.add(l); }
    g.position.copy(p); g.rotation.y = heading(s) - Math.PI / 2; scene.add(g);
  };
  let summit = 0; for (let i = 0; i < road.n; i++) if (road.h[i] > road.h[summit]) summit = i;
  const S = summit * road.STEP;
  for (const b of boards) board(b.at === 'top' ? S - 12 : place(b.at), 1, TX.sign(b.lines, ...b.style), b.w);
  return { summit: S };
}

// ---------- vehicles ----------
export function makeCar(color) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.45 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1b2632', roughness: 0.05, metalness: 0.7 });
  const black = lambert({ color: '#111214' });
  const extrude = (pts, width, mat) => {
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: width - 0.2, bevelThickness: 0.1, bevelSize: 0.09, bevelSegments: 3 });
    geo.translate(0, 0, -(width - 0.2) / 2); geo.rotateY(Math.PI / 2);
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m); return m;
  };
  // profile in (forward, up); forward ends up along -z
  extrude([[-2.1, 0.45], [2.1, 0.45], [2.18, 0.68], [1.95, 0.85], [0.95, 0.98], [-1.55, 1.02], [-2.12, 0.92]], 1.84, paint);
  extrude([[-1.62, 1.0], [0.95, 0.98], [0.3, 1.43], [-1.2, 1.46]], 1.6, glass);
  extrude([[-1.22, 1.43], [0.32, 1.4], [0.12, 1.53], [-1.08, 1.55]], 1.56, paint);
  for (const x of [-0.86, 0.86]) for (const z of [-1.35, 1.35]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20), black); t.rotation.z = Math.PI / 2; t.position.set(x, 0.34, z); g.add(t);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 12), paint); h.rotation.z = Math.PI / 2; h.position.copy(t.position); g.add(h);
  }
  for (const x of [-0.6, 0.6]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.05), lambert({ color: '#8c0d0d', emissive: '#520505' })); tail.position.set(x, 0.82, 2.2); g.add(tail);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.05), lambert({ color: '#e8eef5', emissive: '#555a60' })); head.position.set(x, 0.72, -2.24); g.add(head);
  }
  return g;
}
export function addTraffic(scene, world) {
  const { road } = world, list = [];
  const put = (obj, s, v, off) => { scene.add(obj); list.push({ obj, s, v, off, turn: 0 }); };
  ['#b3232b', '#d9dbde', '#23405f', '#202226', '#cfa02a', '#5d6b73', '#f1f1ee'].forEach((c, i) => put(makeCar(c), 700 + i * 1450, -13.5, -1.7));
  ['#e8452f', '#1f9bd1', '#f2d21f', '#e05c9b', '#35b36a', '#f08a1c'].forEach((c, i) => put(makeCyclist(c), 260 + i * 830 + (i % 2) * 40, i % 3 ? 3.4 : 4.1, 3.05));
  const a = V(0, 0, 0), b = V(0, 0, 0);
  return (dt, near) => {
    for (const t of list) {
      t.s = ((t.s + t.v * dt) % road.length + road.length) % road.length;
      if (t.obj.pedal) { t.turn += dt; t.obj.pedal(t.turn * 7, t.turn * t.v / 0.34); }
      road.at(t.s, t.off, a); road.at(clamp(t.s + Math.sign(t.v) * 3, 0, road.length), t.off, b);
      t.obj.position.copy(a);
      if (near) t.obj.visible = !t.obj.pedal || a.distanceToSquared(near) < 150 * 150;
      t.obj.rotation.set(0, 0, 0);
      if (a.distanceToSquared(b) > 0.01) { t.obj.lookAt(a.x * 2 - b.x, a.y * 2 - b.y, a.z * 2 - b.z); }
    }
  };
}
