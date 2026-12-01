// Measures the bounced light for every probe at each time of day. Runs inside
// the page, driven by scripts/bake-light.mjs, with three's light probe grid.
import * as THREE from 'three';
import { Fn, texture3D, screenCoordinate, int, ivec3 } from 'three/tsl';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
import { shared } from '../core/tsl.js';
import { GRIDS, PER_PROBE } from '../core/probes.js';
import { terrainHeight } from '../core/layout.js';
import { KEY_TIMES } from '../atmosphere.js';

const PASSES = 2; // light straight from its sources, then one further bounce
const CHUNK = 48; // probes measured before letting the graphics card catch up

// Copies the first four spherical-harmonic terms of every probe back to us.
async function read(renderer, grid, [nx, ny, nz]) {
  const probes = nx * ny * nz;
  const width = 256, height = Math.ceil((probes * 3) / width);
  const target = new THREE.RenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
  const material = new THREE.NodeMaterial();
  material.fragmentNode = Fn(() => {
    const i = int(screenCoordinate.y).mul(width).add(int(screenCoordinate.x));
    const probe = i.div(3).toVar();
    // The grid stores its terms in stacked sub-volumes, padded by one slice.
    const slice = i.mod(3).mul(nz + 2).add(1).add(probe.div(nx * ny));
    return texture3D(grid.texture).load(ivec3(probe.mod(nx), probe.div(nx).mod(ny), slice));
  })();
  renderer.setRenderTarget(target);
  new THREE.QuadMesh(material).render(renderer);
  const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
  renderer.setRenderTarget(null);
  target.dispose();
  material.dispose();

  const out = new Float32Array(probes * PER_PROBE);
  for (let p = 0; p < probes; p++) {
    for (let term = 0; term < 4; term++) {
      for (let colour = 0; colour < 3; colour++) {
        const value = pixels[p * 12 + term * 3 + colour];
        out[p * PER_PROBE + colour * 4 + term] = Number.isFinite(value) ? value : 0;
      }
    }
  }
  return out;
}

// Probes buried in the banks see nothing; give them the light just above ground.
function unbury(data, { min, max, size: [nx, ny, nz] }) {
  const spot = (i, axis, n) => min[axis] + ((i + 0.5) / n) * (max[axis] - min[axis]);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const ground = terrainHeight(spot(ix, 0, nx), spot(iz, 2, nz));
      for (let iy = ny - 2; iy >= 0; iy--) {
        if (spot(iy, 1, ny) > ground + 0.08) continue;
        const to = (ix + nx * (iy + ny * iz)) * PER_PROBE, from = to + nx * PER_PROBE;
        data.copyWithin(to, from, from + PER_PROBE);
      }
    }
  }
  return data;
}

function encode(data) {
  const bytes = new Uint8Array(Uint16Array.from(data, (v) => THREE.DataUtils.toHalfFloat(Math.min(v, 65000))).buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export async function bakeLight({ renderer, scene, atmosphere, sky }) {
  if (!renderer.backend.isWebGPUBackend) throw new Error('The light is measured with WebGPU.');
  renderer.setAnimationLoop(null);
  shared.uBounce.value = 0;
  shared.uGlints.value = 0;
  const fill = scene.children.find((o) => o.isHemisphereLight);
  const file = { times: KEY_TIMES, grids: Object.fromEntries(Object.keys(GRIDS).map((name) => [name, []])) };

  for (const t of KEY_TIMES) {
    atmosphere.apply(t);
    // Only what truly gives off light stays on: sun, lamps, glowing screens and
    // the sky, shown as bright as the light it casts. The stand-in fill lights
    // and the haze are switched off, or their light would be counted twice.
    sky.uniforms.uPhoto.value.copy(shared.uEnvTint.value).multiplyScalar(scene.environmentIntensity);
    sky.uniforms.uPlain.value = 1;
    shared.uEnvTint.value.setScalar(0);
    fill.intensity = 0;
    scene.fog.density = 0;

    for (const [name, def] of Object.entries(GRIDS)) {
      const extent = def.max.map((v, i) => v - def.min[i]);
      const grid = new LightProbeGrid(...extent, ...def.size);
      grid.position.set(...def.min.map((v, i) => v + extent[i] / 2));
      const probes = def.size[0] * def.size[1] * def.size[2];
      const started = performance.now();
      for (let pass = 0; pass < PASSES; pass++) {
        for (let start = 0; start < probes; start += CHUNK) {
          grid.bake(renderer, scene, {
            cubemapSize: 16, near: 0.04, far: 90, pass, start, count: Math.min(CHUNK, probes - start),
          });
          await renderer.backend.device.queue.onSubmittedWorkDone();
        }
      }
      file.grids[name].push(encode(unbury(await read(renderer, grid, def.size), def)));
      grid.dispose();
      console.log(`light: time ${t}, ${name} grid, ${probes} probes, ${((performance.now() - started) / 1000).toFixed(1)} s`);
    }
  }
  return JSON.stringify(file);
}
