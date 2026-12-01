// Shared uniforms and a material patcher that adds the garden's common effects:
// dappled canopy light, caustics, scanned stone, wet bands, moss, wind and
// leaf translucency.
import * as THREE from 'three';
import { dappleTexture } from './textures.js';

export const MAX_FLOATERS = 6;

export const shared = {
  uTime: { value: 0 },
  uWind: { value: 0.4 },
  uSunDir: { value: new THREE.Vector3(-0.5, 0.75, 0.35).normalize() },
  uSunLight: { value: new THREE.Color(1, 0.95, 0.85) },
  uEnvTint: { value: new THREE.Color(1, 1, 1) },
  uDapple: { value: 1 },
  uCaustic: { value: 1 },
  uDappleTex: { value: null },
  uCausticTex: { value: null },
  // x, z, radius, strength of leaves floating on the surface (they cast shadows).
  uFloaters: { value: Array.from({ length: MAX_FLOATERS }, () => new THREE.Vector4(0, 100, 0, 0)) },
};

export function initShared() {
  shared.uDappleTex.value = dappleTexture();
}

export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x),
                 mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
                 mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

const SUNMASK_GLSL = /* glsl */ `
uniform float uTime, uWind, uDapple, uCaustic;
uniform vec3 uSunDir;
uniform sampler2D uDappleTex, uCausticTex;
uniform vec4 uFloaters[${MAX_FLOATERS}];

// Light focused by the ripples, from two drifting copies of the caustic tile.
float causticAt(vec2 q) {
  float a = texture2D(uCausticTex, q * 0.78 + vec2(0.012, 0.046) * uTime).r;
  float b = texture2D(uCausticTex, q * 1.31 + vec2(-0.019, 0.071) * uTime + 0.37).r;
  return min(a, b) * 0.75 + (a + b) * 0.25;
}

vec3 sunMaskAt(vec3 wp) {
  vec2 slope = uSunDir.xz / max(uSunDir.y, 0.28);
  vec2 p = wp.xz + slope * (3.2 - wp.y);
  vec2 sway = vec2(sin(uTime * 0.71 + p.y * 0.9), cos(uTime * 0.53 + p.x * 0.8)) * (0.004 + 0.012 * uWind);
  float a = texture2D(uDappleTex, p * 0.115 + sway * 0.6).r;
  float b = texture2D(uDappleTex, p * 0.29 - sway + vec2(0.31, 0.67)).g;
  float light = smoothstep(0.08, 0.72, a * 0.72 + b * 0.5);
  vec3 m = vec3(mix(1.0, 0.25 + light * 1.35, uDapple));

  if (wp.y < 0.0) {
    float depth = -wp.y;
    vec2 q = wp.xz + vec2(sin(wp.z * 3.1 + uTime * 0.9), cos(wp.x * 2.7 + uTime * 0.7)) * 0.025;
    float spread = 0.0014 + depth * 0.004;
    vec3 c = vec3(causticAt(q + vec2(spread, 0.0)), causticAt(q), causticAt(q - vec2(spread, 0.0)));
    float fade = smoothstep(0.0, 0.035, depth) * uCaustic;
    // Light gathers into the web even where the canopy leaves only a soft patch.
    m = mix(m, max(m, vec3(0.72)), fade * 0.6);
    m *= mix(vec3(1.0), vec3(0.45) + c * 2.4, fade);

    // Shadows of floating leaves, cast down onto the gravel.
    vec2 surf = wp.xz + uSunDir.xz / max(uSunDir.y, 0.35) * depth;
    for (int i = 0; i < ${MAX_FLOATERS}; i++) {
      vec4 f = uFloaters[i];
      float d = distance(surf, f.xy);
      if (d < f.z * 1.4) {
        vec2 r = surf - f.xy;
        float lobes = 0.8 + 0.2 * cos(atan(r.y, r.x) * 7.0);
        m *= 1.0 - f.w * (1.0 - smoothstep(f.z * lobes * 0.62, f.z * lobes * 1.1, d));
      }
    }
  }
  return m;
}
`;

// Scanned surfaces projected from three directions, so no mesh needs unwrapping.
const TRIPLANAR_PARS = /* glsl */ `
uniform sampler2D tTriColor, tTriNormal, tTriArm;
uniform vec3 uTriTint;
uniform float uTriScale, uTriSaturation, uTriContrast, uTriNormal, uTriRough;
vec3 gTriNormal = vec3(0.0, 1.0, 0.0);
float gTriRough = 1.0;
`;

const TRIPLANAR_COLOR = /* glsl */ `
{
  vec3 wn = normalize(vWNormal);
  vec3 bw = pow(abs(wn), vec3(5.0));
  bw /= bw.x + bw.y + bw.z;
  vec3 q = vWPos * uTriScale + vTriShift;
  vec2 ux = q.zy, uy = q.xz + 0.37, uz = q.xy + 0.71;
  vec3 c = texture2D(tTriColor, ux).rgb * bw.x + texture2D(tTriColor, uy).rgb * bw.y + texture2D(tTriColor, uz).rgb * bw.z;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uTriSaturation);
  // Water-polished stones show far less of the rough face's mottling.
  c = mix(vec3(0.2), c, uTriContrast);
  diffuseColor.rgb *= c * uTriTint;
  vec3 arm = texture2D(tTriArm, ux).rgb * bw.x + texture2D(tTriArm, uy).rgb * bw.y + texture2D(tTriArm, uz).rgb * bw.z;
  gAO = mix(1.0, arm.r, 0.85);

  gTriRough = arm.g * uTriRough;
  vec3 nx = texture2D(tTriNormal, ux).xyz * 2.0 - 1.0;
  vec3 ny = texture2D(tTriNormal, uy).xyz * 2.0 - 1.0;
  vec3 nz = texture2D(tTriNormal, uz).xyz * 2.0 - 1.0;
  nx.xy *= uTriNormal; ny.xy *= uTriNormal; nz.xy *= uTriNormal;
  vec3 tx = vec3(nx.xy + wn.zy, abs(nx.z) * wn.x);
  vec3 ty = vec3(ny.xy + wn.xz, abs(ny.z) * wn.y);
  vec3 tz = vec3(nz.xy + wn.xy, abs(nz.z) * wn.z);
  gTriNormal = normalize(tx.zyx * bw.x + ty.xzy * bw.y + tz.xyz * bw.z);
}
`;

// Ageing for meshes that carry baked (shade, exposure, moss, tone) per vertex.
const WEATHER_COLOR = /* glsl */ `
{
  float shade = vWeather.x, open = vWeather.y, growth = vWeather.z;
  diffuseColor.rgb *= 1.0 + (vWeather.w - 0.5) * uWeather.z;

  // Sun and rain bleach exposed wood to a silver grey, in streaks.
  float streak = noise3(vWPos * vec3(11.0, 2.4, 11.0)) * 0.65 + noise3(vWPos * 37.0) * 0.35;
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 grey = vec3(lum * 1.65 + 0.028) * vec3(0.97, 1.0, 1.02);
  float silver = clamp(uWeather.x * smoothstep(0.08, 0.85, open) * (0.35 + 1.25 * streak), 0.0, 0.94);
  diffuseColor.rgb = mix(diffuseColor.rgb, grey, silver);

  // Dirt settles into joints and washes down beneath them.
  float run = noise3(vWPos * vec3(19.0, 1.7, 19.0));
  float dirt = (1.0 - smoothstep(0.3, 0.95, shade)) * (0.45 + 1.1 * run) + smoothstep(0.58, 0.82, run) * 0.28;
  diffuseColor.rgb *= 1.0 - clamp(dirt * uWeather.w * 0.75, 0.0, 0.7) * vec3(0.82, 0.9, 1.0);

  // Pale lichen blooms in rough discs.
  float bloom = noise3(vWPos * 7.5 + 3.0) * 0.7 + noise3(vWPos * 31.0) * 0.3;
  float lichen = uLichen * smoothstep(0.66, 0.74, bloom) * smoothstep(0.3, 0.8, open) * smoothstep(0.35, 0.65, noise3(vWPos * 105.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.38, 0.27), lichen);

  float clumps = noise3(vWPos * 11.0) * 0.55 + noise3(vWPos * 39.0) * 0.3 + noise3(vWPos * 120.0) * 0.15;
  gMoss = smoothstep(0.66, 0.84, growth * uWeather.y * 0.85 + clumps * 0.75) * step(0.001, uWeather.y);
  vec3 moss = mix(vec3(0.018, 0.04, 0.004), vec3(0.11, 0.17, 0.014), noise3(vWPos * 58.0));
  moss = mix(moss, vec3(0.2, 0.2, 0.025), smoothstep(0.6, 0.85, noise3(vWPos * 9.0 + 21.0)) * 0.7);
  moss *= 0.55 + 0.9 * noise3(vWPos * 210.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, moss, gMoss);
  gAO = min(gAO, mix(1.0, shade, 0.7));
}
`;

const LIGHTS_CHUNK = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= gSunMask;',
);

/**
 * opts:
 *   triplanar {set, scale, tint, saturation, normal, rough}   scanned surface
 *   wet, moss (0..1)                      stone treatment
 *   sway {amp, flutter, weight}           wind; weight is a GLSL expression
 *   weather {silver, moss, tone, grime, lichen}   ageing driven by baked vertex data
 *   translucency (0..1)                   light glowing through leaves
 *   coverage                              keeps alpha-tested leaves full at distance
 *   fragmentPars, color, normal, rough    extra GLSL snippets
 *   vertexPars, vertex, uniforms, key
 */
export function patch(material, opts = {}) {
  const { triplanar, weather, uniforms: extra, ...o } = { wet: false, moss: 0, translucency: 0, ...opts };
  const own = { ...(extra || {}) };
  if (weather) {
    const w = { silver: 0, moss: 0, tone: 0, grime: 0, lichen: 0, ...weather };
    own.uWeather = { value: new THREE.Vector4(w.silver, w.moss, w.tone, w.grime) };
    own.uLichen = { value: w.lichen };
  }
  if (triplanar) {
    Object.assign(own, {
      tTriColor: { value: triplanar.set.color },
      tTriNormal: { value: triplanar.set.normal },
      tTriArm: { value: triplanar.set.arm },
      uTriScale: { value: triplanar.scale },
      uTriTint: { value: new THREE.Color().setRGB(...(triplanar.tint || [1, 1, 1])) },
      uTriSaturation: { value: triplanar.saturation ?? 1 },
      uTriContrast: { value: triplanar.contrast ?? 1 },
      uTriNormal: { value: triplanar.normal ?? 1 },
      uTriRough: { value: triplanar.rough ?? 1 },
    });
  }
  const key = JSON.stringify({ ...o, tri: !!triplanar, aged: !!weather, own: Object.keys(own) });
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    let vs = shader.vertexShader;
    let fs = shader.fragmentShader;

    const sway = o.sway
      ? /* glsl */ `
        {
          vec3 anchor = wp4.xyz;
          #ifdef USE_INSTANCING
            anchor = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          #endif
          float w = ${o.sway.weight || '1.0'};
          float ph = anchor.x * 1.3 + anchor.z * 0.9 + anchor.y * 0.7;
          // Neighbouring leaves move together as a bough, then shiver on their own.
          float bough = anchor.x * 0.9 + anchor.z * 0.7 + anchor.y * 0.5;
          float gust = 0.3 + uWind;
          vec3 off = vec3(
            sin(uTime * 1.15 + bough) * 0.62 + sin(uTime * 2.4 + bough * 2.1) * 0.38,
            sin(uTime * 1.6 + bough * 1.7) * 0.45,
            cos(uTime * 0.93 + bough * 1.3) * 0.62) * ${(o.sway.amp ?? 0.02).toFixed(4)} * gust * w;
          off += vec3(
            sin(uTime * 5.1 + ph * 17.0 + wp4.x * 21.0),
            sin(uTime * 4.3 + ph * 23.0 + wp4.z * 17.0),
            cos(uTime * 4.7 + ph * 13.0 + wp4.y * 19.0)) * ${(o.sway.flutter ?? 0).toFixed(4)} * (0.2 + uWind) * w;
          wp4.xyz += off;
        }`
      : '';

    const shift = triplanar
      ? /* glsl */ `
        vTriShift = vec3(0.0);
        #ifdef USE_INSTANCING
          vTriShift = fract(instanceMatrix[3].xyz * vec3(7.31, 3.17, 5.93));
        #endif`
      : '';

    vs = vs
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform float uTime, uWind;
        ${triplanar ? 'varying vec3 vTriShift;' : ''}
        ${weather ? 'attribute vec4 aWeather; varying vec4 vWeather; varying vec2 vMapUvPlain;' : ''}
        ${o.vertexPars || ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wp4 = vec4(transformed, 1.0);
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          // Undo any squashing of the instance before turning its normals.
          mat3 inst = mat3(instanceMatrix);
          wn = inst * (wn / vec3(dot(inst[0], inst[0]), dot(inst[1], inst[1]), dot(inst[2], inst[2])));
          wp4 = instanceMatrix * wp4;
        #endif
        wp4 = modelMatrix * wp4;
        ${sway}
        ${shift}
        vWPos = wp4.xyz;
        vWNormal = normalize(mat3(modelMatrix) * wn);
        ${weather ? 'vWeather = aWeather; vMapUvPlain = uv;' : ''}
        ${o.vertex || ''}
        vec4 mvPosition = viewMatrix * wp4;
        gl_Position = projectionMatrix * mvPosition;`,
      );

    let color = '';
    if (triplanar) color += TRIPLANAR_COLOR;
    // A material's own grain is laid down before the weather acts on it.
    if (weather) color += `${o.color || ''}\n${WEATHER_COLOR}`;
    if (o.moss > 0) {
      color += /* glsl */ `
        {
          float n = noise3(vWPos * 6.5) * 0.62 + noise3(vWPos * 21.0) * 0.38;
          float up = normalize(vWNormal).y;
          gMoss = smoothstep(${(0.98 - o.moss * 0.72).toFixed(3)}, ${(1.14 - o.moss * 0.72).toFixed(3)}, up * 0.55 + n * 0.62) * smoothstep(0.025, 0.1, vWPos.y);
          vec3 moss = mix(vec3(0.022, 0.048, 0.004), vec3(0.12, 0.19, 0.016), noise3(vWPos * 52.0));
          moss *= 0.55 + 0.9 * noise3(vWPos * 190.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, moss, gMoss);
        }`;
    }
    if (o.wet) {
      color += /* glsl */ `
        {
          float edge = vWPos.y + (noise3(vWPos * 24.0) - 0.5) * 0.026;
          gWet = 1.0 - smoothstep(0.008, 0.05, edge);
          float sunk = smoothstep(0.004, -0.04, vWPos.y);
          diffuseColor.rgb *= mix(1.0, mix(0.56, 0.9, sunk), gWet);
          // A faint film of algae settles on the deeper stones.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.93, 1.02, 0.86), smoothstep(-0.04, -0.2, vWPos.y));
        }`;
    }

    fs = fs
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform vec3 uSunLight, uEnvTint;
        vec3 gSunMask = vec3(1.0);
        float gMoss = 0.0, gWet = 0.0;
        float gAO = 1.0, gMetalLoss = 0.0;
        ${triplanar ? `varying vec3 vTriShift;${TRIPLANAR_PARS}` : ''}
        ${weather ? 'varying vec4 vWeather; varying vec2 vMapUvPlain; uniform vec4 uWeather; uniform float uLichen;' : ''}
        ${NOISE_GLSL}
        ${SUNMASK_GLSL}
        ${o.fragmentPars || ''}`,
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${weather ? '' : o.color || ''}\n${color}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${triplanar ? 'roughnessFactor *= gTriRough;' : ''}
        roughnessFactor = mix(roughnessFactor, 1.0, gMoss);
        roughnessFactor = mix(roughnessFactor, 0.22, gWet * step(0.0, vWPos.y));
        roughnessFactor = mix(roughnessFactor, 0.9, gMetalLoss);
        ${o.rough || ''}`,
      )
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= (1.0 - gMetalLoss) * (1.0 - gMoss);')
      .replace('#include <lights_fragment_begin>', `gSunMask = sunMaskAt(vWPos);\n${LIGHTS_CHUNK}`)
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #ifdef USE_ENVMAP
          #ifdef RE_IndirectDiffuse
            iblIrradiance *= uEnvTint;
          #endif
          #ifdef RE_IndirectSpecular
            radiance *= uEnvTint;
          #endif
        #endif`,
      );

    let normalCode = '';
    if (triplanar) normalCode += 'normal = normalize((viewMatrix * vec4(gTriNormal, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);\n';
    if (triplanar || weather) {
      fs = fs.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO;
        ${weather ? 'reflectedLight.directDiffuse *= mix(1.0, vWeather.x, 0.22); reflectedLight.directSpecular *= vWeather.x;' : ''}`,
      );
    }
    if (o.gloss !== undefined) {
      fs = fs.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\nreflectedLight.directSpecular *= ${o.gloss.toFixed(3)}; reflectedLight.indirectSpecular *= ${o.gloss.toFixed(3)};`,
      );
    }
    normalCode += o.normal || '';
    if (normalCode) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normalCode}`);

    // Soft upright normals on both faces, for mosses made of many tiny blades.
    if (o.upright) fs = fs.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');

    if (o.coverage) {
      fs = fs.replace(
        '#include <alphatest_fragment>',
        `{
          vec2 tc = vMapUv * vec2(textureSize(map, 0));
          vec2 dx = dFdx(tc), dy = dFdy(tc);
          float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
          diffuseColor.a *= 1.0 + lod * 0.2;
        }
        #include <alphatest_fragment>`,
      );
    }
    if (o.translucency > 0) {
      fs = fs.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 toEye = normalize(cameraPosition - vWPos);
          float back = pow(clamp(dot(-toEye, uSunDir), 0.0, 1.0), 3.0);
          float facingDown = smoothstep(0.25, -0.5, toEye.y);
          // Transmitted light turns a leaf warmer and brighter than reflected light.
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.25, 0.55) * uSunLight * sunMaskAt(vWPos).r
            * (0.035 + 0.24 * back + 0.11 * facingDown) * ${o.translucency.toFixed(3)};
        }`,
      );
    }

    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  };
  return material;
}

export const standard = (params, opts) => patch(new THREE.MeshStandardMaterial(params), opts);

/** A material for a scanned model, using its own unwrapped textures. */
export function scanned(model, params = {}, opts = {}) {
  return standard(
    {
      map: model.color,
      normalMap: model.normal,
      normalScale: new THREE.Vector2(1, -1),
      roughnessMap: model.arm,
      aoMap: model.arm,
      metalness: 0,
      ...params,
    },
    opts,
  );
}

/** A material for one of the tiling scans, mapped with the mesh's own UVs. */
export function textured(set, params = {}, opts = {}) {
  return standard(
    { map: set.color, normalMap: set.normal, roughnessMap: set.arm, aoMap: set.arm, metalness: 0, ...params },
    opts,
  );
}
