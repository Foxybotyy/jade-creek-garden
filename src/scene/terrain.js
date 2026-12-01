// The ground: scanned river gravel on the bed, wet shingle at the margin,
// leaf litter and moss on the banks, and packed earth along the path.
import * as THREE from 'three';
import {
  texture, property, attribute, positionWorld, normalWorldGeometry, cameraViewMatrix, transformNormalByViewMatrix,
  vec2, vec3, float, mix, smoothstep, step, abs, dot, normalize,
} from 'three/tsl';
import { standard, noise3 } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { terrainHeight, shoreDist, pathDist } from '../core/layout.js';

const X_HALF = 20;
const Z_MID = -5, Z_BACK = 33, Z_FRONT = 25;

// Packs vertices tightly around the creek and loosely toward the hills.
const warp = (u) => Math.sign(u) * (Math.abs(u) * 0.42 + Math.pow(Math.abs(u), 2.4) * 0.58);

const groundNormal = property('vec3', 'groundNormal');
const groundRough = property('float', 'groundRough');

// Two turned copies of each scan, traded by noise, hide the repeats.
const turn = (p) => vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8)));
const unturn = (v) => vec2(v.x.mul(0.8).add(v.y.mul(0.6)), v.x.mul(-0.6).add(v.y.mul(0.8)));

function groundColour(c, g) {
  const { gravel, rocks, litter } = assets.tex;
  const colour = (set, at) => texture(set.color, at).rgb;
  const slope = (set, at) => texture(set.normal, at).xy.mul(2).sub(1);
  const wp = positionWorld;
  const vShore = attribute('aShore', 'float');
  const vPath = attribute('aPath', 'float');
  const p = wp.xz;
  const n1 = noise3(wp.mul(1.7)).toVar(), n2 = noise3(wp.mul(6)).toVar(), n3 = noise3(wp.mul(29));
  const swap = smoothstep(0.38, 0.62, noise3(wp.mul(2.4).add(9))).toVar();

  const ga = p.div(1.05), gb = turn(p).div(0.78).add(0.4);
  const bed = mix(colour(gravel, ga), colour(gravel, gb), swap).mul(n1.mul(0.36).add(0.82)).mul(vec3(0.98, 1.0, 0.9));
  const bedArm = mix(texture(gravel.arm, ga).rgb, texture(gravel.arm, gb).rgb, swap).toVar();
  const bedN = mix(slope(gravel, ga), unturn(slope(gravel, gb)), swap);

  const side = smoothstep(0.24, 0.56, abs(normalize(normalWorldGeometry).x)).toVar();
  const flank = vec2(wp.z, wp.y.mul(1.5).add(wp.x.mul(0.2)));
  const sa = p.div(1.2);
  const shingle = mix(colour(rocks, sa), colour(rocks, flank.div(1.2)), side).toVar();
  const steep = float(1).sub(side.mul(0.75));
  const shingleN = slope(rocks, sa).mul(steep).toVar();

  const la = p.div(1.35), lb = turn(p).div(1.9).add(0.2);
  const fall = mix(mix(colour(litter, la), colour(litter, lb), swap), colour(litter, flank.div(1.35)), side).toVar();
  const fallN = mix(slope(litter, la), unturn(slope(litter, lb)), swap).mul(steep);
  // In early summer the old litter lies dark and moss spreads over it.
  const lum = dot(fall, vec3(0.2126, 0.7152, 0.0722)).toVar();
  const duff = mix(vec3(lum), fall, 0.55).mul(vec3(0.4, 0.42, 0.3));
  const moss = vec3(0.2, 0.4, 0.04).mul(lum.mul(1.3).add(0.16)).mul(n3.mul(0.6).add(0.7));
  const green = smoothstep(0.28, 0.6, n1.mul(0.55).add(n2.mul(0.45)));
  const land = mix(duff, moss, green);

  const edge = vShore.add(n2.sub(0.5).mul(0.13));
  const toShingle = smoothstep(-0.04, 0.05, edge).toVar();
  const toLand = smoothstep(0.08, 0.24, edge).toVar();
  const ground = mix(mix(bed, shingle.mul(0.55), toShingle), land, toLand).toVar();
  const slopes = mix(mix(bedN.mul(1.25), shingleN, toShingle), fallN, toLand).toVar();
  const rough = mix(mix(bedArm.g.mul(0.75), float(0.7), toShingle), float(0.96), toLand);
  const ao = mix(bedArm.r, float(1), toShingle);

  const trodden = smoothstep(0.26, 0.5, vPath.add(n2.sub(0.5).mul(0.18))).oneMinus()
    .mul(smoothstep(0.1, 0.3, vShore)).toVar();
  ground.assign(mix(ground, shingle.mul(vec3(0.78, 0.66, 0.5)), trodden.mul(0.9)));
  slopes.assign(mix(slopes, shingleN.mul(0.7), trodden));

  const wet = smoothstep(0.008, 0.08, wp.y).oneMinus().mul(step(0, vShore)).toVar();
  c.assign(ground.mul(float(1).sub(wet.mul(0.4))));
  groundRough.assign(mix(rough, float(0.3), wet));
  g.ao.assign(mix(float(1), ao, 0.8));
  groundNormal.assign(normalize(normalize(normalWorldGeometry).add(vec3(slopes.x, 0, slopes.y))));
}

export function createTerrain() {
  const nx = 300, nz = 440;
  const count = (nx + 1) * (nz + 1);
  const pos = new Float32Array(count * 3);
  const shore = new Float32Array(count);
  const path = new Float32Array(count);
  let i = 0;
  for (let j = 0; j <= nz; j++) {
    const v = (j / nz) * 2 - 1;
    const z = Z_MID + warp(v) * (v < 0 ? Z_BACK : Z_FRONT);
    for (let k = 0; k <= nx; k++, i++) {
      const x = warp((k / nx) * 2 - 1) * X_HALF;
      pos.set([x, terrainHeight(x, z), z], i * 3);
      shore[i] = shoreDist(x, z);
      path[i] = pathDist(x, z);
    }
  }
  const index = [];
  for (let j = 0; j < nz; j++) {
    for (let k = 0; k < nx; k++) {
      const a = j * (nx + 1) + k, b = a + 1, c = a + nx + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
  geo.setAttribute('aPath', new THREE.BufferAttribute(path, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();

  const mat = standard(
    { roughness: 1, metalness: 0 },
    {
      color: groundColour,
      roughness: () => groundRough,
      normal: () => transformNormalByViewMatrix(groundNormal, cameraViewMatrix),
      ownAo: true,
      // The ground faces up, and has no texture slot to spare.
      glints: false,
    },
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
