// Loads the scanned textures, models, leaf atlases and forest environment that
// scripts/process-assets.py writes into public/assets/.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadBuilt } from '../scene/built.js';
import { loadProbes } from './probes.js';

const ROOT = './assets/';
const TILING = ['gravel', 'rocks', 'litter', 'lichen', 'maplebark', 'cedarbark', 'planks', 'darkplanks', 'rooftile', 'plaster', 'tatami'];
const LEAVES = ['maple', 'spray', 'shrub'];
const MODELS = ['rock_moss_set_01', 'rock_moss_set_02', 'fern_02', 'moss_01', 'shrub_sorrel_01'];

export const assets = { tex: {}, leaves: {}, models: {}, built: {}, hdr: null, bounce: false };

async function texture(path, { color = false, flip = true, repeat = true } = {}) {
  const response = await fetch(ROOT + path);
  if (!response.ok) throw new Error(`Missing asset ${path}`);
  // Decode untouched: cut-out textures need their hidden edge colours intact.
  const bitmap = await createImageBitmap(await response.blob(), {
    imageOrientation: flip ? 'flipY' : 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  const t = new THREE.Texture(bitmap);
  t.flipY = false;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Packs a glTF document and its buffer into the binary container the loader reads.
function glb(json, bytes) {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (n) => (n + 3) & ~3;
  const jsonLength = pad(text.length), binLength = pad(bytes.length);
  const buffer = new ArrayBuffer(28 + jsonLength + binLength);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);
  [0x46546c67, 2, buffer.byteLength, jsonLength, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  out.set(bytes, 28 + jsonLength);
  return buffer;
}

// The forest panorama, rebuilt as high-dynamic-range pixels from its PNG.
async function environment() {
  const response = await fetch(`${ROOT}hdr/forest.png`);
  if (!response.ok) throw new Error('Missing asset forest');
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = bitmap.width, h = bitmap.height / 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = bitmap.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  const px = g.getImageData(0, 0, w, bitmap.height).data;
  const data = new Uint16Array(w * h * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  // Rows are stored bottom-up, so the sky ends at the top of the texture.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y * w + x) * 4, e = from + w * h * 4, to = ((h - 1 - y) * w + x) * 4;
      const scale = px[e] ? Math.pow(2, px[e] - 136) : 0;
      for (let c = 0; c < 3; c++) data[to + c] = THREE.DataUtils.toHalfFloat(Math.min(65000, px[from + c] * scale));
      data[to + 3] = one;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// The measured bounced light. The garden still opens without it, only flatter.
async function probes() {
  try {
    const response = await fetch(`${ROOT}gi/probes.json`);
    if (!response.ok) throw new Error('not found');
    loadProbes(await response.json());
    return true;
  } catch (error) {
    console.warn(`No bounced light (${error.message})`);
    return false;
  }
}

async function model(name) {
  const response = await fetch(`${ROOT}models/${name}/model.json`);
  if (!response.ok) throw new Error(`Missing asset ${name}`);
  const { gltf: json, bin } = await response.json();
  const bytes = Uint8Array.from(atob(bin), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(glb(json, bytes), '');
  const parts = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    // Keep each piece's turn and scale, drop where it sat in the scan's layout.
    const turn = o.matrixWorld.clone().setPosition(0, 0, 0);
    const geo = o.geometry.clone().applyMatrix4(turn);
    geo.computeBoundingBox();
    parts.push({ name: o.name, geo, box: geo.boundingBox.clone(), size: geo.boundingBox.getSize(new THREE.Vector3()) });
  });
  parts.sort((a, b) => a.name.localeCompare(b.name));
  const base = `models/${name}/`;
  const [color, normal, arm] = await Promise.all([
    texture(`${base}color.webp`, { color: true, flip: false }),
    texture(`${base}normal.webp`, { flip: false }),
    texture(`${base}arm.webp`, { flip: false }),
  ]);
  return { parts, color, normal, arm };
}

export async function loadAssets(onProgress) {
  const jobs = [];
  let done = 0;
  const track = (promise) => {
    jobs.push(promise.then((v) => {
      onProgress(++done / jobs.length);
      return v;
    }));
  };
  for (const name of TILING) {
    const set = (assets.tex[name] = {});
    for (const kind of ['color', 'normal', 'arm']) {
      track(texture(`tex/${name}_${kind}.webp`, { color: kind === 'color' }).then((t) => (set[kind] = t)));
    }
  }
  for (const name of LEAVES) {
    const set = (assets.leaves[name] = {});
    for (const kind of ['color', 'normal']) {
      track(texture(`leaves/${name}_${kind}.webp`, { color: kind === 'color', repeat: false }).then((t) => (set[kind] = t)));
    }
  }
  for (const name of MODELS) track(model(name).then((m) => (assets.models[name] = m)));
  track(environment().then((t) => (assets.hdr = t)));
  for (const name of ['teahouse', 'bridge']) track(loadBuilt(name).then((m) => (assets.built[name] = m)));
  track(probes().then((found) => (assets.bounce = found)));
  await Promise.all(jobs);
  return assets;
}
