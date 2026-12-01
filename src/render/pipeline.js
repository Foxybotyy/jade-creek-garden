// Frame order: ripples, caustics, reflection, garden, contact shadows, water over the
// garden's colour and depth, sun shafts, temporal anti-aliasing, then flecks
// and fireflies, bloom and the final grade.
import * as THREE from 'three';
import {
  Fn, uniform, texture, uv, varying, vec2, vec3, vec4, float, mix, smoothstep, abs, max, dot, clamp, pow, fract, sin,
  dFdx, dFdy, positionGeometry, screenUV, screenCoordinate, screenSize, pass, mrt, output, normalView, velocity, rtt,
  reference, perspectiveDepthToViewZ,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { shared, causticTarget } from '../core/tsl.js';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

// Caustics by bending a sheet of light through the ripples onto the floor:
// where the sheet is squeezed together, the gravel brightens.
function causticSheet(ripple) {
  const from = positionGeometry.xy.mul(1.3).add(0.5);
  const ripples = (at) => texture(ripple, at).level(float(1.2)).rg.mul(2).sub(1);
  const a = ripples(from.add(vec2(0.019, 0.047).mul(shared.uTime)));
  const b = ripples(from.mul(2).add(vec2(-0.043, 0.029).mul(shared.uTime)).add(0.3));
  const to = from.sub(a.mul(0.74).add(b.mul(0.36)).mul(0.082));

  const material = new THREE.NodeMaterial();
  Object.assign(material, {
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
  });
  material.vertexNode = vec4(to.mul(2).sub(1), 0, 1);
  material.fragmentNode = Fn(() => {
    const p = varying(from), q = varying(to);
    const area = (v) => {
      const x = dFdx(v), y = dFdy(v);
      return abs(x.x.mul(y.y).sub(x.y.mul(y.x)));
    };
    const before = area(p).toVar();
    const focus = before.div(max(area(q), before.mul(0.12)));
    return vec4(vec3(focus.mul(0.22)), 1);
  })();

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 220, 220), material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return scene;
}

// The filmic curve used for the final picture (ACES, after Stephen Hill).
const aces = Fn(([colour]) => {
  const v = vec3(
    dot(colour, vec3(0.59719, 0.35458, 0.04823)),
    dot(colour, vec3(0.076, 0.90834, 0.01566)),
    dot(colour, vec3(0.0284, 0.13383, 0.83777)),
  ).toVar();
  const a = v.mul(v.add(0.0245786)).sub(0.000090537);
  const b = v.mul(v.mul(0.983729).add(0.432951)).add(0.238081);
  const r = a.div(b).toVar();
  return clamp(vec3(
    dot(r, vec3(1.60475, -0.53108, -0.07367)),
    dot(r, vec3(-0.10208, 1.10813, -0.00605)),
    dot(r, vec3(-0.00327, -0.07276, 1.07602)),
  ), 0, 1);
});

export function createPipeline(renderer, { scene, camera, sun, water, ripples, fireflies, params }) {
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheetScene = causticSheet(water.ripple);
  const off = (name) => params.has(`no${name}`); // for comparing the effects

  const grade = {
    uExposure: uniform(1),
    uBloom: uniform(0.1),
    uSaturation: uniform(1),
    uShadowTint: uniform(new THREE.Color(0, 0, 0)),
    uShafts: uniform(0),
    uShaftColor: uniform(new THREE.Color(1, 1, 1)),
  };
  const occlusionStrength = uniform(0.85);

  // ---- the garden itself
  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, normal: normalView, velocity }));
  const colour = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  const motion = scenePass.getTextureNode('velocity');
  const near = reference('near', 'float', camera), far = reference('far', 'float', camera);
  const distanceAt = (at) => perspectiveDepthToViewZ(depth.sample(at).r, near, far).negate();

  // ---- contact shadows, seating pebbles, roots and timbers against one another
  let shaded = colour;
  if (!off('ao')) {
    const occlusion = ao(depth, scenePass.getTextureNode('normal'), camera);
    occlusion.resolutionScale = 0.5;
    occlusion.radius.value = 0.32;
    occlusion.scale.value = 1.15;
    occlusion.useTemporalFiltering = true;
    const occlusionMap = occlusion.getTextureNode();
    shaded = rtt(Fn(() => {
      const c = colour.sample(screenUV).toVar();
      const k = occlusionStrength.mul(smoothstep(14, 25, distanceAt(screenUV)).oneMinus())
        // Bright, self-lit things such as paper screens stay clean.
        .mul(smoothstep(0.7, 1.6, max(c.r, c.g)).oneMinus());
      return vec4(c.rgb.mul(mix(float(1), occlusionMap.sample(screenUV).r, k)), 1);
    })());
  }

  // ---- the creek, drawn over a copy of the garden it can look into
  const waterScene = new THREE.Scene();
  waterScene.add(water.mesh);
  water.connect(shaded, distanceAt, !off('taa'));
  const waterPass = pass(waterScene, camera, { depthBuffer: false });
  const surface = waterPass.getTextureNode('output');

  // ---- shafts of sunlight between the leaves
  let shafts = null;
  if (!off('shafts')) {
    shafts = godrays(depth, camera, sun);
    shafts.raymarchSteps.value = 40;
    shafts.density.value = 0.6;
    shafts.maxDensity.value = 0.6;
    shafts.distanceAttenuation.value = 2;
  }
  const shaftMap = shafts?.getTextureNode();

  const composed = rtt(Fn(() => {
    const base = shaded.sample(screenUV).rgb;
    const w = surface.sample(screenUV).toVar();
    const c = base.mul(w.a.oneMinus()).add(w.rgb).toVar();
    if (shaftMap) c.addAssign(grade.uShaftColor.mul(shaftMap.sample(screenUV).r).mul(grade.uShafts));
    return vec4(c, 1);
  })());

  const resolved = off('taa') ? null : traa(composed, depth, motion, camera);
  const smooth = resolved ? resolved._textureNode : composed;

  // ---- small bright things, added after the anti-aliasing so it cannot erase them
  const fxScene = new THREE.Scene();
  fxScene.add(water.flecks, fireflies.sprite);
  water.hideBehind(distanceAt(screenUV));
  fireflies.hideBehind(distanceAt(screenUV));
  const fxPass = pass(fxScene, camera, { depthBuffer: false });
  const fx = fxPass.getTextureNode('output');

  const picture = (at) => {
    const f = fx.sample(at);
    return smooth.sample(at).rgb.mul(f.a.oneMinus()).add(f.rgb);
  };

  const glow = bloom(rtt(Fn(() => vec4(picture(screenUV), 1))()), 1, 0.55, 0.85);
  glow.strength = grade.uBloom.mul(1.5);

  const final = Fn(() => {
    const at = screenUV;
    const texel = vec2(1).div(screenSize);
    const c = picture(at).toVar();
    // A light unsharp pass brings back the grain of bark, stone and leaf.
    const around = picture(at.add(vec2(texel.x, 0))).add(picture(at.sub(vec2(texel.x, 0))))
      .add(picture(at.add(vec2(0, texel.y)))).add(picture(at.sub(vec2(0, texel.y)))).mul(0.25);
    // (A touch firmer when the temporal anti-aliasing has smoothed the picture.)
    c.assign(max(c.add(clamp(c.sub(around), c.mul(-0.12), c.mul(0.18).add(0.01)).mul(resolved ? 1.05 : 0.7)), 0));
    c.addAssign(glow.rgb);
    c.mulAssign(grade.uExposure);
    c.assign(aces(c.mul(1.28)));
    const l = dot(c, LUMA).toVar();
    c.assign(mix(vec3(l), c, grade.uSaturation));
    c.addAssign(grade.uShadowTint.mul(smoothstep(0, 0.45, l).oneMinus()));
    const v = at.sub(0.5);
    c.mulAssign(smoothstep(0.18, 0.78, dot(v, v).mul(1.5)).mul(0.42).oneMinus());
    c.assign(pow(max(c, 0), vec3(1 / 2.2)));
    const grain = fract(sin(dot(screenCoordinate.xy.add(fract(shared.uTime).mul(61.7)), vec2(12.9898, 78.233))).mul(43758.5453));
    c.addAssign(grain.sub(0.5).div(160));
    return vec4(c, 1);
  })();

  const post = new THREE.RenderPipeline(renderer);
  post.outputColorTransform = false; // the grade above already encodes for the screen
  post.outputNode = final;

  const size = new THREE.Vector2();
  function setSize(width, height, ratio) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false); // CSS keeps the canvas filling the window
    renderer.getDrawingBufferSize(size);
    water.reflectionTarget.setSize(Math.max(2, Math.round(size.x * 0.68)), Math.max(2, Math.round(size.y * 0.68)));
  }

  function render() {
    ripples.render(renderer);
    renderer.setRenderTarget(causticTarget);
    renderer.render(sheetScene, quadCam);
    water.renderReflection(renderer, scene, camera);
    renderer.setRenderTarget(null);
    post.render();
  }

  /**
   * Builds every shader ahead of time, side by side, including those for things
   * out of view, so that nothing stalls when the viewer first turns to it.
   */
  async function precompile() {
    const changed = [];
    for (const root of [scene, waterScene, fxScene]) {
      root.traverse((o) => {
        changed.push([o, o.visible, o.frustumCulled]);
        o.visible = true;
        o.frustumCulled = false;
      });
    }
    // One at a time: the renderer prepares only one set of targets at once.
    for (const part of [scenePass, waterPass, fxPass]) await part.compileAsync(renderer);
    await water.compileReflection(renderer, scene, camera);
    for (const [o, visible, culled] of changed) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
  }

  return { setSize, render, precompile, grade, size, occlusionStrength };
}
