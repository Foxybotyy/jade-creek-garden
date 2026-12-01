// A photographed forest beyond the garden, and the early-summer fireflies of dusk.
import * as THREE from 'three';
import {
  Fn, uniform, texture, instancedBufferAttribute, uv, vec2, vec3, vec4, float, mix, smoothstep, step, pow, clamp,
  normalize, length, dot, max, min, sin, cos, exp, fract, floor, atan, asin, positionGeometry, positionPrevious,
  cameraPosition, cameraViewMatrix, varying,
} from 'three/tsl';
import { shared, ramp } from '../core/tsl.js';
import { rng } from '../core/noise.js';
import { leftEdge, rightEdge, terrainHeight, keepClear } from '../core/layout.js';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

export function createSky(photo) {
  photo.generateMipmaps = true;
  photo.minFilter = THREE.LinearMipmapLinearFilter;
  photo.wrapS = THREE.RepeatWrapping;
  photo.needsUpdate = true;
  const uniforms = {
    uRotation: uniform(0),
    uPhoto: uniform(new THREE.Color(0.5, 0.5, 0.5)),
    uDusk: uniform(0),
    uHaze: uniform(new THREE.Color()),
    uZenith: uniform(new THREE.Color()),
    uHorizon: uniform(new THREE.Color()),
    uHalo: uniform(new THREE.Color()),
    uHaloDir: uniform(new THREE.Vector3(0, 1, 0)),
    uStars: uniform(0),
    uPlain: uniform(0), // 1 while the bounced light is measured: the bare photo
    uPrevEye: uniform(new THREE.Vector3()), // where the viewer was last frame
  };
  const u = uniforms;
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  // The dome travels with the viewer, so the forest stays infinitely far away.
  mat.positionNode = Fn((builder) => {
    if (builder.needsPreviousData()) positionPrevious.assign(positionGeometry.add(u.uPrevEye));
    return positionGeometry.add(cameraPosition);
  })();
  mat.colorNode = Fn(() => {
    const d = normalize(positionGeometry).toVar();
    const az = atan(d.z, d.x).add(u.uRotation);
    const at = vec2(fract(az.div(Math.PI * 2).add(0.5)), asin(clamp(d.y, -1, 1)).div(Math.PI).add(0.5)).toVar();
    const raw = texture(photo, at).level(float(0)).rgb.toVar();
    const lum = dot(raw, LUMA);
    const day = mix(min(raw, vec3(4.5)).mul(u.uPhoto), u.uHaze, smoothstep(-0.05, 0.45, d.y).oneMinus().mul(0.2));

    // After sunset the same trees become silhouettes against a graded sky.
    const grad = mix(u.uHorizon, u.uZenith, pow(clamp(d.y, 0, 1), 0.55)).toVar();
    const a = max(dot(d, u.uHaloDir), 0);
    grad.addAssign(u.uHalo.mul(pow(a, 6).mul(0.35).add(pow(a, 90).mul(0.8))));
    // A blurred copy decides what is open sky, so no hard pale patches show.
    const open = smoothstep(0.3, 2.6, dot(texture(photo, at).level(float(3)).rgb, LUMA));
    const cell = floor(d.mul(190));
    const h = fract(sin(dot(cell, vec3(12.989, 78.233, 37.719))).mul(43758.5453)).toVar();
    const star = step(0.9975, h).mul(ramp(0.5, 0.1, length(fract(d.mul(190)).sub(0.5))));
    const twinkle = sin(shared.uTime.mul(1.7).add(h.mul(900))).mul(0.5).add(0.7);
    grad.addAssign(vec3(0.8, 0.86, 1.0).mul(star).mul(u.uStars).mul(smoothstep(0.1, 0.45, d.y)).mul(twinkle));
    const night = mix(u.uHaze.mul(min(lum, 1).mul(0.5).add(0.22)), grad, open.mul(0.82));

    const bare = min(raw, vec3(12)).mul(u.uPhoto);
    return vec4(mix(mix(day, night, u.uDusk), bare, u.uPlain), 1);
  })();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

export function createFireflies() {
  const r = rng(1500);
  const COUNT = 90;
  const pos = new Float32Array(COUNT * 3);
  const seed = new Float32Array(COUNT * 4);
  let i = 0;
  while (i < COUNT) {
    const z = r.range(-18, 6);
    const side = r() < 0.5 ? -1 : 1;
    const x = (side < 0 ? leftEdge(z) : rightEdge(z)) + side * r.range(-0.7, 1.1);
    if (keepClear(x, z, 0.1)) continue;
    pos.set([x, Math.max(0, terrainHeight(x, z)) + r.range(0.1, 1.1), z], i * 3);
    seed.set([r() * 6.28, r.range(0.25, 0.7), r() * 6.28, r.range(0.45, 1.1)], i * 4);
    i++;
  }
  const home = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3), 'vec3');
  const s = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 4), 'vec4');
  // uScale: screen pixels covered by one metre at one metre's distance.
  const uniforms = { uAmount: uniform(0), uScale: uniform(600) };
  const mat = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const drift = Fn(() => {
    const t = shared.uTime.mul(s.y);
    const wander = vec3(
      sin(t.add(s.x)).add(sin(t.mul(2.3).add(s.z)).mul(0.4)),
      sin(t.mul(1.4).add(s.z)).mul(0.45),
      cos(t.mul(0.8).add(s.x.mul(2))),
    ).mul(0.28);
    const p = home.add(wander).toVar();
    p.y.assign(max(p.y, 0.07));
    return p;
  })();
  const away = cameraViewMatrix.mul(vec4(drift, 1)).z.negate();
  const viewZ = varying(away);
  const glow = varying(pow(max(sin(shared.uTime.mul(s.w).mul(1.6).add(s.x.mul(3))), 0), 2.4));
  mat.positionNode = drift;
  // At least two pixels across, at most forty-six.
  mat.scaleNode = clamp(uniforms.uScale.mul(0.075).div(away), 2, 46).mul(away).div(uniforms.uScale);

  const sprite = new THREE.Sprite(mat);
  sprite.count = COUNT;
  sprite.frustumCulled = false;

  // The same fireflies once more, seen only by the creek's mirror: there they
  // are hidden by the mirror's own depth, and brighter, as the ripples spread them.
  const k = length(uv().sub(0.5)).mul(2);
  const reflectedMat = mat.clone();
  reflectedMat.depthTest = true;
  reflectedMat.positionNode = drift;
  reflectedMat.scaleNode = mat.scaleNode;
  reflectedMat.colorNode = vec4(vec3(1.25, 2.1, 0.42).mul(exp(k.mul(k).mul(-9)).mul(2.8)).mul(glow)
    .mul(uniforms.uAmount).mul(ramp(1, 0.6, k)), 1);
  const reflected = new THREE.Sprite(reflectedMat);
  reflected.count = COUNT;
  reflected.frustumCulled = false;
  reflected.layers.set(2);

  /** Drawn after the garden, hidden wherever it stands in front. */
  function hideBehind(sceneDistance) {
    const k = length(uv().sub(0.5)).mul(2);
    const core = exp(k.mul(k).mul(-26)), halo = exp(k.mul(k).mul(-4.5)).mul(0.22);
    const light = vec3(1.25, 2.1, 0.42).mul(core.mul(1.8).add(halo)).mul(glow).mul(uniforms.uAmount)
      .mul(ramp(1, 0.6, k)).mul(step(viewZ.sub(0.03), sceneDistance));
    mat.colorNode = vec4(light, 1);
    mat.needsUpdate = true;
  }
  return { sprite, reflected, uniforms, hideBehind };
}
