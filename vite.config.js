import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import { validateEnvironment } from './src/lib/env.js'

const LOCALHOST_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const MAX_FIX_PROPOSAL_BYTES = 64 * 1024

const ascDevFixQueuePlugin = (isPreview) => ({
  name: 'asc-dev-fix-queue',
  apply: (_config, env) => env.command === 'serve' && !isPreview,
  configureServer(server) {
    server.middlewares.use('/__asc_dev_fix_proposal', (req, res) => {
      const sendJson = (status, body) => {
        res.statusCode = status
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(body))
      }

      if (req.method !== 'POST') {
        sendJson(405, { ok: false, error: 'Method Not Allowed' })
        return
      }

      const remoteAddress = req.socket?.remoteAddress || ''
      if (!LOCALHOST_ADDRESSES.has(remoteAddress)) {
        sendJson(403, { ok: false, error: 'Localhost access only' })
        return
      }

      const contentType = String(req.headers?.['content-type'] || '').toLowerCase()
      if (!contentType.includes('application/json')) {
        sendJson(415, { ok: false, error: 'Expected application/json content type' })
        return
      }

      const origin = String(req.headers?.origin || '')
      if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin)) {
        sendJson(403, { ok: false, error: 'Cross-origin dev bridge requests are blocked' })
        return
      }

      let rawBody = ''
      let totalBytes = 0
      let aborted = false

      req.on('data', (chunk) => {
        if (aborted) return
        totalBytes += chunk.length
        if (totalBytes > MAX_FIX_PROPOSAL_BYTES) {
          aborted = true
          sendJson(413, { ok: false, error: 'Payload exceeds 64 KB limit' })
          req.destroy()
          return
        }
        rawBody += chunk.toString('utf8')
      })

      req.on('error', () => {
        if (!aborted && !res.writableEnded) {
          aborted = true
          sendJson(400, { ok: false, error: 'Failed reading request body' })
        }
      })

      req.on('end', () => {
        if (aborted || res.writableEnded) return
        let payload
        try {
          payload = JSON.parse(rawBody || '{}')
        } catch {
          sendJson(400, { ok: false, error: 'Invalid JSON payload' })
          return
        }

        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          sendJson(400, { ok: false, error: 'Proposal body must be a JSON object' })
          return
        }

        const safeId = String(payload.id || `fix-${Date.now()}`)
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 80) || `fix-${Date.now()}`

        const queueDir = path.resolve(process.cwd(), '.agents', 'dev-fix-queue')
        const jsonPath = path.resolve(queueDir, `${safeId}.json`)
        const mdPath = path.resolve(queueDir, `${safeId}.md`)
        const prefix = `${queueDir}${path.sep}`

        if (!jsonPath.startsWith(prefix) || !mdPath.startsWith(prefix)) {
          sendJson(400, { ok: false, error: 'Invalid ticket id' })
          return
        }

        try {
          fs.mkdirSync(queueDir, { recursive: true })
          const storedPayload = {
            id: safeId,
            title: String(payload.title || safeId).slice(0, 200),
            severity: String(payload.severity || 'medium').slice(0, 20),
            status: 'PENDING_APPROVAL',
            issueSummary: String(payload.issueSummary || '').slice(0, 4000),
            suspectedArea: String(payload.suspectedArea || '').slice(0, 500),
            proposedFix: String(payload.proposedFix || '').slice(0, 4000),
            activeTab: String(payload.activeTab || '').slice(0, 120),
            facilityName: String(payload.facilityName || '').slice(0, 200),
            periodLabel: String(payload.periodLabel || '').slice(0, 120),
            diagnosticsCount: Number(payload.diagnosticsCount) || 0,
            createdAt: String(payload.createdAt || ''),
            markdownBrief: typeof payload.markdownBrief === 'string' ? payload.markdownBrief.slice(0, 24000) : '',
            queuedAt: new Date().toISOString()
          }
          const markdown = storedPayload.markdownBrief.trim()
            ? storedPayload.markdownBrief
            : `# Fix Proposal: ${storedPayload.title}\n\n- **ID:** \`${safeId}\`\n- **Severity:** \`${storedPayload.severity}\`\n\n## Issue Summary\n${storedPayload.issueSummary || '—'}\n\n## Suspected Area\n${storedPayload.suspectedArea || '—'}\n\n## Proposed Fix\n${storedPayload.proposedFix || '—'}\n`

          fs.writeFileSync(jsonPath, JSON.stringify(storedPayload, null, 2), 'utf8')
          fs.writeFileSync(mdPath, markdown, 'utf8')

          const relJson = `.agents/dev-fix-queue/${safeId}.json`
          const relMd = `.agents/dev-fix-queue/${safeId}.md`
          sendJson(200, { ok: true, id: safeId, ticketPath: relJson, markdownPath: relMd })
        } catch (err) {
          sendJson(500, { ok: false, error: err?.message || 'Failed writing fix proposal' })
        }
      })
    })
  }
})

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

const EAGER_APP_SHELL_COMPONENTS = new Set([
  'ErrorBoundary',
  'RoleGate',
  'LoginPage',
  'WorkspaceTabBar',
  'TermTooltip',
  'MetricCalculationModal',
  'GlobalGlossaryTooltipManager',
  'ExportStatusToast',
  'SidebarMenuSearch',
  'NotificationCenter',
  'InstructionPanel',
  'CommandCenter',
]);

// Build/serve-time route code-splitting: transforms non-shell default component imports in
// src/App.jsx into React.lazy() so initial JS drops sharply while preserving source-level
// import statements verified by existing regression tests.
const ascLazyAppViewsPlugin = () => ({
  name: 'asc-lazy-app-views',
  enforce: 'pre',
  transform(code, id) {
    const normalized = id.replace(/\\/g, '/');
    if (!normalized.endsWith('/src/App.jsx')) return null;
    const updated = code.replace(
      /^import\s+([A-Z][A-Za-z0-9_]*)\s+from\s+'(\.\/components\/[^']+)';\s*$/gm,
      (match, name, spec) => {
        if (EAGER_APP_SHELL_COMPONENTS.has(name)) return match;
        return `const ${name} = React.lazy(() => import('${spec}'));`;
      }
    );
    return updated === code ? null : { code: updated, map: null };
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode, isPreview }) => ({
  plugins: [ascLazyAppViewsPlugin(), react(), devEnvGuardPlugin(mode, isPreview), ascDevFixQueuePlugin(isPreview)],
  server: {
    watch: {
      // Wait for large files (e.g. App.jsx ~413 KB) to finish flushing on Windows before HMR runs
      awaitWriteFinish: {
        stabilityThreshold: 250,
        pollInterval: 50,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          const n = id.replace(/\\/g, '/');
          if (n.includes('/node_modules/recharts/') || n.includes('/node_modules/d3-') || n.includes('/node_modules/victory-vendor/')) return 'vendor-charts';
          if (n.includes('/node_modules/jspdf/') || n.includes('/node_modules/html2canvas/') || n.includes('/node_modules/dompurify/')) return 'vendor-pdf';
          if (n.includes('/node_modules/xlsx/')) return 'vendor-xlsx';
          if (n.includes('/node_modules/@supabase/')) return 'vendor-supabase';
          if (n.includes('/node_modules/@google/generative-ai/')) return 'vendor-gemini';
          if (n.includes('/node_modules/lucide-react/')) return 'vendor-icons';
          if (n.includes('/node_modules/sweetalert2/')) return 'vendor-swal';
          if (n.includes('/node_modules/react-datepicker/') || n.includes('/node_modules/date-fns/')) return 'vendor-datepicker';
          return undefined;
        },
      },
    },
  },
}))
