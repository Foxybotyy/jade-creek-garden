// The tea house, modelled and baked in Blender (blender/teahouse.py and
// blender/roof.py). This file dresses it and lights its lamps.
import * as THREE from 'three';
import { standard } from '../core/shading.js';
import { assets } from '../core/assets.js';
import { shojiTexture, scrollTexture } from '../core/textures.js';
import { TEAHOUSE as T } from '../core/layout.js';
import { dress } from './built.js';
import { weatheredMaterials } from './weathered.js';

export function createTeahouse() {
  const paper = shojiTexture();
  const screen = (colour, glow) => {
    const m = standard(
      { map: paper, color: colour, roughness: 0.95, emissive: glow, emissiveMap: paper, emissiveIntensity: 0, side: THREE.DoubleSide },
      { weather: { grime: 0.25 } },
    );
    m.userData.noShadow = true;
    return m;
  };
  const mats = {
    ...weatheredMaterials(),
    paper: screen('#efdcc0', '#ff9c42'),
    paper_dim: screen('#e0ccae', '#ff8a30'),
    lamp: screen('#e8dcc0', '#ffb257'),
    scroll: standard({ map: scrollTexture(), roughness: 0.9, emissive: '#6b3d18', emissiveIntensity: 0 }, { weather: { grime: 0.2 } }),
  };

  const group = dress(assets.built.teahouse, mats);

  const room = new THREE.PointLight('#ffac5a', 0, 7, 2);
  room.position.set(4.55, T.floorY + 0.75, -11.6);
  const spill = new THREE.PointLight('#ff9d47', 0, 3.8, 2);
  spill.position.set(3.15, 1.75, -11.0);
  group.add(room, spill);

  // By day the paper shines faintly with light passing through the house.
  const daylight = new THREE.Color('#fff2d6');
  const screens = [['paper', '#ff9c42', 0.2, 2.5], ['paper_dim', '#ff8a30', 0.14, 1.65], ['lamp', '#ffb257', 0.05, 4.2]]
    .map(([name, lit, day, night]) => ({ mat: mats[name], lit: new THREE.Color(lit), day, night }));
  const lampColour = new THREE.Color('#ffac5a');

  /** level 0 = daylight, 1 = every lamp lit. */
  function setGlow(level) {
    const warm = Math.min(1, level * 2.2);
    for (const s of screens) {
      s.mat.emissive.lerpColors(daylight, s.lit, warm);
      s.mat.emissiveIntensity = s.day * (1 - warm) + level * s.night;
    }
    mats.inner.emissiveIntensity = level * 1.5;
    mats.tatami.emissiveIntensity = level * 0.7;
    mats.scroll.emissiveIntensity = level * 0.9;
    room.color.lerpColors(daylight, lampColour, warm);
    room.intensity = 2.4 * (1 - warm) + level * 5.5;
    spill.intensity = level * 2.3;
  }

  return { group, setGlow };
}
