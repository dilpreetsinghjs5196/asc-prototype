# Report Engine Architecture (Phase 2)

Branch `feature/enterprise-reporting-engine`, based on verified baseline `838f781`.

## Principle
One canonical calculation path, one dataset, many renderers. No output format computes money.

```
surgeries (RLS-scoped rows already loaded by the app)
  └─ buildContext()                src/reporting/providers/context.js
       computeCaseFinancials() once per case   (src/utils/financialMetricEngine.js — unchanged)
       payment state, lifecycle, period, filters, facility isolation
  └─ provider(ctx)                 src/reporting/providers/*.js   (25 providers)
       select / group / sum engine outputs in integer cents
  └─ createReportDocument()        src/reporting/dataset/reportDocument.js
       KPIs, tables (totals + subtotals computed ONCE), charts, DQ, missing data,
       assumptions, completeness, provenance (case-set hash, no identifiers)
  └─ renderers                     src/reporting/export/
       preview (ReportCenterView) · print HTML · PDF (jsPDF) · XLSX (exceljs, write-only) · CSV
  └─ reportService.exportReport()  authorize → minimise → generate → audit → record → download
```

## Modules
| Path | Role |
|---|---|
| `src/reporting/registry/*` | 188-report registry (`inventory.generated.js` from the audit CSV), 25 priority templates, categories, access levels, validation ledger |
| `src/reporting/dataset/*` | case field accessors, period resolution, normalized report document |
| `src/reporting/providers/*` | report logic (executiveAndCases, revenueCycle, arAndClaims, performance, finance) |
| `src/reporting/forecast/*` | pro forma and DCF valuation (pure functions) |
| `src/reporting/export/*` | PDF, XLSX, CSV, print renderers and shared formatting |
| `src/reporting/generateReport.js` | single entry point |
| `src/reporting/reportService.js` | secure export orchestration |
| `src/components/ReportCenterView.jsx` | UI (tab `report_center`) |
| `supabase/migrations/181_report_center.sql` | server authorization and history |

## Reuse (no duplicate infrastructure)
- Financial math: `financialMetricEngine.js` only (computeCaseFinancials, allocateCaseToSurgeons, arAgingBucket, daysSalesOutstanding, computeFacilityPnl, computeBreakEvenModel, computeCashFlow).
- Export security: `secureExport.js` (sanitiser, minimisation, `secureCsvExport`), migration 178 `fn_authorize_export`, migration 176 `fn_log_export_audit_event`.
- History: existing tables `rpt_executions`, `rpt_export_artifacts`, `rpt_access_audit` (migration 138), extended additively by 181.
- Pro forma / valuation are new because the engine has no forecasting functions; they consume engine outputs and never re-derive actuals.

## Versioning
`CALCULATION_VERSION` (`fme-1d.1`) and `REPORT_ENGINE_VERSION` (`rpt-2.0.0`) in `src/reporting/version.js`; each report has `reportVersion`. All three are stamped on every document, file and history row.
