// All textures other than the aerial photos are drawn here.
import * as THREE from './three.js';
import { rng, noise } from './world.js';

function canvas(w, h, draw, { repeat = false, color = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const speckle = (g, w, h, r, n, fn) => { for (let i = 0; i < n; i++) { g.fillStyle = fn(r); g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } };
const grey = (v, a = 1) => `rgba(${v},${v},${v},${a})`;

export const grain = () => canvas(256, 256, (g, w, h) => {
  const d = g.createImageData(w, h), r = rng(7);
  for (let i = 0; i < w * h; i++) {
    const v = 128 + (r() - 0.5) * 110 + (noise((i % w) / 8, Math.floor(i / w) / 8) - 0.5) * 70;
    d.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(d, 0, 0);
}, { repeat: true, color: false });

// one tile covers the full 6.8 m width and 12 m of road
export const asphalt = photo => canvas(512, 1024, (g, w, h) => {
  const r = rng(11);
  const cell = w * 3 / 6.8; // the photo spans 3 m
  for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) g.drawImage(photo, x, y, cell + 1, cell + 1);
  g.fillStyle = 'rgba(58,58,62,.28)'; g.fillRect(0, 0, w, h);
  for (const u of [0.17, 0.35, 0.65, 0.83]) {
    const gr = g.createLinearGradient((u - 0.07) * w, 0, (u + 0.07) * w, 0);
    gr.addColorStop(0, 'rgba(20,20,22,0)'); gr.addColorStop(0.5, 'rgba(20,20,22,.22)'); gr.addColorStop(1, 'rgba(20,20,22,0)');
    g.fillStyle = gr; g.fillRect((u - 0.07) * w, 0, 0.14 * w, h);
  }
  g.strokeStyle = 'rgba(25,25,28,.55)'; g.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 9; k++) g.lineTo(x += (r() - 0.5) * 34, y += r() * 26);
    g.stroke();
  }
  g.fillStyle = 'rgba(228,228,220,.93)';
  g.fillRect(14, 0, 10, h); g.fillRect(w - 24, 0, 10, h);
  g.fillRect(w / 2 - 5, 0, 10, h * 0.42);
  speckle(g, w, h, r, 7000, () => 'rgba(80,80,84,.5)');
}, { repeat: true });

export const gravel = photo => canvas(128, 512, (g, w, h) => {
  const r = rng(5);
  for (let y = 0; y < h; y += w) g.drawImage(photo, 0, y, w, w);
  speckle(g, w, h, r, 900, r => `rgba(${80 + r() * 40},${110 + r() * 40},50,.9)`);
}, { repeat: true });

// a drooping spruce bough seen from above, root at the left
export const bough = () => canvas(256, 128, (g, w, h) => {
  const r = rng(3);
  g.lineCap = 'round';
  g.strokeStyle = '#3a2c1d'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w * 0.93, h / 2); g.stroke();
  for (let i = 0; i < 1500; i++) {
    const t = r(), x = t * w * 0.95, spread = (1 - t * 0.85) * h * 0.47, y = h / 2 + (r() - 0.5) * 2 * spread;
    g.strokeStyle = `rgb(${34 + r() * 34},${62 + r() * 52},${30 + r() * 24})`; g.lineWidth = 2 + r() * 2.5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8 + r() * 12, y + (y - h / 2) * 0.18 + (r() - 0.5) * 8); g.stroke();
  }
});

// whole spruce silhouette for distant trees
export const spruce = () => canvas(128, 256, (g, w, h) => {
  const r = rng(9);
  g.fillStyle = '#2e2418'; g.fillRect(w / 2 - 4, h * 0.82, 8, h * 0.18);
  for (let i = 0; i < 2600; i++) {
    const t = Math.sqrt(r()), y = 6 + t * h * 0.88, half = t * w * 0.46 * (0.75 + 0.25 * Math.sin(y * 0.22));
    const x = w / 2 + (r() - 0.5) * 2 * half, side = (x - w / 2) / (w / 2);
    g.fillStyle = `rgb(${28 + r() * 30 - side * 8},${52 + r() * 40 - side * 12},${28 + r() * 20})`;
    g.fillRect(x - 3, y - 2, 4 + r() * 5, 3 + r() * 4);
  }
});

export const tuft = () => canvas(256, 128, (g, w, h) => {
  const r = rng(21);
  for (let i = 0; i < 190; i++) {
    const x = w / 2 + (r() - 0.5) * w * 0.7, len = 30 + r() * 80, lean = (r() - 0.5) * 60;
    g.strokeStyle = `rgb(${86 + r() * 70},${118 + r() * 60},${38 + r() * 30})`; g.lineWidth = 1.5 + r() * 2;
    g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x, h - len * 0.6, x + lean, h - len); g.stroke();
    if (i % 14 === 0) { g.fillStyle = ['#f3efe2', '#f2cf3a', '#b07ad6', '#f3efe2'][i % 4]; g.beginPath(); g.arc(x + lean, h - len, 3.5, 0, 7); g.fill(); }
  }
});

export const sign = (lines, bg, fg, border = fg) => canvas(512, 256, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([text, size], i) => { g.font = `700 ${size}px "Helvetica Neue",Arial,sans-serif`; g.fillText(text, w / 2, h * (i + 1) / (lines.length + 1), w - 56); });
});
