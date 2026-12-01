// The old, weathered materials worn by the Blender-built house and bridge.
// Each reads the baked vertex data: shade, exposure, moss and board tone.
import * as THREE from 'three';
import { positionWorld, attribute, uv, vec2, vec3, float, mix, smoothstep, step, fract, length, atan } from 'three/tsl';
import { standard, textured, noise3 } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { stoneMaterial } from './stones.js';

const rgb = (r, g, b) => new THREE.Color().setRGB(r, g, b);
const wp = positionWorld;
// Noise of the surface position, stretched along each axis by its own amount.
const speckle = (x, y = x, z = x) => noise3(wp.mul(vec3(x, y, z)));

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
  const grained = (colour, params, pattern, weather = {}) =>
    standard({ color: colour, roughness: 0.8, metalness: 0, ...params }, { color: pattern, weather });

  return {
    // ---- timber, silvering where sun and rain reach it
    timber: wood(darkplanks, rgb(1.9, 1.55, 1.22), { silver: 0.8, moss: 0.24, tone: 0.45, grime: 0.42 }),
    timber_dark: wood(darkplanks, rgb(1.12, 0.92, 0.76), { silver: 0.55, moss: 0.24, tone: 0.4, grime: 0.45 }),
    floor: wood(darkplanks, rgb(1.85, 1.42, 1.04), { silver: 0.68, moss: 0.06, tone: 0.55, grime: 0.4 }, { roughness: 0.74 }),
    soffit: wood(darkplanks, rgb(1.3, 1.04, 0.8), { silver: 0.2, moss: 0.0, tone: 0.5, grime: 0.3 }, { shadowSide: THREE.DoubleSide, envMapIntensity: 2.2 }),
    deck: wood(planks, rgb(1.12, 0.93, 0.77), { silver: 0.95, moss: 0.44, tone: 0.65, grime: 0.52 }, { envMapIntensity: 1.2 }),
    frame: wood(planks, rgb(1.0, 0.78, 0.63), { silver: 0.65, moss: 0.52, tone: 0.45, grime: 0.5 }, { envMapIntensity: 1.5 }),
    rail: wood(planks, rgb(1.05, 0.85, 0.69), { silver: 0.78, moss: 0.3, tone: 0.3, grime: 0.4 }, { envMapIntensity: 1.2 }),
    endgrain: grained(rgb(0.16, 0.108, 0.068), { roughness: 0.95 }, (c) => {
      // Cap coordinates are metres from the middle of the cut; the pith sits a
      // little off it, differently for every timber.
      const t = attribute('aWeather', 'vec4').w;
      const q = uv().sub(vec2(t.sub(0.5).mul(0.07), t.mul(-0.075).sub(0.015))).toVar();
      const wobble = speckle(31).mul(0.006).add(speckle(105).mul(0.0018));
      const ring = fract(length(q).add(wobble).div(0.0085)).toVar();
      const late = smoothstep(0.5, 0.82, ring).mul(smoothstep(0.86, 1.0, ring).oneMinus());
      const a = atan(q.y, q.x);
      const split = smoothstep(0.78, 0.9, noise3(vec3(a.mul(11), wp.y.mul(2), wp.z.mul(9))))
        .mul(smoothstep(0.012, 0.05, length(q)));
      c.mulAssign(late.mul(-0.34).add(1.14).mul(split.mul(-0.55).add(1)).mul(speckle(210).mul(0.56).add(0.72)));
    }, { silver: 0.75, moss: 0.25, tone: 0.4, grime: 0.5 }),

    // ---- the roof
    tile: kawara([0.92, 1.0, 1.1], { moss: 0.62, tone: 0.9, grime: 0.55, lichen: 0.55 }),
    tile_end: kawara([0.78, 0.86, 0.95], { moss: 0.35, tone: 0.65, grime: 0.6, lichen: 0.4 }),
    ridge: kawara([0.7, 0.77, 0.86], { moss: 0.5, tone: 0.7, grime: 0.55, lichen: 0.55 }),
    roof_base: kawara([0.36, 0.38, 0.4], { moss: 0.5, grime: 0.6 }, 0.9),
    mortar: earth([1.35, 1.36, 1.28], { moss: 0.4, grime: 0.75, tone: 0.2 }),

    // ---- walls and screens
    plaster: earth([2.35, 1.68, 0.98], { moss: 0.12, grime: 0.45, tone: 0.1 }, {}, {
      color: (c) => {
        // Straw flecks in the clay and fine cracks where it has dried.
        const straw = smoothstep(0.76, 0.86, speckle(160, 55, 160));
        c.assign(mix(c, c.mul(vec3(1.45, 1.3, 0.85)), straw.mul(0.7)));
        const warped = wp.mul(5.5)
          .add(vec3(speckle(13), noise3(wp.mul(11).add(4)), noise3(wp.mul(17).add(9))).mul(0.65));
        const line = smoothstep(0, 0.016, noise3(warped).sub(0.5).abs()).oneMinus();
        c.mulAssign(float(1).sub(line.mul(0.5).mul(smoothstep(0.52, 0.72, noise3(wp.mul(2.1).add(7))))));
      },
    }),
    inner: earth([1.5, 1.1, 0.68], { grime: 0.3 }, { emissive: '#7a3d10', emissiveIntensity: 0, envMapIntensity: 1.6 }),

    // ---- the room and veranda things
    tatami: standard(
      { map: tatami.color, normalMap: tatami.normal, roughnessMap: tatami.arm, color: '#e0e4b4', emissive: '#4a2c08', emissiveIntensity: 0 },
      { weather: { tone: 0.2, grime: 0.3 } },
    ),
    heri: grained(rgb(0.022, 0.034, 0.022), { roughness: 0.95 }, (c) =>
      c.mulAssign(speckle(520, 200, 520).mul(0.9).add(0.55).add(step(0.5, fract(wp.x.add(wp.z).mul(90))).mul(0.35)))),
    ash: grained(rgb(0.2, 0.19, 0.17), { roughness: 1 }, (c) => c.mulAssign(speckle(210).mul(0.7).add(0.65))),
    cushion: grained(rgb(0.02, 0.034, 0.085), { roughness: 0.98 }, (c) =>
      c.mulAssign(speckle(430, 90, 430).mul(0.5).add(0.6).add(speckle(22).mul(0.35)))),
    clay: grained(rgb(0.1, 0.047, 0.028), { roughness: 0.34 }, (c) =>
      c.mulAssign(speckle(150).mul(0.7).add(0.55).add(speckle(31).mul(0.35)))),
    celadon: grained(rgb(0.29, 0.44, 0.34), { roughness: 0.14 }, (c) => c.mulAssign(speckle(34).mul(0.36).add(0.82))),
    bamboo: grained(rgb(0.34, 0.25, 0.095), { roughness: 0.45 }, (c) =>
      c.mulAssign(speckle(24, 60, 24).mul(0.6).add(0.6).add(speckle(260).mul(0.2))), { grime: 0.5, tone: 0.4 }),
    leaf: grained(rgb(0.05, 0.17, 0.012), { roughness: 0.5, side: THREE.DoubleSide }),

    // ---- metals
    iron: grained(rgb(0.035, 0.028, 0.024), { roughness: 0.55, metalness: 0.75 }, (c, g) => {
      const rust = smoothstep(0.46, 0.72, speckle(75).mul(0.65).add(speckle(230).mul(0.35))).toVar();
      c.assign(mix(c, vec3(0.16, 0.055, 0.018), rust));
      g.metalLoss.assign(rust);
    }, { grime: 0.5 }),
    bronze: grained(rgb(0.16, 0.11, 0.058), { roughness: 0.42, metalness: 0.8 }, (c, g) => {
      // Verdigris gathers in the hollows and runs down from them.
      const film = speckle(26).mul(0.6).add(speckle(110, 30, 110).mul(0.4));
      const hollow = float(0.85).sub(attribute('aWeather', 'vec4').x);
      const green = smoothstep(0.52, 0.82, film.add(hollow.mul(0.5))).toVar();
      c.assign(mix(c.mul(speckle(190).mul(0.6).add(0.7)), vec3(0.075, 0.15, 0.115), green.mul(0.85)));
      g.metalLoss.assign(green.mul(0.8));
    }, { grime: 0.35 }),
    stone: stoneMaterial({ scale: 1.5, tint: [1.35, 1.3, 1.18], saturation: 0.5, weather: { moss: 0.75, grime: 0.55 }, wet: true }),
  };
}
