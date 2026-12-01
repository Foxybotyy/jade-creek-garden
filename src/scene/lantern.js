// A single yukimi (snow-viewing) lantern: splayed legs, a six-sided fire box
// and a broad mossy cap.
import * as THREE from 'three';
import { standard } from '../core/shading.js';
import { stoneMaterial } from './stones.js';
import { LANTERN, terrainHeight } from '../core/layout.js';
import { createBuilder } from './builder.js';

export function createLantern() {
  // Old granite, crusted with lichen and mossed on top.
  const stone = stoneMaterial({ scale: 2.1, tint: [1.55, 1.5, 1.38], saturation: 0.5, normal: 1.1, moss: 0.34 });
  const glow = standard({ color: '#3b3022', roughness: 0.9, emissive: '#ffa040', emissiveIntensity: 0 });
  glow.userData.noShadow = true;
  const b = createBuilder();
  const hex = (rTop, rBottom, h, y, mat = stone) => {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, h, 6);
    geo.translate(0, y, 0);
    b.add(mat, geo);
  };

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const curve = new THREE.CatmullRomCurve3([
      dir.clone().multiplyScalar(0.09).setY(0.31),
      dir.clone().multiplyScalar(0.19).setY(0.22),
      dir.clone().multiplyScalar(0.215).setY(0.1),
      dir.clone().multiplyScalar(0.25).setY(-0.04),
    ]);
    b.add(stone, new THREE.TubeGeometry(curve, 10, 0.047, 6, false));
  }
  hex(0.2, 0.15, 0.07, 0.34);
  hex(0.1, 0.1, 0.19, 0.47, glow);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(stone, 0.034, 0.19, 0.045, Math.sin(a) * 0.125, 0.47, Math.cos(a) * 0.125, 0, a, 0);
  }
  // Every other face is solid stone.
  for (let i = 0; i < 3; i++) {
    const a = ((i * 2 + 0.5) / 6) * Math.PI * 2;
    b.box(stone, 0.12, 0.19, 0.02, Math.sin(a) * 0.106, 0.47, Math.cos(a) * 0.106, 0, a, 0);
  }
  hex(0.155, 0.155, 0.028, 0.575);

  const cap = new THREE.LatheGeometry(
    [[0.001, 0.598], [0.36, 0.586], [0.425, 0.6], [0.415, 0.625], [0.29, 0.652], [0.17, 0.7], [0.085, 0.748], [0.06, 0.765], [0.001, 0.768]]
      .map(([x, y]) => new THREE.Vector2(x, y)),
    24,
  );
  const p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), rad = Math.hypot(x, z);
    const a = Math.atan2(x, z);
    // Square the circle into six sides and flick up the corners.
    const sector = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3);
    const flat = Math.cos(Math.PI / 6) / Math.cos(sector - Math.PI / 6);
    const corner = Math.pow(Math.abs(sector / (Math.PI / 6) - 1), 3);
    p.setX(i, x * flat);
    p.setZ(i, z * flat);
    p.setY(i, p.getY(i) + corner * Math.pow(rad / 0.425, 3) * 0.045);
  }
  cap.computeVertexNormals();
  b.add(stone, cap);
  hex(0.045, 0.062, 0.035, 0.782);
  const jewel = new THREE.LatheGeometry(
    [[0.001, 0.797], [0.05, 0.815], [0.062, 0.845], [0.04, 0.878], [0.001, 0.905]].map(([x, y]) => new THREE.Vector2(x, y)),
    10,
  );
  b.add(stone, jewel);

  const group = b.build();
  // Crisp, chiselled facets.
  for (const mesh of group.children) mesh.geometry.computeVertexNormals();
  // Settle onto the lowest foot so no leg hangs in the air on the sloping bank.
  const feet = [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    return terrainHeight(LANTERN.x + Math.sin(a) * 0.24, LANTERN.z + Math.cos(a) * 0.24);
  });
  const y = Math.min(...feet) + 0.015;
  group.position.set(LANTERN.x, y, LANTERN.z);
  const light = new THREE.PointLight('#ff9a3c', 0, 4, 2);
  light.position.set(0, 0.47, 0);
  group.add(light);

  function setGlow(level) {
    glow.emissiveIntensity = level * 5;
    light.intensity = level * 1.5;
  }
  return { group, setGlow };
}
