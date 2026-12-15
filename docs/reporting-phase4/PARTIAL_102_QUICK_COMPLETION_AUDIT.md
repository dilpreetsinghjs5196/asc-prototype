# Phase 4 Audit of Partially Available Reports (Step 5)

After Wave 1 (`PR-26`..`PR-36`) moved 11 templates into the shared reporting engine, **96 reports** remain `PARTIALLY_AVAILABLE` in `src/reporting/registry/reportRegistry.js` (down from 102).

## 1. Gap Classification Across the 96 Partially Available Reports
*(Note: reports can exhibit more than one gap across the 10-layer rubric.)*

| Gap Category | Affected Reports | Root Cause | Shared Component Fix |
|---|---:|---|---|
| **Export integration** | 86 | Legacy views offer flat CSV, `window.print()`, or no export; lack audited PDF/XLSX/CSV/PRINT | Register template on `reportDocument.js` + `reportService.exportReport` |
| **Database integration** | 62 | Relies on client-side `surgeries` array or in-memory seed store instead of RLS-scoped SQL views/RPCs | Shared `vw_*` views + RPCs under migration 176/181/184 RLS |
| **Presentation issues** | 60 | Separate legacy view outside `ReportCenterView.jsx` or missing unified KPI/table layout | Render via `ReportCenterView.jsx` shared `Preview` & layout schema |
| **Missing filters** | 40 | Missing date range, payer, surgeon, specialty, or claim/payment status filters | Reuse `buildContext` + `ReportCenterView.jsx` filter bar |
| **Calculation corrections** | 27 | Diverges from `financialMetricEngine.js` (e.g., hardcoded `$145k * 0.45` OpEx, `$0` direct cost bug, double-counted CPTs) | Route through `financialMetricEngine.js` + `buildContext()` |
| **Field mapping corrections** | 23 | Inconsistent column names (`payer` vs `insurance_provider`, `or_room` vs `operating_room_id`, `cpt_codes` vs `cpt_code`) | Use `src/reporting/dataset/caseFields.js` accessors everywhere |
| **Genuine missing data** | 14 | Requires 835 CARC/RARC, 835 allowed amounts, GL D&A/interest/taxes, or implant carve-outs | Explicitly label `NOT_CAPTURED` / `UNAVAILABLE` until feed exists |
| **Permission issues** | 2 | Legacy client screen lacks `fn_authorize_report` / `ROLE_ACCESS` enforcement | Enforce via `reportAccess.js` + `fn_authorize_report` (181) |

## 2. Highest-Leverage Shared Fixes (Quick Completion Priority)
1. **Shared Fix 1 — Unify Legacy Case Field Accessors (`caseFields.js`):** Fixes field mapping defects across **23 reports** simultaneously.
2. **Shared Fix 2 — Route Legacy CFO/Analytics Services through `financialMetricEngine.js`:** Eliminates hardcoded overhead (`cfoFinancialAnalyzers.js`) and direct-cost property mismatches across **27 reports** simultaneously.
3. **Shared Fix 3 — Register Remaining Partial Views as `reportDocument` Templates:** Automatically grants audited PDF, XLSX, CSV, PRINT, run history, and role permissions (`reportService.exportReport`) to **86 reports** without custom exporter code.
4. **Shared Fix 4 — Deploy `vw_dq_integrity_checks` & `vw_case_financials_base` (Wave 3):** Unlocks server-side filtering and RLS-enforced aggregation for **62 reports**.
