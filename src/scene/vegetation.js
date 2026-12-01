// Japanese maples leaf by leaf, scanned ferns, moss and sorrel, sedge, clipped
// shrubs and the enclosing wood.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, standard, scanned, textured } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { rng, fbm2, noise2, smoothstep } from '../core/noise.js';
import { leftEdge, rightEdge, terrainHeight, shoreDist, keepClear, PATH, LANTERN, BOULDERS } from '../core/layout.js';
import { instanced, patches, within, rockGeometry, stoneMaterial } from './stones.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const col = (h) => new THREE.Color(h);

// base [x, z], trunk radius, then canopy pads as [x, y, z, radius].
const MAPLES = [
  { base: [-2.75, 2.5], trunk: 0.14, pads: [[-1.6, 1.38, 2.0, 0.7], [-2.3, 2.1, 3.4, 0.9], [-1.15, 2.05, 0.4, 0.72], [-3.2, 2.7, 1.5, 1.0], [-2.1, 1.3, 4.5, 0.62], [-3.4, 1.75, 4.2, 0.85], [-2.2, 2.9, -0.4, 0.8]] },
  { base: [2.85, -0.3], trunk: 0.13, pads: [[1.65, 1.62, -0.8, 0.75], [2.4, 2.5, 0.6, 1.0], [1.25, 2.4, -2.3, 0.75], [3.5, 2.0, -1.8, 0.9], [2.0, 1.28, 1.7, 0.58], [3.3, 3.0, -0.4, 0.85], [2.8, 1.5, 3.4, 0.7]] },
  { base: [-3.15, -6.7], trunk: 0.15, pads: [[-2.55, 1.65, -5.9, 0.72], [-3.1, 2.45, -7.7, 1.1], [-2.5, 2.35, -9.4, 0.78], [-3.8, 1.75, -5.4, 0.9], [-2.7, 3.25, -5.9, 0.95]] },
  { base: [-4.35, -12.1], trunk: 0.16, pads: [[-3.15, 1.85, -11.5, 0.95], [-3.8, 2.85, -13.1, 1.2], [-3.1, 1.35, -14.8, 0.8], [-4.6, 2.25, -10.3, 1.0], [-5.0, 3.6, -12.2, 1.2]] },
  { base: [8.7, -16.4], trunk: 0.18, pads: [[8.1, 3.7, -16.9, 1.35], [6.0, 4.9, -18.1, 1.4], [9.4, 4.1, -13.2, 1.4], [8.2, 2.5, -18.9, 1.2], [9.3, 2.3, -10.9, 1.1]] },
  { base: [7.1, -6.2], trunk: 0.14, pads: [[5.8, 2.3, -6.4, 0.95], [6.5, 3.2, -4.9, 1.3], [8.1, 2.6, -8.2, 1.2], [5.0, 1.55, -3.8, 0.8], [8.4, 3.8, -5.8, 1.2]] },
  // This one leans over the near bank and hides the tea house until the glide has passed the bridge.
  {
    base: [4.3, -3.1], trunk: 0.09,
    pads: [[2.75, 1.5, -3.25, 0.74], [3.35, 2.1, -3.9, 0.95], [2.3, 2.15, -3.7, 0.68], [3.9, 1.35, -2.8, 0.75], [4.2, 2.75, -3.4, 1.0], [2.9, 2.85, -4.3, 0.85],
      [2.4, 1.12, -3.55, 0.56], [3.55, 1.72, -3.45, 0.82], [2.55, 1.86, -3.05, 0.62], [3.6, 1.04, -3.6, 0.68], [2.05, 1.72, -3.95, 0.46], [2.12, 1.5, -3.5, 0.5], [1.98, 2.1, -3.3, 0.5], [3.1, 1.62, -3.75, 0.6]],
  },
  { base: [-4.0, -19.4], trunk: 0.16, pads: [[-2.5, 2.2, -19.0, 1.2], [-3.4, 3.4, -20.8, 1.4], [-1.5, 3.1, -22.6, 1.25], [-4.8, 2.6, -17.5, 1.1]] },
  { base: [2.4, -20.8], trunk: 0.16, pads: [[0.7, 2.5, -20.3, 1.1], [2.2, 3.7, -19.2, 1.2], [3.7, 2.7, -22.2, 1.25], [4.9, 4.2, -19.8, 1.3], [0.2, 4.2, -24.0, 1.5]] },
  { base: [3.4, 7.4], trunk: 0.14, pads: [[2.1, 2.0, 7.0, 1.0], [3.0, 3.1, 8.7, 1.2], [3.8, 1.75, 5.4, 0.9], [1.0, 3.2, 9.4, 1.2]] },
  { base: [-4.4, 8.0], trunk: 0.15, pads: [[-3.0, 2.3, 7.4, 1.1], [-4.0, 3.25, 9.4, 1.3], [-1.6, 3.4, 9.8, 1.2]] },
];

/** A tapering, slightly knotted limb with bark wrapped round it at true scale. */
function limb(points, r0, r1, segments, radial, flare = 0) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segments, false);
  const length = curve.getLength();
  const around = Math.max(1, Math.round((Math.PI * 2 * r0) / 0.42));
  const pos = [], uv = [], index = [];
  const c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, c);
    const radius = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      n.set(0, 0, 0).addScaledVector(frames.normals[i], Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      const knot = 1 + noise2(i * 0.7, (j % radial) * 1.7 + r0 * 50) * 0.16;
      // Buttress roots spread where a trunk meets the ground.
      const root = 1 + flare * Math.pow(Math.max(0, 1 - t * 4), 2) * (1 + 0.55 * Math.sin(a * 5 + r0 * 90));
      const k = radius * knot * root;
      pos.push(c.x + n.x * k, c.y + n.y * k, c.z + n.z * k);
      uv.push((j / radial) * around, (t * length) / 0.55);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

const upward = (geo) => {
  const n = geo.attributes.normal;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return geo;
};

// Move a geometry's unit UVs into one quarter of a 2x2 leaf atlas.
function intoCell(geo, cell) {
  const uv = geo.attributes.uv;
  const cx = cell % 2, cy = Math.floor(cell / 2);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / 2, (1 - cy + uv.getY(i)) / 2);
  return geo;
}

/**
 * One cupped maple leaf. Leaf space has the stalk junction at the origin and
 * the middle lobe reaching one unit along -z (matching process-assets.py).
 */
export function mapleLeafGeometry(cell, segments = 2) {
  const geo = new THREE.PlaneGeometry(1, 1, segments, segments);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const x = (u - 0.5) * 2, y = (v - 0.32) * 2;
    const h = 0.12 * x * x - 0.13 * Math.max(y, 0) ** 2 + 0.035 * Math.sin(x * 3.1 + y * 2);
    p.setXYZ(i, x, h, -y);
  }
  geo.computeVertexNormals();
  return intoCell(upward(geo), cell);
}

// A gently domed square card carrying a spray of leaves, lying flat.
function sprayCard(cell) {
  const geo = new THREE.PlaneGeometry(1, 1, 2, 2);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i), p.getZ(i));
    p.setY(i, 0.1 - d * d * 0.28);
  }
  geo.computeVertexNormals();
  return intoCell(geo, cell);
}

function createMaples(group) {
  const r = rng(501);
  const barkMat = textured(
    assets.tex.maplebark,
    { color: new THREE.Color().setRGB(1.35, 1.28, 1.12), normalScale: new THREE.Vector2(1.4, 1.4) },
    { moss: 0.42, gloss: 0.4, sway: { amp: 0.004, weight: 'clamp(position.y * 0.4, 0.0, 1.0)' } },
  );
  const wood = [];
  const leaves = [[], [], [], []];
  const tones = ['#ffffff', '#eaffd2', '#d4f2c0', '#fff7cc', '#c2e6b2', '#f3ffd9'].map(col);

  for (const tree of MAPLES) {
    const [bx, bz] = tree.base;
    const base = V(bx, terrainHeight(bx, bz) - 0.12, bz);
    const centre = tree.pads.reduce((s, p) => s.add(V(p[0], p[1], p[2])), V(0, 0, 0)).divideScalar(tree.pads.length);
    // Japanese maples often rise as two or three leaning stems.
    const forks = [0, 1].map((i) => V(
      base.x + (centre.x - base.x) * (0.18 + i * 0.22) + r.range(-0.3, 0.3),
      base.y + r.range(0.85, 1.35) + i * 0.35,
      base.z + (centre.z - base.z) * (0.18 + i * 0.22) + r.range(-0.4, 0.4),
    ));
    forks.forEach((fork, i) => {
      const a = base.clone().lerp(fork, 0.33).add(V(r.range(-0.14, 0.14), 0, r.range(-0.14, 0.14)));
      const b = base.clone().lerp(fork, 0.68).add(V(r.range(-0.16, 0.16), 0, r.range(-0.16, 0.16)));
      wood.push(limb([base, a, b, fork], tree.trunk * (i ? 0.82 : 1), tree.trunk * 0.55, 20, 14, 0.55));
    });
    for (const [px, py, pz, radius] of tree.pads) {
      const pad = V(px, py, pz);
      const from = forks[0].distanceTo(pad) < forks[1].distanceTo(pad) ? forks[0] : forks[1];
      const a = from.clone().lerp(pad, 0.34).add(V(r.range(-0.18, 0.18), (pad.y - from.y) * 0.1 + r.range(0, 0.18), r.range(-0.18, 0.18)));
      const b = from.clone().lerp(pad, 0.68).add(V(r.range(-0.14, 0.14), (pad.y - from.y) * 0.1 + r.range(-0.04, 0.16), r.range(-0.14, 0.14)));
      const end = pad.clone().add(V(0, -0.08, 0));
      wood.push(limb([from, a, b, end], tree.trunk * 0.48, 0.016, 18, 9));

      // Side shoots leave the bough at different points, and leaves gather
      // around their twig tips, leaving the gaps that let light through.
      const spine = new THREE.CatmullRomCurve3([from, a, b, end]);
      const shoots = Array.from({ length: 5 }, (_, i) => {
        const root = spine.getPointAt(0.5 + i * 0.11);
        const angle = i * 2.4 + r.range(-0.5, 0.5);
        const reach = radius * r.range(0.3, 0.55);
        const head = V(px + Math.cos(angle) * reach, py + r.range(-0.1, 0.1) * radius, pz + Math.sin(angle) * reach);
        const knee = root.clone().lerp(head, 0.5).add(V(r.range(-0.1, 0.1), r.range(0.0, 0.14), r.range(-0.1, 0.1)));
        wood.push(limb([root, knee, head], 0.013, 0.005, 8, 5));
        return head;
      });
      const tips = Math.max(11, Math.round(radius * radius * 30));
      const perTip = Math.round((radius * radius * 2150) / tips);
      const padTone = r();
      for (let t = 0; t < tips; t++) {
        const angle = t * 2.39996 + r.range(-0.45, 0.45);
        const d = Math.min(1, Math.sqrt((t + 0.6) / tips) * r.range(0.85, 1.12));
        const ragged = 1 + noise2(angle * 2.2, px * 3 + pz) * 0.32;
        const tip = V(
          px + Math.cos(angle) * d * radius * ragged * 0.95,
          py + (1 - d * d) * radius * 0.24 - d * d * radius * 0.1 + r.range(-0.15, 0.15) * radius,
          pz + Math.sin(angle) * d * radius * ragged * 0.95,
        );
        const shoot = shoots.reduce((best, s) => (s.distanceTo(tip) < best.distanceTo(tip) ? s : best));
        const bend = shoot.clone().lerp(tip, 0.5).add(V(r.range(-0.07, 0.07), r.range(-0.01, 0.09), r.range(-0.07, 0.07)));
        wood.push(limb([shoot, bend, tip], 0.0052, 0.0012, 6, 3));
        const out = V(tip.x - shoot.x, 0, tip.z - shoot.z).normalize();
        for (let i = 0; i < perTip; i++) {
          // Most blades cluster at the tip, the rest trail back along the twig.
          const along = r() < 0.7 ? 1 : r.range(0.45, 1);
          const centre = shoot.clone().lerp(tip, along);
          const spread = 0.07 + radius * 0.065;
          const la = r() * Math.PI * 2, ld = Math.pow(r(), 0.6) * spread * 1.5;
          const x = centre.x + Math.cos(la) * ld, z = centre.z + Math.sin(la) * ld;
          const y = centre.y + (bend.y - centre.y) * (1 - along) + r.range(-0.055, 0.045) - (ld / spread) * 0.022;
          // Each blade points away from its twig and droops a little.
          const dx = Math.cos(la) * 0.8 + out.x * 0.7, dz = Math.sin(la) * 0.8 + out.z * 0.7;
          const shade = Math.max(0.62, Math.min(1, 0.86 + (y - py) / (radius * 0.55)));
          const tone = tones[Math.floor((padTone * 0.55 + r() * 0.45) * tones.length) % tones.length];
          leaves[Math.floor(r() * 4)].push({
            x, y, z, s: r.range(0.04, 0.062),
            ry: Math.atan2(-dx, -dz) + r.range(-0.5, 0.5), rx: r.range(-0.62, 0.2), rz: r.range(-0.55, 0.55),
            color: tone.clone().multiplyScalar(shade),
          });
        }
      }
    }
  }
  const trunks = new THREE.Mesh(mergeGeometries(wood), barkMat);
  trunks.castShadow = trunks.receiveShadow = true;
  group.add(trunks);

  const { color, normal } = assets.leaves.maple;
  const leafMat = standard(
    { map: color, normalMap: normal, alphaTest: 0.45, side: THREE.DoubleSide, alphaToCoverage: true, roughness: 0.56, metalness: 0, envMapIntensity: 0.8 },
    { sway: { amp: 0.028, flutter: 0.0042 }, translucency: 1.15, coverage: true, gloss: 0.55 },
  );
  leaves.forEach((items, i) => group.add(patches(mapleLeafGeometry(i), leafMat, items, 6, { cast: true })));
}

// ---------------------------------------------------------------- scanned ferns
function createFerns(group) {
  const r = rng(700);
  const model = assets.models.fern_02;
  const mat = scanned(
    model,
    { color: '#e2ffd6', alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true, envMapIntensity: 0.8 },
    { sway: { amp: 0.018, flutter: 0.0016, weight: 'clamp(length(position.xz) * 2.4, 0.0, 1.0)' }, translucency: 0.85, coverage: true, gloss: 0.4 },
  );
  const items = model.parts.map(() => []);
  const tints = ['#ffffff', '#e8f8c8', '#cfe6bc', '#f4ffd6'].map(col);
  const place = (x, z, s) => {
    if (keepClear(x, z, s * 0.55)) return;
    if (shoreDist(x, z) < 0.07) return;
    const i = Math.floor(r() * model.parts.length);
    const size = model.parts[i].size;
    const k = (s * 2.1) / Math.max(size.x, size.z);
    items[i].push({
      x, z, y: terrainHeight(x, z) - 0.02, sx: k, sy: k * r.range(0.85, 1.35), sz: k, ry: r() * 6.3,
      rx: r.range(-0.12, 0.12), rz: r.range(-0.12, 0.12), color: r.pick(tints),
    });
  };
  for (const side of [-1, 1]) {
    for (let z = -27; z < 14; z += r.range(0.1, 0.32)) {
      const edge = side < 0 ? leftEdge(z) : rightEdge(z);
      const out = 0.1 + Math.pow(r(), 1.7) * 1.9;
      const near = out < 0.5;
      place(edge + side * out, z, r.range(near ? 0.14 : 0.22, near ? 0.32 : 0.52));
    }
  }
  for (let i = 0; i < 1000; i++) {
    const x = r.range(-11, 13.5), z = r.range(-25, 12);
    if (shoreDist(x, z) > 0.7 && fbm2(x * 0.8, z * 0.8, 2) > 0.02) place(x, z, r.range(0.22, 0.5));
  }
  for (const [dx, dz, s] of [[-0.42, 0.2, 0.24], [0.14, 0.48, 0.18], [0.42, -0.4, 0.28], [-0.2, -0.52, 0.2]]) place(LANTERN.x + dx + 0.06, LANTERN.z + dz, s);
  items.forEach((list, i) => list.length && group.add(patches(model.parts[i].geo, mat, list, 10)));
}

// ----------------------------------------------------------- moss, leaf by leaf
/** A cushion built from many scanned moss sprigs standing over a low mound. */
function mossClump(parts, seed, count, radius) {
  const r = rng(seed);
  const sprigs = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996, d = Math.sqrt((i + 0.5) / count) * r.range(0.85, 1.15);
    const part = parts[Math.floor(r() * parts.length)];
    const lean = d * d * 1.25 + r.range(-0.3, 0.3);
    e.set(Math.sin(a) * lean, r() * 6.3, -Math.cos(a) * lean, 'XZY');
    q.setFromEuler(e);
    const s = r.range(1.0, 1.75) * (1 - Math.min(1, d) * 0.25);
    m.compose(V(Math.cos(a) * d * radius, radius * 0.3 * Math.max(0, 1 - d * d) - 0.007, Math.sin(a) * d * radius), q, V(s * 1.15, s * r.range(0.5, 0.78), s * 1.15));
    sprigs.push(part.geo.clone().applyMatrix4(m));
  }
  const geo = mergeGeometries(sprigs);
  // Light the clump as one soft mound rather than hundreds of upright cards.
  const p = geo.attributes.position, n = geo.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) / radius * 0.75, 1, p.getZ(i) / radius * 0.75).normalize();
    v.set(v.x * 0.8 + n.getX(i) * 0.2, v.y * 0.8 + Math.abs(n.getY(i)) * 0.2, v.z * 0.8 + n.getZ(i) * 0.2).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

function createMoss(underlay) {
  const r = rng(800);
  const model = assets.models.moss_01;
  const mat = scanned(
    model,
    { color: new THREE.Color().setRGB(1.9, 2.1, 0.85), normalMap: null, roughnessMap: null, roughness: 1, alphaTest: 0.24, side: THREE.DoubleSide, alphaToCoverage: true, envMapIntensity: 1 },
    { translucency: 0.9, coverage: true, upright: true, gloss: 0.08 },
  );
  const clumps = [mossClump(model.parts, 810, 120, 0.085), mossClump(model.parts, 811, 96, 0.075), mossClump(model.parts, 812, 140, 0.095)];

  // The velvety mound the sprigs grow from, grained with the scanned crust.
  const moundMat = stoneMaterial(
    {
      scale: 4.2, tint: [4.6, 5.2, 3.4], saturation: 0.1, contrast: 1.15, normal: 1.7, rough: 1.2, gloss: 0.05,
      color: /* glsl */ `
        {
          float c = noise3(vWPos * 13.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.5, 1.3, 0.7), smoothstep(0.45, 0.8, c));
        }`,
    },
    { envMapIntensity: 0.9 },
  );

  const tones = ['#ffffff', '#d8f0a8', '#f4ffc4', '#c4e4a0'].map(col);
  const moundTones = ['#4a7010', '#628a18', '#3a5e0e', '#6f9420'].map(col);
  const sprigItems = [[], [], []], moundItems = [[], []];
  const cushion = (x, z, s, y = terrainHeight(x, z), mound = true) => {
    sprigItems[Math.floor(r() * 3)].push({
      x, z, y: y + 0.001, sx: s * r.range(0.85, 1.2), sy: s * r.range(0.7, 1.1), sz: s * r.range(0.85, 1.2), ry: r() * 6.3, color: r.pick(tones),
    });
    if (mound) {
      moundItems[Math.floor(r() * 2)].push({
        x: x + r.range(-0.02, 0.02) * s, z: z + r.range(-0.02, 0.02) * s, y: y - 0.012 * s,
        sx: 0.07 * s * r.range(0.8, 1.25), sy: 0.032 * s, sz: 0.07 * s * r.range(0.7, 1.15), ry: r() * 6.3, color: r.pick(moundTones),
      });
    }
  };
  const bank = (x, z, s) => {
    if (keepClear(x, z, -0.12) || shoreDist(x, z) < 0.05) return;
    cushion(x, z, s);
  };
  for (const side of [-1, 1]) {
    for (let z = -17; z < 10; z += r.range(0.025, 0.075)) {
      const edge = side < 0 ? leftEdge(z) : rightEdge(z);
      bank(edge + side * (0.06 + Math.pow(r(), 1.6) * 0.95), z, r.range(0.5, 1.55));
    }
  }
  // Soft drifts further back.
  for (let i = 0; i < 160; i++) {
    const x = r.range(-5.5, 7.5), z = r.range(-17, 8);
    for (let k = 0; k < 5; k++) bank(x + r.range(-0.2, 0.2), z + r.range(-0.2, 0.2), r.range(0.7, 1.7));
  }
  for (const [x, z] of PATH) {
    for (let i = 0; i < 12; i++) {
      const a = r() * 6.3, d = r.range(0.36, 0.6);
      bank(x + Math.cos(a) * d, z + Math.sin(a) * d, r.range(0.4, 0.95));
    }
  }
  // Caps of moss on the crowns of the greener boulders.
  for (const b of BOULDERS) {
    if (b.seed % 3 !== 1 || b.top < 0.08) continue;
    for (let i = 0; i < 9; i++) {
      const a = r() * 6.3, d = Math.sqrt(r()) * 0.42;
      const k = Math.sqrt(1 - d * d);
      cushion(b.x + Math.cos(a) * d * b.rx, b.z + Math.sin(a) * d * b.rz, r.range(0.3, 0.6), b.cy + b.ry * k * 1.01 - 0.008, false);
    }
  }
  sprigItems.forEach((list, i) => underlay.add(within(11, patches(clumps[i], mat, list, 3))));
  moundItems.forEach((list, i) => underlay.add(patches(rockGeometry(3, 820 + i, 0.42, 0.12), moundMat, list, 8)));
}

// Scanned wood sorrel carpeting the damp spots.
function createSorrel(underlay) {
  const r = rng(850);
  const model = assets.models.shrub_sorrel_01;
  const mat = scanned(
    model,
    { color: new THREE.Color().setRGB(1.35, 1.5, 1.2), alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true, envMapIntensity: 1 },
    { sway: { amp: 0.004, flutter: 0.001, weight: 'clamp(position.y * 14.0, 0.0, 1.0)' }, translucency: 1, coverage: true, upright: true, gloss: 0.25 },
  );
  const clumps = [0, 1].map((n) => {
    const q = rng(860 + n);
    const bits = [];
    const m = new THREE.Matrix4();
    for (let i = 0; i < 13; i++) {
      const part = model.parts[Math.floor(q() * 7)];
      const s = q.range(0.8, 1.5);
      m.makeRotationY(q() * 6.3).scale(V(s, s, s)).setPosition(q.range(-0.1, 0.1), -0.004, q.range(-0.1, 0.1));
      bits.push(part.geo.clone().applyMatrix4(m));
    }
    return mergeGeometries(bits);
  });
  const items = [[], []];
  const place = (x, z, s) => {
    if (keepClear(x, z, -0.05) || shoreDist(x, z) < 0.12) return;
    items[Math.floor(r() * 2)].push({ x, z, y: terrainHeight(x, z), s, ry: r() * 6.3 });
  };
  for (let i = 0; i < 70; i++) {
    const side = r() < 0.5 ? -1 : 1, z = r.range(-15, 8);
    const x = (side < 0 ? leftEdge(z) : rightEdge(z)) + side * r.range(0.25, 1.5);
    for (let k = 0; k < 3; k++) place(x + r.range(-0.2, 0.2), z + r.range(-0.2, 0.2), r.range(0.8, 1.35));
  }
  for (const [x, z] of PATH) for (let i = 0; i < 3; i++) place(x + r.range(-0.7, 0.7), z + r.range(-0.4, 0.4), r.range(0.7, 1.1));
  items.forEach((list, i) => underlay.add(within(13, patches(clumps[i], mat, list, 4))));
}

function createSedge(underlay) {
  const r = rng(900);
  const blades = [];
  for (let i = 0; i < 34; i++) {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 6);
    const p = geo.attributes.position;
    const h = r.range(0.55, 1), lean = r.range(0.2, 0.75), w = r.range(0.014, 0.027);
    for (let k = 0; k < p.count; k++) {
      const t = p.getY(k) + 0.5;
      p.setXYZ(k, p.getX(k) * w * (1 - t * 0.94), h * (t - lean * t * t * 0.55), lean * t * t * h);
    }
    geo.computeVertexNormals();
    geo.rotateY(r() * 6.3);
    geo.translate(r.range(-0.12, 0.12), 0, r.range(-0.12, 0.12));
    blades.push(geo);
  }
  const mat = standard(
    { color: '#ffffff', side: THREE.DoubleSide, roughness: 0.55, metalness: 0 },
    { sway: { amp: 0.026, flutter: 0.002, weight: 'clamp(position.y * 1.4, 0.0, 1.0)' }, translucency: 0.7, gloss: 0.3,
      color: 'diffuseColor.rgb *= (0.5 + 0.75 * smoothstep(0.0, 0.2, vWPos.y - 0.05)) * (0.8 + 0.4 * noise3(vWPos * vec3(260.0, 14.0, 260.0)));' },
  );
  const tones = ['#4d7a1c', '#679026', '#385f18'].map(col);
  const list = [];
  for (const side of [-1, 1]) {
    for (let z = -22; z < 13; z += r.range(0.12, 0.65)) {
      const edge = side < 0 ? leftEdge(z) : rightEdge(z);
      const x = edge + side * r.range(0.0, 0.3);
      if (keepClear(x, z, 0.05) || noise2(z * 0.9, side * 5) < -0.15) continue;
      list.push({ x, z, y: terrainHeight(x, z) - 0.02, s: r.range(0.14, 0.36), ry: r() * 6.3, color: r.pick(tones) });
    }
  }
  underlay.add(within(20, patches(mergeGeometries(blades), mat, list, 8)));
}

function createFoliageMass(group) {
  const r = rng(1000);
  /** Cards of photographed leaves, split between the four sprays of an atlas. */
  const make = (items, set, opts) => {
    const params = { map: set.color, normalMap: set.normal, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true };
    const material = opts.cheap
      ? patch(new THREE.MeshLambertMaterial(params), { sway: { amp: opts.amp, flutter: opts.flutter }, translucency: opts.translucency, coverage: true })
      : standard({ ...params, roughness: 0.75, metalness: 0, envMapIntensity: 0.75 }, { sway: { amp: opts.amp, flutter: opts.flutter }, translucency: opts.translucency, coverage: true, gloss: 0.3 });
    for (let cell = 0; cell < 4; cell++) {
      const list = items.filter((_, i) => i % 4 === cell);
      group.add(patches(sprayCard(cell), material, list, 12, { receive: opts.receive }));
    }
  };

  // Clipped azalea mounds around the house and along the path.
  const shrubs = [];
  const shrubTones = ['#e8ffd8', '#c8ecb4', '#fff8d2', '#aed8a0'].map(col);
  const MOUNDS = [
    [4.15, -6.25, 0.42], [4.5, -7.2, 0.58], [4.1, -8.35, 0.36], [5.3, -8.6, 0.55], [6.9, -9.8, 0.62], [7.35, -11.3, 0.7],
    [7.1, -13.3, 0.55], [6.4, -15.7, 0.65], [4.6, -15.95, 0.45], [3.35, -16.4, 0.55], [-2.9, -3.2, 0.45], [-3.2, -1.5, 0.35],
    [3.15, -3.95, 0.66], [4.35, -4.2, 0.8],
    [-3.0, -10.4, 0.55], [-3.6, -15.9, 0.6], [3.0, 3.9, 0.45], [-2.7, 6.0, 0.5], [3.5, -3.3, 0.5], [-3.1, 0.7, 0.3],
  ];
  for (const [x, z, radius] of MOUNDS) {
    const y = terrainHeight(x, z);
    const tone = r.pick(shrubTones);
    for (let i = 0; i < radius * radius * 640; i++) {
      const a = r() * 6.2832, up = r(), flat = Math.sqrt(1 - up * up), k = r.range(0.8, 1.04);
      shrubs.push({
        x: x + Math.cos(a) * flat * radius * k, z: z + Math.sin(a) * flat * radius * k, y: y + up * radius * 0.72 * k,
        s: r.range(0.1, 0.18), ry: r() * 6.3,
        rx: Math.sin(a) * flat * 0.9 + r.range(-0.35, 0.35), rz: -Math.cos(a) * flat * 0.9 + r.range(-0.35, 0.35),
        color: tone.clone().multiplyScalar(0.7 + up * 0.35),
      });
    }
  }
  make(shrubs, assets.leaves.shrub, { amp: 0.006, flutter: 0.0025, translucency: 0.5, receive: true });

  // The surrounding wood, dense enough to frame the photographed forest beyond.
  const mass = [], under = [];
  const far = ['#c4e4b0', '#a4cc98', '#dcf0b8', '#8cb890', '#f0f8c4', '#a8d0a4'].map(col);
  const inGarden = (x, z) => x > -5.4 && x < 8.6 && z > -22.5 && z < 10.5;
  let placed = 0;
  while (placed < 440) {
    const x = r.range(-17, 18), z = r.range(-36, 19);
    if (inGarden(x, z)) continue;
    placed++;
    const ground = terrainHeight(x, z);
    const cy = ground + Math.pow(r(), 1.25) * 6.2 + 0.4;
    const tone = r.pick(far);
    const spread = r.range(0.7, 1.5);
    for (let i = 0; i < 11; i++) {
      mass.push({
        x: x + r.range(-1, 1) * spread, y: cy + r.range(-0.5, 0.5) * spread, z: z + r.range(-1, 1) * spread,
        s: r.range(0.65, 1.3), ry: r() * 6.3, rx: r.range(-0.9, 0.9), rz: r.range(-0.9, 0.9), color: tone,
      });
    }
  }
  // A high canopy so the cedar trunks vanish into leaves rather than bare sky.
  let high = 0;
  while (high < 220) {
    const x = r.range(-17, 18), z = r.range(-35, 16);
    if (x > -6.5 && x < 10 && z > -20 && z < 10) continue;
    high++;
    const cy = r.range(5.2, 9.8);
    const tone = r.pick(far);
    for (let i = 0; i < 9; i++) {
      mass.push({
        x: x + r.range(-1.6, 1.6), y: cy + r.range(-0.9, 0.9), z: z + r.range(-1.6, 1.6),
        s: r.range(1.0, 1.9), ry: r() * 6.3, rx: r.range(-1.1, 1.1), rz: r.range(-1.1, 1.1), color: tone,
      });
    }
  }
  // Boughs closing the view far downstream and far upstream.
  for (const [zNear, zFar, count] of [[11.5, 17, 90], [-27, -33, 45]]) {
    for (let n = 0; n < count; n++) {
      const x = r.range(-6.5, 6.5), z = r.range(Math.min(zNear, zFar), Math.max(zNear, zFar));
      const cy = Math.max(0, terrainHeight(x, z)) + Math.pow(r(), 1.2) * 4.6 + 0.55;
      const tone = r.pick(far);
      for (let i = 0; i < 10; i++) {
        mass.push({
          x: x + r.range(-0.9, 0.9), y: cy + r.range(-0.45, 0.45), z: z + r.range(-0.9, 0.9),
          s: r.range(0.55, 1.1), ry: r() * 6.3, rx: r.range(-1.1, 1.1), rz: r.range(-1.1, 1.1), color: tone,
        });
      }
    }
  }
  // Waist-high undergrowth filling the middle distance.
  for (let i = 0; i < 1500; i++) {
    const x = r.range(-11, 14.5), z = r.range(-28, 13);
    const bank = shoreDist(x, z);
    if (bank < 1.15 || keepClear(x, z, 0.75)) continue;
    if (x > 1.6 && x < 8.2 && z > -16.5 && z < -3.5) continue;
    const y = terrainHeight(x, z);
    const tone = r.pick(far);
    const size = smoothstep(1.2, 3.5, bank);
    for (let k = 0; k < 8; k++) {
      under.push({
        x: x + r.range(-0.4, 0.4), y: y + r.range(0.05, 0.25 + size * 0.75), z: z + r.range(-0.4, 0.4),
        s: r.range(0.2, 0.3 + size * 0.34), ry: r() * 6.3, rx: r.range(-0.7, 0.7), rz: r.range(-0.7, 0.7), color: tone,
      });
    }
  }
  make(mass, assets.leaves.spray, { amp: 0.05, flutter: 0.006, translucency: 0.8, receive: false, cheap: true });
  make(under, assets.leaves.shrub, { amp: 0.016, flutter: 0.004, translucency: 0.6, receive: true });

  // Cedar trunks standing back among the leaves, mossed about their feet.
  const bark = textured(
    assets.tex.cedarbark,
    { color: '#ffffff', normalScale: new THREE.Vector2(1.5, 1.5) },
    {
      vertexPars: 'varying float vFoot;',
      vertex: 'vFoot = position.y;',
      fragmentPars: 'varying float vFoot;',
      color: /* glsl */ `
        {
          float n = noise3(vWPos * 5.0) * 0.65 + noise3(vWPos * 19.0) * 0.35;
          float cover = smoothstep(0.55, 0.78, n + (0.2 - vFoot) * 1.1);
          vec3 green = mix(vec3(0.03, 0.07, 0.006), vec3(0.14, 0.22, 0.02), noise3(vWPos * 60.0));
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.35 + 0.5 * noise3(vWPos * 1.7)), green, cover);
        }`,
    },
  );
  // A trunk that spreads into roots at the ground.
  const trunkGeo = new THREE.CylinderGeometry(0.62, 1, 1, 20, 24, true);
  const uv = trunkGeo.attributes.uv, tp = trunkGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 4.5);
    const y = tp.getY(i) + 0.5;
    const a = Math.atan2(tp.getX(i), tp.getZ(i));
    const flare = 1 + Math.pow(Math.max(0, 1 - y * 9), 2) * (0.75 + 0.35 * Math.sin(a * 5));
    const ridge = 1 + Math.sin(a * 11 + y * 7) * 0.025;
    tp.setXYZ(i, tp.getX(i) * flare * ridge, y, tp.getZ(i) * flare * ridge);
  }
  trunkGeo.computeVertexNormals();
  const barkTones = ['#ffffff', '#d4ccc0', '#f2e2d4', '#c2c0b4'].map(col);
  const trunks = [];
  while (trunks.length < 125) {
    const x = r.range(-15, 16), z = r.range(-32, 17);
    if (inGarden(x, z) || Math.abs(x - 0.2) < 2.4) continue;
    const s = r.range(0.07, 0.24);
    trunks.push({ x, z, y: terrainHeight(x, z) - 0.2, sx: s, sy: r.range(5, 9.5), sz: s, ry: r() * 6.3, rz: r.range(-0.07, 0.07), rx: r.range(-0.05, 0.05), color: r.pick(barkTones) });
  }
  group.add(instanced(trunkGeo, bark, trunks, { cast: false }));
}

export function createVegetation() {
  const group = new THREE.Group();
  const underlay = new THREE.Group(); // low growth that the mirror can skip
  createMaples(group);
  createFerns(group);
  createMoss(underlay);
  createSorrel(underlay);
  createSedge(underlay);
  createFoliageMass(group);
  return { group, underlay };
}
