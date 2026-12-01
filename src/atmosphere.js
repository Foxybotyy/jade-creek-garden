// One slider, from dappled afternoon to blue dusk.
import * as THREE from 'three';
import { positionWorld } from 'three/tsl';
import { shared, sunMask } from './core/tsl.js';
import { blendProbes } from './core/probes.js';
import { smoothstep } from './core/noise.js';

// photo: brightness of the forest seen behind the garden.
// shafts: strength of the sunbeams hanging in the air.
// bounce: strength of the light reflected between leaves, ground and house.
// env / envTint: strength and colour of the light it casts.
const KEYS = [
  {
    bounce: 1.35, shafts: 0.24, t: 0, sunDir: [-0.46, 0.78, 0.32], sun: '#ffe6bc', sunI: 6.6, sky: '#cfe4f8', ground: '#5d6b32', hemiI: 0.12,
    env: 0.55, envTint: '#e8f8e0', photo: 0.27, photoTint: '#e4f4d4', dusk: 0,
    fog: '#6f8560', fogD: 0.016, zenith: '#6fa6dd', horizon: '#d9ead2', halo: '#fff0c8', haloI: 0.2, stars: 0,
    exposure: 0.98, bloom: 0.05, sat: 1.05, dapple: 0.82, caustic: 1.0, window: 0.0, lantern: 0, fly: 0,
    scatter: '#2c6a4a', scatterI: 0.34, tint: '#000200', fleck: '#e8f4e4', fleckI: 0.8,
  },
  {
    bounce: 1.35, shafts: 0.34, t: 0.38, sunDir: [-0.72, 0.48, 0.3], sun: '#ffc978', sunI: 6.0, sky: '#d4cce0', ground: '#55502a', hemiI: 0.18,
    env: 0.48, envTint: '#ffe8c8', photo: 0.22, photoTint: '#ffdca8', dusk: 0.04,
    fog: '#988f66', fogD: 0.018, zenith: '#7791c6', horizon: '#f2d29c', halo: '#ffb760', haloI: 0.6, stars: 0,
    exposure: 1.04, bloom: 0.07, sat: 1.04, dapple: 0.82, caustic: 0.75, window: 0.12, lantern: 0.05, fly: 0,
    scatter: '#48683a', scatterI: 0.27, tint: '#020100', fleck: '#ffe4b8', fleckI: 0.55,
  },
  {
    bounce: 1.55, shafts: 0.18, t: 0.68, sunDir: [-0.86, 0.22, 0.16], sun: '#ff8d52', sunI: 3.0, sky: '#ab9ad6', ground: '#42443a', hemiI: 0.75,
    env: 0.5, envTint: '#c8a8d8', photo: 0.2, photoTint: '#c89ab8', dusk: 0.55,
    fog: '#554e6c', fogD: 0.022, zenith: '#374683', horizon: '#d07c72', halo: '#ff6a3a', haloI: 0.7, stars: 0.12,
    exposure: 1.32, bloom: 0.11, sat: 1.04, dapple: 0.4, caustic: 0.28, window: 0.62, lantern: 0.6, fly: 0.35,
    scatter: '#274550', scatterI: 0.15, tint: '#01010a', fleck: '#c8a8b0', fleckI: 0.32,
  },
  {
    bounce: 1.8, shafts: 0.03, t: 1, sunDir: [-0.38, 0.72, 0.42], sun: '#83a4f0', sunI: 0.9, sky: '#6f98ea', ground: '#17283a', hemiI: 0.9,
    env: 0.42, envTint: '#6f98ff', photo: 0.08, photoTint: '#5a80d8', dusk: 1,
    fog: '#1e355f', fogD: 0.025, zenith: '#142a62', horizon: '#5282c8', halo: '#7c9fe4', haloI: 0.2, stars: 1,
    exposure: 1.3, bloom: 0.16, sat: 1.05, dapple: 0.15, caustic: 0.1, window: 1, lantern: 1, fly: 1,
    scatter: '#123458', scatterI: 0.09, tint: '#00030e', fleck: '#8fb0e8', fleckI: 0.18,
  },
];

const COLORS = ['sun', 'sky', 'ground', 'fog', 'zenith', 'horizon', 'halo', 'scatter', 'tint', 'fleck', 'envTint', 'photoTint'];
for (const k of KEYS) for (const c of COLORS) k[c] = new THREE.Color(k[c]);

/** The times of day at which the light is defined (and measured). */
export const KEY_TIMES = KEYS.map((k) => k.t);

/** The sun (or moon), with the canopy's dapple and the water's caustics in its light. */
export function createSun() {
  const sun = new THREE.DirectionalLight('#ffffff', 3);
  sun.colorNode = shared.uSunLight.mul(sunMask(positionWorld));
  sun.castShadow = true;
  // Fine enough for single maple leaves to throw their own shade.
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 15, bottom: -15, near: 4, far: 52 });
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.014;
  sun.shadow.radius = 2.2;
  sun.target.position.set(0.8, 0, -6);
  // Shadows are only redrawn when the sun moves.
  sun.shadow.autoUpdate = false;
  return sun;
}

export function createAtmosphere({ scene, sun, sky, water, pipeline, teahouse, lantern, fireflies }) {
  const hemi = new THREE.HemisphereLight('#ffffff', '#000000', 1);
  scene.add(sun, sun.target, hemi);
  scene.fog = new THREE.FogExp2('#000000', 0.02);

  const now = {};
  for (const c of COLORS) now[c] = new THREE.Color();
  const dir = new THREE.Vector3(), a3 = new THREE.Vector3(), halo = new THREE.Vector3();
  let shadowAt = -1;

  function apply(t) {
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const k = smoothstep(0, 1, (t - a.t) / (b.t - a.t)) * 0.5 + 0.5 * Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    for (const key in a) {
      if (typeof a[key] === 'number') now[key] = a[key] + (b[key] - a[key]) * k;
    }
    for (const c of COLORS) now[c].lerpColors(a[c], b[c], k);
    dir.fromArray(a.sunDir).lerp(a3.fromArray(b.sunDir), k).normalize();

    blendProbes(i, Math.min(1, Math.max(0, k)));
    shared.uBounceGain.value = now.bounce;

    sun.color.copy(now.sun);
    sun.intensity = now.sunI;
    sun.position.copy(sun.target.position).addScaledVector(dir, 28);
    shared.uSunDir.value.copy(dir);
    shared.uSunLight.value.copy(now.sun).multiplyScalar(now.sunI);
    shared.uEnvTint.value.copy(now.envTint);
    shared.uDapple.value = now.dapple;
    shared.uCaustic.value = now.caustic;
    scene.environmentIntensity = now.env;
    hemi.color.copy(now.sky);
    hemi.groundColor.copy(now.ground);
    hemi.intensity = now.hemiI;
    scene.fog.color.copy(now.fog);
    scene.fog.density = now.fogD;

    const s = sky.uniforms;
    s.uPhoto.value.copy(now.photoTint).multiplyScalar(now.photo);
    s.uDusk.value = now.dusk;
    s.uHaze.value.copy(now.fog);
    s.uZenith.value.copy(now.zenith);
    s.uHorizon.value.copy(now.horizon);
    s.uHalo.value.copy(now.halo).multiplyScalar(now.haloI);
    // The evening glow sits low in the west even after the key light turns to moonlight.
    halo.set(-0.7, 0.55, -0.45).lerp(a3.set(-0.75, 0.08, -0.65), smoothstep(0.1, 0.65, t)).normalize();
    s.uHaloDir.value.copy(halo);
    s.uStars.value = now.stars;

    water.uniforms.uSunColor.value.copy(now.sun).multiplyScalar(now.sunI * 0.55);
    water.uniforms.uScatter.value.copy(now.scatter).multiplyScalar(now.scatterI);
    water.uniforms.uGlow.value = smoothstep(0.35, 0.95, t);
    water.uniforms.uSheen.value.copy(now.horizon).multiplyScalar(0.022 + 0.03 * smoothstep(0.5, 1, t));
    water.fleckColor.copy(now.fleck).multiplyScalar(now.fleckI);

    teahouse.setGlow(now.window);
    lantern.setGlow(now.lantern);
    fireflies.uniforms.uAmount.value = now.fly;

    pipeline.grade.uExposure.value = now.exposure;
    pipeline.grade.uBloom.value = now.bloom;
    pipeline.grade.uSaturation.value = now.sat;
    pipeline.grade.uShadowTint.value.copy(now.tint);
    pipeline.grade.uShafts.value = now.shafts;
    pipeline.grade.uShaftColor.value.copy(now.sun);

    if (Math.abs(t - shadowAt) > 0.004 || t === 0 || t === 1) {
      if (t !== shadowAt) sun.shadow.needsUpdate = true;
      shadowAt = t;
    }
  }

  const label = (t) => (t < 0.18 ? 'Dappled afternoon' : t < 0.46 ? 'Late afternoon' : t < 0.62 ? 'Golden hour' : t < 0.84 ? 'Sunset' : 'Blue dusk');
  return { apply, label };
}
