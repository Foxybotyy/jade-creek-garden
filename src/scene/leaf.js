// The hero maple leaf (spins once, then rides the current) and a few companions.
import * as THREE from 'three';
import { standard, shared, MAX_FLOATERS } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { mapleLeafGeometry } from './vegetation.js';
import { BOULDERS } from '../core/layout.js';
import { rng, smoothstep } from '../core/noise.js';

const SPIN_SECONDS = 3.8;
const easeSpin = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createLeaves(flow) {
  const r = rng(321);
  const group = new THREE.Group();
  const { color, normal } = assets.leaves.maple;
  const geometries = [0, 1, 2, 3].map((cell) => mapleLeafGeometry(cell, 12));
  // A touch of self-light keeps the new leaves vivid even in shade.
  const blade = standard(
    {
      map: color, normalMap: normal, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.4, side: THREE.DoubleSide,
      emissive: '#ffffff', emissiveMap: color, emissiveIntensity: 0.1,
    },
    { translucency: 0.8 },
  );

  const make = (size, cell) => {
    const leaf = new THREE.Mesh(geometries[cell], blade);
    leaf.scale.setScalar(size);
    leaf.receiveShadow = true;
    group.add(leaf);
    return leaf;
  };

  const START = new THREE.Vector2(0.0, 4.16);
  const REST = 0.019; // the cupped leaf rides proud of the surface, catching the light
  const hero = { mesh: make(0.094, 2), size: 0.094, x: START.x, z: START.y, angle: 0.5, state: 'rest', t: 0, y: REST, vx: 0, vz: 0, spun: 0 };
  const others = Array.from({ length: MAX_FLOATERS - 1 }, (_, i) => ({
    mesh: make(r.range(0.05, 0.068), i % 4), x: r.range(-0.9, 0.9), z: [-1.6, -7.6, -11.4, -14.8, -4.1][i],
    angle: r() * 6.3, turn: r.range(-0.35, 0.35), vx: 0, vz: 0, y: 0.009,
  }));
  others.forEach((o) => (o.size = o.mesh.scale.x));

  let landing = new THREE.Vector2(0.02, 3.1);
  const vel = {};

  function ride(leaf, dt, pace) {
    flow.sample(leaf.x, leaf.z, vel);
    // Steer back toward open water if the current beaches the leaf.
    let tx = vel.x * pace, tz = vel.z * pace;
    if (vel.depth < 0.06) tx -= Math.sign(leaf.x) * 0.08;
    const k = Math.min(1, dt * 1.8);
    leaf.vx += (tx - leaf.vx) * k;
    leaf.vz += (tz - leaf.vz) * k;
    leaf.x += leaf.vx * dt;
    leaf.z += leaf.vz * dt;
    for (const b of BOULDERS) {
      if (b.top <= 0) continue;
      const dx = leaf.x - b.x, dz = leaf.z - b.z, d = Math.hypot(dx, dz), min = b.radius + leaf.size * 0.9;
      if (d < min && d > 1e-4) {
        leaf.x = b.x + (dx / d) * min;
        leaf.z = b.z + (dz / d) * min;
        leaf.angle += dt * 0.9 * Math.sign(dx || 1);
      }
    }
    return vel;
  }

  function begin() {
    hero.state = 'spin';
    hero.t = 0;
    hero.spun = hero.angle;
  }

  function reset() {
    Object.assign(hero, { x: START.x, z: START.y, angle: 0.5, state: 'rest', t: 0, y: REST, vx: 0, vz: 0 });
  }

  function update(dt, time) {
    hero.t += dt;
    let tiltX = Math.sin(time * 1.7) * 0.025, tiltZ = Math.cos(time * 1.35) * 0.03;
    if (hero.state === 'rest') {
      hero.x = START.x + Math.sin(time * 0.6) * 0.008;
      hero.z = START.y + Math.cos(time * 0.47) * 0.008;
    } else if (hero.state === 'spin') {
      const k = Math.min(1, hero.t / SPIN_SECONDS);
      hero.angle = hero.spun + easeSpin(k) * Math.PI * 2;
      hero.z += dt * 0.022 * k;
      if (k >= 1) {
        hero.state = 'drift';
        hero.t = 0;
        hero.vx = -0.01;
        hero.vz = 0.025;
      }
    } else if (hero.state === 'drift') {
      const f = ride(hero, dt, 0.5);
      // Ease to the left of the camera's line so it passes in view.
      if (hero.t < 14 && hero.z > 3.4 && hero.x > -0.26) hero.x -= dt * 0.034;
      hero.angle += dt * (0.12 + f.turb * 0.9) * Math.sin(hero.t * 0.23 + 1);
      if (hero.z > 8 || hero.t > 70) {
        hero.state = 'fall';
        hero.t = 0;
        hero.x = landing.x;
        hero.z = landing.y;
        hero.vx = hero.vz = 0;
      }
    } else {
      // A new leaf flutters down from the maples.
      const k = Math.min(1, hero.t / 5);
      hero.y = REST + 1.5 * Math.pow(1 - k, 1.25);
      hero.x = landing.x - 0.5 * (1 - k) + Math.sin(k * 11) * 0.16 * (1 - k);
      hero.z = landing.y + Math.cos(k * 8) * 0.1 * (1 - k);
      hero.angle += dt * 2.2 * (1 - k);
      tiltX = Math.sin(hero.t * 5.3) * 0.8 * (1 - k);
      tiltZ = Math.cos(hero.t * 4.1) * 0.7 * (1 - k);
      if (k >= 1) begin();
    }
    // Tipped toward the viewer for its turn, then settling flat as it travels.
    if (hero.state === 'rest' || hero.state === 'spin') tiltX += 0.17;
    else if (hero.state === 'drift') {
      const settle = smoothstep(0, 4, hero.t);
      tiltX += 0.17 * (1 - settle);
      hero.y = REST - 0.012 * settle;
    }
    hero.mesh.position.set(hero.x, hero.y + Math.sin(time * 2.1) * 0.0007, hero.z);
    hero.mesh.rotation.set(tiltX, hero.angle, tiltZ, 'XYZ');

    const floaters = shared.uFloaters.value;
    const afloat = 1 - smoothstep(0.01, 0.18, hero.y);
    const spinning = hero.state === 'spin' ? 1 + Math.sin(Math.min(1, hero.t / SPIN_SECONDS) * Math.PI) : 0.75;
    floaters[0].set(hero.x, hero.z, hero.size * 0.92, Math.min(0.95, 0.72 * afloat * spinning));

    others.forEach((o, i) => {
      const f = ride(o, dt, 0.55);
      o.angle += dt * (o.turn + f.turb * 0.6 * Math.sign(o.turn));
      if (o.z > 8 || o.x < -2.6 || o.x > 2.6) {
        o.z = r.range(-17, -12);
        o.x = r.range(-0.9, 0.6);
        o.vx = o.vz = 0;
      }
      o.mesh.position.set(o.x, o.y + Math.sin(time * 1.8 + i * 2) * 0.0007, o.z);
      o.mesh.rotation.set(Math.sin(time * 1.4 + i) * 0.025, o.angle, 0, 'YXZ');
      floaters[i + 1].set(o.x, o.z, o.size * 0.92, 0.55);
    });
  }

  return {
    group,
    hero,
    begin,
    reset,
    update,
    setLanding: (x, z) => landing.set(x, z),
  };
}
