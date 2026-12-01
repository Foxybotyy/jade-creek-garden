// A photographed forest beyond the garden, and the early-summer fireflies of dusk.
import * as THREE from 'three';
import { shared } from '../core/shading.js';
import { rng } from '../core/noise.js';
import { leftEdge, rightEdge, terrainHeight, keepClear } from '../core/layout.js';

export function createSky(photo) {
  photo.generateMipmaps = true;
  photo.minFilter = THREE.LinearMipmapLinearFilter;
  photo.wrapS = THREE.RepeatWrapping;
  photo.needsUpdate = true;
  const uniforms = {
    uMap: { value: photo },
    uRotation: { value: 0 },
    uPhoto: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uDusk: { value: 0 },
    uHaze: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uHalo: { value: new THREE.Color() },
    uHaloDir: { value: new THREE.Vector3(0, 1, 0) },
    uStars: { value: 0 },
    uTime: shared.uTime,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uPhoto, uHaze, uZenith, uHorizon, uHalo, uHaloDir;
      uniform float uRotation, uDusk, uStars, uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float az = atan(d.z, d.x) + uRotation;
        vec2 uv = vec2(fract(az / 6.2831853 + 0.5), asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
        vec3 raw = textureLod(uMap, uv, 0.0).rgb;
        float lum = dot(raw, vec3(0.2126, 0.7152, 0.0722));
        vec3 day = min(raw, vec3(4.5)) * uPhoto;
        day = mix(day, uHaze, (1.0 - smoothstep(-0.05, 0.45, d.y)) * 0.2);

        // After sunset the same trees become silhouettes against a graded sky.
        vec3 grad = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
        float a = max(dot(d, uHaloDir), 0.0);
        grad += uHalo * (pow(a, 6.0) * 0.35 + pow(a, 90.0) * 0.8);
        // A blurred copy decides what is open sky, so no hard pale patches show.
        float open = smoothstep(0.3, 2.6, dot(textureLod(uMap, uv, 3.0).rgb, vec3(0.2126, 0.7152, 0.0722)));
        vec3 cell = floor(d * 190.0);
        float h = fract(sin(dot(cell, vec3(12.989, 78.233, 37.719))) * 43758.5453);
        float star = step(0.9975, h) * smoothstep(0.5, 0.1, length(fract(d * 190.0) - 0.5));
        grad += vec3(0.8, 0.86, 1.0) * star * uStars * smoothstep(0.1, 0.45, d.y) * (0.7 + 0.5 * sin(uTime * 1.7 + h * 900.0));
        vec3 night = mix(uHaze * (0.22 + min(lum, 1.0) * 0.5), grad, open * 0.82);

        gl_FragColor = vec4(mix(day, night, uDusk), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

export function createFireflies(waterUniforms) {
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const uniforms = {
    uAmount: { value: 0 },
    uScale: { value: 600 },
    uTime: shared.uTime,
    tDepth: waterUniforms.tDepth,
    uRes: waterUniforms.uRes,
    uNear: waterUniforms.uNear,
    uFar: waterUniforms.uFar,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime, uScale;
      varying float vGlow, vViewZ;
      void main() {
        vec3 p = position;
        float t = uTime * seed.y;
        p += vec3(sin(t + seed.x) + 0.4 * sin(t * 2.3 + seed.z), 0.45 * sin(t * 1.4 + seed.z), cos(t * 0.8 + seed.x * 2.0)) * 0.28;
        p.y = max(p.y, 0.07);
        vGlow = pow(max(0.0, sin(uTime * seed.w * 1.6 + seed.x * 3.0)), 2.4);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.075 * uScale / vViewZ, 2.0, 46.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform vec2 uRes;
      uniform float uNear, uFar, uAmount;
      varying float vGlow, vViewZ;
      void main() {
        float d = texture2D(tDepth, gl_FragCoord.xy / uRes).x;
        if (uNear * uFar / (uFar - d * (uFar - uNear)) < vViewZ - 0.03) discard;
        float k = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-k * k * 26.0), halo = exp(-k * k * 4.5) * 0.22;
        gl_FragColor = vec4(vec3(1.25, 2.1, 0.42) * (core * 1.8 + halo) * vGlow * uAmount * smoothstep(1.0, 0.6, k), 1.0);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return { points, uniforms };
}
