# Security Findings Remediation Matrix

> Reconciled directly from live runs of `.agents/skills/vulnerability-scanner/scripts/security_scan.py .` (before: **`176`** findings; after Phase 2 fixes: **`175`** findings) plus **`npm audit --omit=dev`** (1 additional finding missed by `security_scan.py` because it could not locate `npm`).

## 1. Summary Table (Before → After)
| Severity | Before | After | Composition |
|---|---:|---:|---|
| **Critical** | `136` | `136` | **100% false positives** (`127` PGlite `pg.exec()` SQL test calls + `9` `RegExp.exec()` calls in `src/`) |
| **High** | `36` | `36` | `30` secret-pattern matches + `4` `dangerouslySetInnerHTML` + `2` test `Function` constructors |
| **Medium** | `4` | **`3`** | **`1` FIXED** (`Settings.jsx:344` `innerHTML` → safe DOM); `1` `SurgeryScheduler.jsx:1187` static SVG; `1` `ReportCenterView.jsx:483` `printWin.document.write`; `1` scanner check for `security_headers_config` (`public/.htaccess` created, not recognized by scanner) |
| **Low** | `0` | `0` | — |
| **Dependency (`npm audit --omit=dev`)** | `1` High | `1` High | `es-toolkit@1.47.0` via `recharts@3.8.1` (`GHSA-mc5p-3gj7-h877`, CVSS `8.1`, fixed in `>=1.53.1`) |

## 2. All 136 Critical Findings (`exec() usage`)
- **127 hits across 23 files under `tests/db/`** (`migration_risk_guards.test.js` 17, `sis_staging.test.js` 12, `enterprise_consolidation_191.test.js` 8, `org_membership_policy_193.test.js` 8, `report_center_181.test.js` 8, `operational_settings_184.test.js` 7, `payment_posting.test.js` 7, `implant_recall_amendment_lock.test.js` 6, `pgHarness.mjs` 6, `reporting_lockdown_182.test.js` 6, `financial_inputs_183.test.js` 5, `migration_integrity_1d.test.js` 5, `reporting_datasets_187.test.js` 5, `rls_isolation.test.js` 5, `security_matrix.test.js` 5, `workflow_integration.test.js` 5, `emergency_containment.test.js` 3, `migration_compat.test.js` 2, `pagination_reconciliation.test.js` 2, `viewValidation.mjs` 2, `implant_scan_save.test.js` 1, `surgeon_view_179.test.js` 1, `synthetic_seed.test.js` 1): **PGlite in-memory SQL `pg.exec()`** — **Confirmed False Positive** (zero OS shell execution).
- **9 hits in `src/`:** ALL 9 verified as **`RegExp.exec()`** — **Confirmed False Positive**:
  - `src/components/AIEvidenceCitationsView.jsx:767`
  - `src/services/aiEvidenceService.js:783`
  - `src/services/aiHallucinationRulesService.js:288, 301, 314, 326`
  - `src/services/cashForecastService.js:438`
  - `src/utils/financialMetricEngine.js:450`
  - `src/utils/secureExport.js:169`

## 3. All 30 High Secret Findings
| Count | Files | Real Exposure / Exploitability | Verdict & Remediation |
|---:|---|---|---|
| `4` | `.env`, `.env.local`, `.env.development.local`, `.env.staging.local` | Supabase anon JWTs; confirmed **NOT tracked in git** (`git ls-files`) | **Safe locally** (ensure `.env*` stays gitignored; never commit) |
| `7` | `scripts/diagnostics/{check-surgery-insert,test-insert,test-insert2,test-insert3,test-patients,test-schema,test-surgeries}.js` | Tracked in git; **all decoded as `role=anon`** for legacy dev project `xeqbfrxoozaltcxvitfa` | **Action Recommended (P2):** Migrate to `process.env.VITE_SUPABASE_ANON_KEY` or delete obsolete diagnostic scripts |
| `3` | `src/lib/supabase.js:422, 3720, 3754` | Hardcoded dev demo fallback passwords (`admin123`, `superadmin123`); **runtime-gated by `ENV.enableDemoAuth`** (disabled in production), **but literals still appear in `dist/assets/`** because `ENV.enableDemoAuth` is not a compile-time `import.meta.env.DEV` constant | **Medium Hardening Item (P1):** Wrap fallback auth blocks with `import.meta.env.DEV` so Vite tree-shakes literal strings out of production builds |
| `13` | `recommendationApprovalService.js` (7), `goldenDatasetService.js` (3), `integrationFrameworkService.js` (1), `aiHallucinationRulesService.js` (1), `chrome-extension/.../test-unified.js` (1) | Variable/label strings matching `Token` (e.g., approval tokens, mock dataset identifiers) | **Confirmed False Positive** (no live credentials) |
| `3` | `tests/multi-facility-rbac.test.js:68, 69, 76` | Negative assertions verifying passwords aren't exposed | **Confirmed False Positive** |

## 4. All Non-`exec()` Code Patterns (6 High + 3 Medium)
| File:Line | Pattern | Severity | Exploitability & Status |
|---|---|---|---|
| `src/components/Settings.jsx:344` | `innerHTML` | Medium | **FIXED (Phase 2)** — replaced with `textContent` + `document.createElement('b')` |
| `src/components/AIAnalystView.jsx:496, 509` | `dangerouslySetInnerHTML` | High | **False Positive (Mitigated)** — routed through `formatSafeMarkdownLine()`, which HTML-escapes `& < > " '` before formatting `**bold**` / `` `code` `` |
| `src/App.jsx:4015`, `src/components/CPTManagement.jsx:607` | `<style dangerouslySetInnerHTML>` | High | Static stylesheet injection (low risk; no user input) |
| `src/components/SurgeryScheduler.jsx:1187` | `innerHTML` | Medium | Static hardcoded SVG icon markup (no user input) |
| `src/components/ReportCenterView.jsx:483` | `printWin.document.write(r.html)` | Medium | Server-authorized report HTML print popup with `printWin.opener = null` |
| `tests/sis-live-agent-bridge.test.js:468, 478` | `new Function(...)` | High | Test-only harness extracting pure helper function |

## 5. Additional Findings Outside `security_scan.py`
1. **Real Edge Function Auth Bug FIXED (`supabase/functions/send-assistant-email/index.ts:111-116`):** Queried non-existent column `facility_memberships.status = 'active'`; corrected to `is_active = true`.
2. **Gemini Proxy Hardened (`supabase/functions/gemini-proxy/index.ts`):** Removed silent Naples default tenant fallback, added per-user `25 req/min` rate limiter, removed raw upstream error body logging, added zero-PHI metadata audit log.
3. **Production Dependency (`npm audit --omit=dev`):** `es-toolkit@1.47.0` via `recharts@3.8.1` (`GHSA-mc5p-3gj7-h877`). Recharts does not pass attacker-controlled template options to `es-toolkit/compat.template`; plan upgrade/override to `es-toolkit >=1.53.1` with regression testing on charts.
4. **Configuration (`public/.htaccess`):** Added CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, dotfile block, compression, and SPA routing (verified copied to `dist/.htaccess`). Note: `security_scan.py` does not scan Apache `.htaccess` files, so its `security_headers_config` flag stays `false` until evaluated against live headers or another config format.
