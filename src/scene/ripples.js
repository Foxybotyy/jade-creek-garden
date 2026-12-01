// Real ripples. A patch of the creek around what the viewer is looking at is
// simulated as a sheet of water: a disturbance spreads in rings, drifts with the
// current, and bounces back off the boulders and banks. The result bends the
// surface (water.js) and focuses light on the gravel below (tsl.js).
import * as THREE from 'three';
import { Fn, If, Loop, texture, uniform, uniformArray, screenCoordinate, vec2, vec4, float, mix, smoothstep, step, min, max, distance } from 'three/tsl';
import { RIPPLES, rippleTarget, rippleOrigin } from '../core/tsl.js';
import { BOULDERS } from '../core/layout.js';

const TICK = 1 / 60; // the simulation's own steady clock
const WAVE_SPEED = 0.34; // metres a second, about that of small ripples
const CARRIED = 0.8; // how much of the current's speed the rings pick up
// The current moves the rings once every few ticks: shifting them by a fraction
// of a cell every tick would blur them away within a second.
const CARRY_EVERY = 6;
const SOURCES = 12; // disturbances that can act at once
const MOST_PER_FRAME = 6;

export function createRipples(flow, { enabled = true } = {}) {
  const { width: w, height: h, cell, xMin } = RIPPLES;
  const size = vec2(w * cell, h * cell);
  // Each cell holds its height now, its height one tick ago, and whether it is dry.
  const state = () => new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  let from = state(), to = state();
  const last = texture(from.texture);
  last.mergeable = false; // it changes hands between the two targets every tick
  const origin = uniform(new THREE.Vector2(xMin, 0)); // where the window is now
  const before = uniform(new THREE.Vector2(xMin, 0)); // and where `last` was drawn
  const carry = uniform(0); // seconds of current to apply on this tick

  const acting = Array.from({ length: SOURCES }, () => new THREE.Vector4()); // x, z, radius, height
  const sources = uniformArray(acting, 'vec4');
  const rocks = BOULDERS.filter((b) => b.top > 0);
  const rockNodes = uniformArray(rocks.map((b) => new THREE.Vector4(b.x, b.z, b.radius, 0)), 'vec4');

  const [offX, offY] = [vec2(1 / w, 0), vec2(0, 1 / h)];

  const advance = new THREE.NodeMaterial();
  advance.fragmentNode = Fn(() => {
    const p = origin.add(screenCoordinate.xy.mul(cell)).toVar();
    const { xMin: fx, zMin: fz, xMax, zMax } = flow.area;
    const creek = texture(flow.texture, p.sub(vec2(fx, fz)).div(vec2(xMax - fx, zMax - fz))).level(float(0)).toVar();
    // Look a little upstream, so that rings travel with the current.
    const at = p.sub(creek.rg.mul(carry)).sub(before).div(size).toVar();
    const read = (uv) => last.sample(uv).level(float(0));
    const here = read(at).toVar();
    const now = here.r;
    // A dry neighbour mirrors the water beside it, so rings bounce off it.
    const near = (offset) => {
      const n = read(at.add(offset)).toVar();
      return mix(n.r, now, n.b);
    };
    const sides = near(offX).add(near(offX.negate())).add(near(offY)).add(near(offY.negate()));
    const corners = near(offX.add(offY)).add(near(offX.sub(offY))).add(near(offY.sub(offX))).add(near(offX.add(offY).negate()));
    // The nine-point form keeps the rings round on a square grid.
    const curve = sides.mul(4).add(corners).sub(now.mul(20)).div(6);
    const spread = (WAVE_SPEED * TICK / cell) ** 2;
    const next = now.add(now.sub(here.g).mul(0.992)).add(curve.mul(spread)).mul(0.998).toVar();

    Loop(SOURCES, ({ i }) => {
      const s = sources.element(i).toVar();
      If(s.z.greaterThan(0), () => {
        const hold = smoothstep(s.z.mul(0.3), s.z, distance(p, s.xy)).oneMinus();
        next.assign(mix(next, s.w, hold));
      });
    });

    // Banks and boulders stay dry.
    const dry = step(creek.a, float(0.008)).toVar();
    Loop(rocks.length, ({ i }) => {
      const rock = rockNodes.element(i);
      dry.assign(max(dry, step(distance(p, rock.xy), rock.z)));
    });
    // The edges of the window soak up whatever reaches them, and water that has
    // only just come into the window starts out still.
    const cells = screenCoordinate.xy;
    const edge = min(min(cells.x, float(w).sub(cells.x)), min(cells.y, float(h).sub(cells.y)));
    next.mulAssign(mix(float(0.9), float(1), smoothstep(0, 28, edge)));
    const known = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1));
    const wet = dry.oneMinus();
    return vec4(next.mul(wet).mul(known), now.mul(wet).mul(known), dry, 1);
  })();

  // What the rest of the garden reads: slope along x and z, and curvature.
  const publish = new THREE.NodeMaterial();
  publish.fragmentNode = Fn(() => {
    const at = screenCoordinate.xy.div(vec2(w, h));
    const now = last.sample(at).level(float(0)).r.toVar();
    const near = (offset) => {
      const n = last.sample(at.add(offset)).level(float(0)).toVar();
      return mix(n.r, now, n.b);
    };
    const l = near(offX.negate()).toVar(), r = near(offX).toVar();
    const u = near(offY.negate()).toVar(), d = near(offY).toVar();
    return vec4(r.sub(l).mul(0.5), d.sub(u).mul(0.5), l.add(r).add(u).add(d).sub(now.mul(4)), 1);
  })();

  const quad = new THREE.QuadMesh(advance);
  const wanted = new THREE.Vector2(xMin, 0);
  const forward = new THREE.Vector3();
  let events = [];
  let ticks = 0, owed = 0, centre = null, started = false;

  /** Disturbs the water: a short, dying oscillation at one spot. */
  function splash(x, z, { height = 1, radius = 0.045, rate = 4.5, lasts = 0.45 } = {}) {
    if (!enabled || events.length > 60) return;
    events.push({ x, z, height, radius, rate, length: lasts, at: ticks + Math.floor(owed) });
  }

  /** Counts the time owed to the simulation and keeps its window ahead of the viewer. */
  function update(dt, camera) {
    if (!enabled) return;
    owed = Math.min(owed + dt / TICK, 90);
    camera.getWorldDirection(forward);
    const ahead = camera.position.z + forward.z * 3.6;
    if (centre === null || Math.abs(ahead - centre) > 1.2) {
      centre = ahead;
      // Moves by whole cells, so that the water already simulated stays sharp.
      wanted.y = Math.round((centre - (h * cell) / 2) / cell) * cell;
    }
  }

  function act() {
    events = events.filter((e) => ticks < e.at + e.length / TICK);
    let n = 0;
    for (const e of events) {
      if (n === SOURCES) break;
      const age = (ticks - e.at) * TICK;
      if (age < 0) continue;
      const swing = Math.sin(age * e.rate * Math.PI * 2) * (1 - age / e.length);
      acting[n++].set(e.x, e.z, e.radius, e.height * swing);
    }
    for (; n < SOURCES; n++) acting[n].set(0, 0, 0, 0);
  }

  /** Runs the ticks that are due and publishes the surface. */
  function render(renderer) {
    const due = Math.min(Math.floor(owed), MOST_PER_FRAME);
    if (!due) return;
    owed -= due;
    if (!started) {
      started = true;
      before.value.copy(wanted);
      for (const target of [from, to]) {
        renderer.setRenderTarget(target);
        renderer.clear();
      }
    }
    quad.material = advance;
    for (let i = 0; i < due; i++) {
      act();
      origin.value.copy(wanted);
      carry.value = ticks % CARRY_EVERY === 0 ? CARRY_EVERY * TICK * CARRIED : 0;
      last.value = from.texture;
      renderer.setRenderTarget(to);
      quad.render(renderer);
      before.value.copy(wanted);
      [from, to] = [to, from];
      ticks++;
    }
    last.value = from.texture;
    quad.material = publish;
    renderer.setRenderTarget(rippleTarget);
    quad.render(renderer);
    rippleOrigin.value.copy(before.value);
    renderer.setRenderTarget(null);
  }

  return { splash, update, render };
}
