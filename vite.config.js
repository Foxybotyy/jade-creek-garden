import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './', // assets load from beside the page, wherever it is hosted
  plugins: [viteSingleFile()],
  // Everything, add-ons included, shares the WebGPU build of three.
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 2000 },
});
