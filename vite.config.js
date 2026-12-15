import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { validateEnvironment } from './src/lib/env.js'

const devEnvGuardPlugin = (mode) => ({
  name: 'asc-dev-env-guard',
  configResolved(config) {
    if (config.command !== 'serve') return;
    const loaded = loadEnv(mode, config.envDir || process.cwd(), '');
    validateEnvironment({
      ...loaded,
      DEV: true,
      PROD: false,
      VITE_DEV_SERVER: 'true',
    });
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), devEnvGuardPlugin(mode)],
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
