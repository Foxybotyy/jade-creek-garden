// The map of the garden. Units are metres, water sits at y = 0,
// downstream is +z, and the tea house stands on the right (+x) bank.
import { curve1D, fbm2, noise2, smoothstep, lerp, clamp } from './noise.js';

export const leftEdge = curve1D([
  [-36, -1.6], [-28, -2.8], [-22, -3.4], [-18, -3.2], [-15, -2.8], [-13, -2.6], [-11, -2.4], [-9, -2.1],
  [-7, -1.7], [-5, -1.5], [-3, -1.55], [0, -1.4], [3, -1.5], [6, -1.65], [12, -1.9], [18, -2.1],
]);
export const rightEdge = curve1D([
  [-36, -0.2], [-28, -0.4], [-22, 0.2], [-18, 1.45], [-15, 2.35], [-13, 2.66], [-11, 2.66], [-9, 2.4],
  [-7, 1.72], [-5, 1.42], [-3, 1.38], [0, 1.5], [3, 1.45], [6, 1.6], [12, 1.8], [18, 2.0],
]);

// How deep the middle of the creek runs. The pool in front of the tea house
// thins into shallows so window reflections can break apart there.
const depthProfile = curve1D([
  [-36, 0.28], [-20, 0.3], [-15, 0.22], [-12, 0.15], [-10, 0.11], [-8, 0.19], [-5, 0.3],
  [-3, 0.27], [0, 0.21], [3, 0.23], [6, 0.26], [18, 0.28],
]);

/** Signed distance to the waterline: negative in the water, positive on the bank. */
export function shoreDist(x, z) {
  const d = Math.max(leftEdge(z) - x, x - rightEdge(z));
  return d + fbm2(x * 1.4, z * 1.4, 3) * 0.2 + noise2(x * 4.5, z * 4.5) * 0.035;
}

export const GROUND_Y = 0.43;

function terraceMask(x, z) {
  const mx = smoothstep(1.9, 2.7, x) * (1 - smoothstep(8.2, 9.8, x));
  const mz = smoothstep(-17.2, -15.8, z) * (1 - smoothstep(-5.2, -3.8, z));
  return mx * mz;
}

export function terrainHeight(x, z) {
  const d = shoreDist(x, z);
  if (d < 0) {
    const t = smoothstep(0, 0.9, -d);
    let h = -depthProfile(z) * t - 0.014 * smoothstep(0, 0.08, -d);
    h += fbm2(x * 2.4, z * 2.4, 3) * 0.05 * t;
    return Math.min(h, -0.001);
  }
  let h = 0.24 * smoothstep(0, 0.34, d) + 0.17 * smoothstep(0.25, 1.7, d);
  h += fbm2(x * 0.9 + 4, z * 0.9, 3) * 0.16 * smoothstep(0.1, 0.9, d);
  const far = Math.max(0, d - 4.2);
  h += Math.min(far * far * 0.045, 3.6) * (0.8 + 0.4 * fbm2(x * 0.18, z * 0.18, 2));
  h += smoothstep(-21, -33, z) * 2.4 * smoothstep(0, 1.6, d);
  const flat = terraceMask(x, z) * smoothstep(0.15, 0.7, d);
  h = lerp(h, GROUND_Y + noise2(x * 2, z * 2) * 0.012, flat);
  return Math.max(h, 0.002);
}

// Boulders in the stream. `top` is the height of the crown above the water.
function boulder(x, z, rx, rz, top, rot, seed) {
  const bottom = Math.min(terrainHeight(x, z) - 0.08, top - 0.16);
  const cy = (top + bottom) / 2;
  const ry = (top - bottom) / 2;
  const k = Math.sqrt(Math.max(0, 1 - (cy / ry) ** 2));
  const radius = ((rx + rz) / 2) * (top > 0 ? Math.max(k, 0.45) : 0.35);
  return { x, z, rx, rz, ry, cy, top, rot, seed, radius };
}

export const BOULDERS = [
  boulder(-0.62, 3.15, 0.34, 0.27, 0.15, 0.4, 1),
  boulder(0.78, 2.25, 0.42, 0.35, 0.22, -0.7, 2),
  boulder(0.46, 3.82, 0.15, 0.18, 0.115, 1.1, 3),
  boulder(-1.05, 1.15, 0.26, 0.3, 0.13, 0.2, 4),
  boulder(0.36, 0.55, 0.25, 0.22, 0.095, 2.0, 5),
  boulder(1.08, -1.25, 0.33, 0.38, 0.2, 0.9, 6),
  boulder(-0.86, -2.3, 0.46, 0.4, 0.27, -0.3, 7),
  boulder(0.82, -3.75, 0.27, 0.24, 0.12, 0.5, 8),
  boulder(-1.12, -5.45, 0.3, 0.34, 0.17, 1.4, 9),
  boulder(-1.45, -8.4, 0.52, 0.45, 0.3, 0.6, 10),
  boulder(0.35, -9.7, 0.24, 0.2, 0.065, -1.0, 11),
  boulder(1.25, -10.9, 0.14, 0.16, 0.035, 0.3, 12),
  boulder(-0.55, -12.3, 0.36, 0.3, 0.14, 0.8, 13),
  boulder(-1.95, -13.8, 0.48, 0.5, 0.31, 2.2, 14),
  boulder(-1.0, -17.2, 0.55, 0.46, 0.3, -0.2, 15),
  boulder(-1.9, -20.4, 0.5, 0.55, 0.35, 1.0, 16),
  boulder(-0.3, 6.9, 0.24, 0.27, 0.12, 0.4, 17),
  boulder(0.98, 4.85, 0.3, 0.34, 0.17, -0.5, 18),
];

function baseFlow(x, z, d) {
  const c0 = (leftEdge(z - 0.6) + rightEdge(z - 0.6)) / 2;
  const c1 = (leftEdge(z + 0.6) + rightEdge(z + 0.6)) / 2;
  const tx = (c1 - c0) / 1.2;
  const len = Math.hypot(tx, 1);
  const speed = 0.09 + 0.27 * smoothstep(0, 0.85, -d);
  return [(tx / len) * speed, speed / len];
}

/** Surface current at a point: velocity plus how churned the water is. */
export function flowAt(x, z) {
  const d = shoreDist(x, z);
  const [bx, bz] = baseFlow(x, z, d);
  let vx = bx, vz = bz, turb = 0;
  const bl = Math.hypot(bx, bz);
  const ux = bx / bl, uz = bz / bl;
  for (const b of BOULDERS) {
    const px = x - b.x, pz = z - b.z;
    const R = b.radius * 1.05;
    const r2 = px * px + pz * pz;
    if (r2 > 4) continue;
    const r = Math.sqrt(r2) || 1e-4;
    const nx = px / r, nz = pz / r;
    const strength = b.top > 0 ? 1 : 0.4;
    const q = Math.min(1, (R * R) / r2) * strength;
    const vn = bx * nx + bz * nz;
    vx -= q * (2 * vn * nx - bx);
    vz -= q * (2 * vn * nz - bz);
    const along = px * ux + pz * uz;
    const perp = Math.abs(px * uz - pz * ux);
    if (along > 0) {
      const w = Math.exp(-along / (R * 3.6)) * Math.exp(-((perp / (R * 1.05)) ** 2)) * strength;
      turb += w * 0.9;
      vx *= 1 - 0.55 * w;
      vz *= 1 - 0.55 * w;
    }
    turb += Math.exp(-(((r - R) / 0.12) ** 2)) * 0.45 * strength;
  }
  return { x: vx, z: vz, turb: clamp(turb, 0, 1), shore: d };
}

export const BRIDGE = {
  z: -5.0,
  halfWidth: 0.56,
  halfSpan: 2.3,
  deckY: (x) => 0.52 + 0.2 * Math.max(0, 1 - (x / 2.3) ** 2),
};

export const TEAHOUSE = {
  x0: 3.6, x1: 6.35,       // walls: creek side, back
  z0: -14.4, z1: -10.35,   // walls: upstream side, downstream side
  floorY: 0.8,
  wallTop: 2.55,
  verandaX: 2.66,          // outer edge, creek side
  verandaZ: -9.42,         // outer edge, downstream side
};

export const LANTERN = { x: 2.74, z: -8.3 };

// Stepping stones from the foot of the bridge to the shoe stone.
export const PATH = [
  [2.42, -5.05], [2.7, -5.62], [3.06, -6.12], [3.14, -6.76], [3.36, -7.34],
  [3.22, -7.96], [3.3, -8.55], [3.05, -9.02],
];

export function pathDist(x, z) {
  let best = 1e9;
  for (const [px, pz] of PATH) best = Math.min(best, Math.hypot(x - px, z - pz));
  return best;
}

/** True where nothing should grow (buildings, bridge ends, path). */
export function keepClear(x, z, margin = 0) {
  const t = TEAHOUSE;
  if (x > t.verandaX - 0.12 - margin && x < t.x1 + 0.35 + margin && z > t.z0 - 0.3 - margin && z < t.verandaZ + 0.2 + margin) return true;
  if (Math.abs(z - BRIDGE.z) < BRIDGE.halfWidth + 0.1 + margin && Math.abs(x) < BRIDGE.halfSpan + 0.25 + margin) return true;
  if (pathDist(x, z) < 0.34 + margin) return true;
  if (Math.hypot(x - LANTERN.x, z - LANTERN.z) < 0.36 + margin) return true;
  return false;
}
