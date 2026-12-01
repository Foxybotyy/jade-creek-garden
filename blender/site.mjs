// Samples the ground around the house and bridge so the Blender models sit on it.
import { writeFileSync } from 'node:fs';
import { terrainHeight } from '../src/core/layout.js';

const x0 = -3.6, z0 = -16.6, step = 0.1, nx = 125, nz = 137;
const heights = [];
for (let j = 0; j < nz; j++) {
  for (let i = 0; i < nx; i++) heights.push(+terrainHeight(x0 + i * step, z0 + j * step).toFixed(4));
}
writeFileSync(new URL('./site.json', import.meta.url), JSON.stringify({ x0, z0, step, nx, nz, heights }));
console.log('blender/site.json written');
