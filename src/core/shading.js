// The garden's materials: ordinary node materials plus the effects they share —
// scanned stone, wet bands, moss, weathering, wind and leaf translucency.
// (Dappled light and caustics arrive through the sun itself, see tsl.js.)
import * as THREE from 'three';
import {
  Fn, texture, uv, uniform, property, attribute, vec2, vec3, vec4, float, mix, smoothstep, step, abs, pow, clamp,
  normalize, dot, max, min, sin, cos, fract, log2, dFdx, dFdy, positionWorld, positionLocal, positionGeometry,
  positionPrevious, normalWorld, normalWorldGeometry, cameraViewMatrix, cameraPosition, transformNormalByViewMatrix,
  faceDirection, materialColor, materialRoughness, materialMetalness, materialEmissive, materialNormal, diffuseColor,
  instanceColor, pmremTexture, materialEnvRotation, materialEnvIntensity, PI,
} from 'three/tsl';
import { shared, environment, noise3, sunMask, ramp, waterGlints } from './tsl.js';
import { probeLight } from './probes.js';

export { shared, environment, noise3, sunMask, ramp };

const LUMA = vec3(0.2126, 0.7152, 0.0722);

// The measured bounced light, and how much of it replaces the open-sky light.
function bounced(share = 1) {
  const probe = probeLight(positionWorld, normalWorld);
  // Below the surface it counts for less, so the creek bed stays clear to see.
  const dry = mix(float(0.4), float(1), smoothstep(-0.06, 0.08, positionWorld.y));
  return {
    light: probe.light.mul(shared.uBounceGain).toVar(),
    weight: shared.uBounce.mul(probe.reach).mul(share).mul(dry).toVar(),
  };
}

// Swaps in the bounced light, then applies the extra shading a material asks for.
class GardenLighting extends THREE.PhysicalLightingModel {
  constructor(material) {
    super();
    this.material = material;
  }

  indirect(builder) {
    const { gardenAoNode: ao, gardenShadeNode: shade, gardenGlossNode: gloss, gardenBounceNode: share } = this.material;
    const { radiance, iblIrradiance, reflectedLight: light } = builder.context;
    const { light: arriving, weight } = bounced(share ?? 1);
    // Where less light arrives, less of the open sky shows in the reflections.
    const dimming = clamp(dot(arriving, LUMA).div(max(dot(iblIrradiance, LUMA), 0.0001)), 0.3, 1.15);
    radiance.mulAssign(mix(float(1), dimming, weight));
    iblIrradiance.assign(mix(iblIrradiance, arriving, weight));
    super.indirect(builder);
    if (ao) {
      light.indirectDiffuse.mulAssign(ao);
      light.indirectSpecular.mulAssign(ao);
    }
    if (shade) {
      light.directDiffuse.mulAssign(mix(float(1), shade, 0.22));
      light.directSpecular.mulAssign(shade);
    }
    if (gloss) {
      light.directSpecular.mulAssign(gloss);
      light.indirectSpecular.mulAssign(gloss);
    }
  }
}

class GardenMaterial extends THREE.MeshStandardNodeMaterial {
  constructor(params) {
    super(params);
    this.gardenAoNode = null;
    this.gardenShadeNode = null;
    this.gardenGlossNode = null;
    this.gardenBounceNode = null;
    this.gardenGlintsNode = null;
  }

  setupLightingModel() {
    return new GardenLighting(this);
  }

  setupMaterialLightings(builder) {
    const list = super.setupMaterialLightings(builder);
    if (this.gardenGlintsNode) list.push(new THREE.IrradianceNode(this.gardenGlintsNode));
    return list;
  }
}

// The cheaper matte material for far foliage, still lit by the forest around it.
class GardenMatte extends THREE.MeshLambertNodeMaterial {
  setupMaterialLightings(builder) {
    const list = super.setupMaterialLightings(builder);
    const direction = materialEnvRotation.mul(vec4(normalWorld, 0)).xyz;
    const sky = pmremTexture(environment.map, direction, float(1)).rgb;
    const open = sky.mul(shared.uEnvTint).mul(materialEnvIntensity).mul(PI);
    list.push(new THREE.IrradianceNode(Fn(() => {
      const { light, weight } = bounced(this.gardenBounce);
      return mix(open, light, weight);
    })()));
    return list;
  }
}

// ---------------------------------------------------------------- wind
function swaying({ amp = 0.02, flutter = 0, weight }) {
  const { uTime, uTimePrev, uWind } = shared;
  return Fn((builder) => {
    const anchored = builder.geometry.hasAttribute('aAnchor');
    const wp = positionLocal.toVar();
    const anchor = anchored ? attribute('aAnchor', 'vec3') : wp;
    const w = weight ? weight(positionGeometry) : float(1);
    const ph = anchor.x.mul(1.3).add(anchor.z.mul(0.9)).add(anchor.y.mul(0.7));
    // Neighbouring leaves move together as a bough, then shiver on their own.
    const bough = anchor.x.mul(0.9).add(anchor.z.mul(0.7)).add(anchor.y.mul(0.5));
    const gust = uWind.add(0.3);
    const offset = (t) => {
      const slow = vec3(
        sin(t.mul(1.15).add(bough)).mul(0.62).add(sin(t.mul(2.4).add(bough.mul(2.1))).mul(0.38)),
        sin(t.mul(1.6).add(bough.mul(1.7))).mul(0.45),
        cos(t.mul(0.93).add(bough.mul(1.3))).mul(0.62),
      ).mul(gust.mul(amp)).mul(w);
      const quick = vec3(
        sin(t.mul(5.1).add(ph.mul(17)).add(wp.x.mul(21))),
        sin(t.mul(4.3).add(ph.mul(23)).add(wp.z.mul(17))),
        cos(t.mul(4.7).add(ph.mul(13)).add(wp.y.mul(19))),
      ).mul(uWind.add(0.2).mul(flutter)).mul(w);
      return slow.add(quick);
    };
    if (builder.needsPreviousData()) positionPrevious.assign(positionPrevious.add(offset(uTimePrev)));
    return wp.add(offset(uTime));
  })();
}

// ---------------------------------------------------------------- surfaces
// Scanned surfaces projected from three directions, so no mesh needs unwrapping.
function triplanar({ set, scale, tint = [1, 1, 1], saturation = 1, contrast = 1, normal = 1, rough = 1 }) {
  const u = {
    scale: uniform(scale), tint: uniform(new THREE.Color().setRGB(...tint)),
    saturation: uniform(saturation), contrast: uniform(contrast), normal: uniform(normal), rough: uniform(rough),
  };
  const frame = (builder) => {
    const wn = normalize(normalWorldGeometry).toVar();
    const b = pow(abs(wn), vec3(5)).toVar();
    const bw = b.div(b.x.add(b.y).add(b.z)).toVar();
    const shift = builder.geometry.hasAttribute('aAnchor')
      ? fract(attribute('aAnchor', 'vec3').mul(vec3(7.31, 3.17, 5.93))).toVarying()
      : vec3(0);
    const q = positionWorld.mul(u.scale).add(shift).toVar();
    return { wn, bw, ux: q.zy, uy: q.xz.add(0.37), uz: q.xy.add(0.71) };
  };
  const blend = (map, f) => texture(map, f.ux).rgb.mul(f.bw.x)
    .add(texture(map, f.uy).rgb.mul(f.bw.y))
    .add(texture(map, f.uz).rgb.mul(f.bw.z));

  return {
    color(builder, c, g) {
      const f = frame(builder);
      const base = blend(set.color, f).toVar();
      const toned = mix(vec3(dot(base, LUMA)), base, u.saturation);
      // Water-polished stones show far less of the rough face's mottling.
      c.mulAssign(mix(vec3(0.2), toned, u.contrast).mul(u.tint));
      const arm = blend(set.arm, f).toVar();
      g.ao.assign(mix(float(1), arm.r, 0.85));
      g.rough.assign(arm.g.mul(u.rough));
    },
    normal: Fn((builder) => {
      const f = frame(builder);
      const { wn, bw } = f;
      const read = (at) => {
        const n = texture(set.normal, at).xyz.mul(2).sub(1).toVar();
        return vec3(n.xy.mul(u.normal), n.z);
      };
      const nx = read(f.ux).toVar(), ny = read(f.uy).toVar(), nz = read(f.uz).toVar();
      const tx = vec3(nx.xy.add(wn.zy), abs(nx.z).mul(wn.x));
      const ty = vec3(ny.xy.add(wn.xz), abs(ny.z).mul(wn.y));
      const tz = vec3(nz.xy.add(wn.xy), abs(nz.z).mul(wn.z));
      const world = normalize(tx.zyx.mul(bw.x).add(ty.xzy.mul(bw.y)).add(tz.xyz.mul(bw.z)));
      return transformNormalByViewMatrix(world, cameraViewMatrix).mul(faceDirection);
    }),
  };
}

// Moss colours are final, so undo the per-instance tint applied afterwards.
const untinted = (builder, colour) => (builder.object.instanceColor ? colour.div(max(instanceColor, 0.05)) : colour);

// Ageing for meshes that carry baked (shade, exposure, moss, tone) per vertex.
function weathering(w) {
  const k = { silver: 0, moss: 0, tone: 0, grime: 0, lichen: 0, ...w };
  const silvering = uniform(k.silver), growing = uniform(k.moss), toning = uniform(k.tone);
  const grime = uniform(k.grime), lichened = uniform(k.lichen);
  return (builder, c, g) => {
    const wp = positionWorld;
    const baked = attribute('aWeather', 'vec4');
    const shade = baked.x, open = baked.y, growth = baked.z;
    c.mulAssign(baked.w.sub(0.5).mul(toning).add(1));

    // Sun and rain bleach exposed wood to a silver grey, in streaks.
    const streak = noise3(wp.mul(vec3(11, 2.4, 11))).mul(0.65).add(noise3(wp.mul(37)).mul(0.35));
    const grey = vec3(dot(c, LUMA).mul(1.65).add(0.028)).mul(vec3(0.97, 1.0, 1.02));
    const silver = clamp(silvering.mul(smoothstep(0.08, 0.85, open)).mul(streak.mul(1.25).add(0.35)), 0, 0.94);
    c.assign(mix(c, grey, silver));

    // Dirt settles into joints and washes down beneath them.
    const run = noise3(wp.mul(vec3(19, 1.7, 19))).toVar();
    const dirt = smoothstep(0.3, 0.95, shade).oneMinus().mul(run.mul(1.1).add(0.45)).add(smoothstep(0.58, 0.82, run).mul(0.28));
    c.mulAssign(vec3(1).sub(vec3(0.82, 0.9, 1.0).mul(clamp(dirt.mul(grime).mul(0.75), 0, 0.7))));

    // Pale lichen blooms in rough discs.
    const bloom = noise3(wp.mul(7.5).add(3)).mul(0.7).add(noise3(wp.mul(31)).mul(0.3));
    const lichen = lichened.mul(smoothstep(0.66, 0.74, bloom)).mul(smoothstep(0.3, 0.8, open))
      .mul(smoothstep(0.35, 0.65, noise3(wp.mul(105))));
    c.assign(mix(c, vec3(0.34, 0.38, 0.27), lichen));

    const clumps = noise3(wp.mul(11)).mul(0.55).add(noise3(wp.mul(39)).mul(0.3)).add(noise3(wp.mul(120)).mul(0.15));
    g.moss.assign(smoothstep(0.66, 0.84, growth.mul(growing).mul(0.85).add(clumps.mul(0.75))).mul(step(0.001, growing)));
    const green = mix(vec3(0.018, 0.04, 0.004), vec3(0.11, 0.17, 0.014), noise3(wp.mul(58))).toVar();
    green.assign(mix(green, vec3(0.2, 0.2, 0.025), smoothstep(0.6, 0.85, noise3(wp.mul(9).add(21))).mul(0.7)));
    green.mulAssign(noise3(wp.mul(210)).mul(0.9).add(0.55));
    c.assign(mix(c, untinted(builder, green), g.moss));
    g.ao.assign(min(g.ao, mix(float(1), shade, 0.7)));
  };
}

function mossed(amount) {
  const level = uniform(amount);
  return (builder, c, g) => {
    const wp = positionWorld;
    const n = noise3(wp.mul(6.5)).mul(0.62).add(noise3(wp.mul(21)).mul(0.38));
    const up = normalize(normalWorldGeometry).y;
    const edge = level.mul(-0.72);
    g.moss.assign(smoothstep(edge.add(0.98), edge.add(1.14), up.mul(0.55).add(n.mul(0.62))).mul(smoothstep(0.025, 0.1, wp.y)));
    const green = mix(vec3(0.022, 0.048, 0.004), vec3(0.12, 0.19, 0.016), noise3(wp.mul(52)))
      .mul(noise3(wp.mul(190)).mul(0.9).add(0.55));
    c.assign(mix(c, untinted(builder, green), g.moss));
  };
}

function wetted(c, g) {
  const wp = positionWorld;
  const edge = wp.y.add(noise3(wp.mul(24)).sub(0.5).mul(0.026));
  g.wet.assign(smoothstep(0.008, 0.05, edge).oneMinus());
  const sunk = ramp(0.004, -0.04, wp.y);
  c.mulAssign(mix(float(1), mix(float(0.56), float(0.9), sunk), g.wet));
  // A faint film of algae settles on the deeper stones.
  c.assign(mix(c, c.mul(vec3(0.93, 1.02, 0.86)), ramp(-0.04, -0.2, wp.y)));
}

// ---------------------------------------------------------------- materials
/**
 * opts:
 *   triplanar {set, scale, tint, saturation, contrast, normal, rough}
 *   wet (bool), moss (0..1)                stone treatment
 *   sway {amp, flutter, weight(position)}  wind
 *   weather {silver, moss, tone, grime, lichen}   ageing from baked vertex data
 *   translucency (0..1)                    light glowing through leaves
 *   coverage                               keeps alpha-tested leaves full at distance
 *   gloss                                  scales the highlights
 *   upright                                the same soft normal on both faces
 *   color(c, g)                            the material's own grain, editing colour c
 *   roughness(g), normal()                 replace the roughness or normal
 *   ownAo                                  apply g.ao set by color()
 *   bounce (0..1)                          how much the measured bounced light counts
 *   glints: false                          never lit from below by the water
 */
function dressUp(material, opts) {
  const { triplanar: tri, weather, wet, moss = 0, sway, translucency = 0, coverage, gloss, upright, color: grain, ownAo } = opts;
  const shiny = material.isMeshStandardNodeMaterial;
  const g = {
    ao: property('float', 'gardenAo'),
    moss: property('float', 'gardenMoss'),
    wet: property('float', 'gardenWet'),
    metalLoss: property('float', 'gardenMetalLoss'),
    rough: property('float', 'gardenRough'),
  };
  const surface = tri ? triplanar(tri) : null;
  const aged = weather ? weathering(weather) : null;
  const greened = moss > 0 ? mossed(moss) : null;
  const painted = surface || aged || greened || wet || grain || opts.roughness;

  if (painted) {
    material.colorNode = Fn((builder) => {
      g.ao.assign(1);
      g.moss.assign(0);
      g.wet.assign(0);
      g.metalLoss.assign(0);
      g.rough.assign(1);
      const c = materialColor.rgb.toVar('gardenColor');
      // A material's own grain is laid down before the weather acts on it.
      if (grain && !aged) grain(c, g);
      surface?.color(builder, c, g);
      if (grain && aged) grain(c, g);
      aged?.(builder, c, g);
      greened?.(builder, c, g);
      if (wet) wetted(c, g);
      return vec4(c, 1);
    })();
  }

  // Cut-out alpha travels separately, which the shadow pass also understands.
  const cutOut = material.alphaTest > 0 && material.map;
  if (cutOut) {
    let alpha = painted ? texture(material.map).a : float(1);
    if (coverage) {
      const { width, height } = material.map.image;
      const tc = uv().mul(vec2(width, height));
      const dx = dFdx(tc), dy = dFdy(tc);
      const lod = max(log2(max(dot(dx, dx), dot(dy, dy))).mul(0.5), 0);
      alpha = alpha.mul(lod.mul(0.2).add(1));
    }
    material.opacityNode = alpha;
  }

  if (shiny && painted) {
    let r = materialRoughness;
    if (surface) r = r.mul(g.rough);
    r = mix(r, float(1), g.moss);
    r = mix(r, float(0.22), g.wet.mul(step(0, positionWorld.y)));
    r = mix(r, float(0.9), g.metalLoss);
    material.roughnessNode = opts.roughness ? opts.roughness(g) : r;
    material.metalnessNode = materialMetalness.mul(g.metalLoss.oneMinus()).mul(g.moss.oneMinus());
  }

  if (opts.normal) material.normalNode = opts.normal();
  else if (surface) material.normalNode = surface.normal();
  else if (upright) material.normalNode = materialNormal.mul(faceDirection);

  // Leaves are thin and let light through, so the probes shade them less.
  const share = opts.bounce ?? (translucency > 0 ? 0.65 : 1);
  if (!shiny) material.gardenBounce = share;
  if (shiny) {
    if (share !== 1) material.gardenBounceNode = float(share);
    if (opts.glints !== false) material.gardenGlintsNode = waterGlints(positionWorld, normalWorld);
    if (surface || aged || ownAo) material.gardenAoNode = g.ao;
    if (aged) material.gardenShadeNode = attribute('aWeather', 'vec4').x;
    if (gloss !== undefined) material.gardenGlossNode = float(gloss);
  }

  if (sway) material.positionNode = swaying(sway);

  if (translucency > 0) {
    const toEye = normalize(cameraPosition.sub(positionWorld));
    const back = pow(clamp(dot(toEye.negate(), shared.uSunDir), 0, 1), 3);
    const facingDown = ramp(0.25, -0.5, toEye.y);
    // Transmitted light turns a leaf warmer and brighter than reflected light.
    const through = diffuseColor.rgb.mul(vec3(1.15, 1.25, 0.55)).mul(shared.uSunLight).mul(sunMask(positionWorld).r)
      .mul(back.mul(0.24).add(facingDown.mul(0.11)).add(0.035)).mul(translucency);
    material.emissiveNode = materialEmissive.add(through);
  }
  return material;
}

// Smooth cut-out edges come from the temporal anti-aliasing, not from MSAA.
const settle = ({ alphaToCoverage, ...params }) => params;

export const standard = (params, opts = {}) => dressUp(new GardenMaterial(settle(params)), opts);

/** A matte material for foliage seen only from a distance. */
export const matte = (params, opts = {}) => dressUp(new GardenMatte(settle(params)), opts);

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
