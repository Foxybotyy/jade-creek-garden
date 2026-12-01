// The cedar footbridge, modelled and baked in Blender (blender/bridge.py),
// with mossy rocks packed against its two ends.
import * as THREE from 'three';
import { assets } from '../core/assets.js';
import { rng } from '../core/noise.js';
import { BRIDGE, terrainHeight } from '../core/layout.js';
import { dress } from './built.js';
import { weatheredMaterials } from './weathered.js';
import { rockGeometry, stoneMaterial } from './stones.js';

export function createBridge() {
  const r = rng(31);
  const group = dress(assets.built.bridge, weatheredMaterials());
  const { z, deckY } = BRIDGE;

  const stone = stoneMaterial({ scale: 1.2, tint: [1.2, 1.18, 1.05], saturation: 0.6, wet: true, moss: 0.55 });
  let seed = 200;
  for (const end of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = end * r.range(1.95, 2.6);
      const pz = z + r.range(-0.8, 0.8);
      const s = r.range(0.12, 0.24);
      const mesh = new THREE.Mesh(rockGeometry(6, seed++, 0.26, 0.03), stone);
      mesh.scale.set(s * 1.15, s * 0.75, s);
      // Kept below the deck and its timbers.
      mesh.position.set(x, Math.min(terrainHeight(x, pz) + s * 0.2, deckY(x) - s * 0.75 - 0.24), pz);
      mesh.rotation.y = r() * 6;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}
