// The old, weathered materials worn by the Blender-built house and bridge.
// Each reads the baked vertex data: shade, exposure, moss and board tone.
import * as THREE from 'three';
import { standard, textured } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { stoneMaterial } from './stones.js';

const rgb = (r, g, b) => new THREE.Color().setRGB(r, g, b);

export function weatheredMaterials() {
  const { darkplanks, planks, plaster, rooftile, tatami } = assets.tex;

  // A strong environment term stands in for light bounced up under the eaves.
  const wood = (set, colour, weather, params = {}) =>
    textured(set, { color: colour, roughness: 1, normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 1.7, ...params }, { weather });

  const kawara = (tint, weather, rough = 0.62) =>
    standard(
      { roughness: 1, metalness: 0.26, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide },
      { triplanar: { set: rooftile, scale: 0.8, tint, saturation: 0.12, contrast: 0.85, normal: 0.55, rough }, weather },
    );

  const earth = (tint, weather, params = {}, extra = {}) =>
    standard(
      { roughness: 1, ...params },
      { triplanar: { set: plaster, scale: 0.9, tint, saturation: 0.55, normal: 1.35 }, weather, ...extra },
    );

  // Plain surfaces whose grain is made from noise.
  const grained = (colour, params, grain, weather = {}) =>
    standard({ color: colour, roughness: 0.8, metalness: 0, ...params }, { color: grain, weather });

  return {
    // ---- timber, silvering where sun and rain reach it
    timber: wood(darkplanks, rgb(1.9, 1.55, 1.22), { silver: 0.8, moss: 0.24, tone: 0.45, grime: 0.42 }),
    timber_dark: wood(darkplanks, rgb(1.12, 0.92, 0.76), { silver: 0.55, moss: 0.24, tone: 0.4, grime: 0.45 }),
    floor: wood(darkplanks, rgb(1.85, 1.42, 1.04), { silver: 0.68, moss: 0.06, tone: 0.55, grime: 0.4 }, { roughness: 0.74 }),
    soffit: wood(darkplanks, rgb(1.3, 1.04, 0.8), { silver: 0.2, moss: 0.0, tone: 0.5, grime: 0.3 }, { shadowSide: THREE.DoubleSide, envMapIntensity: 2.2 }),
    deck: wood(planks, rgb(1.12, 0.93, 0.77), { silver: 0.95, moss: 0.44, tone: 0.65, grime: 0.52 }, { envMapIntensity: 1.2 }),
    frame: wood(planks, rgb(1.0, 0.78, 0.63), { silver: 0.65, moss: 0.52, tone: 0.45, grime: 0.5 }, { envMapIntensity: 1.5 }),
    rail: wood(planks, rgb(1.05, 0.85, 0.69), { silver: 0.78, moss: 0.3, tone: 0.3, grime: 0.4 }, { envMapIntensity: 1.2 }),
    endgrain: grained(rgb(0.16, 0.108, 0.068), { roughness: 0.95, envMapIntensity: 1.5 }, /* glsl */ `
      {
        // Cap coordinates are metres from the middle of the cut; the pith sits a
        // little off it, differently for every timber.
        float t = vWeather.w;
        vec2 q = vMapUvPlain - vec2((t - 0.5) * 0.07, -0.015 - t * 0.075);
        float wobble = noise3(vWPos * 31.0) * 0.006 + noise3(vWPos * 105.0) * 0.0018;
        float ring = fract((length(q) + wobble) / 0.0085);
        float late = smoothstep(0.5, 0.82, ring) * (1.0 - smoothstep(0.86, 1.0, ring));
        float a = atan(q.y, q.x);
        float split = smoothstep(0.78, 0.9, noise3(vec3(a * 11.0, vWPos.y * 2.0, vWPos.z * 9.0))) * smoothstep(0.012, 0.05, length(q));
        diffuseColor.rgb *= (1.14 - 0.34 * late) * (1.0 - 0.55 * split) * (0.72 + 0.56 * noise3(vWPos * 210.0));
      }`, { silver: 0.75, moss: 0.25, tone: 0.4, grime: 0.5 }),

    // ---- the roof
    tile: kawara([0.92, 1.0, 1.1], { moss: 0.62, tone: 0.9, grime: 0.55, lichen: 0.55 }),
    tile_end: kawara([0.78, 0.86, 0.95], { moss: 0.35, tone: 0.65, grime: 0.6, lichen: 0.4 }),
    ridge: kawara([0.7, 0.77, 0.86], { moss: 0.5, tone: 0.7, grime: 0.55, lichen: 0.55 }),
    roof_base: kawara([0.36, 0.38, 0.4], { moss: 0.5, grime: 0.6 }, 0.9),
    mortar: earth([1.35, 1.36, 1.28], { moss: 0.4, grime: 0.75, tone: 0.2 }),

    // ---- walls and screens
    plaster: earth([2.35, 1.68, 0.98], { moss: 0.12, grime: 0.45, tone: 0.1 }, { envMapIntensity: 1.3 }, {
      color: /* glsl */ `
        {
          // Straw flecks in the clay and fine cracks where it has dried.
          float straw = smoothstep(0.76, 0.86, noise3(vWPos * vec3(160.0, 55.0, 160.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.45, 1.3, 0.85), straw * 0.7);
          vec3 warp = vWPos * 5.5 + vec3(noise3(vWPos * 13.0), noise3(vWPos * 11.0 + 4.0), noise3(vWPos * 17.0 + 9.0)) * 0.65;
          float line = 1.0 - smoothstep(0.0, 0.016, abs(noise3(warp) - 0.5));
          diffuseColor.rgb *= 1.0 - 0.5 * line * smoothstep(0.52, 0.72, noise3(vWPos * 2.1 + 7.0));
        }`,
    }),
    inner: earth([1.5, 1.1, 0.68], { grime: 0.3 }, { emissive: '#7a3d10', emissiveIntensity: 0, envMapIntensity: 1.6 }),

    // ---- the room and veranda things
    tatami: standard(
      { map: tatami.color, normalMap: tatami.normal, roughnessMap: tatami.arm, color: '#e0e4b4', emissive: '#4a2c08', emissiveIntensity: 0 },
      { weather: { tone: 0.2, grime: 0.3 } },
    ),
    heri: grained(rgb(0.022, 0.034, 0.022), { roughness: 0.95 }, 'diffuseColor.rgb *= 0.55 + 0.9 * noise3(vWPos * vec3(520.0, 200.0, 520.0)) + step(0.5, fract((vWPos.x + vWPos.z) * 90.0)) * 0.35;'),
    ash: grained(rgb(0.2, 0.19, 0.17), { roughness: 1 }, 'diffuseColor.rgb *= 0.65 + 0.7 * noise3(vWPos * 210.0);'),
    cushion: grained(rgb(0.02, 0.034, 0.085), { roughness: 0.98 }, /* glsl */ `
      diffuseColor.rgb *= 0.6 + 0.5 * noise3(vWPos * vec3(430.0, 90.0, 430.0)) + 0.35 * noise3(vWPos * 22.0);`),
    clay: grained(rgb(0.1, 0.047, 0.028), { roughness: 0.34 }, 'diffuseColor.rgb *= 0.55 + 0.7 * noise3(vWPos * 150.0) + 0.35 * noise3(vWPos * 31.0);'),
    celadon: grained(rgb(0.29, 0.44, 0.34), { roughness: 0.14 }, 'diffuseColor.rgb *= 0.82 + 0.36 * noise3(vWPos * 34.0);'),
    bamboo: grained(rgb(0.34, 0.25, 0.095), { roughness: 0.45 }, 'diffuseColor.rgb *= 0.6 + 0.6 * noise3(vWPos * vec3(24.0, 60.0, 24.0)) + 0.2 * noise3(vWPos * 260.0);', { grime: 0.5, tone: 0.4 }),
    leaf: grained(rgb(0.05, 0.17, 0.012), { roughness: 0.5, side: THREE.DoubleSide }, ''),

    // ---- metals
    iron: grained(rgb(0.035, 0.028, 0.024), { roughness: 0.55, metalness: 0.75 }, /* glsl */ `
      {
        float rust = smoothstep(0.46, 0.72, noise3(vWPos * 75.0) * 0.65 + noise3(vWPos * 230.0) * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.055, 0.018), rust);
        gWet = 0.0;
        gMetalLoss = rust;
      }`, { grime: 0.5 }),
    bronze: grained(rgb(0.16, 0.11, 0.058), { roughness: 0.42, metalness: 0.8 }, /* glsl */ `
      {
        // Verdigris gathers in the hollows and runs down from them.
        float film = noise3(vWPos * 26.0) * 0.6 + noise3(vWPos * vec3(110.0, 30.0, 110.0)) * 0.4;
        float green = smoothstep(0.52, 0.82, film + (0.85 - vWeather.x) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.7 + 0.6 * noise3(vWPos * 190.0)), vec3(0.075, 0.15, 0.115), green * 0.85);
        gMetalLoss = green * 0.8;
      }`, { grime: 0.35 }),
    stone: stoneMaterial({ scale: 1.5, tint: [1.35, 1.3, 1.18], saturation: 0.5, weather: { moss: 0.75, grime: 0.55 }, wet: true }),
  };
}
