// Shader pieces shared by every material: the garden's uniforms, value noise,
// and the light that reaches a point through the canopy and the water.
import * as THREE from 'three';
import {
  Fn, If, Loop, uniform, uniformArray, texture, vec2, vec3, float, mix, smoothstep, sin, cos,
  fract, floor, max, min, clamp, distance, atan, dFdx, dFdy, screenCoordinate, dot, step, exp,
} from 'three/tsl';
import { dappleTexture } from './textures.js';

export const MAX_FLOATERS = 6;

export const shared = {
  uTime: uniform(0),
  uTimePrev: uniform(0), // last frame's clock, so moving leaves report their motion
  uWind: uniform(0.4),
  uSunDir: uniform(new THREE.Vector3(-0.5, 0.75, 0.35).normalize()),
  uSunLight: uniform(new THREE.Color(1, 0.95, 0.85)),
  uEnvTint: uniform(new THREE.Color(1, 1, 1)),
  uDapple: uniform(1),
  uCaustic: uniform(1),
  uBounce: uniform(0), // share of the sky light replaced by the measured bounced light
  uBounceGain: uniform(1),
  uGlints: uniform(1), // strength of the sunlight the water throws upward
};

/** The creek's current and depth, set when the water is made. */
export const creek = { flow: null, area: null };

// x, z, radius, strength of leaves floating on the surface (they cast shadows).
export const floaters = Array.from({ length: MAX_FLOATERS }, () => new THREE.Vector4(0, 100, 0, 0));
export const floaterNodes = uniformArray(floaters, 'vec4');

/** The photographed forest, set once the assets are loaded. */
export const environment = { map: null };

export const dappleMap = dappleTexture();

// Drawn each frame by the pipeline: light focused by the ripples.
export const causticTarget = new THREE.RenderTarget(512, 512, {
  depthBuffer: false,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  wrapS: THREE.RepeatWrapping,
  wrapT: THREE.RepeatWrapping,
});

// The simulated patch of creek (scene/ripples.js): `width` x `height` cells of
// `cell` metres, starting at x = xMin and sliding along z with the viewer.
export const RIPPLES = { width: 400, height: 720, cell: 0.015, xMin: -3 };
export const rippleTarget = new THREE.RenderTarget(RIPPLES.width, RIPPLES.height, {
  type: THREE.HalfFloatType,
  depthBuffer: false,
});
export const rippleOrigin = uniform(new THREE.Vector2(RIPPLES.xMin, -1000));

/** The simulated surface at world (x, z): slope along x and z, then curvature. */
export function rippleAt(xz) {
  const extent = vec2(RIPPLES.width, RIPPLES.height).mul(RIPPLES.cell);
  const uv = xz.sub(rippleOrigin).div(extent).toVar();
  const edge = min(min(uv.x, uv.x.oneMinus()), min(uv.y, uv.y.oneMinus()));
  return texture(rippleTarget.texture, uv).level(float(0)).xyz.mul(smoothstep(0, 0.04, edge));
}

/** smoothstep that also accepts falling edges (a above b). */
export const ramp = (a, b, x) => (a > b ? smoothstep(b, a, x).oneMinus() : smoothstep(a, b, x));

const hash13 = Fn(([p]) => {
  const q = fract(p.mul(0.3183099).add(vec3(0.71, 0.113, 0.419))).mul(17).toVar();
  return fract(q.x.mul(q.y).mul(q.z).mul(q.x.add(q.y).add(q.z)));
}).setLayout({ name: 'hash13', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] });

export const noise3 = Fn(([x]) => {
  const i = floor(x).toVar();
  const t = fract(x).toVar();
  const f = t.mul(t).mul(t.mul(-2).add(3)).toVar();
  const at = (dx, dy, dz) => hash13(i.add(vec3(dx, dy, dz)));
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), f.x), mix(at(0, 1, 0), at(1, 1, 0), f.x), f.y),
    mix(mix(at(0, 0, 1), at(1, 0, 1), f.x), mix(at(0, 1, 1), at(1, 1, 1), f.x), f.y),
    f.z,
  );
}).setLayout({ name: 'noise3', type: 'float', inputs: [{ name: 'x', type: 'vec3' }] });

/** Interleaved gradient noise, for dithering the number of samples. */
export const dither = (at = screenCoordinate.xy) => fract(fract(dot(at, vec2(0.06711056, 0.00583715))).mul(52.9829189));

/**
 * Sunlight thrown up off the ripples: the wavering net of light that plays under
 * a bridge, along eaves and on the undersides of leaves and stones near water.
 */
export const waterGlints = Fn(([wp, n]) => {
  const { uTime, uSunDir, uSunLight, uCaustic, uDapple, uGlints } = shared;
  const light = vec3(0).toVar();
  const facing = smoothstep(-0.2, 0.7, n.y.negate()).toVar();
  If(facing.greaterThan(0.001).and(wp.y.greaterThan(0.015)).and(wp.y.lessThan(3.2)), () => {
    // Follow the sunbeam back down to the spot of water that mirrored it.
    const from = wp.xz.add(uSunDir.xz.div(max(uSunDir.y, 0.3)).mul(wp.y)).toVar();
    const { xMin, zMin, xMax, zMax } = creek.area;
    const there = from.sub(vec2(xMin, zMin)).div(vec2(xMax - xMin, zMax - zMin)).toVar();
    const wet = smoothstep(0.004, 0.05, texture(creek.flow, there).level(float(0)).a)
      .mul(step(0, there.x)).mul(step(there.x, 1)).mul(step(0, there.y)).mul(step(there.y, 1));
    const net = (scale, drift) => texture(causticTarget.texture, from.mul(scale).add(drift.mul(uTime))).level(float(0.8)).r;
    const a = net(0.62, vec2(0.021, 0.055)), b = net(0.97, vec2(-0.034, 0.081));
    const weave = smoothstep(0.1, 0.46, min(a, b).mul(0.75).add(a.add(b).mul(0.25))).mul(1.8).add(0.12);
    // Only water standing in sunshine has any light to throw.
    const canopy = from.add(uSunDir.xz.div(max(uSunDir.y, 0.28)).mul(3.2));
    const gaps = texture(dappleMap, canopy.mul(0.115)).level(float(1)).r.mul(0.72)
      .add(texture(dappleMap, canopy.mul(0.29).add(vec2(0.31, 0.67))).level(float(1)).g.mul(0.5));
    const sunny = mix(float(1), smoothstep(0.08, 0.7, gaps).mul(1.2).add(0.15), uDapple);
    const fade = smoothstep(0.015, 0.09, wp.y).mul(exp(wp.y.mul(-0.5)));
    light.assign(uSunLight.mul(weave).mul(sunny).mul(wet).mul(facing).mul(fade).mul(uCaustic).mul(uGlints).mul(0.68));
  });
  return light;
});

/**
 * How much sunlight reaches a world position: gaps in the canopy, caustics
 * under water and the shadows of floating leaves. Fragment stage only.
 */
export const sunMask = Fn(([wp]) => {
  const { uTime, uWind, uSunDir, uDapple, uCaustic } = shared;
  const slope = uSunDir.xz.div(max(uSunDir.y, 0.28));
  const p = wp.xz.add(slope.mul(float(3.2).sub(wp.y))).toVar();
  const sway = vec2(sin(uTime.mul(0.71).add(p.y.mul(0.9))), cos(uTime.mul(0.53).add(p.x.mul(0.8))))
    .mul(uWind.mul(0.012).add(0.004));
  const a = texture(dappleMap, p.mul(0.115).add(sway.mul(0.6))).r;
  const b = texture(dappleMap, p.mul(0.29).sub(sway).add(vec2(0.31, 0.67))).g;
  const light = smoothstep(0.08, 0.72, a.mul(0.72).add(b.mul(0.5)));
  const m = vec3(mix(float(1), light.mul(1.35).add(0.25), uDapple)).toVar();
  // Slopes for the texture filter are taken before the branch, as WebGPU requires.
  const gx = dFdx(wp.xz).toVar();
  const gy = dFdy(wp.xz).toVar();

  If(wp.y.lessThan(0), () => {
    const depth = wp.y.negate().toVar();
    const q = wp.xz.add(vec2(sin(wp.z.mul(3.1).add(uTime.mul(0.9))), cos(wp.x.mul(2.7).add(uTime.mul(0.7)))).mul(0.025)).toVar();
    const spread = depth.mul(0.004).add(0.0014);
    // Two drifting copies of the caustic tile.
    const caustic = (at) => {
      const s = texture(causticTarget.texture, at.mul(0.78).add(vec2(0.012, 0.046).mul(uTime))).grad(gx.mul(0.78), gy.mul(0.78)).r;
      const t = texture(causticTarget.texture, at.mul(1.31).add(vec2(-0.019, 0.071).mul(uTime)).add(0.37)).grad(gx.mul(1.31), gy.mul(1.31)).r;
      return min(s, t).mul(0.75).add(s.add(t).mul(0.25));
    };
    const c = vec3(caustic(q.add(vec2(spread, 0))), caustic(q), caustic(q.sub(vec2(spread, 0))));
    const fade = smoothstep(0, 0.035, depth).mul(uCaustic).toVar();
    // Light gathers into the web even where the canopy leaves only a soft patch.
    m.assign(mix(m, max(m, vec3(0.72)), fade.mul(0.6)));
    m.mulAssign(mix(vec3(1), c.mul(2.4).add(0.45), fade));

    const surf = wp.xz.add(uSunDir.xz.div(max(uSunDir.y, 0.35)).mul(depth)).toVar();
    // Each ripple crest gathers the sunlight into a bright ring on the bed.
    m.mulAssign(clamp(rippleAt(surf).z.mul(-4).add(1), 0.55, 2.2));

    // Shadows of floating leaves, cast down onto the gravel.
    Loop(MAX_FLOATERS, ({ i }) => {
      const f = floaterNodes.element(i).toVar();
      const d = distance(surf, f.xy).toVar();
      If(d.lessThan(f.z.mul(1.4)), () => {
        const r = surf.sub(f.xy);
        const edge = f.z.mul(cos(atan(r.y, r.x).mul(7)).mul(0.2).add(0.8));
        m.mulAssign(float(1).sub(f.w.mul(smoothstep(edge.mul(0.62), edge.mul(1.1), d).oneMinus())));
      });
    });
  });
  return m;
});
