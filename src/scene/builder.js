// Collects timber and stone pieces and merges them into one mesh per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rng } from '../core/noise.js';

const r = rng(8);
const UP = new THREE.Vector3(0, 1, 0);

// Where each board starts and ends in the scanned plank textures (pixel rows).
const rows = (seams) => seams.slice(1).map((y, i) => [1 - (y - 6) / 2048, 1 - (seams[i] + 6) / 2048]);
export const BOARDS = {
  // strips: [v0, v1] of single boards; scale: texture widths per metre.
  weathered: { strips: rows([81, 237, 394, 552, 710, 868, 1025, 1180, 1338, 1495, 1653, 1813, 1972]), scale: 0.52 },
  dark: { strips: rows([113, 329, 548, 775, 1022, 1256, 1483, 1701, 1932]), scale: 0.62 },
};

// Lay one scanned board along each timber, grain following its longest side.
function mapTimber(geo, w, h, d, boards) {
  const dims = [w, h, d];
  const long = dims.indexOf(Math.max(...dims));
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  const du = r(), strip = boards ? r.pick(boards.strips) : null;
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)];
    const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const face = a.indexOf(Math.max(...a));
    const axes = [0, 1, 2].filter((k) => k !== face);
    const uAxis = axes.includes(long) ? long : axes[0];
    const vAxis = axes.find((k) => k !== uAxis);
    if (strip) {
      const across = Math.min(1, Math.max(0, c[vAxis] / dims[vAxis] + 0.5));
      uv.setXY(i, c[uAxis] * boards.scale + du, strip[0] + across * (strip[1] - strip[0]));
    } else {
      uv.setXY(i, c[uAxis] + du, c[vAxis]);
    }
  }
}

export function createBuilder() {
  const parts = new Map();

  const add = (mat, geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(g);
  };

  // Planed timber has softened corners, which is where the light catches it.
  function block(mat, w, h, d) {
    const bevel = mat.userData.bevel;
    const small = Math.min(w, h, d);
    const geo = bevel && small > 0.012 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, small * 0.28)) : new THREE.BoxGeometry(w, h, d);
    if (!mat.userData.keepUV) mapTimber(geo, w, h, d, mat.userData.boards);
    return geo;
  }

  /** A box centred on (x, y, z), optionally rotated. */
  function box(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    const geo = block(mat, w, h, d);
    geo.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1),
    ));
    add(mat, geo);
  }

  /** A box spanning two corners. */
  const span = (mat, x0, x1, y0, y1, z0, z1) =>
    box(mat, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

  /** A square-sectioned timber running from a to b. */
  function beam(mat, a, b, width, height) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    dir.normalize();
    const side = new THREE.Vector3().crossVectors(UP, dir);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const up = new THREE.Vector3().crossVectors(dir, side);
    const geo = block(mat, width, height, len);
    const m = new THREE.Matrix4().makeBasis(side, up, dir);
    m.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
    geo.applyMatrix4(m);
    add(mat, geo);
  }

  function build({ cast = true, receive = true } = {}) {
    const group = new THREE.Group();
    for (const [mat, list] of parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = cast && !mat.userData.noShadow;
      mesh.receiveShadow = receive;
      group.add(mesh);
    }
    parts.clear();
    return group;
  }

  return { add, box, span, beam, build };
}
