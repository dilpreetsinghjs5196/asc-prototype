# Changed Files and Migrations (Phase 2, branch feature/enterprise-reporting-engine vs 838f781)

## Migrations
- `supabase/migrations/181_report_center.sql` — additive: rpt_report_access, fn_report_role_levels, fn_authorize_report, rpt_executions provenance columns, fn_record_report_run, fn_list_report_runs, grants. Reuses 178 (fn_authorize_export), 176 (fn_log_export_audit_event), 138 (rpt_* tables).
- `supabase/migrations/181_report_center_down.sql` — rollback (tested in PGlite).
- No existing migration edited. Not applied to any hosted database.

## Existing files modified (minimal)
| File | Change |
|---|---|
| src/App.jsx | +19 lines: import, sidebar item, header title/subtitle, tab render block |
| src/lib/env.js | `enableReportCenter` flag (off in production unless VITE_ENABLE_REPORT_CENTER=true) |
| src/services/moduleAnalysis/moduleCatalog.js | one `report_center` entry |
| package.json / package-lock.json | adds exceljs ^4.4.0 (write-only), jspdf-autotable ^5.0.9, pdfjs-dist ^5.7.284 (test text extraction) |
| src/utils/financialMetricEngine.js | unchanged (verified by git diff) |

## New files (src, tests, scripts)
- `package.json` (M)
- `scripts/reporting/build-registry.mjs` (A)
- `src/App.jsx` (M)
- `src/components/ReportCenterView.jsx` (A)
- `src/lib/env.js` (M)
- `src/reporting/dataset/caseFields.js` (A)
- `src/reporting/dataset/period.js` (A)
- `src/reporting/dataset/reportDocument.js` (A)
- `src/reporting/export/csvExporter.js` (A)
- `src/reporting/export/format.js` (A)
- `src/reporting/export/pdfExporter.js` (A)
- `src/reporting/export/printRenderer.js` (A)
- `src/reporting/export/xlsxExporter.js` (A)
- `src/reporting/forecast/proForma.js` (A)
- `src/reporting/forecast/valuation.js` (A)
- `src/reporting/generateReport.js` (A)
- `src/reporting/providers/arAndClaims.js` (A)
- `src/reporting/providers/common.js` (A)
- `src/reporting/providers/context.js` (A)
- `src/reporting/providers/executiveAndCases.js` (A)
- `src/reporting/providers/finance.js` (A)
- `src/reporting/providers/performance.js` (A)
- `src/reporting/providers/revenueCycle.js` (A)
- `src/reporting/registry/categories.js` (A)
- `src/reporting/registry/inventory.generated.js` (A)
- `src/reporting/registry/priorityReports.js` (A)
- `src/reporting/registry/reportRegistry.js` (A)
- `src/reporting/reportAccess.js` (A)
- `src/reporting/reportService.js` (A)
- `src/reporting/version.js` (A)
- `src/services/moduleAnalysis/moduleCatalog.js` (M)
- `supabase/migrations/181_report_center.sql` (A)
- `supabase/migrations/181_report_center_down.sql` (A)
- `tests/db/report_center_181.test.js` (A)
- `tests/reporting/_fixtures.mjs` (A)
- `tests/reporting/_helpers.mjs` (A)
- `tests/reporting/exporters.test.js` (A)
- `tests/reporting/forecast.test.js` (A)
- `tests/reporting/providers.test.js` (A)
- `tests/reporting/reconciliation.test.js` (A)
- `tests/reporting/registry.test.js` (A)
- `tests/reporting/reportAccess.test.js` (A)
- `tests/reporting/reportService.test.js` (A)

## Documentation and evidence
- `docs/reporting-phase2/*.md|csv|json`, `docs/reporting-phase2/samples/` (75 synthetic files + MANIFEST.json).
