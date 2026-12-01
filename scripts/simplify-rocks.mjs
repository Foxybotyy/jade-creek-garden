// Lightens the scanned rock meshes ahead of time, so the page neither downloads
// the full scans nor needs WebAssembly. Run by process-assets.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from '../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js';

const MODELS = ['rock_moss_set_01', 'rock_moss_set_02'];
const TRIANGLES = 2400; // per rock
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

await MeshoptSimplifier.ready;

for (const name of MODELS) {
  const file = new URL(`../public/assets/models/${name}/model.json`, import.meta.url);
  const { gltf, bin } = JSON.parse(readFileSync(file, 'utf8'));
  const source = Buffer.from(bin, 'base64');

  const read = (index) => {
    const a = gltf.accessors[index];
    const view = gltf.bufferViews[a.bufferView];
    const bytes = SIZE[a.componentType], width = WIDTH[a.type];
    const stride = view.byteStride || bytes * width;
    const start = (view.byteOffset || 0) + (a.byteOffset || 0);
    const out = a.componentType === 5126 ? new Float32Array(a.count * width) : new Uint32Array(a.count * width);
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < width; k++) {
        const at = start + i * stride + k * bytes;
        if (a.componentType === 5126) out[i * width + k] = source.readFloatLE(at);
        else if (a.componentType === 5125) out[i * width + k] = source.readUInt32LE(at);
        else if (a.componentType === 5123) out[i * width + k] = source.readUInt16LE(at);
        else throw new Error(`unexpected component type ${a.componentType}`);
      }
    }
    return out;
  };

  const chunks = [], views = [], accessors = [];
  let offset = 0;
  const write = (array, type, componentType, target, extra = {}) => {
    const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const padded = Buffer.alloc((data.length + 3) & ~3);
    data.copy(padded);
    views.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target });
    accessors.push({ bufferView: views.length - 1, componentType, count: array.length / WIDTH[type], type, ...extra });
    chunks.push(padded);
    offset += padded.length;
    return accessors.length - 1;
  };

  let before = 0, after = 0;
  for (const mesh of gltf.meshes) {
    for (const prim of mesh.primitives) {
      const positions = read(prim.attributes.POSITION);
      const normals = read(prim.attributes.NORMAL);
      const uvs = read(prim.attributes.TEXCOORD_0);
      const indices = read(prim.indices);
      const count = positions.length / 3;
      const mixed = new Float32Array(count * 5);
      for (let i = 0; i < count; i++) {
        mixed.set(normals.subarray(i * 3, i * 3 + 3), i * 5);
        mixed.set(uvs.subarray(i * 2, i * 2 + 2), i * 5 + 3);
      }
      const target = Math.min(indices.length, TRIANGLES * 3);
      const [reduced] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, mixed, 5, [0.4, 0.4, 0.4, 0.8, 0.8], null, target, 0.08);

      // Keep only the vertices the lighter mesh still uses.
      const map = new Map();
      const index = new Uint32Array(reduced.length);
      reduced.forEach((v, i) => {
        if (!map.has(v)) map.set(v, map.size);
        index[i] = map.get(v);
      });
      const pick = (array, width) => {
        const out = new Float32Array(map.size * width);
        for (const [from, to] of map) out.set(array.subarray(from * width, from * width + width), to * width);
        return out;
      };
      const p = pick(positions, 3);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i++) {
        min[i % 3] = Math.min(min[i % 3], p[i]);
        max[i % 3] = Math.max(max[i % 3], p[i]);
      }
      prim.attributes = {
        POSITION: write(p, 'VEC3', 5126, 34962, { min, max }),
        NORMAL: write(pick(normals, 3), 'VEC3', 5126, 34962),
        TEXCOORD_0: write(pick(uvs, 2), 'VEC2', 5126, 34962),
      };
      prim.indices = write(index, 'SCALAR', 5125, 34963);
      before += indices.length / 3;
      after += index.length / 3;
    }
  }
  const packed = Buffer.concat(chunks);
  gltf.accessors = accessors;
  gltf.bufferViews = views;
  gltf.buffers = [{ byteLength: packed.length }];
  writeFileSync(file, JSON.stringify({ gltf, bin: packed.toString('base64') }));
  console.log(`${name}: ${before} -> ${after} triangles`);
}
