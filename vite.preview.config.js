// Isolated SYNTHETIC report preview. Run: npm run preview:reports  ->  http://localhost:5174/report-preview.html
// - Serves only in development (`vite` dev server); there is no build target for it, and the production
//   build (vite.config.js / index.html) never includes src/preview.
// - src/lib/supabase.js is replaced by the in-memory synthetic backend, so no Supabase URL or key is read
//   and no network request is made to any database.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const nodeStub = here('./src/preview/nodeStub.js');

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw new Error('The synthetic report preview is development-only and has no build.');
  return {
    plugins: [react()],
    envPrefix: 'PREVIEW_ONLY_', // ignore .env files: no VITE_SUPABASE_* values are loaded
    define: { 'process.argv': '[]' },
    resolve: {
      alias: [
        { find: /^(\.\.?\/)+lib\/supabase(\.js)?$/, replacement: here('./src/preview/syntheticBackend.js') },
        { find: /^node:(fs|path|url|crypto)$/, replacement: nodeStub },
      ],
    },
    server: { port: 5174, strictPort: true, host: '127.0.0.1', open: '/report-preview.html' },
  };
});
