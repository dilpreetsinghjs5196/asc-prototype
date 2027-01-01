import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores([
    'dist/**',
    'scripts/diagnostics/**',
    'docs/**',
    'coverage/**',
    'chrome-extension/**/jszip.min.js'
  ]),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node
      },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_|^React$'
        }
      ],
      'no-dupe-keys': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-useless-escape': 'error',
      'no-useless-assignment': 'error',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off'
    }
  },
  {
    files: ['chrome-extension/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        chrome: 'readonly',
        importScripts: 'readonly',
        SISAdapters: 'readonly',
        SISCore: 'readonly',
        SISEngine: 'readonly',
        SISCoverage: 'readonly',
        SISPdfLedger: 'readonly',
        ASCReport: 'readonly',
        JSZip: 'readonly'
      }
    },
    rules: {
      'react-refresh/only-export-components': 'off'
    }
  },
  {
    files: [
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/auto-stage.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/batch.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/binding.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/ledger-cloud.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/ledger-worker.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/pdf-ledger.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/range.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/unified-worker.js',
      'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/worker.js'
    ],
    languageOptions: {
      globals: {
        unifiedTarget: 'readonly',
        unifiedBinding: 'readonly',
        unifiedOrigin: 'readonly',
        unifiedVerify: 'readonly',
        unifiedCloudGuard: 'readonly',
        unifiedTrackerGuard: 'readonly',
        getConfig: 'readonly',
        parseUrl: 'readonly',
        checkConfig: 'readonly',
        authHeaders: 'readonly',
        token: 'readonly',
        gridDate: 'readonly',
        alignGridDate: 'readonly',
        waitForVerifiedBookingGrid: 'readonly',
        waitForGridDay: 'readonly',
        pauseFor: 'readonly',
        normalizeSISDate: 'readonly',
        upcomingScanRunning: 'writable',
        bookingGridProbe: 'readonly',
        cancelRequested: 'writable',
        monthCancel: 'writable',
        throwIfStopped: 'readonly',
        batchRead: 'readonly',
        script: 'readonly',
        dateFromGrid: 'readonly',
        gridCases: 'readonly',
        startBatch: 'readonly',
        runBatch: 'readonly',
        monthRead: 'readonly',
        monthSave: 'readonly',
        nextAvailableGridDate: 'readonly',
        extractSISPdf: 'readonly',
        startMonth: 'readonly',
        automation: 'readonly',
        parseSISInvoice: 'readonly',
        openSelectedCaseFacesheet: 'readonly',
        startRange: 'readonly',
        getJob: 'readonly',
        saveJob: 'readonly',
        maybeAutoStage: 'readonly',
        stagingBusy: 'readonly'
      }
    }
  },
  {
    files: ['chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/workspace.js'],
    languageOptions: {
      globals: {
        $: 'readonly',
        busy: 'readonly',
        result: 'writable',
        setBusy: 'writable',
        finalize: 'writable'
      }
    }
  },
  {
    files: ['chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/month-ui.js'],
    languageOptions: {
      globals: {
        saveCsv: 'readonly'
      }
    }
  },
  {
    files: ['tests/**/*.{js,jsx}', 'scripts/**/*.{js,jsx}'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser
      }
    },
    rules: {
      'react-refresh/only-export-components': 'off'
    }
  }
])
