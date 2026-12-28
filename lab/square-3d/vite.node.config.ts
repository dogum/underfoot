import { defineConfig } from 'vite';
export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  build: {
    ssr: true,
    outDir: 'dist/node',
    target: 'node20',
    emptyOutDir: true,
    rolldownOptions: {
      input: { scene: 'src/node.ts', worker: 'src/worker.ts' },
      output: { format: 'es', entryFileNames: '[name].mjs' },
    },
  },
});
