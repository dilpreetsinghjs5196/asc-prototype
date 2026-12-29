# Performance Before & After Report

> Measured directly from production `vite build` output on branch `feat/enterprise-ux-presentation-redesign` using `scratch/measure_bundle.mjs`.

## 1. Optimization Implemented
1. **Route-Level Code Splitting (`vite.config.js` → `ascLazyAppViewsPlugin`):** Transforms all **159** non-shell default `./components/*` imports in `src/App.jsx` into `React.lazy(() => import(...))` at build/serve time, while keeping source-level imports intact for backward compatibility with existing static-analysis tests.
2. **Suspense Boundaries (`src/App.jsx`):** Wrapped `<section className="page-body">`, `<Chatbot />`, and `<AIAnalystModal />` in `<React.Suspense>` with an accessible `role="status"` loading fallback.
3. **Vendor Chunk Splitting (`vite.config.js` → `build.rolldownOptions.output.manualChunks`):** Separated `vendor-charts` (`recharts`/`d3`), `vendor-pdf` (`jspdf`/`html2canvas`/`dompurify`), `vendor-xlsx`, `vendor-supabase`, `vendor-gemini`, `vendor-icons`, `vendor-swal`, and `vendor-datepicker`.
4. **Lazy 10,000-Question Library (`public/data/assistant-voice-commands-10k.json`):** `1,219.5 KB` raw asset fetched **only** when the user switches to the `Full Test Library 10,000` tab; paginated at `50` rows/page.

## 2. Measured Before vs. After Results
| Metric | Before (Monolith) | After (Code-Split) | Change |
|---|---:|---:|---:|
| **Initial JS Downloaded (Raw)** | `10,193.3 KB` (1 chunk) | **`3,208.6 KB`** (29 chunks) | **`-68.5%`** ✅ |
| **Initial JS Downloaded (Gzip)** | `2,469.7 KB` | **`898.6 KB`** | **`-63.6%`** ✅ |
| **Initial CSS Downloaded (Raw)** | `1,806.9 KB` (1 file) | **`109.0 KB`** (3 files) | **`-94.0%`** ✅ |
| **Initial CSS Downloaded (Gzip)** | `196.4 KB` | **`19.0 KB`** | **`-90.3%`** ✅ |
| **Total Initial Transfer (Gzip)** | **`2,666.1 KB`** | **`917.6 KB`** | **`-65.6%`** ✅ (**exceeds 50% target**) |
| **Total JS Chunks Emitted** | `1` entry + small vendors | **`223` chunks** | Lazy on-demand |
| **Total CSS Chunks Emitted** | `1` monolith | **`156` chunks** | Lazy per route |
| **Entry JS Chunk Size** | `10,193.3 KB` raw | **`630.9 KB` raw (`167.8 KB` gz)** | **`-93.8%`** ✅ |
| **Production Build Time** | `4.12s` | **`2.24s`** | **`-45.6%` faster** |

## 3. Largest Remaining Chunks
| Chunk | Raw Size | Gzip Size | Load Timing |
|---|---:|---:|---|
| `ReportCenterView-CQTV38qT.js` | `1,446.4 KB` | `386.3 KB` | Lazy (only when Report Center opened) |
| `index-Bz_UNLph.js` | `630.9 KB` | `167.8 KB` | Initial shell |
| `vendor-pdf-qeU2i0ep.js` | `615.7 KB` | `182.8 KB` | Initial preload (next optimization target: dynamic `import()` inside `pdfExporter.js` to drop another `182.8 KB` gz!) |
| `vendor-xlsx-C24OcZfg.js` | `476.7 KB` | `154.8 KB` | Lazy (only on Excel import/export) |
| `liveCaseLogAnalyticsService-DyqWhRWi.js` | `434.1 KB` | `114.3 KB` | Initial shell (shared calculation engine) |
| `vendor-charts-Ba5kmvgk.js` | `375.9 KB` | `108.4 KB` | Initial shell (Executive Dashboard charts) |
| `Chatbot-CVAe5Yd2.js` | `268.3 KB` | `85.1 KB` | Lazy |
| `SurgeryScheduler-CdsTboCD.js` | `193.8 KB` | `44.6 KB` | Lazy |

## 4. Next Recommended Optimization (Optional Follow-Up)
- Convert `import { jsPDF } from 'jspdf'` inside [src/reporting/export/pdfExporter.js](src/reporting/export/pdfExporter.js) to dynamic `await import('jspdf')` to cut another **~616 KB raw / ~183 KB gzip** off initial load (bringing initial gzip transfer down to **~735 KB**, `-72.4%` vs baseline).
- **Web Vitals (FCP / LCP / INP):** Not fabricated here — must be measured via Lighthouse / Chrome DevTools against deployed staging HTTPS with Apache compression & HTTP/2 enabled.
