import * as THREE from 'three';
import { vec3, float, mix, dot } from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { standard, scanned } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { rng, fbm2, noise3, smoothstep } from '../core/noise.js';
import { BOULDERS, PATH, leftEdge, rightEdge, terrainHeight, shoreDist, keepClear } from '../core/layout.js';

/** A water-worn rock: a unit sphere pushed around by smooth noise. */
export function rockGeometry(detail, seed, amp = 0.2, fine = 0.025) {
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = noise3(v.x * 1.25 + seed * 7.1, v.y * 1.25, v.z * 1.25 - seed * 3.3);
    const b = noise3(v.x * 3.4 - seed, v.y * 3.4 + seed, v.z * 3.4);
    const c = noise3(v.x * 8 + seed, v.y * 8, v.z * 8);
    v.multiplyScalar(1 + a * amp + b * amp * 0.28 + c * fine);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

const dummy = new THREE.Object3D();

export function instanced(geo, mat, items, { cast = false, receive = true } = {}) {
  // Each instance's origin, which the wind and the stone mapping key off. The
  // vertex data itself is shared between all the patches that use a shape.
  const own = new THREE.BufferGeometry();
  own.index = geo.index;
  Object.assign(own.attributes, geo.attributes);
  const anchor = new Float32Array(items.length * 3);
  items.forEach((it, i) => anchor.set([it.x, it.y, it.z], i * 3));
  own.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchor, 3));
  const mesh = new THREE.InstancedMesh(own, mat, items.length);
  items.forEach((it, i) => {
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
    dummy.scale.set(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color) mesh.setColorAt(i, it.color);
  });
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Marks small detail to be skipped when it is further than `reach` metres away. */
export function within(reach, group) {
  for (const mesh of group.children) mesh.userData.reach = reach;
  return group;
}

/** Instances split into square patches, so off-screen patches are skipped. */
export function patches(geo, mat, items, size, opts) {
  const cells = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.x / size)},${Math.floor(item.z / size)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(item);
  }
  const group = new THREE.Group();
  for (const list of cells.values()) group.add(instanced(geo, mat, list, opts));
  return group;
}

/** Granite with lichen, wrapped onto any shape from the scanned rock face. */
export function stoneMaterial({ scale = 0.9, tint = [1.6, 1.55, 1.45], saturation = 0.35, contrast = 1, normal = 0.9, rough = 0.95, ...opts } = {}, params = {}) {
  return standard(
    { roughness: 1, metalness: 0, ...params },
    { triplanar: { set: assets.tex.lichen, scale, tint, saturation, contrast, normal, rough }, ...opts },
  );
}

export function createStones() {
  const group = new THREE.Group();
  const underwater = new THREE.Group(); // skipped by the reflection pass
  const r = rng(2024);

  // The smooth pale boulders that part the current.
  const pale = stoneMaterial({ scale: 0.85, tint: [1.9, 1.82, 1.68], saturation: 0.24, contrast: 0.72, normal: 0.6, wet: true, moss: 0.12 });
  const paleMossy = stoneMaterial({ scale: 0.85, tint: [1.65, 1.58, 1.44], saturation: 0.3, contrast: 0.82, normal: 0.75, wet: true, moss: 0.42 });
  for (const b of BOULDERS) {
    const mesh = new THREE.Mesh(rockGeometry(12, b.seed, 0.13, 0.016), b.seed % 3 === 1 ? paleMossy : pale);
    mesh.position.set(b.x, b.cy, b.z);
    mesh.scale.set(b.rx, b.ry, b.rz);
    mesh.rotation.y = b.rot;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Scanned, moss-grown rocks holding the banks.
  const banks = [
    { model: assets.models.rock_moss_set_02, weight: 0.68, color: '#e8e8e0', saturation: 0.75 },
    { model: assets.models.rock_moss_set_01, weight: 0.32, color: '#cfd0c2', saturation: 0.5 },
  ];
  const variants = banks.flatMap(({ model, weight, color, saturation }) => {
    const mat = scanned(model, { color, roughness: 1 }, {
      wet: true,
      moss: 0.46,
      color: (c) => c.assign(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, float(saturation)).mul(1.2)),
    });
    return model.parts.map((part) => ({
      mat,
      geo: part.geo,
      size: part.size,
      weight: weight / model.parts.length,
      items: [],
    }));
  });
  const pickVariant = () => {
    let t = r();
    for (const v of variants) {
      t -= v.weight;
      if (t <= 0) return v;
    }
    return variants[0];
  };
  const tones = ['#ffffff', '#e4e6dc', '#cfd2c4', '#f4efe2'].map((c) => new THREE.Color(c));
  for (const side of [-1, 1]) {
    for (let z = -30; z < 15; z += r.range(0.12, 0.5)) {
      const edge = side < 0 ? leftEdge(z) : rightEdge(z);
      const out = r.range(-0.1, 0.28);
      const x = edge + side * out;
      const big = r() < 0.12;
      const s = big ? r.range(0.22, 0.38) : r.range(0.05, 0.19);
      if (keepClear(x, z, s * 0.4)) continue;
      const v = pickVariant();
      const k = (2 * s) / Math.max(v.size.x, v.size.z);
      const tall = r.range(0.85, 1.3);
      v.items.push({
        x, z, y: terrainHeight(x, z) - v.size.y * k * tall * 0.28,
        sx: k, sy: k * tall, sz: k, ry: r() * 6.3, rx: r.range(-0.12, 0.12), color: r.pick(tones),
      });
    }
  }
  for (const v of variants) if (v.items.length) group.add(patches(v.geo, v.mat, v.items, 24, { cast: true }));

  // Loose pebbles over the scanned gravel bed, coloured like the river stones in it.
  const palette = ['#bfb4a2', '#8f8a86', '#77706f', '#d8d0c0', '#a67e5c', '#8a6e66', '#9b9a92', '#e8e2d4', '#5e5a57', '#9d6a4e', '#a89f8c', '#7d8478']
    .map((c) => new THREE.Color(c));
  const pebbleMat = stoneMaterial({ scale: 2.4, tint: [4.4, 4.15, 3.8], saturation: 0.04, contrast: 0.5, normal: 0.35, rough: 0.72, wet: true });
  const fine = [[], [], [], []], coarse = [[], [], []];
  const scatter = (zMin, zMax, step, sizeScale) => {
    for (let z = zMin; z < zMax; z += step) {
      for (let x = leftEdge(z) - 0.15; x < rightEdge(z) + 0.15; x += step) {
        const px = x + r.range(-0.55, 0.55) * step, pz = z + r.range(-0.55, 0.55) * step;
        const d = shoreDist(px, pz);
        if (d > 0.06) continue;
        // Gravel sorts itself into bars of larger and smaller stones.
        const bar = smoothstep(-0.3, 0.35, fbm2(px * 1.8, pz * 1.8, 2));
        const s = (0.012 + Math.pow(r(), 2.4) * 0.056 * (0.45 + bar)) * sizeScale;
        const item = {
          x: px, z: pz, y: terrainHeight(px, pz) + s * r.range(0.0, 0.24),
          sx: s * r.range(0.9, 1.5), sy: s * r.range(0.4, 0.68), sz: s * r.range(0.72, 1.15),
          ry: r() * 6.3, rx: r.range(-0.3, 0.3), rz: r.range(-0.3, 0.3),
          color: r.pick(palette),
        };
        const near = s > 0.022 && pz > -4 && pz < 7;
        const list = near ? fine : coarse;
        list[Math.floor(r() * list.length)].push(item);
      }
    }
  };
  scatter(-3.5, 6.6, 0.056, 0.82);
  scatter(-14, -3.5, 0.095, 1.05);
  scatter(-22, -14, 0.17, 1.6);
  scatter(6.6, 11, 0.13, 1.4);
  fine.forEach((items, i) => underwater.add(patches(rockGeometry(3, 80 + i, 0.2, 0.015), pebbleMat, items, 5.5)));
  // (Small stones further than this from the viewer are lost under the water anyway.)
  coarse.forEach((items, i) => underwater.add(within(15, patches(rockGeometry(1, 90 + i, 0.22, 0), pebbleMat, items, 8))));

  // Flat granite stepping stones, and the broad shoe stone below the veranda.
  const stepMat = stoneMaterial({ scale: 1.5, tint: [1.4, 1.35, 1.25], saturation: 0.35, moss: 0.2 });
  PATH.forEach(([x, z], i) => {
    const last = i === PATH.length - 1;
    const geo = rockGeometry(10, 130 + i, 0.14, 0.015);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) if (p.getY(k) > 0.42) p.setY(k, 0.42 + (p.getY(k) - 0.42) * 0.12);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, stepMat);
    const w = last ? 0.34 : r.range(0.23, 0.3);
    mesh.scale.set(w, last ? 0.15 : 0.075, w * r.range(0.75, 0.95));
    mesh.position.set(x, terrainHeight(x, z) + (last ? 0.06 : 0.008), z);
    mesh.rotation.y = r() * 6.3;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });

  return { group, underwater };
}
