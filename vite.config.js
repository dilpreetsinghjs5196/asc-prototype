import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { validateEnvironment } from './src/lib/env.js'

const devEnvGuardPlugin = (mode, isPreview) => ({
  name: 'asc-dev-env-guard',
  configResolved(config) {
    if (config.command !== 'serve') return;
    const loaded = loadEnv(mode, config.envDir || process.cwd(), '');
    // Serving a finished build also reports command === 'serve', but it serves the built bundle rather than dev code.
    // Only a finished production-mode build is checked as production; the dev server is always guarded below.
    if (isPreview && mode === 'production') {
      validateEnvironment({ ...loaded, DEV: false, PROD: true });
      return;
    }
    validateEnvironment({
      ...loaded,
      DEV: true,
      PROD: false,
      VITE_DEV_SERVER: 'true',
    });
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode, isPreview }) => ({
  plugins: [react(), devEnvGuardPlugin(mode, isPreview)],
  server: {
    watch: {
      // Wait for large files (e.g. App.jsx ~413 KB) to finish flushing on Windows before HMR runs
      awaitWriteFinish: {
        stabilityThreshold: 250,
        pollInterval: 50,
      },
    },
  },
}))
