import * as THREE from './three.js';
import { buildWorld, terrainGeometry, terrainMaterial, loadImage, pixels, clamp, lerp, smooth, CELL } from './world.js';
import * as TX from './tex.js';
import * as SC from './scenery.js';
import * as BL from './buildings.js';
import { SmartBike } from './bike.js';
import { makeCyclist, makeCockpit } from './rider.js';
import { LEGS, RIDES } from './rides.js';
import { drawGround, patchBlank } from './drawn.js';

const $ = id => document.getElementById(id);
const say = async (pct, t) => { window.progress(pct, t); await new Promise(r => setTimeout(r, 30)); };
let loaded = 0, expected = 1;
const arrived = () => { loaded++; window.progress(22 + Math.min(1, loaded / expected) * 43, `Downloading photos and textures… ${loaded} of ${expected}`); };

const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const haze = new THREE.Color('#a9c3dd');
scene.fog = new THREE.FogExp2(haze, 0.000062);
const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.3, 60000);

// late-morning summer sun from the south-east, matching the shadows in the aerial photo
const sunDir = new THREE.Vector3(0.55, 0.66, 0.52).normalize();
const sun = new THREE.DirectionalLight('#fff0d8', 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 900 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.35;
const skylight = new THREE.HemisphereLight('#bcd6f5', '#6b6a4c', 1.35);
scene.add(sun, sun.target, skylight);

const sky = new THREE.Mesh(new THREE.SphereGeometry(40000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sunDir: { value: sunDir }, haze: { value: haze }, time: { value: 0 }, rich: { value: 0 } },
  vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: /* glsl */`
    varying vec3 d; uniform vec3 sunDir, haze; uniform float time, rich;
    float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1)),f.x), f.y); }
    float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.03+17.1; a*=.5; } return s; }
    void main(){
      vec3 v=normalize(d); float up=max(v.y,0.);
      vec3 col=mix(haze, mix(vec3(0.085,0.25,0.62), vec3(0.035,0.14,0.47), rich), pow(up,0.55-.1*rich));
      float s=max(dot(v,sunDir),0.);
      col+=vec3(1.,.82,.55)*(pow(s,900.)*6.+pow(s,12.)*.16);
      if(v.y>0.02){
        vec2 p=v.xz/(v.y+0.16)*1.7+vec2(time*0.004,0.);
        float c=smoothstep(.52-.07*rich,.8-.1*rich,fbm(p+fbm(p*1.7)*.7));
        float shade=fbm(p*1.3+vec2(.18,.12));
        col=mix(col, mix(vec3(.55,.62,.72)-rich*vec3(.1,.1,.09), vec3(1.0,.98,.95)*(1.+.08*rich), smoothstep(.7,.35,shade)), c*smoothstep(.02,.16,v.y));
      }
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`
}));
sky.frustumCulled = false;
scene.add(sky);

// the sky as a light source, for the glossy things: cars, riders, the bike
const skyLight = (() => {
  const room = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer), ground = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4e5238', side: THREE.BackSide }));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), sky.material);
  room.add(dome, ground);
  const map = pmrem.fromScene(room, 0, 0.1, 200).texture;
  pmrem.dispose();
  return map;
})();
// the two looks: the newer one has a warmer, stronger sun, deeper shadows that reach further and a filmic tone curve
let shadowReach = 60;
function applyLook(rich) {
  renderer.toneMapping = rich ? THREE.NeutralToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = rich ? 1.22 : 1;
  sun.color.set(rich ? '#ffe0b4' : '#fff0d8'); sun.intensity = rich ? 3.8 : 2.5;
  skylight.color.set(rich ? '#c2d0e6' : '#bcd6f5'); skylight.groundColor.set(rich ? '#a8936a' : '#6b6a4c'); skylight.intensity = rich ? 2.5 : 1.35;
  scene.environment = rich ? skyLight : null;
  sky.material.uniforms.rich.value = rich ? 1 : 0;
  const half = rich ? 190 : 110, size = rich ? Math.min(3072, renderer.capabilities.maxTextureSize) : 2048;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
  sun.shadow.camera.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  shadowReach = rich ? 130 : 60;
}

async function texture(url) {
  const img = await loadImage(url);
  // flipped here because ImageBitmap textures ignore flipY
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  arrived();
  return { img, t };
}

// photographic surface textures (Poly Haven, CC0), shared by every section
let tex = null;
const linearMean = img => {
  const d = pixels(img, 64, 64), m = [0, 0, 0], c = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) { c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); m[0] += c.r; m[1] += c.g; m[2] += c.b; }
  return new THREE.Vector3(...m).divideScalar(d.length / 4);
};
async function loadShared() {
  tex = { grain: TX.grain() };
  await Promise.all(Object.entries({ asphalt: 'asphalt_02', grass: 'sparse_grass', gravel: 'gravel_stones', rock: 'rock_face_03', planks: 'weathered_brown_planks', plaster: 'white_plaster_02', roof: 'roof_slates_03' }).map(async ([key, file]) => {
    const t = await texture(`./tex/${file}_diff.jpg`);
    t.t.wrapS = t.t.wrapT = THREE.RepeatWrapping;
    tex[key] = { ...t, mean: linearMean(t.img) };
  }));
  await Promise.all(Object.entries({ asphaltNormal: 'asphalt_02', roofNormal: 'roof_slates_03' }).map(async ([key, file]) => {
    const t = await texture(`./tex/${file}_nor.jpg`);
    t.t.colorSpace = THREE.NoColorSpace; tex[key] = t;
  }));
  tex.stone = tex.rock;
}

const toXY = ([lat, lon]) => [(lon - 11.875) * 111320 * Math.cos(46.52 * Math.PI / 180), (lat - 46.52) * 111130];
// everything belonging to one section of the road, in one group so it can be thrown away again
async function buildSection(id) {
  const stage = new THREE.Group(), photos = [];
  scene.add(stage);
  await say(12, 'Reading elevation and map data…');
  const world = await buildWorld(id);
  const { road } = world;
  BL.prepareBuildings(world);

  await say(22, 'Downloading photos and textures…');
  loaded = 0; expected = world.scene.cells.length + world.scene.mids.length + (tex ? 0 : 9);
  const cellPhotos = new Map(), midPhotos = new Map();
  const photo = async url => { const p = await texture(url); photos.push(p.t); return p; };
  await Promise.all([
    ...world.scene.cells.map(async ([i, j]) => cellPhotos.set(i + ',' + j, await photo(`./img/c_${i}_${j}.jpg`))),
    ...world.scene.mids.map(async ([i, j]) => midPhotos.set(i + ',' + j, await photo(`./img/m_${i}_${j}.jpg`)))
  ]);
  if (!tex) await loadShared();
  await say(65, 'Shaping the terrain…');
  const addTerrain = (geo, mat, receive) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = receive; stage.add(m); };
  const nearCells = new Set();
  for (let i = 0; i < road.n; i += 4) for (const dx of [-90, 0, 90]) for (const dy of [-90, 0, 90])
    nearCells.add(Math.floor((road.x[i] + dx) / CELL) + ',' + Math.floor((road.y[i] + dy) / CELL));

  const midMats = new Map();
  // ground painted from the map, where there is no photo
  const drawn = (x0, y0, size, px) => {
    const t = new THREE.CanvasTexture(drawGround(world, x0, y0, size, px));
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    photos.push(t);
    return t;
  };
  const midMat = (x, y) => {
    const i = Math.floor((x + 2560) / 2560), j = Math.floor((y + 3584) / 2560), k = i + ',' + j;
    if (!midMats.has(k)) {
      const box = [-2560 + i * 2560, -3584 + j * 2560, 2560], photo = midPhotos.get(k)?.t;
      if (photo) patchBlank(world, photo, ...box);
      midMats.set(k, terrainMaterial(tex, photo || drawn(...box, 1024), box));
    }
    return midMats.get(k);
  };
  const n = world.near;
  let count = 0;
  const total = (n.x1 - n.x0) * (n.y1 - n.y0) / CELL / CELL;
  for (let x = n.x0; x < n.x1; x += CELL) for (let y = n.y0; y < n.y1; y += CELL) {
    const i = x / CELL, j = y / CELL, k = i + ',' + j;
    if (nearCells.has(k)) {
      const p = cellPhotos.get(k);
      if (p) patchBlank(world, p.t, x, y, CELL);
      addTerrain(terrainGeometry(world, x, y, CELL, CELL, 3.2, world.height), terrainMaterial(tex, p ? p.t : drawn(x, y, CELL, 512), [x, y, CELL]), true);
    } else addTerrain(terrainGeometry(world, x, y, CELL, CELL, world.inReach(x + CELL / 2, y + CELL / 2) ? 16 : 32, world.height), midMat(x, y), false);
    if (++count % 12 === 0) await say(65 + count / total * 16, 'Shaping the terrain…');
  }
  await say(82, 'Raising the Sella, Marmolada and Sassongher…');
  const farMat = terrainMaterial(tex, null);
  const F = world.far, FX = (F.w - 1) * F.step, FY = (F.h - 1) * F.step, TILE = 2048;
  for (let x = F.x0; x < F.x0 + FX; x += TILE) for (let y = F.y0; y < F.y0 + FY; y += TILE) {
    // split around the near area so the two never overlap
    const xs = [x, ...[n.x0, n.x1].filter(v => v > x && v < x + TILE), x + TILE];
    const ys = [y, ...[n.y0, n.y1].filter(v => v > y && v < y + TILE), y + TILE];
    for (let a = 0; a < xs.length - 1; a++) for (let b = 0; b < ys.length - 1; b++) {
      const cx = (xs[a] + xs[a + 1]) / 2, cy = (ys[b] + ys[b + 1]) / 2;
      if (cx > n.x0 && cx < n.x1 && cy > n.y0 && cy < n.y1) continue;
      addTerrain(terrainGeometry(world, xs[a], ys[b], xs[a + 1] - xs[a], ys[b + 1] - ys[b], 56, world.natural), farMat, false);
    }
  }

  await say(86, 'Laying the road…');
  SC.addRoad(stage, world, tex);
  const place = at => {
    if (Array.isArray(at)) {
      const [x, y] = toXY(at);
      let best = 0;
      for (let i = 1; i < road.n; i++) if ((road.x[i] - x) ** 2 + (road.y[i] - y) ** 2 < (road.x[best] - x) ** 2 + (road.y[best] - y) ** 2) best = i;
      return best * road.STEP;
    }
    return at < 0 ? world.scene.length + at : at;
  };
  const { summit } = SC.addFurniture(stage, world, LEGS[id].boards, place);
  await say(89, 'Building the villages and lifts…');
  const signs = BL.addBuildings(stage, world, tex, cellPhotos);
  const streets = BL.addStreets(stage, world, tex);
  const moveChairs = SC.addLifts(stage, world);
  await say(93, 'Planting the forests…');
  const trees = SC.placeTrees(world, [...cellPhotos].map(([k, p]) => [...k.split(',').map(Number), p.img]));
  const updateTrees = SC.addTrees(stage, world, trees);
  const updateGrass = SC.addGrass(stage, world, streets.village);
  const moveTraffic = SC.addTraffic(stage, world);
  const labels = makeLabels(world);
  for (const p of cellPhotos.values()) p.img.close();
  for (const p of midPhotos.values()) p.img.close();
  return { id, stage, photos, world, road, summit, place, signs, streets, moveChairs, updateTrees, updateGrass, moveTraffic, labels, trees: trees.length, length: world.scene.length };
}
// free the graphics memory of a section before the next one is built
function dropSection(sec) {
  const keep = new Set([tex.grain, ...Object.values(tex).map(v => v.t || v)]);
  const free = t => { if (!t || keep.has(t)) return; t.dispose(); if (t.image?.getContext) t.image.width = t.image.height = 0; };
  sec.stage.traverse(o => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) if (m) { free(m.map); m.dispose(); }
    if (o.isInstancedMesh) o.dispose();
  });
  sec.photos.forEach(free);
  sec.labels.forEach(l => l.div.remove());
  scene.remove(sec.stage);
}
const me = makeCyclist('#b3232b');
scene.add(me);

// ---------- driving ----------
let sec = null, road = null, loading = true;
// road gradient in percent, averaged over 60 m
const gradeAt = s => {
  const i = clamp(Math.round(s / road.STEP), 0, road.n - 1), a = Math.max(0, i - 15), b = Math.min(road.n - 1, i + 15);
  return (road.h[b] - road.h[a]) / ((b - a) * road.STEP) * 100;
};
const START = 8, BIKE_KG = 8;
const rideInfo = await (await fetch('./data/rides.json')).json();
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const recall = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
const saved = (() => { try { return JSON.parse(localStorage.getItem('campolongo-rider')) || {}; } catch { return {}; } })();
const state = { ride: RIDES[0], leg: 0, s: START, v: 0, playing: true, rate: 1, view: 'driver', peaks: true, yaw: 0, pitch: 0, watts: 250, weight: saved.weight || 75, difficulty: saved.difficulty ?? 100, erg: false, look: saved.look ?? true, moving: 0, work: 0, climbed: 0 };
const params = new URLSearchParams(location.hash.slice(1));
const remember = () => { try { localStorage.setItem('campolongo-rider', JSON.stringify({ weight: state.weight, difficulty: state.difficulty, look: state.look })); } catch {} };

const status = text => { $('bikeStatus').textContent = $('bikeStatus2').textContent = text; };
const bike = new SmartBike(text => { status(text); if (bike.connected) state.rate = 1; syncUI(); });
let sent = { grade: null, watts: null, at: 0 };
// the bike tilts and changes resistance to match the road; flat whenever the ride is not running
function steerBike(now) {
  if (!bike.controllable || now - sent.at < 900) return;
  const failed = e => { status(e.message); sent.grade = sent.watts = null; };
  if (state.erg) {
    if (sent.watts !== state.watts) { sent = { grade: null, watts: state.watts, at: now }; bike.setPower(state.watts).catch(failed); }
    return;
  }
  const grade = state.playing && !loading ? gradeAt(state.s + 8) * state.difficulty / 100 : 0;
  if (sent.grade === null || Math.abs(grade - sent.grade) >= 0.2 || (!grade && sent.grade !== 0)) { sent = { grade, watts: null, at: now }; bike.setGrade(grade).catch(failed); }
}
// speed from power: gravity, rolling resistance and air drag (thinner at 1700 m)
function ride(dt) {
  const power = bike.connected ? (performance.now() - bike.data.at < 3000 ? bike.data.power : 0) : state.watts;
  const m = state.weight + BIKE_KG, slope = Math.atan(gradeAt(state.s) / 100);
  for (let left = dt * state.rate; left > 0; left -= 0.05) {
    const h = Math.min(0.05, left);
    const force = power * 0.97 / Math.max(state.v, 2) - m * 9.81 * (Math.sin(slope) + 0.004 * Math.cos(slope)) - 0.5 * 1.03 * 0.32 * state.v * state.v;
    state.v = clamp(state.v + force / (m + 1.5) * h, 0, 19);
    const ds = state.v * h;
    state.s += ds;
    if (state.v > 0.3) { state.moving += h; state.work += power * h; state.climbed += Math.max(0, ds * Math.sin(slope)); }
  }
  return power;
}
const clock = t => `${t >= 3600 ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

const rates = [1, 2, 4, 8];
// ---------- rides and their sections ----------
const legStart = (ride, leg) => ride.legs.slice(0, leg).reduce((a, id) => a + rideInfo[id].km * 1000, 0);
const rideLength = ride => legStart(ride, ride.legs.length);
const atEnd = () => state.leg === state.ride.legs.length - 1 && state.s >= sec.length - 6;
const savePlace = () => { if (sec && !loading) store('dolomites-place', { ...recall('dolomites-place'), [state.ride.id]: { leg: state.leg, s: Math.round(state.s) } }); };

let busy = false;
async function loadLeg(ride, leg, s) {
  if (busy) return;
  busy = loading = true;
  const id = ride.legs[leg];
  try {
    if (!sec || sec.id !== id) {
      window.progressStart(`${LEGS[id].from} to ${LEGS[id].to}…`);
      if (sec) { dropSection(sec); sec = road = null; }
      sec = await buildSection(id);
      road = sec.road;
      renderer.compile(scene, camera);
    }
  } catch (e) {
    busy = false;
    $('problem').textContent = `Could not load this section: ${e.message}. Reload the page to try again.`;
    throw e;
  }
  Object.assign(state, { ride, leg, s: clamp(s, 1, sec.length - 7), yaw: 0, pitch: 0 });
  snap = true; sent.grade = null; loading = busy = false;
  $('loading').hidden = true;
  $('rideName').textContent = ride.name;
  moveTraffic(0);
  syncUI();
}
const moveTraffic = dt => sec.moveTraffic(dt, camera.position);
function startRide(ride, fromStart) {
  const at = !fromStart && recall('dolomites-place')[ride.id];
  Object.assign(state, { v: 0, moving: 0, work: 0, climbed: 0, playing: true });
  $('menu').hidden = true;
  return loadLeg(ride, at ? Math.min(at.leg, ride.legs.length - 1) : 0, at ? at.s : START);
}
function miniProfile(canvas, ride) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio, g = canvas.getContext('2d');
  canvas.width = w * dpr; canvas.height = h * dpr; g.scale(dpr, dpr);
  const pts = ride.legs.flatMap(id => rideInfo[id].profile), lo = Math.min(...pts), hi = Math.max(...pts);
  g.beginPath(); g.moveTo(0, h);
  pts.forEach((v, i) => g.lineTo(i / (pts.length - 1) * w, h - 3 - (v - lo) / (hi - lo) * (h - 8)));
  g.lineTo(w, h); g.fillStyle = 'rgba(242,193,78,.7)'; g.fill();
}
function showMenu() {
  savePlace();
  state.playing = false; state.v = 0; syncUI();
  $('menu').hidden = false; $('back').hidden = !sec;
  const places = recall('dolomites-place');
  $('cards').replaceChildren(...RIDES.map(ride => {
    const card = document.createElement('section'); card.className = 'card';
    const km = rideLength(ride) / 1000, climb = ride.legs.reduce((a, id) => a + rideInfo[id].climb, 0);
    card.innerHTML = `<h3>${ride.name}</h3><small>${ride.note}</small><canvas></canvas><b>${km.toFixed(1)} km · ${climb.toLocaleString('en')} m climbing</b><div></div>`;
    const row = card.querySelector('div'), at = places[ride.id];
    const button = (text, fromStart, cls) => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = () => startRide(ride, fromStart); row.append(b); };
    const done = at ? (legStart(ride, at.leg) + at.s) / 1000 : 0;
    if (done > 0.3 && done < km - 0.1) { button(`Resume at ${done.toFixed(1)} km`, false, 'go'); button('From the start', true, ''); }
    else button('Ride', true, 'go');
    return card;
  }));
  [...$('cards').children].forEach((c, i) => miniProfile(c.querySelector('canvas'), RIDES[i]));
}
$('rides').onclick = showMenu;
$('back').onclick = () => { $('menu').hidden = true; state.playing = true; syncUI(); };
setInterval(savePlace, 3000);
addEventListener('pagehide', savePlace);
$('play').onclick = () => { if (!sec) return; if (atEnd()) startRide(state.ride, true); else state.playing = !state.playing; syncUI(); };
$('rate').onclick = () => { state.rate = rates[(rates.indexOf(state.rate) + 1) % rates.length]; syncUI(); };
$('look').onclick = () => { state.look = !state.look; applyLook(state.look); remember(); syncUI(); };
$('peaks').onclick = () => { state.peaks = !state.peaks; syncUI(); };
$('hide').onclick = () => document.body.classList.add('clean');
$('connect').onclick = $('connect2').onclick = async () => {
  try {
    await bike.connect();
    state.v = 0; sent = { grade: null, watts: null, at: 0 }; syncUI();
    navigator.wakeLock?.request('screen').catch(() => {});
  } catch (e) {
    const blocked = window.self !== window.top && e.name !== 'NotFoundError';
    status(blocked ? 'Bluetooth is blocked on this hosted page. Run the ride from your own computer to connect.' : e.name === 'NotFoundError' ? 'No bike chosen' : `Could not connect: ${e.message || e.name || e}`);
  }
};
$('heart').onclick = () => bike.connectHeart().catch(e => { if (e.name !== 'NotFoundError') status(e.message); });
$('erg').onclick = () => { state.erg = !state.erg; sent = { grade: null, watts: null, at: 0 }; syncUI(); };
$('watts').oninput = e => { state.watts = +e.target.value; syncUI(); };
$('weight').value = state.weight; $('difficulty').value = state.difficulty;
$('weight').onchange = e => { state.weight = clamp(+e.target.value || 75, 35, 160); e.target.value = state.weight; remember(); };
$('difficulty').oninput = e => { state.difficulty = +e.target.value; remember(); syncUI(); };
addEventListener('pagehide', () => { if (bike.controllable) bike.setGrade(0).catch(() => {}); });
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { state.view = b.dataset.view; syncUI(); });
function syncUI() {
  $('play').textContent = state.playing ? 'Pause' : sec && atEnd() ? 'Ride again' : 'Ride';
  $('rate').textContent = `Speed ${state.rate}×`;
  $('rate').hidden = bike.connected;
  $('erg').hidden = !bike.controllable; $('erg').setAttribute('aria-pressed', state.erg);
  $('heart').hidden = !bike.connected;
  $('wattsBox').hidden = bike.connected && !state.erg;
  $('wattsLabel').textContent = `${state.erg ? 'ERG target' : 'Demo power'} ${state.watts} W`;
  $('diffLabel').textContent = `Gradient feel ${state.difficulty}%`;
  $('peaks').setAttribute('aria-pressed', state.peaks);
  $('look').setAttribute('aria-pressed', state.look);
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === state.view));
}
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || (e.target.tagName === 'BUTTON' && e.key === ' ')) return;
  if (e.key === ' ') { e.preventDefault(); $('play').click(); }
  else if (e.key === 'h') document.body.classList.toggle('clean');
  else if (e.key === 'c') { const v = ['driver', 'chase', 'drone']; state.view = v[(v.indexOf(state.view) + 1) % 3]; syncUI(); }
  else if (sec && !bike.connected && e.key === 'ArrowRight') state.s = Math.min(sec.length - 7, state.s + 150);
  else if (!bike.connected && e.key === 'ArrowLeft') state.s = Math.max(START, state.s - 150);
});
// drag to look around
let drag = null;
const el = renderer.domElement;
el.style.touchAction = 'none';
el.onpointerdown = e => { drag = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); };
el.onpointermove = e => { if (!drag) return; state.yaw = clamp(state.yaw + (e.clientX - drag[0]) * 0.004, -2.9, 2.9); state.pitch = clamp(state.pitch + (e.clientY - drag[1]) * 0.003, -0.5, 0.7); drag = [e.clientX, e.clientY]; };
el.onpointerup = el.onpointercancel = () => drag = null;
el.ondblclick = () => { state.yaw = state.pitch = 0; };

// ---------- elevation profile ----------
const profile = $('profile'), pg = profile.getContext('2d');
const rideMarks = () => state.ride.legs.flatMap((id, leg) => LEGS[id].marks.map(m => {
  const p = rideInfo[id].profile, len = rideInfo[id].km * 1000;
  let at;
  if (m.at === 'top') at = p.indexOf(Math.max(...p)) / (p.length - 1) * len;
  else if (Array.isArray(m.at)) at = sec && sec.id === id ? sec.place(m.at) : null;
  else at = m.at < 0 ? len + m.at : m.at;
  return at === null ? null : { ...m, d: legStart(state.ride, leg) + at };
})).filter(Boolean);
function drawProfile() {
  const w = profile.clientWidth, h = profile.clientHeight, dpr = devicePixelRatio;
  if (!w) return;
  if (profile.width !== Math.round(w * dpr)) { profile.width = Math.round(w * dpr); profile.height = Math.round(h * dpr); }
  pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.clearRect(0, 0, w, h);
  const total = rideLength(state.ride), pts = [];
  state.ride.legs.forEach((id, leg) => { const p = rideInfo[id].profile; p.forEach((v, i) => pts.push([legStart(state.ride, leg) + i / (p.length - 1) * rideInfo[id].km * 1000, v])); });
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  const X = d => d / total * w, Y = v => h - 4 - (v - lo) / (hi - lo) * (h - 20);
  const path = () => { pg.beginPath(); pg.moveTo(0, h); for (const [d, v] of pts) pg.lineTo(X(d), Y(v)); pg.lineTo(w, h); };
  const here = legStart(state.ride, state.leg) + state.s;
  path(); pg.fillStyle = 'rgba(255,255,255,.2)'; pg.fill();
  pg.save(); pg.beginPath(); pg.rect(0, 0, X(here), h); pg.clip(); path(); pg.fillStyle = 'rgba(242,193,78,.75)'; pg.fill(); pg.restore();
  const i = clamp(Math.round(state.s / road.STEP), 0, road.n - 1);
  pg.fillStyle = '#fff'; pg.beginPath(); pg.arc(X(here), Y(road.h[i]), 4.5, 0, 7); pg.fill();
  pg.font = '11px system-ui'; pg.textBaseline = 'top';
  pg.textAlign = 'left'; pg.fillText(LEGS[state.ride.legs[0]].from, 2, 2);
  pg.textAlign = 'right'; pg.fillText(LEGS[state.ride.legs[state.ride.legs.length - 1]].to, w - 2, 2);
  pg.textAlign = 'center';
  // passes close together share one label
  const tags = [];
  for (const m of rideMarks()) if (m.ele) {
    const x = X(m.d), last = tags[tags.length - 1];
    if (last && x - last.x < 130) { last.text = `${last.name} · ${m.name} ${m.ele} m`; last.x = (last.x + x) / 2; }
    else tags.push({ x, name: m.name, text: `${m.name} ${m.ele} m` });
  }
  for (const t of tags) pg.fillText(t.text, clamp(t.x, 140, w - 140), 2);
}
function seek(e) {
  if (loading) return;
  const r = profile.getBoundingClientRect(), ride = state.ride;
  let d = clamp((e.clientX - r.left) / r.width, 0, 1) * rideLength(ride), leg = 0;
  while (leg < ride.legs.length - 1 && d >= rideInfo[ride.legs[leg]].km * 1000) d -= rideInfo[ride.legs[leg++]].km * 1000;
  if (leg !== state.leg) loadLeg(ride, leg, d); else { state.s = clamp(d, 1, sec.length - 7); snap = true; sent.grade = null; }
}
profile.onpointerdown = e => { profile.setPointerCapture(e.pointerId); seek(e); profile.onpointermove = e => { if (!loading) seek(e); }; };
profile.onpointerup = profile.onpointercancel = () => profile.onpointermove = null;

// ---------- peak labels ----------
const wanted = ['Sassongher', 'Piz Boè', 'Marmolada', 'Punta Penia', 'Col Alto', 'Piz La Ila', 'Sass de Putia', 'La Varella', 'Conturines', 'Civetta', 'Sasso della Croce', 'Sass dles Diesc', 'Pralongi', 'Piz da Peres', 'Setsas', 'Col di Lana', 'Porta Vescovo', 'Mesola', 'Boè', 'Vallon', 'Piz da Lec', 'Lagazuoi', 'Tofana', 'Pelmo', 'Padon', 'Sass de Stria', 'Nuvolau', 'Averau', 'Cinque Torri'];
function makeLabels(world) {
  const labels = [], used = [];
  for (const [name, ele, x, y] of [...world.scene.peaks].sort((a, b) => b[1] - a[1])) {
    if (!wanted.some(w => name.includes(w)) || used.some(u => Math.hypot(u[0] - x, u[1] - y) < 600)) continue;
    used.push([x, y]);
    const div = document.createElement('div'); div.className = 'peak';
    div.innerHTML = '<span></span><br><small></small><i></i>';
    div.querySelector('span').textContent = name.split(' - ')[0];
    div.querySelector('small').textContent = `${Math.round(ele)} m`;
    div.style.display = 'none';
    $('labels').append(div);
    labels.push({ div, p: new THREE.Vector3(x, Math.max(ele, world.base(x, y)) + 20, -y) });
  }
  return labels;
}
const pv = new THREE.Vector3();
function updateLabels() {
  const placed = [];
  for (const l of sec.labels) {
    let ok = state.peaks;
    if (ok) { pv.copy(l.p).project(camera); ok = pv.z < 1 && Math.abs(pv.x) < 0.94 && pv.y < 0.9 && pv.y > -0.5; }
    if (ok) for (let f = 0.02; f < 0.97 && ok; f += 0.01) { // hidden behind a ridge?
      pv.lerpVectors(camera.position, l.p, f);
      if (sec.world.base(pv.x, -pv.z) > pv.y + 8) ok = false;
    }
    if (ok) {
      pv.copy(l.p).project(camera);
      const x = (pv.x + 1) / 2 * innerWidth, y = (1 - pv.y) / 2 * innerHeight;
      if (placed.some(q => Math.abs(q[0] - x) < 90 && Math.abs(q[1] - y) < 44)) ok = false;
      else { placed.push([x, y]); l.div.style.left = x + 'px'; l.div.style.top = y + 'px'; }
    }
    l.div.style.display = ok ? '' : 'none';
  }
}

// ---------- loop ----------
const ahead = new THREE.Vector3(), here = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), dir = new THREE.Vector3();
let snap = true, last = performance.now(), time = 0, frame = 0, shadowAnchor = new THREE.Vector3(1e9, 0, 0);
let crankTurn = 0, wheelTurn = 0;
function step(dt) {
  time += dt;
  const i = clamp(Math.round(state.s / road.STEP), 0, road.n - 1);
  let power = bike.connected ? bike.data.power : 0;
  if (state.playing) {
    power = ride(dt);
    moveTraffic(dt * state.rate);
    if (state.s >= sec.length - 6) {
      // on into the next section, or the end of the ride
      if (state.leg < state.ride.legs.length - 1) { loadLeg(state.ride, state.leg + 1, 1); return; }
      state.s = sec.length - 6; state.playing = false; state.v = 0; syncUI();
    }
  }
  steerBike(performance.now());
  const s = state.s;
  road.at(s, 1.9, here);
  road.at(Math.min(s + 2.4, road.length), 1.9, ahead);
  me.position.copy(here); me.lookAt(here.x * 2 - ahead.x, here.y * 2 - ahead.y, here.z * 2 - ahead.z);
  const cadence = bike.connected ? bike.data.cadence : state.playing && power > 0 ? 82 : 0;
  crankTurn += cadence / 60 * Math.PI * 2 * dt;
  wheelTurn += state.v / 0.34 * dt * (state.playing ? 1 : 0);
  me.pedal(crankTurn, wheelTurn);
  me.visible = state.view !== 'driver';
  cockpit.visible = state.view === 'driver';
  cockpit.place(document.body.classList.contains('clean') ? 0.03 : $('bar').offsetHeight / innerHeight, crankTurn, Math.min(1, cadence / 60));

  road.at(Math.min(s + 17, road.length), 1.75, look);
  dir.subVectors(look, here).normalize();
  if (state.view === 'driver') { eye.copy(here); eye.y += 1.55; eye.addScaledVector(dir, 0.15); look.y += 0.95; }
  else if (state.view === 'chase') {
    const back = dir.clone().setY(0).normalize().negate().applyAxisAngle(camera.up, state.yaw);
    eye.copy(here).addScaledVector(back, 3.6); eye.y = road.at(Math.max(0, s - 3.6), 1.9).y + 1.95 + state.pitch * 2;
    look.copy(here); look.y += 1.0;
  }
  else {
    road.at(Math.max(0, s - 110), 40, eye); eye.y += 75; road.at(Math.min(road.length, s + 70), 0, look);
    eye.y = Math.max(eye.y, sec.world.height(eye.x, -eye.z) + 30);
  }
  const k = snap ? 1 : 1 - Math.exp(-dt * (state.view === 'driver' ? 7 * state.rate : 2.5 * state.rate));
  // only the drone floats behind; the rider and chase cameras stay locked to the bike
  const lag = state.view === 'drone' ? k : 1;
  camPos.lerp(eye, lag); camLook.lerp(look, lag); snap = false;
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  mount.position.copy(camera.position); mount.quaternion.copy(camera.quaternion); // before any looking around
  if (state.view !== 'chase') { camera.rotateOnWorldAxis(camera.up, state.yaw); camera.rotateX(state.pitch); }

  sky.position.copy(camera.position);
  sky.material.uniforms.time.value = time;
  // the shadow box follows the car, snapped so edges do not crawl
  if (shadowAnchor.distanceTo(here) > 4) shadowAnchor.set(Math.round(here.x), here.y, Math.round(here.z));
  dir.subVectors(look, here).setY(0).normalize();
  sun.target.position.copy(shadowAnchor).addScaledVector(dir, shadowReach);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 420);
  sec.updateTrees(camera.position);
  sec.updateGrass(s);
  sec.streets.update(camera.position);
  sec.moveChairs(time);

  if (frame++ % 4 === 0) {
    const grade = gradeAt(s).toFixed(0), speed = (state.playing ? state.v * 3.6 : 0).toFixed(0), heart = bike.data.heart;
    $('pow').textContent = Math.round(power); $('cad').textContent = Math.round(cadence);
    $('alt').textContent = Math.round(road.h[i]);
    $('spd').textContent = speed; $('grd').textContent = grade;
    const total = legStart(state.ride, state.leg) + s;
    $('dist').textContent = (total / 1000).toFixed(2); $('tim').textContent = clock(state.moving);
    $('climb').textContent = Math.round(state.climbed);
    $('avg').textContent = state.moving > 1 ? Math.round(state.work / state.moving) : 0;
    $('hrBox').hidden = !heart; if (heart) $('hr').textContent = heart;
    if (frame % 16 === 1) cockpit.show({ watts: Math.round(power), speed, grade, cadence: Math.round(cadence), km: (total / 1000).toFixed(1) });
    const next = rideMarks().find(m => m.d > total - 150), leg = LEGS[sec.id];
    $('where').textContent = next && next.d - total < 150 ? (next.ele ? `Passo ${next.name}` : next.name)
      : next && next.d - legStart(state.ride, state.leg) <= sec.length ? `${((next.d - total) / 1000).toFixed(1)} km to ${next.name}`
      : `${((sec.length - s) / 1000).toFixed(1)} km to ${leg.to}`;
    drawProfile();
    updateLabels();
  }
}

const cockpit = makeCockpit();
// the handlebars belong to the bike: they face the way it is going, however far the rider turns their head
const mount = new THREE.Group();
mount.add(cockpit); scene.add(mount);

applyLook(state.look);
syncUI();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (loading || !sec) { steerBike(performance.now()); return; }
  step(dt);
  if (!loading) renderer.render(scene, camera);
});
// for checking the page from the console
window.drive = { bike, gradeAt, state, renderer, scene, camera, loadLeg, RIDES, get sec() { return sec; }, get loading() { return loading; }, jump: s => { state.s = s; snap = true; } };

// open the menu, or go straight to a ride named in the address (#ride=loop&leg=2&s=500)
if (params.has('view')) state.view = params.get('view');
const wantedRide = RIDES.find(r => r.id === params.get('ride'));
if (wantedRide) await loadLeg(wantedRide, clamp(+params.get('leg') || 0, 0, wantedRide.legs.length - 1), +params.get('s') || START);
else { $('loading').hidden = true; showMenu(); }
