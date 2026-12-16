// Isolated SYNTHETIC report preview. Run: npm run preview:reports  ->  http://localhost:5173/report-preview.html
// - Serves only in development (`vite` dev server); there is no build target for it, and the production
//   build (vite.config.js / index.html) never includes src/preview.
// - src/lib/supabase.js is replaced by the in-memory synthetic backend, so no Supabase URL or key is read
//   and no network request is made to any database.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const nodeStub = here('./src/preview/nodeStub.js');

// Only the preview page is reachable here; the real application shell is never served by this config.
const previewOnly = {
  name: 'report-preview-only',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = (req.url || '').split('?')[0];
      if (path !== '/' && path !== '/index.html') return next();
      res.writeHead(302, { Location: '/report-preview.html' });
      return res.end();
    });
  },
};

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw new Error('The synthetic report preview is development-only and has no build.');
  return {
    plugins: [react(), previewOnly],
    envPrefix: 'PREVIEW_ONLY_', // ignore .env files: no VITE_SUPABASE_* values are loaded
    define: { 'process.argv': '[]' },
    resolve: {
      alias: [
        { find: /^(\.\.?\/)+lib\/supabase(\.js)?$/, replacement: here('./src/preview/syntheticBackend.js') },
        { find: /^node:(fs|path|url|crypto)$/, replacement: nodeStub },
      ],
    },
    server: { port: 5173, strictPort: true, host: 'localhost' },
  };
});
