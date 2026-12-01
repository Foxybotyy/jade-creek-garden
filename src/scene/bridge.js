import * as THREE from 'three';
import { textured } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { rng } from '../core/noise.js';
import { BRIDGE, terrainHeight } from '../core/layout.js';
import { createBuilder, BOARDS } from './builder.js';
import { rockGeometry, stoneMaterial } from './stones.js';

export function createBridge() {
  const r = rng(31);
  // Weathered cedar: silvered and worn on the deck, darker in the frame.
  const deck = textured(assets.tex.planks, { color: '#f0c9ac', roughness: 0.95, normalScale: new THREE.Vector2(1.4, 1.4) });
  deck.userData = { boards: BOARDS.weathered, bevel: 0.008 };
  const frame = textured(assets.tex.planks, { color: '#b88a70', roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) });
  frame.userData = { boards: BOARDS.weathered, bevel: 0.008 };
  const b = createBuilder();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const { z, halfWidth: hw, halfSpan: hs, deckY } = BRIDGE;
  const slope = (x) => Math.atan((deckY(x + 0.01) - deckY(x - 0.01)) / 0.02);

  // Deck planks, each a little uneven.
  for (let x = -hs + 0.08; x < hs; x += 0.158) {
    b.box(deck, 0.147, 0.045, hw * 2 + r.range(0.02, 0.09), x, deckY(x) - 0.022 + r.range(-0.003, 0.003), z + r.range(-0.012, 0.012), 0, r.range(-0.008, 0.008), slope(x));
  }
  // Curved stringers beneath, and the rails above.
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const x0 = -hs + (i / steps) * hs * 2, x1 = -hs + ((i + 1) / steps) * hs * 2;
    for (const side of [-1, 1]) {
      const sz = z + side * (hw - 0.12);
      b.beam(frame, V(x0 - 0.005, deckY(x0) - 0.105, sz), V(x1 + 0.005, deckY(x1) - 0.105, sz), 0.1, 0.12);
      const rz = z + side * (hw - 0.015);
      if (x0 > -hs + 0.1 && x1 < hs - 0.1) {
        b.beam(deck, V(x0 - 0.004, deckY(x0) + 0.4, rz), V(x1 + 0.004, deckY(x1) + 0.4, rz), 0.075, 0.055);
        b.beam(frame, V(x0, deckY(x0) + 0.2, rz), V(x1, deckY(x1) + 0.2, rz), 0.035, 0.035);
      }
    }
  }
  const caps = [];
  for (const x of [-2.12, -0.74, 0.74, 2.12]) {
    for (const side of [-1, 1]) {
      const pz = z + side * (hw - 0.015);
      b.box(frame, 0.095, 0.62, 0.095, x, deckY(x) + 0.17, pz);
      b.box(deck, 0.125, 0.032, 0.125, x, deckY(x) + 0.49, pz);
      const cap = new THREE.ConeGeometry(0.058, 0.055, 4);
      cap.rotateY(Math.PI / 4);
      cap.translate(x, deckY(x) + 0.533, pz);
      caps.push(cap);
    }
  }
  caps.forEach((c) => b.add(frame, c));
  // Cross ties and the squat piles that carry the span at each bank.
  for (const x of [-1.5, -0.55, 0.55, 1.5]) b.box(frame, 0.09, 0.07, hw * 2 - 0.1, x, deckY(x) - 0.2, z);
  for (const x of [-1.52, 1.5]) {
    for (const side of [-1, 1]) {
      const pz = z + side * (hw - 0.12);
      const base = terrainHeight(x, pz) - 0.1;
      const top = deckY(x) - 0.14;
      b.box(frame, 0.11, top - base, 0.11, x, (top + base) / 2, pz);
    }
  }
  const group = b.build();

  const stone = stoneMaterial({ scale: 1.2, tint: [1.2, 1.18, 1.05], saturation: 0.6, wet: true, moss: 0.55 });
  let seed = 200;
  for (const end of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = end * r.range(1.9, 2.55);
      const pz = z + r.range(-0.75, 0.75);
      const s = r.range(0.12, 0.24);
      const mesh = new THREE.Mesh(rockGeometry(6, seed++, 0.26, 0.03), stone);
      mesh.scale.set(s * 1.15, s * 0.75, s);
      mesh.position.set(x, Math.min(terrainHeight(x, pz) + s * 0.2, deckY(x) - s * 0.75 - 0.1), pz);
      mesh.rotation.y = r() * 6;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}
