// All textures are painted at start-up; the garden ships with no image files.
import * as THREE from 'three';
import { rng, noise2 } from './noise.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function colorTexture(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function shojiTexture() {
  const r = rng(91);
  const [c, g] = canvas(256, 512);
  const grad = g.createRadialGradient(128, 360, 20, 128, 300, 360);
  grad.addColorStop(0, '#fff6df');
  grad.addColorStop(0.45, '#f5e6c6');
  grad.addColorStop(1, '#cdbd9c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 512);
  // Cloudy unevenness where the pulp settled, and a few age spots.
  for (let i = 0; i < 90; i++) {
    const x = r() * 256, y = r() * 512, rad = r.range(8, 46);
    const cloud = g.createRadialGradient(x, y, 0, x, y, rad);
    const tint = r() < 0.55 ? '255,250,235' : '150,120,76';
    cloud.addColorStop(0, `rgba(${tint},${r.range(0.05, 0.16)})`);
    cloud.addColorStop(1, `rgba(${tint},0)`);
    g.fillStyle = cloud;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Long mulberry fibres.
  for (let i = 0; i < 130; i++) {
    g.strokeStyle = `rgba(130,102,62,${r.range(0.06, 0.18)})`;
    g.lineWidth = r.range(0.35, 0.8);
    const x = r() * 256, y = r() * 512, a = r() * 6.3, l = r.range(7, 22);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a + 0.7) * l * 0.6, y + Math.sin(a + 0.7) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  g.lineWidth = 1;
  for (let i = 0; i < 1400; i++) {
    g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(140,115,75,0.16)';
    const x = r() * 256, y = r() * 512, a = r() * 6.3, l = r.range(2, 11);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return colorTexture(c);
}

export function scrollTexture() {
  const r = rng(17);
  const [c, g] = canvas(256, 640);
  g.fillStyle = '#6d5a43';
  g.fillRect(0, 0, 256, 640);
  g.fillStyle = '#efe6cf';
  g.fillRect(24, 70, 208, 500);
  // An ink painting of far mountains and a pine.
  for (let layer = 0; layer < 3; layer++) {
    g.fillStyle = `rgba(35,38,40,${0.18 + layer * 0.2})`;
    g.beginPath();
    g.moveTo(24, 430 + layer * 38);
    for (let x = 24; x <= 232; x += 8) {
      const peak = Math.max(0, 1 - Math.abs(x - (150 - layer * 50)) / 90);
      g.lineTo(x, 420 + layer * 40 - peak * (170 - layer * 55) + noise2(x * 0.06, layer) * 14);
    }
    g.lineTo(232, 470 + layer * 38);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = 'rgba(25,22,18,0.85)';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(52, 540);
  g.bezierCurveTo(60, 470, 96, 450, 92, 360);
  g.stroke();
  for (let i = 0; i < 60; i++) {
    g.lineWidth = 1.5;
    const x = 92 + r.range(-34, 38), y = 365 + r.range(-24, 40);
    g.beginPath();
    g.moveTo(x - 13, y);
    g.lineTo(x + 13, y + r.range(-4, 4));
    g.stroke();
  }
  g.fillStyle = '#a63a2b';
  g.fillRect(182, 104, 22, 22);
  return colorTexture(c);
}

// Tileable slopes of a rippled surface, built from many small plane waves.
export function rippleTexture(size = 256) {
  const r = rng(404);
  const waves = [];
  while (waves.length < 56) {
    const kx = Math.round(r.range(-11, 11)), ky = Math.round(r.range(-11, 11));
    const k = Math.hypot(kx, ky);
    if (k < 2 || k > 12) continue;
    waves.push([kx, ky, Math.pow(k, -1.35), r() * Math.PI * 2]);
  }
  const data = new Float32Array(size * size * 2);
  let max = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sx = 0, sy = 0;
      for (const [kx, ky, a, p] of waves) {
        const c = Math.cos((2 * Math.PI * (kx * x + ky * y)) / size + p) * a;
        sx += c * kx;
        sy += c * ky;
      }
      const i = (y * size + x) * 2;
      data[i] = sx;
      data[i + 1] = sy;
      max = Math.max(max, Math.abs(sx), Math.abs(sy));
    }
  }
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.round(127.5 + (data[i * 2] / max) * 127);
    out[i * 4 + 1] = Math.round(127.5 + (data[i * 2 + 1] / max) * 127);
    out[i * 4 + 2] = 128;
    out[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Gaps in the canopy, used to project dappled sunlight. Tiles in both axes.
export function dappleTexture() {
  const size = 512;
  const paint = (seed, count, lo, hi) => {
    const r = rng(seed);
    const [c, g] = canvas(size, size);
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const x = r() * size, y = r() * size;
      const cluster = noise2((x / size) * 7, (y / size) * 7);
      if (cluster < -0.12) continue;
      const rad = r.range(lo, hi), a = r.range(0.22, 0.7);
      const ang = r() * 3.14, sq = r.range(0.5, 1);
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (x + ox < -hi || x + ox > size + hi || y + oy < -hi || y + oy > size + hi) continue;
          g.save();
          g.translate(x + ox, y + oy);
          g.rotate(ang);
          g.scale(1, sq);
          const grad = g.createRadialGradient(0, 0, 0, 0, 0, rad);
          grad.addColorStop(0, `rgba(255,255,255,${a})`);
          grad.addColorStop(0.6, `rgba(255,255,255,${a * 0.7})`);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = grad;
          g.fillRect(-rad, -rad, rad * 2, rad * 2);
          g.restore();
        }
      }
    }
    return g.getImageData(0, 0, size, size).data;
  };
  const a = paint(71, 1500, 6, 26);
  const b = paint(72, 2100, 4, 17);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = a[i * 4];
    out[i * 4 + 1] = b[i * 4];
    out[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
