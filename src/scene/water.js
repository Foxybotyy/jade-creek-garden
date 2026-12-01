// The creek surface: refraction with jade absorption, a mirrored reflection that
// stretches and breaks over the shallows, and a current that parts round rocks.
import * as THREE from 'three';
import { shared, MAX_FLOATERS } from '../core/shading.js';
import { rippleTexture } from '../core/textures.js';
import { BOULDERS, flowAt, terrainHeight } from '../core/layout.js';
import { rng } from '../core/noise.js';

const FLOW = { xMin: -4.5, xMax: 4.5, zMin: -32, zMax: 12, w: 144, h: 704 };

function bakeFlow() {
  const { w, h } = FLOW;
  const data = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const z = FLOW.zMin + ((j + 0.5) / h) * (FLOW.zMax - FLOW.zMin);
    for (let i = 0; i < w; i++) {
      const x = FLOW.xMin + ((i + 0.5) / w) * (FLOW.xMax - FLOW.xMin);
      const f = flowAt(x, z);
      data.set([f.x, f.z, f.turb, Math.max(-0.1, -terrainHeight(x, z))], (j * w + i) * 4);
    }
  }
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const texture = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const sample = (x, z, out = {}) => {
    const fx = Math.min(w - 1.001, Math.max(0, ((x - FLOW.xMin) / (FLOW.xMax - FLOW.xMin)) * w - 0.5));
    const fz = Math.min(h - 1.001, Math.max(0, ((z - FLOW.zMin) / (FLOW.zMax - FLOW.zMin)) * h - 0.5));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j;
    const at = (c) => {
      const p = (jj, ii) => data[(jj * w + ii) * 4 + c];
      return (p(j, i) * (1 - a) + p(j, i + 1) * a) * (1 - b) + (p(j + 1, i) * (1 - a) + p(j + 1, i + 1) * a) * b;
    };
    out.x = at(0);
    out.z = at(1);
    out.turb = at(2);
    out.depth = at(3);
    return out;
  };
  return { texture, sample };
}

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uNear, uFar;
float viewDistance(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return uNear * uFar / (uFar - d * (uFar - uNear));
}
`;

const BOULDER_COUNT = BOULDERS.length;

const waterVertex = /* glsl */ `
uniform mat4 uTextureMatrix;
varying vec3 vWPos;
varying vec4 vRefl;
varying float vViewZ;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  vRefl = uTextureMatrix * wp;
  vec4 mv = viewMatrix * wp;
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const waterFragment = /* glsl */ `
uniform sampler2D tScene, tRefl, uRipple, uFlow, uDappleTex, tOcclusion;
uniform float uTime, uWind, uDapple, uGlow, uOcclusion;
uniform vec3 uSunDir, uSunColor, uScatter, uSheen;
uniform vec4 uBoulders[${BOULDER_COUNT}];
uniform vec2 uBoulderDir[${BOULDER_COUNT}];
uniform vec4 uFloaters[${MAX_FLOATERS}];
uniform vec4 uFlowRect;
varying vec3 vWPos;
varying vec4 vRefl;
varying float vViewZ;
${DEPTH_GLSL}

vec2 slopeAt(vec2 uv) { return texture2D(uRipple, uv).rg * 2.0 - 1.0; }

void main() {
  vec2 screen = gl_FragCoord.xy / uRes;
  vec3 toEye = cameraPosition - vWPos;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  float rayScale = dist / max(vViewZ, 0.001);
  float straight = (viewDistance(screen) - vViewZ) * rayScale;
  if (straight <= 0.0) discard;

  vec2 p = vWPos.xz;
  vec4 f = texture2D(uFlow, (p - uFlowRect.xy) / uFlowRect.zw);
  vec2 flow = f.rg;
  float turb = f.b, depth = f.a;
  float shallow = 1.0 - smoothstep(0.06, 0.2, depth);

  // Two overlapping phases carry the ripples along the current without smearing.
  const float PERIOD = 1.7;
  float ph0 = fract(uTime / PERIOD), ph1 = fract(uTime / PERIOD + 0.5);
  float w0 = 1.0 - abs(1.0 - 2.0 * ph0), w1 = 1.0 - w0;
  float keep = inversesqrt(w0 * w0 + w1 * w1);
  vec2 slope = vec2(0.0), calm = vec2(0.0);
  float foamNoise = 0.0;
  for (int k = 0; k < 2; k++) {
    float ph = k == 0 ? ph0 : ph1;
    float w = (k == 0 ? w0 : w1) * keep;
    vec2 q = p - flow * (ph - 0.5) * PERIOD * 1.15 + float(k) * vec2(0.37, 0.61);
    vec2 swell = slopeAt(q * 0.37);
    vec2 mid = slopeAt(q * vec2(1.05, 0.9) + vec2(0.13, -uTime * 0.016));
    vec2 fine = slopeAt(q * 2.9 + vec2(-uTime * 0.021, 0.29));
    slope += w * (swell * 0.016
      + mid * (0.018 + turb * 0.075 + shallow * 0.045)
      + fine * (0.006 + turb * 0.032 + shallow * 0.026));
    calm += w * (swell * 0.014 + mid * (0.015 + turb * 0.035 + shallow * 0.022) + fine * (0.002 + shallow * 0.004));
    foamNoise += (k == 0 ? w0 : w1) * texture2D(uRipple, q * 4.3).r * texture2D(uRipple, q * 1.9 + 0.4).g;
  }
  slope += slopeAt(p * 1.9 + vec2(uTime * 0.045, uTime * 0.027)) * 0.006 * uWind;
  float jitter = slopeAt(p * 1.3).x;

  float rim = 0.0, foam = 0.0, threads = 0.0;
  for (int i = 0; i < ${BOULDER_COUNT}; i++) {
    vec4 b = uBoulders[i];
    vec2 rel = p - b.xy;
    float d = length(rel);
    if (d > b.z + 1.5) continue;
    vec2 dir = uBoulderDir[i];
    vec2 side = vec2(-dir.y, dir.x);
    float along = dot(rel, dir), across = dot(rel, side);
    vec2 radial = rel / max(d, 0.001);
    float edge = d - b.z - jitter * 0.012;
    // Water heaps against the upstream face in tight standing crests.
    float upstream = smoothstep(0.45, -0.85, along / max(d, 0.001));
    float bow = sin(edge * 84.0 - uTime * 7.5 + jitter * 3.0) * exp(-max(edge, 0.0) * 13.0) * (0.25 + upstream);
    slope += radial * bow * 0.115 * b.w * smoothstep(-0.03, 0.0, edge);
    // Two shear lines trail away where the split current meets itself again.
    if (along > 0.0) {
      float offset = abs(across) - (b.z * 0.92 + along * 0.2) + jitter * 0.035;
      float line = exp(-offset * offset * 240.0) * exp(-along * 1.6) * smoothstep(0.0, b.z, along) * b.w;
      slope += side * sign(across) * sin(offset * 64.0 + along * 23.0 - uTime * 6.5) * line * 0.31;
      foam += line * 0.55;
      // Pale threads of foam slide down each side of the split.
      float thread = exp(-offset * offset * 1100.0) * exp(-along * 1.25) * smoothstep(0.0, b.z * 0.7, along) * b.w;
      threads += thread * smoothstep(-0.15, 0.9, sin(along * 31.0 - uTime * 5.5 + jitter * 7.0 + sign(across) * 2.0));
      foam += exp(-across * across / (b.z * b.z * 0.5)) * exp(-along * 3.0) * smoothstep(b.z * 0.7, b.z * 1.6, along) * b.w * 0.3;
    }
    float contact = exp(-pow(edge / 0.012, 2.0)) * b.w;
    rim += contact * (0.35 + upstream);
    foam += contact * upstream * 0.5;
  }

  for (int i = 0; i < ${MAX_FLOATERS}; i++) {
    vec4 leaf = uFloaters[i];
    if (leaf.w <= 0.0) continue;
    vec2 rel = p - leaf.xy;
    float d = length(rel);
    if (d > 0.55) continue;
    float ring = sin(d * 135.0 - uTime * 7.0) * exp(-d * 11.0) * smoothstep(leaf.z * 0.7, leaf.z * 1.35, d);
    slope += rel / max(d, 0.001) * ring * 0.055 * leaf.w;
  }

  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 bend = (viewMatrix * vec4(n - vec3(0.0, 1.0, 0.0), 0.0)).xyz;
  // At dusk the mirror follows the calmer surface plus a share of the sharp ripples.
  vec2 glide = mix(slope, calm + (slope - calm) * 0.15, max(uGlow, 0.5));
  vec3 soft = (viewMatrix * vec4(normalize(vec3(-glide.x, 1.0, -glide.y)) - vec3(0.0, 1.0, 0.0), 0.0)).xyz;

  // Looking down into the water.
  vec2 offset = bend.xy * 0.085 * clamp(straight * 3.5, 0.0, 1.0) / (1.0 + dist * 0.22);
  vec2 uvR = screen + offset;
  float behind = viewDistance(uvR) - vViewZ;
  if (behind < 0.0) { uvR = screen; behind = viewDistance(uvR) - vViewZ; }
  float path = min(max(behind, 0.0) * rayScale, 2.4);
  vec3 seen = texture2D(tScene, uvR).rgb * mix(1.0, texture2D(tOcclusion, uvR).r, uOcclusion);
  vec3 transmit = exp(-vec3(0.82, 0.18, 0.36) * (path + max(depth, 0.0) * 0.8));
  vec3 under = seen * transmit + uScatter * (1.0 - exp(-path * 0.82 - max(depth, 0.0) * 0.9 - 0.05));

  // The mirrored garden, pulled into vertical streaks by the ripples.
  vec2 uvM = vRefl.xy / vRefl.w + vec2(soft.x * 0.55, soft.y * 0.85) / (1.0 + dist * 0.07);
  float stretch = (0.0035 + length(glide) * 0.075 + shallow * 0.006) * (0.65 + uGlow * 0.8);
  vec3 mirror = vec3(0.0), peak = vec3(0.0);
  float total = 0.0;
  float jig = fract(52.9829189 * fract(dot(gl_FragCoord.yx, vec2(0.06711056, 0.00583715)))) - 0.5;
  float soften = clamp(log2(max(stretch * uRes.y * 0.24, 1.0)), 0.0, 2.6);
  for (int i = -4; i <= 4; i++) {
    float o = (float(i) + jig * 0.8) / 4.0;
    vec3 s = textureLod(tRefl, uvM + vec2(0.0, o * stretch * 1.8), soften).rgb;
    float w = 1.0 - abs(o) * 0.82;
    mirror += s * w;
    total += w;
    peak = max(peak, s * w);
  }
  mirror /= total;
  mirror += max(peak - 0.75, 0.0) * 0.2 * uGlow;

  float cosine = max(dot(n, V), 0.0);
  float fresnel = clamp(0.03 + 1.25 * pow(1.0 - cosine, 4.6), 0.075 + uGlow * 0.12, 0.72);
  float brightness = dot(mirror, vec3(0.5, 0.4, 0.1));
  fresnel += (1.0 - fresnel) * smoothstep(0.55, 2.0, brightness) * 0.32 * uGlow;
  // As the light goes, the creek shows less of its bed and more of the sky.
  vec3 color = mix(under * (1.0 - uGlow * 0.3), mirror, fresnel);

  float crest = smoothstep(-0.3, 0.8, slope.y * 15.0 + slope.x * 5.0);
  color += uSheen * crest * crest * (0.6 + 0.8 * shallow);

  // Lamplight draws long ribbons down the current, broken apart by the crests.
  if (uGlow > 0.01) {
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float reach = 0.22 * (1.0 + shallow * 0.3) / (1.0 + dist * 0.035);
    // Broad swells bend the ribbons; the shallows chop them into pieces.
    float swellCrest = smoothstep(-0.5, 0.7, slopeAt(p * vec2(0.8, 2.3) + vec2(0.0, -uTime * 0.11)).y * 1.6 + glide.y * 5.0);
    vec3 ribbon = vec3(0.0);
    for (int i = 0; i < 24; i++) {
      float o = (float(i) + dither) / 24.0;
      float lean = o - 0.22;
      vec2 at = vRefl.xy / vRefl.w + vec2(soft.x * (0.35 + o * 0.9), soft.y * 0.5 + lean * reach);
      vec3 s = textureLod(tRefl, at, 2.0).rgb;
      ribbon += s * smoothstep(0.55, 1.35, dot(s, vec3(0.5, 0.4, 0.1))) * (1.0 - abs(lean));
    }
    ribbon /= 12.0;
    ribbon *= mix(0.6 + swellCrest * 0.75, swellCrest * swellCrest * 1.9, shallow * 0.75);
    color += ribbon * uGlow * 0.62;
  }

  // Sun sparkle, broken up by the canopy overhead.
  vec2 canopy = p + uSunDir.xz / max(uSunDir.y, 0.28) * 3.2;
  float patchLight = texture2D(uDappleTex, canopy * 0.115).r * 0.72 + texture2D(uDappleTex, canopy * 0.29 + vec2(0.31, 0.67)).g * 0.5;
  patchLight = mix(1.0, smoothstep(0.1, 0.7, patchLight) * 1.4 + 0.06, uDapple);
  vec3 H = normalize(V + uSunDir);
  float nh = max(dot(n, H), 0.0);
  color += uSunColor * (pow(nh, 1400.0) * 5.0 + pow(nh, 260.0) * 0.12) * patchLight * (1.0 - uGlow * 0.85);

  vec3 foamLight = uSunColor * 0.07 * patchLight + uScatter * 1.6 + mirror * 0.15;
  float flecks = smoothstep(0.22, 0.42, foamNoise);
  color = mix(color, foamLight * 2.1, clamp(foam * flecks * 1.15, 0.0, 0.68));
  color += foamLight * min(rim, 1.0) * 1.5;
  vec3 froth = foamLight * 3.2 + uSunColor * 0.1 + uScatter * 0.6;
  color = mix(color, froth, clamp(threads * (0.65 + flecks * 0.8), 0.0, 0.78));

  gl_FragColor = vec4(color, smoothstep(0.0, 0.014, straight));
}
`;

export function createWater() {
  const flow = bakeFlow();
  const boulderData = BOULDERS.map((b) => new THREE.Vector4(b.x, b.z, b.radius, b.top > 0 ? 1 : 0.4));
  const boulderDir = BOULDERS.map((b) => {
    // Direction of the current as it arrives, measured clear of the rock.
    const f = flow.sample(b.x, b.z - b.radius - 0.35);
    return new THREE.Vector2(f.x, f.z).normalize();
  });

  const reflectionTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const textureMatrix = new THREE.Matrix4();

  const uniforms = {
    tScene: { value: null },
    tDepth: { value: null },
    tRefl: { value: reflectionTarget.texture },
    tOcclusion: { value: null },
    uOcclusion: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.02 },
    uFar: { value: 200 },
    uRipple: { value: rippleTexture() },
    uFlow: { value: flow.texture },
    uFlowRect: { value: new THREE.Vector4(FLOW.xMin, FLOW.zMin, FLOW.xMax - FLOW.xMin, FLOW.zMax - FLOW.zMin) },
    uBoulders: { value: boulderData },
    uBoulderDir: { value: boulderDir },
    uTextureMatrix: { value: textureMatrix },
    uSunColor: { value: new THREE.Color() },
    uScatter: { value: new THREE.Color() },
    uSheen: { value: new THREE.Color() },
    uGlow: { value: 0 },
    uTime: shared.uTime,
    uWind: shared.uWind,
    uDapple: shared.uDapple,
    uSunDir: shared.uSunDir,
    uDappleTex: shared.uDappleTex,
    uFloaters: shared.uFloaters,
  };

  const geo = new THREE.PlaneGeometry(FLOW.xMax - FLOW.xMin, FLOW.zMax - FLOW.zMin, 8, 40);
  geo.rotateX(-Math.PI / 2);
  geo.translate((FLOW.xMin + FLOW.xMax) / 2, 0, (FLOW.zMin + FLOW.zMax) / 2);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;

  // Bubbles and specks riding the surface make the split in the current legible.
  const r = rng(77);
  const FLECKS = 760;
  const fleckGeo = new THREE.CircleGeometry(1, 7);
  fleckGeo.rotateX(-Math.PI / 2);
  const fleckAlpha = new THREE.InstancedBufferAttribute(new Float32Array(FLECKS), 1);
  fleckGeo.setAttribute('aAlpha', fleckAlpha);
  const fleckMat = new THREE.ShaderMaterial({
    uniforms: { tDepth: uniforms.tDepth, uRes: uniforms.uRes, uNear: uniforms.uNear, uFar: uniforms.uFar, uColor: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha; varying float vViewZ; varying vec2 vLocal;
      void main() {
        vAlpha = aAlpha; vLocal = position.xz;
        vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha; varying float vViewZ; varying vec2 vLocal;
      ${DEPTH_GLSL}
      void main() {
        if (viewDistance(gl_FragCoord.xy / uRes) < vViewZ) discard;
        float d = length(vLocal);
        float shape = smoothstep(1.0, 0.45, d) * (0.45 + 0.55 * smoothstep(0.2, 0.8, d));
        gl_FragColor = vec4(uColor, shape * vAlpha * smoothstep(0.35, 1.3, vViewZ));
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const flecks = new THREE.InstancedMesh(fleckGeo, fleckMat, FLECKS);
  flecks.frustumCulled = false;
  flecks.renderOrder = 1;

  const specks = [];
  const nearRocks = BOULDERS.filter((b) => b.top > 0 && b.z > -11 && b.z < 5);
  const spawn = (s, anywhere) => {
    if (r() < 0.45) {
      // Released just upstream of a boulder, so it has to choose a side.
      const b = r.pick(nearRocks);
      s.x = b.x + r.range(-1.2, 1.2) * b.radius;
      s.z = b.z - b.radius - r.range(0.06, 0.9);
    } else {
      s.z = anywhere ? r.range(-17, 7.5) : r() < 0.7 ? r.range(-9, 2) : r.range(-17, -9);
      for (let n = 0; n < 12; n++) {
        s.x = r.range(-2.4, 2.4);
        if (flow.sample(s.x, s.z).depth > 0.05) break;
      }
    }
    s.age = anywhere ? r() * 10 : 0;
    s.life = r.range(8, 18);
    s.size = 0.0024 + Math.pow(r(), 3) * 0.0072;
  };
  for (let i = 0; i < FLECKS; i++) {
    const s = {};
    spawn(s, true);
    specks.push(s);
  }

  const m = new THREE.Matrix4();
  const vel = {};
  function update(dt) {
    specks.forEach((s, i) => {
      flow.sample(s.x, s.z, vel);
      s.x += vel.x * dt * 0.95;
      s.z += vel.z * dt * 0.95;
      s.age += dt;
      for (const b of BOULDERS) {
        if (b.top <= 0) continue;
        const dx = s.x - b.x, dz = s.z - b.z, d = Math.hypot(dx, dz), min = b.radius + 0.018;
        if (d < min && d > 1e-4) {
          s.x = b.x + (dx / d) * min;
          s.z = b.z + (dz / d) * min;
        }
      }
      if (s.age > s.life || vel.depth < 0.015 || s.z > 8.5) spawn(s, false);
      const fade = Math.min(1, s.age * 0.8) * Math.min(1, (s.life - s.age) * 0.8);
      const stretch = 1 + Math.min(1.8, Math.hypot(vel.x, vel.z) * 2.5);
      const a = Math.atan2(vel.x, vel.z);
      const c = Math.cos(a), sn = Math.sin(a);
      m.set(c * s.size, 0, sn * s.size * stretch, s.x, 0, 1, 0, 0.0015, -sn * s.size, 0, c * s.size * stretch, s.z, 0, 0, 0, 1);
      flecks.setMatrixAt(i, m);
      fleckAlpha.array[i] = Math.max(0, fade) * 0.85;
    });
    flecks.instanceMatrix.needsUpdate = true;
    fleckAlpha.needsUpdate = true;
  }

  // Planar reflection, with the near plane bent onto the water so nothing
  // below the surface leaks into the mirror.
  const mirrorCam = new THREE.PerspectiveCamera();
  const look = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  function renderReflection(renderer, scene, camera) {
    camera.getWorldDirection(look);
    mirrorCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirrorCam.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirrorCam.up.y *= -1;
    mirrorCam.lookAt(mirrorCam.position.x + look.x, mirrorCam.position.y - look.y, mirrorCam.position.z + look.z);
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);

    plane.setFromNormalAndCoplanarPoint(THREE.Object3D.DEFAULT_UP, new THREE.Vector3(0, 0, 0));
    plane.applyMatrix4(mirrorCam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = mirrorCam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1 - 0.0008;
    e[14] = clip.w;
    mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();

    renderer.setRenderTarget(reflectionTarget);
    renderer.clear();
    renderer.render(scene, mirrorCam);
  }

  return { mesh, flecks, uniforms, update, renderReflection, reflectionTarget, flow, fleckColor: fleckMat.uniforms.uColor.value };
}
