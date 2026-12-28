import { defineConfig } from 'vite';
/* one page with its script and styles inside it, so a scene can be a single file */
export default defineConfig({
  root: import.meta.dirname + '/view',
  publicDir: false,
  build: {
    outDir: '../dist/view',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 1e8,
    cssCodeSplit: false,
  },
  plugins: [
    {
      name: 'inline',
      enforce: 'post',
      generateBundle(_, b) {
        const page = b['index.html'] as { source: string };
        for (const [k, f] of Object.entries(b)) {
          if (f.type === 'chunk') {
            page.source = page.source.replace(new RegExp(`<script[^>]*${f.fileName}[^>]*></script>`), '');
            page.source = page.source.replace(
              '</body>',
              () => `<script type="module">${f.code.replace(/<\/script/g, '<\\/script')}</script></body>`,
            );
            delete b[k];
          } else if (k.endsWith('.css')) {
            page.source = page.source.replace(
              new RegExp(`<link[^>]*${k}[^>]*>`),
              () => `<style>${f.source}</style>`,
            );
            delete b[k];
          }
        }
      },
    },
  ],
});
