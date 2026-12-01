// Frame order: caustics, reflection, garden, contact shadows, then water
// composited over the garden's colour and depth, bloom and the final grade.
import * as THREE from 'three';
import { shared } from '../core/shading.js';

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const pass = (fragmentShader, uniforms, extra = {}) =>
  new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });

// Caustics by bending a sheet of light through the ripples onto the floor:
// where the sheet is squeezed together, the gravel brightens.
const causticVertex = /* glsl */ `
uniform sampler2D uRipple;
uniform float uTime;
varying vec2 vFrom, vTo;
void main() {
  vec2 p = position.xy * 1.3 + 0.5;
  vec2 a = textureLod(uRipple, p + vec2(0.019, 0.047) * uTime, 1.2).rg * 2.0 - 1.0;
  vec2 b = textureLod(uRipple, p * 2.0 + vec2(-0.043, 0.029) * uTime + 0.3, 1.2).rg * 2.0 - 1.0;
  vec2 q = p - (a * 0.74 + b * 0.36) * 0.082;
  vFrom = p;
  vTo = q;
  gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0);
}
`;
const causticFragment = /* glsl */ `
varying vec2 vFrom, vTo;
void main() {
  vec2 ax = dFdx(vFrom), ay = dFdy(vFrom), bx = dFdx(vTo), by = dFdy(vTo);
  float before = abs(ax.x * ay.y - ax.y * ay.x);
  float after = abs(bx.x * by.y - bx.y * by.x);
  float focus = before / max(after, before * 0.12);
  gl_FragColor = vec4(vec3(focus * 0.22), 1.0);
}
`;

// Ambient occlusion from the depth buffer: the soft contact shadows that seat
// pebbles, roots and timbers against one another.
const occlusionFragment = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProj, uInvProj;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 viewAt(vec2 uv) {
  vec4 p = uInvProj * vec4(vec3(uv, textureLod(tDepth, uv, 0.0).x) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  vec3 P = viewAt(vUv);
  float dist = -P.z;
  if (dist > 26.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
  vec3 l = viewAt(vUv - vec2(uTexel.x, 0.0)), r = viewAt(vUv + vec2(uTexel.x, 0.0));
  vec3 d = viewAt(vUv - vec2(0.0, uTexel.y)), u = viewAt(vUv + vec2(0.0, uTexel.y));
  vec3 dx = abs(l.z - P.z) < abs(r.z - P.z) ? P - l : r - P;
  vec3 dy = abs(d.z - P.z) < abs(u.z - P.z) ? P - d : u - P;
  vec3 N = normalize(cross(dx, dy));
  float radius = 0.2 * clamp(dist * 0.45, 0.3, 2.2);
  vec2 reach = vec2(uProj[0][0], uProj[1][1]) * 0.5 * radius / dist;
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
  float occluded = 0.0;
  const int TAPS = 16;
  for (int i = 0; i < TAPS; i++) {
    float k = (float(i) + 0.6) / float(TAPS);
    float a = turn + float(i) * 2.39996;
    vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * reach * k) - P;
    float len2 = dot(v, v);
    occluded += max(0.0, dot(v, N) / sqrt(len2 + 1e-6) - 0.1) * max(0.0, 1.0 - len2 / (radius * radius * 1.4));
  }
  gl_FragColor = vec4(clamp(1.0 - occluded * 2.6 / float(TAPS), 0.0, 1.0), dist, 0.0, 1.0);
}
`;

// Smooths the occlusion without bleeding across edges in depth.
const blurFragment = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec2 centre = texture2D(tMap, vUv).rg;
  float sum = centre.r, weight = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 s = textureLod(tMap, vUv + uStep * float(i), 0.0).rg;
    float w = exp(-abs(s.g - centre.g) * 28.0 / (0.4 + centre.g * 0.35)) * (1.0 - abs(float(i)) * 0.2);
    sum += s.r * w;
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, centre.g, 0.0, 1.0);
}
`;

const copyFragment = /* glsl */ `
uniform sampler2D tMap, tOcclusion;
uniform float uOcclusion;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv);
  vec2 o = texture2D(tOcclusion, vUv).rg;
  float k = uOcclusion * (1.0 - smoothstep(14.0, 25.0, o.g));
  // Bright, self-lit things such as paper screens stay clean.
  k *= 1.0 - smoothstep(0.7, 1.6, max(c.r, c.g));
  gl_FragColor = vec4(c.rgb * mix(1.0, o.r, k), c.a);
}
`;

const downFragment = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
vec3 tap(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(24.0)); }
void main() {
  vec3 c = tap(vec2(0.0)) * 0.25;
  c += (tap(vec2(-1.0)) + tap(vec2(1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, -1.0))) * 0.125;
  c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    c *= smoothstep(uThreshold, uThreshold * 2.2, l);
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const upFragment = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uTexel;
varying vec2 vUv;
vec3 tap(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = tap(0.0, 0.0) * 4.0
    + (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0
    + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(c / 16.0, 1.0);
}
`;

const finalFragment = /* glsl */ `
uniform sampler2D tMain, tBloom;
uniform float uExposure, uBloom, uSaturation, uTime, uFade;
uniform vec3 uShadowTint;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 aces(vec3 v) {
  const mat3 inM = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outM = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  v = inM * v;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(outM * (a / b), 0.0, 1.0);
}
void main() {
  vec3 c = texture2D(tMain, vUv).rgb;
  // A light unsharp pass brings back the grain of bark, stone and leaf.
  vec3 around = (texture2D(tMain, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tMain, vUv - vec2(uTexel.x, 0.0)).rgb
    + texture2D(tMain, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tMain, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
  c = max(c + clamp(c - around, -0.12 * c, 0.18 * c + 0.01) * 0.7, 0.0);
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  c = aces(c * 1.28);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c += uShadowTint * (1.0 - smoothstep(0.0, 0.45, l));
  vec2 v = vUv - 0.5;
  c *= 1.0 - smoothstep(0.18, 0.78, dot(v, v) * 1.5) * 0.42;
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453);
  c += (grain - 0.5) / 160.0;
  gl_FragColor = vec4(c * uFade, 1.0);
}
`;

export function createPipeline(renderer, ripple) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };

  const caustics = new THREE.WebGLRenderTarget(512, 512, {
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: false,
  });
  shared.uCausticTex.value = caustics.texture;
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1, 220, 220),
    new THREE.ShaderMaterial({
      vertexShader: causticVertex,
      fragmentShader: causticFragment,
      uniforms: { uRipple: { value: ripple }, uTime: shared.uTime },
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  sheet.frustumCulled = false;
  const sheetScene = new THREE.Scene();
  sheetScene.add(sheet);

  const sceneTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
  });
  const plain = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const mainTarget = plain();
  const occlusionA = plain(), occlusionB = plain();
  const bloomTargets = Array.from({ length: 5 }, plain);

  const occlusionMat = pass(occlusionFragment, {
    tDepth: { value: sceneTarget.depthTexture },
    uProj: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uTexel: { value: new THREE.Vector2() },
  });
  const blurMat = pass(blurFragment, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const occlusionStrength = { value: 0.85 };
  const copyMat = pass(copyFragment, {
    tMap: { value: sceneTarget.texture },
    tOcclusion: { value: occlusionA.texture },
    uOcclusion: occlusionStrength,
  });
  const downMat = pass(downFragment, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
  const upMat = pass(upFragment, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
  const grade = {
    tMain: { value: mainTarget.texture },
    tBloom: { value: bloomTargets[0].texture },
    uExposure: { value: 1 },
    uBloom: { value: 0.1 },
    uSaturation: { value: 1 },
    uShadowTint: { value: new THREE.Color(0, 0, 0) },
    uTexel: { value: new THREE.Vector2() },
    uTime: shared.uTime,
    uFade: { value: 1 },
  };
  const finalMat = pass(finalFragment, grade);

  const size = new THREE.Vector2();
  function setSize(width, height, ratio) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false); // CSS keeps the canvas filling the window
    renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(size.x, size.y);
    mainTarget.setSize(size.x, size.y);
    grade.uTexel.value.set(1 / size.x, 1 / size.y);
    const hw = Math.max(2, size.x >> 1), hh = Math.max(2, size.y >> 1);
    occlusionA.setSize(hw, hh);
    occlusionB.setSize(hw, hh);
    let w = size.x, h = size.y;
    for (const t of bloomTargets) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      t.setSize(w, h);
    }
  }

  function render(scene, fxScene, camera, water) {
    renderer.autoClear = false;
    renderer.setRenderTarget(caustics);
    renderer.clear();
    renderer.render(sheetScene, quadCam);

    water.reflectionTarget.setSize(Math.max(2, Math.round(size.x * 0.6)), Math.max(2, Math.round(size.y * 0.6)));
    water.renderReflection(renderer, scene, camera);

    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    const o = occlusionMat.uniforms;
    o.uProj.value.copy(camera.projectionMatrix);
    o.uInvProj.value.copy(camera.projectionMatrixInverse);
    o.uTexel.value.set(1 / size.x, 1 / size.y);
    draw(occlusionMat, occlusionA);
    blurMat.uniforms.tMap.value = occlusionA.texture;
    blurMat.uniforms.uStep.value.set(1 / occlusionA.width, 0);
    draw(blurMat, occlusionB);
    blurMat.uniforms.tMap.value = occlusionB.texture;
    blurMat.uniforms.uStep.value.set(0, 1 / occlusionA.height);
    draw(blurMat, occlusionA);

    draw(copyMat, mainTarget);
    const u = water.uniforms;
    u.tScene.value = sceneTarget.texture;
    u.tDepth.value = sceneTarget.depthTexture;
    u.tOcclusion.value = occlusionA.texture;
    u.uOcclusion.value = occlusionStrength.value;
    u.uRes.value.copy(size);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    renderer.setRenderTarget(mainTarget);
    renderer.render(fxScene, camera);

    let source = mainTarget;
    bloomTargets.forEach((target, i) => {
      downMat.uniforms.tMap.value = source.texture;
      downMat.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      downMat.uniforms.uThreshold.value = i === 0 ? 0.85 : 0;
      draw(downMat, target);
      source = target;
    });
    for (let i = bloomTargets.length - 1; i > 0; i--) {
      upMat.uniforms.tMap.value = bloomTargets[i].texture;
      upMat.uniforms.uTexel.value.set(1 / bloomTargets[i].width, 1 / bloomTargets[i].height);
      draw(upMat, bloomTargets[i - 1]);
    }
    draw(finalMat, null);
  }

  return { setSize, render, grade, size, occlusionStrength };
}
