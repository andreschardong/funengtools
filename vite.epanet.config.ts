// The page at epanet-web.funengtools.com: a site of its own, built from epanet-web/ with the code in src/.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, 'epanet-web');

export default defineConfig({
  root,
  appType: 'mpa',
  // The code is beside this folder, not inside it.
  server: { fs: { allow: [import.meta.dirname] } },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-epanet'),
    emptyOutDir: true,
    target: 'es2023',
    // The content security policy allows files from this site only, so nothing may be inlined as a data: address.
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: resolve(root, 'index.html'), notFound: resolve(root, '404.html') } },
  },
  worker: { format: 'es' },
});
