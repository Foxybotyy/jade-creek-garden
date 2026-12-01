// The ground: scanned river gravel on the bed, wet shingle at the margin,
// leaf litter and moss on the banks, and packed earth along the path.
import * as THREE from 'three';
import { standard } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { terrainHeight, shoreDist, pathDist } from '../core/layout.js';

const X_HALF = 20;
const Z_MID = -5, Z_BACK = 33, Z_FRONT = 25;

// Packs vertices tightly around the creek and loosely toward the hills.
const warp = (u) => Math.sign(u) * (Math.abs(u) * 0.42 + Math.pow(Math.abs(u), 2.4) * 0.58);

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

  const { gravel, rocks, litter } = assets.tex;
  const mat = standard(
    { roughness: 1, metalness: 0, envMapIntensity: 0.85 },
    {
      key: 'terrain',
      uniforms: {
        tGravelC: { value: gravel.color }, tGravelN: { value: gravel.normal }, tGravelA: { value: gravel.arm },
        tShingleC: { value: rocks.color }, tShingleN: { value: rocks.normal },
        tLitterC: { value: litter.color }, tLitterN: { value: litter.normal },
      },
      vertexPars: 'attribute float aShore; attribute float aPath; varying float vShore; varying float vPath;',
      vertex: 'vShore = aShore; vPath = aPath;',
      fragmentPars: /* glsl */ `
        uniform sampler2D tGravelC, tGravelN, tGravelA, tShingleC, tShingleN, tLitterC, tLitterN;
        varying float vShore; varying float vPath;
        vec3 gGroundN = vec3(0.0, 1.0, 0.0);
        float gGroundRough = 1.0, gGroundAO = 1.0;
      `,
      color: /* glsl */ `
        {
          vec2 p = vWPos.xz;
          float n1 = noise3(vWPos * 1.7), n2 = noise3(vWPos * 6.0), n3 = noise3(vWPos * 29.0);
          // Two turned copies of each scan, traded by noise, hide the repeats.
          mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
          float swap = smoothstep(0.38, 0.62, noise3(vWPos * 2.4 + 9.0));

          vec2 ga = p / 1.05, gb = turn * p / 0.78 + 0.4;
          vec3 bed = mix(texture2D(tGravelC, ga).rgb, texture2D(tGravelC, gb).rgb, swap);
          vec3 bedArm = mix(texture2D(tGravelA, ga).rgb, texture2D(tGravelA, gb).rgb, swap);
          vec2 bna = texture2D(tGravelN, ga).xy * 2.0 - 1.0;
          vec2 bnb = transpose(turn) * (texture2D(tGravelN, gb).xy * 2.0 - 1.0);
          vec2 bedN = mix(bna, bnb, swap);
          bed *= (0.82 + 0.36 * n1) * vec3(0.98, 1.0, 0.9);

          float side = smoothstep(0.24, 0.56, abs(normalize(vWNormal).x));
          vec2 flank = vec2(vWPos.z, vWPos.y * 1.5 + vWPos.x * 0.2);
          vec2 sa = p / 1.2;
          vec3 shingle = mix(texture2D(tShingleC, sa).rgb, texture2D(tShingleC, flank / 1.2).rgb, side);
          vec2 shingleN = texture2D(tShingleN, sa).xy * 2.0 - 1.0;

          vec2 la = p / 1.35, lb = turn * p / 1.9 + 0.2;
          vec3 fall = mix(texture2D(tLitterC, la).rgb, texture2D(tLitterC, lb).rgb, swap);
          vec2 fallN = mix(texture2D(tLitterN, la).xy * 2.0 - 1.0, transpose(turn) * (texture2D(tLitterN, lb).xy * 2.0 - 1.0), swap);
          fall = mix(fall, texture2D(tLitterC, flank / 1.35).rgb, side);
          fallN *= 1.0 - side * 0.75;
          shingleN *= 1.0 - side * 0.75;
          // In early summer the old litter lies dark and moss spreads over it.
          float lum = dot(fall, vec3(0.2126, 0.7152, 0.0722));
          vec3 duff = mix(vec3(lum), fall, 0.55) * vec3(0.4, 0.42, 0.3);
          vec3 moss = vec3(0.2, 0.4, 0.04) * (0.16 + lum * 1.3) * (0.7 + 0.6 * n3);
          float green = smoothstep(0.28, 0.6, n1 * 0.55 + n2 * 0.45);
          vec3 land = mix(duff, moss, green);

          float edge = vShore + (n2 - 0.5) * 0.13;
          float toShingle = smoothstep(-0.04, 0.05, edge);
          float toLand = smoothstep(0.08, 0.24, edge);
          vec3 ground = mix(bed, shingle * 0.55, toShingle);
          ground = mix(ground, land, toLand);
          vec2 slopeN = mix(mix(bedN * 1.25, shingleN, toShingle), fallN, toLand);
          float rough = mix(mix(bedArm.g * 0.75, 0.7, toShingle), 0.96, toLand);
          float ao = mix(bedArm.r, 1.0, toShingle);

          float trodden = (1.0 - smoothstep(0.26, 0.5, vPath + (n2 - 0.5) * 0.18)) * smoothstep(0.1, 0.3, vShore);
          ground = mix(ground, shingle * vec3(0.78, 0.66, 0.5), trodden * 0.9);
          slopeN = mix(slopeN, shingleN * 0.7, trodden);

          diffuseColor.rgb = ground;
          gWet = (1.0 - smoothstep(0.008, 0.08, vWPos.y)) * step(0.0, vShore);
          diffuseColor.rgb *= 1.0 - 0.4 * gWet;
          gGroundRough = mix(rough, 0.3, gWet);
          gGroundAO = mix(1.0, ao, 0.8);
          gGroundN = normalize(normalize(vWNormal) + vec3(slopeN.x, 0.0, slopeN.y));
        }
      `,
      rough: 'roughnessFactor = gGroundRough;',
      normal: 'normal = normalize((viewMatrix * vec4(gGroundN, 0.0)).xyz);',
    },
  );
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= gGroundAO; reflectedLight.indirectSpecular *= gGroundAO;',
    );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
