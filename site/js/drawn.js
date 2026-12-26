// Ground painted from the map data, for the parts of the loop the aerial photos do not cover.
import { clamp, lerp, smooth, noise, rng } from './world.js';

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const MEADOW = [[96, 122, 62], [128, 142, 76], [150, 146, 88], [108, 134, 66], [138, 130, 86]];
const FOREST = [52, 68, 44], SCRUB = [84, 100, 58], SCREE = [172, 166, 153], ROCK = [158, 150, 138], WATER = [62, 110, 116], HIGH = [128, 132, 90], EARTH = [134, 116, 86];

// colour and detail of one spot of ground (metres east, north)
function spot(world, x, y, h, slope) {
  const n = noise(x / 170, y / 170), m = noise(x / 37, y / 37);
  // meadows are divided into plots with their own shade, some of them mown in strips
  const wx = x + (noise(x / 45, y / 45) - 0.5) * 38, wy = y + (noise(x / 45 + 40, y / 45) - 0.5) * 38;
  const plot = noise(Math.floor(wx / 62) * 7.3, Math.floor(wy / 88) * 5.1);
  const kind = world.land(x, y);
  let c;
  if (kind === 1) c = FOREST;
  else if (kind === 3) c = mix(SCRUB, MEADOW[0], m);
  else if (kind === 4) c = mix(SCREE, HIGH, smooth(m * 2 - 1.1));
  else if (kind === 5) c = ROCK;
  else if (kind === 6) c = WATER;
  else if (kind === 0 && h < 2080 + n * 120 && n * 0.6 + m * 0.4 + slope * 0.35 > 0.62) c = FOREST;
  else {
    c = MEADOW[Math.min(4, plot * 5 | 0)];
    if (plot > 0.55 && h < 1850 && Math.sin((wx * Math.cos(plot * 19) + wy * Math.sin(plot * 19)) * 1.15) > 0.3) c = mix(c, [166, 162, 104], 0.3);
    c = mix(c, HIGH, smooth((h - 2050) / 220));
    c = mix(c, EARTH, smooth(noise(x / 23, y / 23) * 4 - 2.9));
    c = mix(c, SCREE, smooth((h - 2250 + (m - 0.5) * 300) / 250));
  }
  if (kind !== 6) {
    const rocky = smooth((slope - 0.8) / 0.45);
    if (rocky > 0) c = mix(c, mix(ROCK, SCREE, noise(x / 9, y / 60)), rocky);
  }
  const shade = 0.86 + 0.2 * m + 0.12 * noise(x / 8, y / 8);
  return [c[0] * shade, c[1] * shade, c[2] * shade];
}

// a canvas covering the square with south-west corner (x0, y0), north at the top like the photos
export function drawGround(world, x0, y0, size, px) {
  const cv = document.createElement('canvas'); cv.width = cv.height = px;
  const g = cv.getContext('2d'), res = size / px, r = rng(1 + (Math.abs(Math.round(x0 * 31 + y0 * 7)) % 99991));
  // base colours on a coarser grid, smoothly enlarged
  const N = px / 2, small = document.createElement('canvas'); small.width = small.height = N;
  const img = small.getContext('2d').createImageData(N, N), d = img.data, step = size / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = x0 + (i + 0.5) * step, y = y0 + size - (j + 0.5) * step;
    const h = world.base(x, y), slope = Math.hypot(world.base(x + 12, y) - h, world.base(x, y + 12) - h) / 12;
    const c = spot(world, x, y, h, slope), grit = (r() - 0.5) * 18, k = (j * N + i) * 4;
    d[k] = c[0] + grit; d[k + 1] = c[1] + grit; d[k + 2] = c[2] + grit * 0.6; d[k + 3] = 255;
  }
  small.getContext('2d').putImageData(img, 0, 0);
  g.drawImage(small, 0, 0, px, px);

  const X = x => (x - x0) / res, Y = y => (y0 + size - y) / res;
  const inside = (p, pad = 20) => p.some(([x, y]) => x > x0 - pad && x < x0 + size + pad && y > y0 - pad && y < y0 + size + pad);
  // tree crowns and their shadows in the forest, single bushes at its edge
  for (let y = y0; y < y0 + size; y += 6) for (let x = x0; x < x0 + size; x += 6) {
    const tx = x + r() * 6, ty = y + r() * 6, kind = world.land(tx, ty);
    if (kind !== 1 && !(kind === 3 && r() < 0.3) && !(r() < 0.004)) continue;
    const rad = (1.4 + r() * 2.2) / res;
    g.fillStyle = 'rgba(14,24,14,.5)'; g.beginPath(); g.arc(X(tx - 1.6), Y(ty + 1.6), rad, 0, 7); g.fill();
    g.fillStyle = `rgb(${38 + r() * 26 | 0},${58 + r() * 28 | 0},${34 + r() * 18 | 0})`; g.beginPath(); g.arc(X(tx), Y(ty), rad, 0, 7); g.fill();
  }
  const line = (p, width, style) => {
    g.strokeStyle = style; g.lineWidth = Math.max(0.8, width / res); g.lineCap = g.lineJoin = 'round';
    g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X(x), Y(y))); g.stroke();
  };
  for (const p of world.scene.streams || []) if (inside(p)) { line(p, 8, 'rgba(70,84,52,.55)'); line(p, 3.5, '#8d9088'); line(p, 1.8, '#557f86'); }
  // yards and gravel around the houses
  for (const b of world.scene.buildings) if (inside(b.p)) {
    const ring = [...b.p, b.p[0]];
    line(ring, 9, 'rgba(150,142,126,.55)'); line(ring, 4, '#8f8b82');
  }
  for (const [kind, p] of world.scene.ways || []) {
    if (!inside(p)) continue;
    if (kind === 'path') line(p, 1.3, 'rgba(182,164,128,.85)');
    else if (kind === 'track') { line(p, 4.5, 'rgba(112,118,70,.6)'); line(p, 2.8, '#b0a084'); line(p, 0.6, '#85845c'); }
    else { line(p, 6.5, '#a9a397'); line(p, 4.6, '#67686a'); }
  }
  return cv;
}

// where a photo is partly blank (the province border runs through it), paint those pixels instead
export function patchBlank(world, photo, x0, y0, size) {
  const cv = photo.image, g = cv.getContext('2d'), w = cv.width, probe = document.createElement('canvas');
  probe.width = probe.height = 64;
  const p = probe.getContext('2d', { willReadFrequently: true }); p.drawImage(cv, 0, 0, 64, 64);
  const d = p.getImageData(0, 0, 64, 64).data;
  let blank = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k] > 250 && d[k + 1] > 250 && d[k + 2] > 250) blank++;
  if (blank < 20) return;
  const real = g.getImageData(0, 0, w, w), drawn = drawGround(world, x0, y0, size, w).getContext('2d').getImageData(0, 0, w, w).data, a = real.data;
  for (let k = 0; k < a.length; k += 4) if (a[k] > 247 && a[k + 1] > 247 && a[k + 2] > 247) { a[k] = drawn[k]; a[k + 1] = drawn[k + 1]; a[k + 2] = drawn[k + 2]; }
  g.putImageData(real, 0, 0);
  photo.needsUpdate = true;
}
