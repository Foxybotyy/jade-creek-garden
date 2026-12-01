// The creek surface: refraction with jade absorption, a mirrored reflection that
// stretches and breaks over the shallows, and a current that parts round rocks.
import * as THREE from 'three';
import {
  Fn, If, Loop, uniform, uniformArray, texture, attribute, vec2, vec3, vec4, float, mix, smoothstep, step, abs,
  pow, clamp, normalize, length, dot, max, min, sin, exp, sqrt, fract, log2, sign, cameraPosition, cameraViewMatrix,
  positionWorld, positionView, positionGeometry, screenUV, screenCoordinate, screenSize, getViewPosition,
} from 'three/tsl';
import { shared, creek, dappleMap, rippleAt, ramp, dither } from '../core/tsl.js';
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
  return { texture, sample, area: FLOW };
}

const BOULDER_COUNT = BOULDERS.length;
const RIPPLE_SLOPE = 0.55; // how steeply the simulated rings tilt the surface
const LAMPLIGHT = vec3(0.5, 0.4, 0.1);

/** The colour of the water surface. */
function surfaceNode({ flowMap, ripple, mirror: seenIn, boulders, boulderDir, u, sceneColour, distanceAt }) {
  const { uTime, uWind, uSunDir, uDapple } = shared;
  const slopeAt = (at) => texture(ripple, at).rg.mul(2).sub(1);

  return Fn(() => {
    const screen = screenUV;
    const wp = positionWorld;
    const viewZ = positionView.z.negate().toVar();
    const toEye = cameraPosition.sub(wp).toVar();
    const dist = length(toEye).toVar();
    const V = toEye.div(dist).toVar();
    const rayScale = dist.div(max(viewZ, 0.001)).toVar();
    const bed = distanceAt(screen).toVar();
    const straight = bed.sub(viewZ).mul(rayScale).toVar();

    const p = wp.xz.toVar();
    const rect = vec4(FLOW.xMin, FLOW.zMin, FLOW.xMax - FLOW.xMin, FLOW.zMax - FLOW.zMin);
    const f = texture(flowMap, p.sub(rect.xy).div(rect.zw)).toVar();
    const flow = f.rg, turb = f.b, depth = f.a;
    const shallow = smoothstep(0.06, 0.2, depth).oneMinus().toVar();

    // Two overlapping phases carry the ripples along the current without smearing.
    const PERIOD = 1.7;
    const ph0 = fract(uTime.div(PERIOD)), ph1 = fract(uTime.div(PERIOD).add(0.5));
    const w0 = abs(ph0.mul(2).oneMinus()).oneMinus().toVar();
    const w1 = w0.oneMinus().toVar();
    const keep = sqrt(w0.mul(w0).add(w1.mul(w1))).reciprocal().toVar();
    const slope = vec2(0).toVar(), calm = vec2(0).toVar();
    const foamNoise = float(0).toVar();
    [[ph0, w0, 0], [ph1, w1, 1]].forEach(([ph, weight, k]) => {
      const w = weight.mul(keep);
      const q = p.sub(flow.mul(ph.sub(0.5)).mul(PERIOD * 1.15)).add(vec2(0.37, 0.61).mul(k)).toVar();
      const swell = slopeAt(q.mul(0.37)).toVar();
      const mid = slopeAt(q.mul(vec2(1.05, 0.9)).add(vec2(float(0.13), uTime.mul(-0.016)))).toVar();
      const fine = slopeAt(q.mul(2.9).add(vec2(uTime.mul(-0.021), 0.29))).toVar();
      slope.addAssign(swell.mul(0.016)
        .add(mid.mul(turb.mul(0.075).add(shallow.mul(0.045)).add(0.018)))
        .add(fine.mul(turb.mul(0.032).add(shallow.mul(0.026)).add(0.006))).mul(w));
      calm.addAssign(swell.mul(0.014)
        .add(mid.mul(turb.mul(0.035).add(shallow.mul(0.022)).add(0.015)))
        .add(fine.mul(shallow.mul(0.004).add(0.002))).mul(w));
      foamNoise.addAssign(weight.mul(texture(ripple, q.mul(4.3)).r).mul(texture(ripple, q.mul(1.9).add(0.4)).g));
    });
    slope.addAssign(slopeAt(p.mul(1.9).add(vec2(uTime.mul(0.045), uTime.mul(0.027)))).mul(uWind.mul(0.006)));
    const jitter = slopeAt(p.mul(1.3)).x.toVar();

    const rim = float(0).toVar(), foam = float(0).toVar(), threads = float(0).toVar();
    Loop(BOULDER_COUNT, ({ i }) => {
      const b = boulders.element(i).toVar();
      const rel = p.sub(b.xy).toVar();
      const d = length(rel).toVar();
      If(d.lessThanEqual(b.z.add(1.5)), () => {
        const dir = boulderDir.element(i).toVar();
        const side = vec2(dir.y.negate(), dir.x).toVar();
        const along = dot(rel, dir).toVar(), across = dot(rel, side).toVar();
        const radial = rel.div(max(d, 0.001));
        const edge = d.sub(b.z).sub(jitter.mul(0.012)).toVar();
        // Water heaps against the upstream face in tight standing crests.
        const upstream = ramp(0.45, -0.85, along.div(max(d, 0.001))).toVar();
        const bow = sin(edge.mul(84).sub(uTime.mul(7.5)).add(jitter.mul(3)))
          .mul(exp(max(edge, 0).mul(-13))).mul(upstream.add(0.25));
        slope.addAssign(radial.mul(bow).mul(0.115).mul(b.w).mul(smoothstep(-0.03, 0, edge)));
        // Two shear lines trail away where the split current meets itself again.
        If(along.greaterThan(0), () => {
          const offset = abs(across).sub(b.z.mul(0.92).add(along.mul(0.2))).add(jitter.mul(0.035)).toVar();
          const line = exp(offset.mul(offset).mul(-240)).mul(exp(along.mul(-1.6)))
            .mul(smoothstep(0, b.z, along)).mul(b.w).toVar();
          const wave = sin(offset.mul(64).add(along.mul(23)).sub(uTime.mul(6.5)));
          slope.addAssign(side.mul(sign(across)).mul(wave).mul(line).mul(0.31));
          foam.addAssign(line.mul(0.55));
          // Pale threads of foam slide down each side of the split.
          const thread = exp(offset.mul(offset).mul(-1100)).mul(exp(along.mul(-1.25)))
            .mul(smoothstep(0, b.z.mul(0.7), along)).mul(b.w);
          const beads = sin(along.mul(31).sub(uTime.mul(5.5)).add(jitter.mul(7)).add(sign(across).mul(2)));
          threads.addAssign(thread.mul(smoothstep(-0.15, 0.9, beads)));
          foam.addAssign(exp(across.mul(across).div(b.z.mul(b.z).mul(0.5)).negate()).mul(exp(along.mul(-3)))
            .mul(smoothstep(b.z.mul(0.7), b.z.mul(1.6), along)).mul(b.w).mul(0.3));
        });
        const gap = edge.div(0.012).toVar();
        const contact = exp(gap.mul(gap).negate()).mul(b.w).toVar();
        rim.addAssign(contact.mul(upstream.add(0.35)));
        foam.addAssign(contact.mul(upstream).mul(0.5));
      });
    });

    // Rings from falling and floating leaves, simulated in ripples.js.
    const rings = rippleAt(p).xy.mul(RIPPLE_SLOPE).toVar();
    slope.addAssign(rings);
    calm.addAssign(rings.mul(0.8));

    const tilt = (g) => normalize(vec3(g.x.negate(), 1, g.y.negate()));
    // A change of normal, as seen on screen (x right, y down).
    const onScreen = (n) => {
      const v = cameraViewMatrix.mul(vec4(n.sub(vec3(0, 1, 0)), 0));
      return vec2(v.x, v.y.negate());
    };
    const n = tilt(slope).toVar();
    const bend = onScreen(n).toVar();
    // At dusk the mirror follows the calmer surface plus a share of the sharp ripples.
    const glide = mix(slope, calm.add(slope.sub(calm).mul(0.15)), max(u.uGlow, 0.5)).toVar();
    const soft = onScreen(tilt(glide)).toVar();

    // Looking down into the water.
    const offset = bend.mul(0.085).mul(clamp(straight.mul(3.5), 0, 1)).div(dist.mul(0.22).add(1));
    const uvR = screen.add(offset).toVar();
    const hit = distanceAt(uvR).toVar();
    // Never pull colour from something standing in front of the water.
    If(hit.lessThan(viewZ), () => {
      uvR.assign(screen);
      hit.assign(bed);
    });
    const path = min(max(hit.sub(viewZ), 0).mul(rayScale), 2.4).toVar();
    const seen = sceneColour.sample(uvR).rgb;
    const transmit = exp(vec3(0.82, 0.18, 0.36).mul(path.add(max(depth, 0).mul(0.8))).negate());
    const murk = exp(path.mul(-0.82).sub(max(depth, 0).mul(0.9)).sub(0.05)).oneMinus();
    const under = seen.mul(transmit).add(u.uScatter.mul(murk)).toVar();

    // The mirrored garden, pulled into vertical streaks by the ripples.
    const flipped = vec2(screen.x.oneMinus(), screen.y);
    // How far the light travelled before it struck the water decides how much a
    // ripple can shift it: things touching the creek stay joined to their image,
    // while the treetops and sky swim.
    const beyond = (at) => {
      const d = texture(seenIn.depth, at).x;
      const away = length(getViewPosition(at, d, u.uUnproject)).sub(dist);
      return mix(max(away, 0), float(60), step(0.99999, d));
    };
    const full = vec2(soft.x.mul(0.62), soft.y.mul(0.95));
    const near = beyond(flipped).toVar();
    // Looked at twice, so that a nearby edge is never dragged away by what is behind it.
    const reached = min(near, beyond(flipped.add(full.mul(near.div(near.add(dist)))))).toVar();
    const freedom = reached.div(reached.add(dist.mul(0.9)).add(0.08)).toVar();
    const sway = full.mul(freedom.mul(1.15)).div(dist.mul(0.025).add(1));
    const uvM = flipped.add(sway).toVar();
    const stretch = length(glide).mul(0.075).add(shallow.mul(0.006)).add(0.0035).mul(u.uGlow.mul(0.8).add(0.65))
      .mul(freedom.mul(1.05).add(0.2)).toVar();
    const mirror = vec3(0).toVar(), peak = vec3(0).toVar();
    let total = 0;
    // The sample spacing is shuffled every frame, and the anti-aliasing averages
    // the frames, which keeps the streaks smooth rather than grainy.
    const shuffle = u.uFrame.mul(5.588238);
    const jig = dither(screenCoordinate.yx.add(shuffle)).sub(0.5).toVar();
    const soften = clamp(log2(max(stretch.mul(screenSize.y).mul(0.24), 1)), 0, 2.6).toVar();
    for (let i = -4; i <= 4; i++) {
      const o = float(i).add(jig.mul(0.8)).div(4).toVar();
      const sample = texture(seenIn.colour, uvM.add(vec2(0, o.mul(stretch).mul(1.8)))).level(soften).rgb.toVar();
      const w = abs(o).mul(-0.82).add(1).toVar();
      mirror.addAssign(sample.mul(w));
      peak.assign(max(peak, sample.mul(w)));
      total = w.add(total);
    }
    mirror.divAssign(total);
    mirror.addAssign(max(peak.sub(0.75), 0).mul(0.2).mul(u.uGlow));

    const cosine = max(dot(n, V), 0);
    const fresnel = clamp(pow(cosine.oneMinus(), 4.6).mul(1.25).add(0.03), u.uGlow.mul(0.12).add(0.075), 0.8).toVar();
    const brightness = dot(mirror, LAMPLIGHT);
    fresnel.addAssign(fresnel.oneMinus().mul(smoothstep(0.55, 2, brightness)).mul(0.32).mul(u.uGlow));
    // As the light goes, the creek shows less of its bed and more of the sky.
    const color = mix(under.mul(u.uGlow.mul(-0.3).add(1)), mirror, fresnel).toVar();

    const crest = smoothstep(-0.3, 0.8, slope.y.mul(15).add(slope.x.mul(5))).toVar();
    color.addAssign(u.uSheen.mul(crest).mul(crest).mul(shallow.mul(0.8).add(0.6)));

    // Each ring leans one face to the bright sky and the other to the dark
    // trees, which is what makes it show from above.
    const lean = dot(rings, vec2(0.3, -0.95)).toVar();
    color.mulAssign(clamp(lean.mul(3.2).add(1), 0.76, 1.3));
    color.addAssign(u.uSheen.mul(smoothstep(0.012, 0.09, lean)).mul(5));

    // Lamplight draws long ribbons down the current, broken apart by the crests.
    // Broad swells bend the ribbons; the shallows chop them into pieces.
    const swellUv = p.mul(vec2(0.8, 2.3)).add(vec2(0, uTime.mul(-0.11)));
    const swellCrest = smoothstep(-0.5, 0.7, slopeAt(swellUv).y.mul(1.6).add(glide.y.mul(5))).toVar();
    If(u.uGlow.greaterThan(0.01), () => {
      const jitterTap = dither(screenCoordinate.xy.add(shuffle)).toVar();
      const reach = shallow.mul(0.3).add(1).mul(0.22).div(dist.mul(0.035).add(1)).toVar();
      const ribbon = vec3(0).toVar();
      Loop(24, ({ i }) => {
        const o = float(i).add(jitterTap).div(24).toVar();
        const lean = o.sub(0.22).toVar();
        const at = flipped.add(vec2(soft.x.mul(o.mul(0.9).add(0.35)), soft.y.mul(0.5).sub(lean.mul(reach))));
        const sample = texture(seenIn.colour, at).level(float(2)).rgb.toVar();
        ribbon.addAssign(sample.mul(smoothstep(0.55, 1.35, dot(sample, LAMPLIGHT))).mul(abs(lean).oneMinus()));
      });
      ribbon.divAssign(12);
      ribbon.mulAssign(mix(swellCrest.mul(0.75).add(0.6), swellCrest.mul(swellCrest).mul(1.9), shallow.mul(0.75)));
      color.addAssign(ribbon.mul(u.uGlow).mul(0.62));
    });

    // Sun sparkle, broken up by the canopy overhead.
    const canopy = p.add(uSunDir.xz.div(max(uSunDir.y, 0.28)).mul(3.2));
    const leaves = texture(dappleMap, canopy.mul(0.115)).r.mul(0.72)
      .add(texture(dappleMap, canopy.mul(0.29).add(vec2(0.31, 0.67))).g.mul(0.5));
    const patchLight = mix(float(1), smoothstep(0.1, 0.7, leaves).mul(1.4).add(0.06), uDapple).toVar();
    const H = normalize(V.add(uSunDir));
    const nh = max(dot(n, H), 0).toVar();
    color.addAssign(u.uSunColor.mul(pow(nh, 1400).mul(5).add(pow(nh, 260).mul(0.12)))
      .mul(patchLight).mul(u.uGlow.mul(-0.85).add(1)));

    const foamLight = u.uSunColor.mul(0.07).mul(patchLight).add(u.uScatter.mul(1.6)).add(mirror.mul(0.15)).toVar();
    const flecks = smoothstep(0.22, 0.42, foamNoise).toVar();
    color.assign(mix(color, foamLight.mul(2.1), clamp(foam.mul(flecks).mul(1.15), 0, 0.68)));
    color.addAssign(foamLight.mul(min(rim, 1)).mul(1.5));
    const froth = foamLight.mul(3.2).add(u.uSunColor.mul(0.1)).add(u.uScatter.mul(0.6));
    color.assign(mix(color, froth, clamp(threads.mul(flecks.mul(0.8).add(0.65)), 0, 0.78)));

    return vec4(color, smoothstep(0, 0.014, straight));
  })();
}

export function createWater() {
  const flow = bakeFlow();
  const boulders = uniformArray(BOULDERS.map((b) => new THREE.Vector4(b.x, b.z, b.radius, b.top > 0 ? 1 : 0.4)), 'vec4');
  const boulderDir = uniformArray(BOULDERS.map((b) => {
    // Direction of the current as it arrives, measured clear of the rock.
    const f = flow.sample(b.x, b.z - b.radius - 0.35);
    return new THREE.Vector2(f.x, f.z).normalize();
  }), 'vec2');

  const reflectionTarget = new THREE.RenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthTexture: new THREE.DepthTexture(4, 4),
  });
  // The materials read this too, for the light the water throws upward.
  Object.assign(creek, { flow: flow.texture, area: FLOW });
  const ripple = rippleTexture();
  const uniforms = {
    uSunColor: uniform(new THREE.Color()),
    uScatter: uniform(new THREE.Color()),
    uSheen: uniform(new THREE.Color()),
    uGlow: uniform(0),
    uUnproject: uniform(new THREE.Matrix4()), // from the mirror's picture back into space
    uFrame: uniform(0),
  };

  const geo = new THREE.PlaneGeometry(FLOW.xMax - FLOW.xMin, FLOW.zMax - FLOW.zMin, 8, 40);
  geo.rotateX(-Math.PI / 2);
  geo.translate((FLOW.xMin + FLOW.xMax) / 2, 0, (FLOW.zMin + FLOW.zMax) / 2);
  const surface = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(geo, surface);
  mesh.frustumCulled = false;

  /** Drawn after the garden, looking into its picture and its distances. */
  function connect(sceneColour, distanceAt, averaged) {
    smoothed = averaged;
    surface.colorNode = surfaceNode({
      flowMap: flow.texture, ripple, boulders, boulderDir, u: uniforms,
      mirror: { colour: reflectionTarget.texture, depth: reflectionTarget.depthTexture },
      sceneColour, distanceAt,
    });
    surface.needsUpdate = true;
  }

  // Bubbles and specks riding the surface make the split in the current legible.
  const r = rng(77);
  const FLECKS = 760;
  const fleckGeo = new THREE.CircleGeometry(1, 7);
  fleckGeo.rotateX(-Math.PI / 2);
  const fleckAlpha = new THREE.InstancedBufferAttribute(new Float32Array(FLECKS), 1);
  fleckAlpha.setUsage(THREE.DynamicDrawUsage);
  fleckGeo.setAttribute('aAlpha', fleckAlpha);
  const fleckColor = uniform(new THREE.Color(1, 1, 1));
  const fleckMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
  const flecks = new THREE.InstancedMesh(fleckGeo, fleckMat, FLECKS);
  flecks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flecks.frustumCulled = false;

  /** Flecks are drawn after the garden, hidden wherever it stands in front. */
  function hideBehind(sceneDistance) {
    const viewZ = positionView.z.negate();
    const d = length(positionGeometry.xz);
    const shape = ramp(1, 0.45, d).mul(smoothstep(0.2, 0.8, d).mul(0.55).add(0.45));
    fleckMat.colorNode = vec4(fleckColor, 1);
    fleckMat.opacityNode = shape.mul(attribute('aAlpha', 'float')).mul(smoothstep(0.35, 1.3, viewZ))
      .mul(step(viewZ, sceneDistance));
    fleckMat.needsUpdate = true;
  }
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
  // below the surface leaks into the mirror (the method of three's reflector).
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.layers.enable(2); // layer 2 holds things made only to be reflected
  const turn = new THREE.Matrix4();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  let smoothed = true; // false when there is no anti-aliasing to average frames
  function aimMirror(renderer, camera) {
    turn.extractRotation(camera.matrixWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    target.set(0, 0, -1).applyMatrix4(turn).add(eye);
    target.y *= -1;
    mirrorCam.coordinateSystem = camera.coordinateSystem;
    mirrorCam.position.set(eye.x, -eye.y, eye.z);
    mirrorCam.up.set(0, 1, 0).applyMatrix4(turn);
    mirrorCam.up.y *= -1;
    mirrorCam.lookAt(target);
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
    const e = mirrorCam.projectionMatrix.elements;
    // The mirrored picture is flipped left to right, and so is any view offset.
    e[8] *= -1;
    e[12] *= -1;

    plane.setFromNormalAndCoplanarPoint(up, target.set(0, 0, 0));
    plane.applyMatrix4(mirrorCam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(1 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = (renderer.coordinateSystem === THREE.WebGPUCoordinateSystem ? clip.z : clip.z + 1) - 0.0004;
    e[14] = clip.w;
    mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();
    uniforms.uUnproject.value.copy(mirrorCam.projectionMatrixInverse);
    uniforms.uFrame.value = smoothed ? (uniforms.uFrame.value + 1) % 32 : 0;
  }

  function renderReflection(renderer, scene, camera) {
    aimMirror(renderer, camera);
    renderer.setRenderTarget(reflectionTarget);
    renderer.render(scene, mirrorCam);
  }

  async function compileReflection(renderer, scene, camera) {
    aimMirror(renderer, camera);
    renderer.setRenderTarget(reflectionTarget);
    await renderer.compileAsync(scene, mirrorCam);
    renderer.setRenderTarget(null);
  }

  return {
    mesh, flecks, uniforms, ripple, update, connect, renderReflection, compileReflection, reflectionTarget, flow, hideBehind,
    fleckColor: fleckColor.value,
  };
}
