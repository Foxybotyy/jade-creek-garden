// Bounced light. A grid of probes records how much light arrives from each
// direction after it has bounced off leaves, ground, stone and the lit screens.
// The probes are measured ahead of time (`npm run light`) at the four times of
// day the slider is built from, and blended here as it moves.
import * as THREE from 'three';
import { texture3D, vec3, vec4, float, mix, smoothstep, clamp, max, min, dot } from 'three/tsl';

/** Where the probes stand: `size` of them spread evenly through each box. */
export const GRIDS = {
  garden: { min: [-6, -0.1, -23], max: [9, 4.7, 11], size: [13, 6, 28] },
  // Closer together around the tea house, where the lamplight spills out.
  house: { min: [1.2, 0.1, -15.2], max: [7.8, 3.4, -7.6], size: [12, 6, 13] },
};

/** Numbers stored per probe: four directional terms for each of red, green and blue. */
export const PER_PROBE = 12;

const volumes = Object.fromEntries(Object.entries(GRIDS).map(([name, { size: [nx, ny, nz] }]) => {
  // The three colours sit side by side along x, each a block as wide as the grid.
  const texture = new THREE.Data3DTexture(new Uint16Array(nx * 3 * ny * nz * 4), nx * 3, ny, nz);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return [name, texture];
}));

let measured = null; // { garden: [Float32Array per time], house: [...] }
let shown = '';

/** Reads the file written by the light measurement. */
export function loadProbes(file) {
  measured = Object.fromEntries(Object.entries(GRIDS).map(([name, { size }]) => {
    const expected = size[0] * size[1] * size[2] * PER_PROBE;
    return [name, file.grids[name].map((text) => {
      const half = new Uint16Array(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer);
      if (half.length !== expected) throw new Error('Light probes do not match the grid; run npm run light');
      return Float32Array.from(half, (h) => THREE.DataUtils.fromHalfFloat(h));
    })];
  }));
  shown = '';
}

/** Shows the light part way (k) between measured times i and i + 1. */
export function blendProbes(i, k) {
  const wanted = `${i}:${k.toFixed(3)}`;
  if (!measured || wanted === shown) return;
  shown = wanted;
  for (const [name, { size: [nx, ny, nz] }] of Object.entries(GRIDS)) {
    const a = measured[name][i], b = measured[name][i + 1];
    const out = volumes[name].image.data;
    for (let p = 0; p < nx * ny * nz; p++) {
      const ix = p % nx, row = Math.floor(p / nx);
      for (let colour = 0; colour < 3; colour++) {
        const at = (row * nx * 3 + colour * nx + ix) * 4;
        for (let term = 0; term < 4; term++) {
          const n = p * PER_PROBE + colour * 4 + term;
          out[at + term] = THREE.DataUtils.toHalfFloat(a[n] + (b[n] - a[n]) * k);
        }
      }
    }
    volumes[name].needsUpdate = true;
  }
}

function fromGrid(name, position, normal) {
  const { min: low, max: high, size } = GRIDS[name];
  const origin = vec3(...low), extent = vec3(...high).sub(origin), count = vec3(...size);
  // Looking a little way out along the normal avoids picking up light from
  // probes buried inside the surface.
  const at = position.add(normal.mul(extent.div(count)).mul(0.45));
  const edge = vec3(0.5).div(count);
  const uvw = clamp(at.sub(origin).div(extent), edge, edge.oneMinus()).toVar();
  // Light arriving at a surface facing `normal` (first-order spherical harmonics).
  const basis = vec4(0.886227, normal.y.mul(1.023328), normal.z.mul(1.023328), normal.x.mul(1.023328)).toVar();
  const colour = (k) => dot(texture3D(volumes[name], vec3(uvw.x.add(k).div(3), uvw.y, uvw.z)).level(float(0)), basis);
  return max(vec3(colour(0), colour(1), colour(2)), vec3(0));
}

// How far inside a box a point is (negative outside), looking at x and z.
const inside = ({ min: low, max: high }, p) => min(
  min(p.x.sub(low[0]), float(high[0]).sub(p.x)),
  min(p.z.sub(low[2]), float(high[2]).sub(p.z)),
);

/** Bounced irradiance at a point, and how far it can be trusted there (0..1). */
export function probeLight(position, normal) {
  const near = smoothstep(0, 0.8, inside(GRIDS.house, position))
    .mul(smoothstep(GRIDS.house.max[1] - 0.5, GRIDS.house.max[1], position.y).oneMinus());
  const light = mix(fromGrid('garden', position, normal), fromGrid('house', position, normal), near);
  // Beyond the measured garden the open-sky light takes over again.
  const reach = smoothstep(-2.5, 0.3, inside(GRIDS.garden, position))
    .mul(smoothstep(GRIDS.garden.max[1], GRIDS.garden.max[1] + 2, position.y).oneMinus());
  return { light, reach };
}
