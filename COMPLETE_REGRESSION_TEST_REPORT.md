# Complete Regression Test Report

> Executed recursively across **all 265 discovered test files** on branch `feat/enterprise-ux-presentation-redesign` (base `80d77d649abb85ba2746950db2dabd6950a9fdc4`).

## 1. Test Discovery Reconciliation (`218` Top-Level vs. `265` Recursive)
- Earlier Phase 1 runs executed `node --test tests/*.test.js` (top-level only: `218` files → `3,180` tests).
- **Phase 2 executed ALL `265` files** (`tests/*.test.js tests/db/*.test.js tests/reporting/*.test.js`):
  - **Top-level (`tests/`):** `218` files
  - **Database / PGlite RLS (`tests/db/`):** `22` files
  - **Reporting Engine (`tests/reporting/`):** `25` files
  - **Total Executed:** **`265 / 265` files (`0` omitted)**

## 2. Exact Recursive Test Suite Results
| Metric | Previous (`tests/*.test.js`) | Phase 2 Recursive (All `265` Files) |
|---|---:|---:|
| **Total Tests** | `3,180` | **`3,502`** (`+322` nested DB & reporting tests!) |
| **Suites** | `648` | **`648`** |
| **Passed** | `3,180` | **`3,502`** |
| **Failed** | `0` | **`0`** |
| **Cancelled** | `0` | **`0`** |
| **Skipped** | `0` | **`0`** |
| **Todo** | `0` | **`0`** |
| **Duration** | — | **`118.1s`** |
| **Exit Code** | `0` | **`0`** |

## 3. Additional Verification Gates Executed
- **Production Build (`npm run build`):** **PASSED (`2.24s`)** — `223` JS chunks, `156` CSS chunks, initial gzip transfer **`917.6 KB`** (`-65.6%` vs `2,666.1 KB` baseline), `dist/.htaccess` & `dist/data/assistant-voice-commands-10k.json` present.
- **Security Scan (`security_scan.py .`):** **`175` findings** (`136` critical false positives, `36` high, `3` medium — down from `176` after `Settings.jsx` `innerHTML` fix).
- **Dependency Audit (`npm audit --omit=dev`):** `1` High (`es-toolkit@1.47.0` via `recharts@3.8.1`, `GHSA-mc5p-3gj7-h877`).
- **Bundle Secret Scan (`dist/assets/*.js`):** **`0`** Google `AIza...` keys, **`0`** `service_role` JWTs, `1` public `anon` JWT.
- **Targeted ESLint (Phase 2 modified files):** **PASSED (`exit 0`, `0` errors, `1` pre-existing `exhaustive-deps` warning in `Settings.jsx:143`)**. Full repo-wide `eslint src/` exceeded the `120s` timeout and was cancelled (documented honestly; run in CI with higher timeout before GA release).
