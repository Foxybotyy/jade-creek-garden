// `npm run models`: rebuilds the Blender models in a background Blender.
// Set BLENDER to the executable if it is not in the usual place.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import './site.mjs';

const guesses = [
  process.env.BLENDER,
  'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe',
  '/Applications/Blender.app/Contents/MacOS/Blender',
].filter(Boolean);
const blender = guesses.find(existsSync) || 'blender';
const script = fileURLToPath(new URL('./build.py', import.meta.url));
execFileSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script], { stdio: 'inherit' });
