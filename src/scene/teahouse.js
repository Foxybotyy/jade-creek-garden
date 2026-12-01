// A small raised tea house: timber frame, shoji screens, a shaded veranda and
// an irimoya (hip-and-gable) roof laid with grey kawara tiles.
import * as THREE from 'three';
import { standard, textured } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { shojiTexture, scrollTexture } from '../core/textures.js';
import { rng } from '../core/noise.js';
import { TEAHOUSE as T, terrainHeight } from '../core/layout.js';
import { createBuilder, BOARDS } from './builder.js';
import { rockGeometry, stoneMaterial } from './stones.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const ROOF = {
  cx: 4.8, cz: -12.05,
  L: 3.1,      // half length of the eaves, along the ridge (z)
  W: 2.5,      // half width of the eaves (x)
  Lg: 1.78,    // where the end gables stand
  sg: 0.52,    // height along the slope where the hip skirt meets the gable
  eave: 2.6, rise: 1.55, over: 0.22,
};

const profile = (s) => ROOF.eave + ROOF.rise * Math.pow(s, 1.38);
const lift = (c, s) => 0.2 * Math.pow(Math.min(1, Math.abs(c)), 4) * Math.pow(1 - Math.min(1, s / ROOF.sg), 2);
const hipU = (s) => ROOF.L - (ROOF.L - ROOF.Lg) * (s / ROOF.sg);
const longMax = (s, upper) => (upper ? ROOF.Lg + ROOF.over : hipU(s));
const longPoint = (side, u, s, um) => V(ROOF.cx + side * ROOF.W * (1 - s), profile(s) + lift(u / um, s), ROOF.cz + u);
const endMax = (s) => ROOF.W * (1 - s);
const endPoint = (side, v, s) => V(ROOF.cx + v, profile(s) + lift(v / endMax(s), s), ROOF.cz + side * hipU(s));

function surface(fn, s0, s1, nc = 36, ns = 14) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= ns; j++) {
    const s = s0 + ((s1 - s0) * j) / ns;
    for (let i = 0; i <= nc; i++) {
      const p = fn((i / nc) * 2 - 1, s);
      pos.push(p.x, p.y, p.z);
      uv.push(i / nc, s);
    }
  }
  for (let j = 0; j < ns; j++) {
    for (let i = 0; i < nc; i++) {
      const a = j * (nc + 1) + i, b = a + 1, c = a + nc + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  let sum = 0;
  for (let i = 0; i < n.count; i++) sum += n.getY(i);
  if (sum < 0) flip(geo);
  return geo;
}

function flip(geo) {
  const ix = geo.index.array;
  for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  geo.index.needsUpdate = true;
  geo.computeVertexNormals();
}

function createRoof(b, mats) {
  const group = new THREE.Group();
  const faces = [];
  for (const side of [-1, 1]) {
    faces.push(surface((c, s) => longPoint(side, c * longMax(s, false), s, longMax(s, false)), 0, ROOF.sg));
    faces.push(surface((c, s) => longPoint(side, c * longMax(s, true), s, longMax(s, true)), ROOF.sg, 1));
    faces.push(surface((c, s) => endPoint(side, c * endMax(s), s), 0, ROOF.sg));
  }
  for (const geo of faces) {
    const top = new THREE.Mesh(geo, mats.roofBase);
    top.castShadow = top.receiveShadow = true;
    const under = geo.clone();
    const board = under.attributes.uv;
    for (let i = 0; i < board.count; i++) board.setXY(i, board.getX(i) * 3.4, board.getY(i) * 1.5);
    under.translate(0, -0.085, 0);
    flip(under);
    group.add(top, new THREE.Mesh(under, mats.soffit));
  }

  // Rows of convex tiles running from the eaves to the ridge.
  const tiles = [], ends = [];
  const addRun = (point, inside, s0, s1, steps) => {
    for (let i = 0; i < steps; i++) {
      const a = s0 + ((s1 - s0) * i) / steps, c = s0 + ((s1 - s0) * (i + 1)) / steps;
      if (!inside((a + c) / 2)) continue;
      const p0 = point(a), p1 = point(c);
      tiles.push({ p0, p1, flat: point((a + c) / 2) });
      if (i === 0 && s0 === 0) ends.push({ p0, p1 });
    }
  };
  for (const side of [-1, 1]) {
    for (let u = -ROOF.L + 0.1; u <= ROOF.L - 0.09; u += 0.178) {
      const au = Math.abs(u);
      addRun((s) => longPoint(side, u, s, longMax(s, false)), (s) => au <= longMax(s, false) - 0.04, 0, ROOF.sg, 8);
      addRun((s) => longPoint(side, u, s, longMax(s, true)), (s) => au <= longMax(s, true) - 0.05, ROOF.sg, 1, 8);
    }
    for (let v = -ROOF.W + 0.1; v <= ROOF.W - 0.09; v += 0.178) {
      addRun((s) => endPoint(side, v, s), (s) => Math.abs(v) <= endMax(s) - 0.04, 0, ROOF.sg, 8);
    }
  }
  const barrel = new THREE.CylinderGeometry(0.043, 0.052, 1, 7, 1, true, Math.PI / 2, Math.PI);
  barrel.rotateX(Math.PI / 2);
  const tileMesh = new THREE.InstancedMesh(barrel, mats.tile, tiles.length);
  const r = rng(61);
  const m = new THREE.Matrix4(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), mid = new THREE.Vector3();
  const tone = new THREE.Color();
  const frameFor = (p0, p1) => {
    z.subVectors(p1, p0);
    const len = z.length();
    z.normalize();
    x.crossVectors(new THREE.Vector3(0, 1, 0), z).normalize();
    y.crossVectors(z, x).normalize();
    return len;
  };
  tiles.forEach((t, i) => {
    const len = frameFor(t.p0, t.p1);
    mid.addVectors(t.p0, t.p1).multiplyScalar(0.5).addScaledVector(y, 0.008);
    m.makeBasis(x, y, z.multiplyScalar(len * 1.1)).setPosition(mid);
    tileMesh.setMatrixAt(i, m);
    tone.setHSL(0.57 + r.range(-0.03, 0.03), r.range(0.03, 0.09), r.range(0.62, 0.9));
    tileMesh.setColorAt(i, tone);
  });
  tileMesh.castShadow = tileMesh.receiveShadow = true;
  group.add(tileMesh);

  const disc = new THREE.CylinderGeometry(0.058, 0.058, 0.03, 12);
  disc.rotateX(Math.PI / 2);
  const discMesh = new THREE.InstancedMesh(disc, mats.tileEnd, ends.length);
  ends.forEach((t, i) => {
    frameFor(t.p0, t.p1);
    mid.copy(t.p0).addScaledVector(y, 0.012).addScaledVector(z, -0.005);
    m.makeBasis(x, y, z).setPosition(mid);
    discMesh.setMatrixAt(i, m);
  });
  group.add(discMesh);

  // Ridge courses along the top, the hips and the gable edges.
  const tube = (points, radius, mat) => {
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 28, radius, 8, false), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.2, 10, 8), mats.tileEnd);
    knob.position.copy(points[0]);
    group.add(knob);
  };
  const top = profile(1);
  const ridgeLen = (ROOF.Lg + ROOF.over) * 2;
  b.box(mats.ridge, 0.25, 0.12, ridgeLen, ROOF.cx, top + 0.02, ROOF.cz);
  b.box(mats.ridgeLight, 0.28, 0.022, ridgeLen + 0.02, ROOF.cx, top + 0.09, ROOF.cz);
  b.box(mats.ridge, 0.19, 0.085, ridgeLen, ROOF.cx, top + 0.14, ROOF.cz);
  tube([V(ROOF.cx, top + 0.2, ROOF.cz - ridgeLen / 2), V(ROOF.cx, top + 0.19, ROOF.cz), V(ROOF.cx, top + 0.2, ROOF.cz + ridgeLen / 2)], 0.072, mats.tile2);
  const crest = new THREE.Shape();
  crest.moveTo(-0.2, -0.12);
  crest.lineTo(0.2, -0.12);
  crest.quadraticCurveTo(0.17, 0.08, 0.27, 0.25);
  crest.quadraticCurveTo(0.11, 0.2, 0.08, 0.27);
  crest.quadraticCurveTo(0, 0.37, -0.08, 0.27);
  crest.quadraticCurveTo(-0.11, 0.2, -0.27, 0.25);
  crest.quadraticCurveTo(-0.17, 0.08, -0.2, -0.12);
  for (const side of [-1, 1]) {
    const geo = new THREE.ExtrudeGeometry(crest, { depth: 0.08, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
    geo.translate(ROOF.cx, top + 0.06, ROOF.cz + side * (ridgeLen / 2) - 0.04);
    b.add(mats.ridge, geo);

    for (const sx of [-1, 1]) {
      const hip = [], edge = [];
      for (let i = 0; i <= 6; i++) {
        const s = (i / 6) * ROOF.sg;
        const p = endPoint(side, sx * endMax(s), s);
        p.y += 0.05;
        hip.push(p);
        const s2 = ROOF.sg + (i / 6) * (1 - ROOF.sg);
        const q = longPoint(sx, side * (ROOF.Lg + ROOF.over - 0.05), s2, longMax(s2, true));
        q.y += 0.055;
        edge.push(q);
      }
      tube(hip, 0.062, mats.tile2);
      tube(edge, 0.06, mats.tile2);
      // Barge boards under the gable edge.
      for (let i = 0; i < 6; i++) {
        const s0 = ROOF.sg + (i / 6) * (1 - ROOF.sg), s1 = ROOF.sg + ((i + 1) / 6) * (1 - ROOF.sg);
        const a = longPoint(sx, side * (ROOF.Lg + ROOF.over - 0.04), s0, 9), c = longPoint(sx, side * (ROOF.Lg + ROOF.over - 0.04), s1, 9);
        a.y -= 0.13;
        c.y -= 0.13;
        b.beam(mats.dark, a, c, 0.045, 0.14);
      }
    }

    // The gable face with its upright lattice.
    const gz = ROOF.cz + side * (ROOF.Lg - 0.03);
    const shape = new THREE.Shape();
    const half = endMax(ROOF.sg);
    shape.moveTo(ROOF.cx - half, profile(ROOF.sg) - 0.06);
    for (let i = 0; i <= 8; i++) {
      const s = ROOF.sg + (i / 8) * (1 - ROOF.sg);
      shape.lineTo(ROOF.cx - endMax(s), profile(s) - 0.05);
    }
    for (let i = 8; i >= 0; i--) {
      const s = ROOF.sg + (i / 8) * (1 - ROOF.sg);
      shape.lineTo(ROOF.cx + endMax(s), profile(s) - 0.05);
    }
    shape.lineTo(ROOF.cx + half, profile(ROOF.sg) - 0.06);
    const face = new THREE.ShapeGeometry(shape);
    face.translate(0, 0, gz);
    if (side < 0) flip(face);
    b.add(mats.soffit, face);
    for (let v = -half + 0.12; v < half; v += 0.13) {
      const s = 1 - Math.abs(v) / ROOF.W;
      const h = profile(s) - 0.09 - profile(ROOF.sg);
      if (h > 0.05) b.box(mats.dark, 0.028, h, 0.025, ROOF.cx + v, profile(ROOF.sg) + h / 2, gz + side * 0.02);
    }
    b.box(mats.dark, half * 2 + 0.1, 0.07, 0.06, ROOF.cx, profile(ROOF.sg) + 0.02, gz + side * 0.04);

    // Fascia boards and exposed rafters under the eaves.
    for (let i = 0; i < 14; i++) {
      const c0 = (i / 14) * 2 - 1, c1 = ((i + 1) / 14) * 2 - 1;
      for (const [a, c] of [
        [longPoint(side, c0 * ROOF.L, 0, ROOF.L), longPoint(side, c1 * ROOF.L, 0, ROOF.L)],
        [endPoint(side, c0 * ROOF.W, 0), endPoint(side, c1 * ROOF.W, 0)],
      ]) {
        a.y -= 0.055;
        c.y -= 0.055;
        b.beam(mats.dark, a, c, 0.04, 0.065);
      }
    }
    for (let u = -ROOF.L + 0.2; u < ROOF.L - 0.1; u += 0.29) {
      const a = longPoint(side, u, 0.012, longMax(0.012, false));
      const s = Math.min(0.34, ((ROOF.L - Math.abs(u)) / (ROOF.L - ROOF.Lg)) * ROOF.sg);
      if (s < 0.08) continue;
      const c = longPoint(side, u, s, longMax(s, false));
      a.y -= 0.12;
      c.y -= 0.12;
      b.beam(mats.timber, a, c, 0.05, 0.06);
    }
    for (let v = -ROOF.W + 0.2; v < ROOF.W - 0.1; v += 0.29) {
      const s = Math.min(0.34, 1 - Math.abs(v) / ROOF.W);
      if (s < 0.08) continue;
      const a = endPoint(side, v, 0.012), c = endPoint(side, v, s);
      a.y -= 0.12;
      c.y -= 0.12;
      b.beam(mats.timber, a, c, 0.05, 0.06);
    }
  }
  return group;
}

export function createTeahouse() {
  const paperTex = shojiTexture();
  const { darkplanks, plaster, rooftile, tatami } = assets.tex;
  const timber = (color, roughness = 0.95) => {
    const m = textured(darkplanks, { color, roughness, normalScale: new THREE.Vector2(1.2, 1.2) });
    m.userData = { boards: BOARDS.dark, bevel: 0.007 };
    return m;
  };
  // Earthen plaster, projected so walls of any shape share one grain.
  const earth = (tint, params = {}) => standard(
    { roughness: 1, ...params },
    { triplanar: { set: plaster, scale: 0.75, tint, saturation: 0.5, normal: 1.1 } },
  );
  // Fired kawara: dark silver clay, with the scan's weathering showing faintly.
  const kawara = (tint, params = {}, rough = 0.62) => standard(
    { roughness: 1, metalness: 0.28, ...params },
    { triplanar: { set: rooftile, scale: 0.62, tint, saturation: 0.1, contrast: 0.7, normal: 0.35, rough }, moss: 0.07 },
  );
  const floorSet = (texture) => {
    const t = texture.clone();
    t.repeat.set((T.x1 - T.x0) / 1.8, (T.z1 - T.z0) / 1.8);
    t.needsUpdate = true;
    return t;
  };

  const mats = {
    timber: timber('#c8ab97'),
    dark: timber('#947e70'),
    soffit: textured(darkplanks, { color: '#8c7566', roughness: 1, shadowSide: THREE.DoubleSide }),
    floor: timber('#ffd9b4', 0.52),
    plaster: earth([1.5, 1.28, 0.95]),
    paper: standard({ map: paperTex, color: '#f4e2c8', roughness: 0.95, emissive: '#ff9c42', emissiveMap: paperTex, emissiveIntensity: 0, side: THREE.DoubleSide }),
    paperDim: standard({ map: paperTex, color: '#e6d2b6', roughness: 0.95, emissive: '#ff8a30', emissiveMap: paperTex, emissiveIntensity: 0, side: THREE.DoubleSide }),
    lamp: standard({ map: paperTex, color: '#e8dcc0', roughness: 0.9, emissive: '#ffb257', emissiveMap: paperTex, emissiveIntensity: 0 }),
    inner: earth([1.0, 0.76, 0.48], { emissive: '#7a3d10', emissiveIntensity: 0 }),
    tatami: standard({
      map: floorSet(tatami.color), normalMap: floorSet(tatami.normal), roughnessMap: floorSet(tatami.arm),
      color: '#e4e8c0', emissive: '#4a2c08', emissiveIntensity: 0,
    }),
    scroll: standard({ map: scrollTexture(), roughness: 0.9, emissive: '#6b3d18', emissiveIntensity: 0 }),
    roofBase: kawara([0.5, 0.55, 0.62], { shadowSide: THREE.DoubleSide }),
    tile: kawara([1.0, 1.1, 1.22], { side: THREE.DoubleSide }, 0.55),
    tile2: kawara([0.86, 0.95, 1.06]),
    tileEnd: kawara([0.7, 0.77, 0.86]),
    ridge: kawara([0.62, 0.69, 0.78]),
    ridgeLight: earth([1.15, 1.18, 1.15]),
    stone: stoneMaterial({ scale: 1.4, tint: [1.35, 1.3, 1.2], moss: 0.3 }),
    cushion: standard({ color: '#1b2c55', roughness: 0.98 }, {
      color: 'diffuseColor.rgb *= 0.75 + 0.5 * noise3(vWPos * vec3(420.0, 90.0, 420.0));',
    }),
    clay: standard({ color: '#4d2f22', roughness: 0.36 }, { color: 'diffuseColor.rgb *= 0.7 + 0.6 * noise3(vWPos * 160.0);' }),
    celadon: standard({ color: '#9fb8a4', roughness: 0.2 }),
  };
  for (const key of ['paper', 'paperDim', 'lamp']) {
    mats[key].userData.noShadow = true;
    mats[key].userData.keepUV = true;
  }
  mats.tatami.userData.keepUV = true;

  const b = createBuilder();
  const r = rng(44);
  const fy = T.floorY;
  const post = (x, z, y0, y1, size = 0.115, mat = mats.timber) => b.box(mat, size, y1 - y0, size, x, (y0 + y1) / 2, z);

  // Footing stones and the stub posts that lift the floor off the damp ground.
  const stones = new THREE.Group();
  for (const x of [T.verandaX + 0.12, T.x0, (T.x0 + T.x1) / 2, T.x1]) {
    for (const z of [T.verandaZ - 0.12, T.z1, (T.z0 + T.z1) / 2, T.z0]) {
      const ground = terrainHeight(x, z);
      const mesh = new THREE.Mesh(rockGeometry(5, Math.floor(r() * 900), 0.18, 0.02), mats.stone);
      mesh.scale.set(0.15, 0.07, 0.15);
      mesh.position.set(x, ground + 0.025, z);
      mesh.castShadow = mesh.receiveShadow = true;
      stones.add(mesh);
      post(x, z, ground + 0.06, fy - 0.07, 0.095, mats.dark);
    }
  }
  b.span(mats.dark, T.x0 - 0.06, T.x1 + 0.06, fy - 0.12, fy - 0.01, T.z0 - 0.06, T.z1 + 0.06);

  // Veranda boards on the creek side and the downstream end.
  const boards = 6;
  const wx = (T.x0 - 0.06 - T.verandaX) / boards;
  for (let i = 0; i < boards; i++) {
    b.span(mats.floor, T.verandaX + i * wx + 0.005, T.verandaX + (i + 1) * wx - 0.004, fy - 0.05, fy + r.range(-0.002, 0.002), T.z0, T.verandaZ);
  }
  const wz = (T.verandaZ - T.z1 - 0.06) / boards;
  for (let i = 0; i < boards; i++) {
    b.span(mats.floor, T.x0 - 0.052, T.x1 + 0.06, fy - 0.05, fy + r.range(-0.002, 0.002), T.z1 + 0.06 + i * wz + 0.004, T.z1 + 0.06 + (i + 1) * wz - 0.004);
  }
  b.span(mats.dark, T.verandaX + 0.02, T.verandaX + 0.09, fy - 0.14, fy - 0.05, T.z0, T.verandaZ);
  b.span(mats.dark, T.verandaX + 0.02, T.x1 + 0.06, fy - 0.14, fy - 0.05, T.verandaZ - 0.09, T.verandaZ - 0.02);

  // Slender posts carrying the deep eaves.
  const eaveZ = T.verandaZ - 0.1, eaveX = T.verandaX + 0.1;
  for (const [x, z] of [[eaveX, eaveZ], [eaveX, -11.98], [eaveX, T.z0], [4.9, eaveZ], [T.x1, eaveZ]]) post(x, z, fy, 2.55, 0.082);
  b.span(mats.timber, eaveX - 0.05, eaveX + 0.05, 2.47, 2.58, T.z0 - 0.35, eaveZ + 0.2);
  b.span(mats.timber, eaveX - 0.2, T.x1 + 0.35, 2.47, 2.58, eaveZ - 0.05, eaveZ + 0.05);

  // ---- Walls ----
  const sill = fy, head = fy + 1.42, top = T.wallTop;

  // A shoji screen in the plane facing `axis`; (a0, a1) run along the wall.
  function shoji(axis, plane, out, a0, a1, mat) {
    const at = (a, y, d) => (axis === 'x' ? V(plane + out * d, y, a) : V(a, y, plane + out * d));
    const piece = (m, a, y, w, h, depth, d = 0) => {
      const p = at(a, y, d);
      b.box(m, axis === 'x' ? depth : w, h, axis === 'x' ? w : depth, p.x, p.y, p.z);
    };
    const mid = (a0 + a1) / 2, w = a1 - a0;
    const koshi = sill + 0.27;
    piece(mat, mid, (koshi + head) / 2, w - 0.05, head - koshi, 0.006);
    piece(mats.timber, mid, (sill + koshi) / 2, w - 0.04, koshi - sill, 0.022);
    for (const y of [sill + 0.018, koshi, head - 0.018]) piece(mats.dark, mid, y, w, 0.036, 0.034, 0.004);
    for (const a of [a0 + 0.018, a1 - 0.018]) piece(mats.dark, a, (sill + head) / 2, 0.036, head - sill, 0.036, 0.004);
    for (let i = 1; i < 4; i++) piece(mats.dark, a0 + (w * i) / 4, (koshi + head) / 2, 0.011, head - koshi, 0.014, 0.01);
    for (let i = 1; i < 6; i++) piece(mats.dark, mid, koshi + ((head - koshi) * i) / 6, w - 0.04, 0.011, 0.016, 0.01);
  }
  function transom(axis, plane, out, a0, a1) {
    const mid = (a0 + a1) / 2, w = a1 - a0;
    const put = (m, a, y, ww, h, depth, d = 0) => {
      if (axis === 'x') b.box(m, depth, h, ww, plane + out * d, y, a);
      else b.box(m, ww, h, depth, a, y, plane + out * d);
    };
    put(mats.paperDim, mid, (head + 0.07 + top - 0.04) / 2, w - 0.02, top - head - 0.11, 0.006);
    for (let i = 1; i < 11; i++) put(mats.dark, a0 + (w * i) / 11, (head + top) / 2, 0.012, top - head - 0.08, 0.018, 0.008);
    put(mats.timber, mid, head + 0.035, w, 0.075, 0.07, 0.006);
  }

  const creekBays = 4, bw = (T.z1 - T.z0) / creekBays;
  for (let i = 0; i <= creekBays; i++) post(T.x0, T.z0 + i * bw, fy, top + 0.05);
  for (let i = 0; i < creekBays; i++) {
    const a0 = T.z0 + i * bw + 0.055, a1 = T.z0 + (i + 1) * bw - 0.055;
    if (i === 2) {
      // Slid half open, so the lamp-lit room shows through.
      shoji('x', T.x0 + 0.05, -1, a0, a0 + (a1 - a0) * 0.46, mats.paperDim);
    } else shoji('x', T.x0, -1, a0, a1, i % 2 ? mats.paper : mats.paperDim);
    transom('x', T.x0, -1, a0, a1);
  }

  const x13 = T.x0 + (T.x1 - T.x0) / 3, x23 = T.x0 + ((T.x1 - T.x0) * 2) / 3;
  for (const x of [x13, x23, T.x1]) post(x, T.z1, fy, top + 0.05);
  shoji('z', T.z1, 1, T.x0 + 0.055, x13 - 0.055, mats.paper);
  shoji('z', T.z1, 1, x13 + 0.055, x23 - 0.055, mats.paperDim);
  transom('z', T.z1, 1, T.x0 + 0.055, x13 - 0.055);
  transom('z', T.z1, 1, x13 + 0.055, x23 - 0.055);
  // The round window.
  const mx = (x23 + T.x1) / 2, my = fy + 0.86;
  b.span(mats.plaster, x23 + 0.05, T.x1 - 0.05, fy, top, T.z1 - 0.06, T.z1);
  const moon = new THREE.CircleGeometry(0.31, 40);
  moon.translate(mx, my, T.z1 + 0.006);
  b.add(mats.paper, moon);
  const ring = new THREE.TorusGeometry(0.315, 0.026, 8, 48);
  ring.translate(mx, my, T.z1 + 0.014);
  b.add(mats.dark, ring);
  for (const o of [-0.15, 0.02, 0.19]) b.box(mats.dark, 0.012, 2 * Math.sqrt(0.31 ** 2 - o ** 2), 0.012, mx + o, my, T.z1 + 0.018);
  for (const o of [-0.1, 0.13]) b.box(mats.dark, 2 * Math.sqrt(0.31 ** 2 - o ** 2), 0.012, 0.012, mx, my + o, T.z1 + 0.018);

  // Plaster for the back and upstream walls, with a dark boarded skirt.
  b.span(mats.plaster, T.x1 - 0.03, T.x1 + 0.03, fy, top, T.z0, T.z1);
  b.span(mats.plaster, T.x0, T.x1, fy, top, T.z0 - 0.03, T.z0 + 0.03);
  b.span(mats.timber, T.x1 + 0.02, T.x1 + 0.05, fy, fy + 0.5, T.z0, T.z1);
  b.span(mats.timber, T.x0, T.x1, fy, fy + 0.5, T.z0 - 0.05, T.z0 - 0.02);
  for (let z = T.z0; z <= T.z1 + 0.01; z += bw) post(T.x1 + 0.01, z, fy, top + 0.05);
  for (const x of [x13, x23, T.x1]) post(x, T.z0 - 0.01, fy, top + 0.05);
  b.span(mats.paperDim, 4.35, 5.15, 1.55, 1.95, T.z0 - 0.04, T.z0 - 0.034);
  for (let x = 4.35; x <= 5.16; x += 0.1) b.box(mats.dark, 0.02, 0.46, 0.025, x, 1.75, T.z0 - 0.048);

  // Head beams, then plaster filling up to the underside of the roof.
  for (const x of [T.x0, T.x1]) b.span(mats.timber, x - 0.075, x + 0.075, top, top + 0.1, T.z0 - 0.1, T.z1 + 0.1);
  for (const z of [T.z0, T.z1]) b.span(mats.timber, T.x0 - 0.1, T.x1 + 0.1, top, top + 0.1, z - 0.07, z + 0.07);
  // The ceiling height at a point is the lower of the main slope and the hip skirt.
  const roofUnder = (x, z) => {
    const main = profile(1 - Math.abs(x - ROOF.cx) / ROOF.W);
    const u = Math.abs(z - ROOF.cz);
    const skirt = u > ROOF.Lg ? profile(((ROOF.L - u) / (ROOF.L - ROOF.Lg)) * ROOF.sg) : Infinity;
    return Math.max(top + 0.1, Math.min(main, skirt) - 0.1);
  };
  const gable = (axis, fixed, from, to) => {
    const shape = new THREE.Shape();
    shape.moveTo(from, top + 0.09);
    for (let i = 0; i <= 24; i++) {
      const a = from + ((to - from) * i) / 24;
      shape.lineTo(a, axis === 'x' ? roofUnder(fixed, a) : roofUnder(a, fixed));
    }
    shape.lineTo(to, top + 0.09);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    geo.translate(0, 0, -0.02);
    // For walls running along z, turn the shape so its x axis follows world z.
    if (axis === 'x') geo.applyMatrix4(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0)).setPosition(fixed, 0, 0));
    else geo.translate(0, 0, fixed);
    b.add(mats.plaster, geo);
  };
  for (const x of [T.x0, T.x1]) gable('x', x, T.z0, T.z1);
  for (const z of [T.z0, T.z1]) gable('z', z, T.x0, T.x1);

  // ---- Inside the room ----
  b.span(mats.tatami, T.x0 + 0.03, T.x1 - 0.04, fy - 0.012, fy + 0.006, T.z0 + 0.04, T.z1 - 0.04);
  for (const z of [-13.35, -12.35, -11.35]) b.span(mats.dark, T.x0 + 0.03, T.x1 - 0.04, fy + 0.004, fy + 0.009, z, z + 0.022);
  b.span(mats.inner, T.x1 - 0.07, T.x1 - 0.045, fy, top, T.z0 + 0.04, T.z1 - 0.07);
  b.span(mats.inner, T.x0 + 0.05, T.x1 - 0.05, fy, top, T.z0 + 0.045, T.z0 + 0.07);
  b.span(mats.inner, T.x0 + 1.2, T.x1 - 0.07, fy, top, T.z1 - 0.1, T.z1 - 0.075);
  const scroll = new THREE.PlaneGeometry(0.4, 1.0);
  scroll.rotateY(-Math.PI / 2);
  scroll.translate(T.x1 - 0.085, fy + 0.86, -11.7);
  b.add(mats.scroll, scroll);
  b.span(mats.timber, T.x1 - 0.5, T.x1 - 0.07, fy, fy + 0.08, -12.35, -11.1);
  // A paper floor lamp, a low table and a vase.
  b.box(mats.lamp, 0.19, 0.3, 0.19, 4.5, fy + 0.2, -11.3);
  for (const dx of [-0.1, 0.1]) for (const dz of [-0.1, 0.1]) b.box(mats.dark, 0.018, 0.4, 0.018, 4.5 + dx, fy + 0.2, -11.3 + dz);
  b.box(mats.dark, 0.23, 0.02, 0.23, 4.5, fy + 0.36, -11.3);
  b.box(mats.floor, 0.5, 0.035, 0.66, 4.55, fy + 0.2, -12.1);
  for (const dx of [-0.2, 0.2]) for (const dz of [-0.28, 0.28]) b.box(mats.dark, 0.04, 0.19, 0.04, 4.55 + dx, fy + 0.095, -12.1 + dz);

  const lathe = (profilePts, mat, x, y, z) => {
    const geo = new THREE.LatheGeometry(profilePts.map(([a, c]) => new THREE.Vector2(a, c)), 24);
    geo.translate(x, y, z);
    b.add(mat, geo);
  };
  lathe([[0, 0], [0.045, 0], [0.075, 0.07], [0.04, 0.15], [0.022, 0.19], [0.032, 0.215]], mats.clay, T.x1 - 0.27, fy + 0.08, -11.35);

  // Tea set out on the veranda, beside indigo cushions.
  const tray = (x, z) => {
    b.box(mats.timber, 0.3, 0.018, 0.4, x, fy + 0.012, z);
    lathe([[0, 0], [0.04, 0], [0.068, 0.028], [0.062, 0.062], [0.03, 0.078], [0.012, 0.08], [0.018, 0.095], [0, 0.098]], mats.clay, x, fy + 0.022, z - 0.08);
    b.beam(mats.clay, V(x + 0.05, fy + 0.062, z - 0.08), V(x + 0.12, fy + 0.095, z - 0.08), 0.016, 0.016);
    for (const [dx, dz] of [[-0.05, 0.07], [0.06, 0.12]]) lathe([[0, 0], [0.022, 0], [0.034, 0.048], [0.03, 0.048], [0.019, 0.01], [0, 0.01]], mats.celadon, x + dx, fy + 0.022, z + dz);
  };
  tray(3.02, -9.78);
  for (const [x, z, a] of [[3.38, -9.8, 0.2], [3.07, -12.85, -0.1]]) {
    const geo = new THREE.SphereGeometry(1, 24, 12);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.45);
      p.setXYZ(i, sq(p.getX(i)) * 0.19, p.getY(i) * 0.038, sq(p.getZ(i)) * 0.19);
    }
    geo.computeVertexNormals();
    geo.rotateY(a);
    geo.translate(x, fy + 0.037, z);
    b.add(mats.cushion, geo);
  }

  const group = new THREE.Group();
  const roof = createRoof(b, mats);
  group.add(roof, b.build(), stones);

  const room = new THREE.PointLight('#ffac5a', 0, 7, 2);
  room.position.set(4.55, fy + 0.75, -11.6);
  const spill = new THREE.PointLight('#ff9d47', 0, 3.8, 2);
  spill.position.set(3.15, 1.75, -11.0);
  group.add(room, spill);

  /** level 0 = daylight, 1 = every lamp lit. */
  function setGlow(level) {
    mats.paper.emissiveIntensity = level * 2.5;
    mats.paperDim.emissiveIntensity = level * 1.65;
    mats.lamp.emissiveIntensity = level * 4.2;
    mats.inner.emissiveIntensity = level * 1.5;
    mats.tatami.emissiveIntensity = level * 0.7;
    mats.scroll.emissiveIntensity = level * 0.9;
    room.intensity = level * 5.5;
    spill.intensity = level * 2.3;
  }

  return { group, setGlow };
}
