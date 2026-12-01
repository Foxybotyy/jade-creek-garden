// Meshes modelled and baked in Blender (see blender/export.py for the format).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

function decode(part) {
  const count = part.vertices;
  const position = new Float32Array(count * 3);
  const p = new Uint16Array(bytes(part.position));
  for (let i = 0; i < count * 3; i++) position[i] = part.min[i % 3] + (p[i] / 65535) * part.span[i % 3];
  const uv = new Float32Array(count * 2);
  const t = new Uint16Array(bytes(part.uv));
  for (let i = 0; i < count * 2; i++) uv[i] = part.uvMin[i % 2] + (t[i] / 65535) * part.uvSpan[i % 2];
  const normal = new Int8Array(count * 3);
  const n = new Int8Array(bytes(part.normal));
  for (let i = 0; i < count; i++) normal.set(n.subarray(i * 4, i * 4 + 3), i * 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Baked shade, weather exposure, moss and per-board tone.
  geo.setAttribute('aWeather', new THREE.BufferAttribute(new Uint8Array(bytes(part.weather)), 4, true));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(part.index)), 1));
  return geo;
}

/** Returns one geometry per material name. */
export async function loadBuilt(name) {
  const response = await fetch(`./assets/built/${name}.json`);
  if (!response.ok) throw new Error(`Missing asset ${name}`);
  const { parts } = await response.json();
  const byMaterial = new Map();
  for (const part of parts) {
    if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
    byMaterial.get(part.material).push(decode(part));
  }
  for (const [material, list] of byMaterial) byMaterial.set(material, list.length > 1 ? mergeGeometries(list) : list[0]);
  return byMaterial;
}

/** Dresses each part of a model in its material. */
export function dress(geometries, materials) {
  const group = new THREE.Group();
  for (const [name, geometry] of geometries) {
    const material = materials[name];
    if (!material) throw new Error(`No material for "${name}"`);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = !material.userData.noShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
