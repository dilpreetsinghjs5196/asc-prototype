# Phase 4 Reusable Dataset Registry & Report-to-Dataset Dependency Matrix

## 1. Shared Reporting Infrastructure (Zero Duplication)
All 36 implemented templates (`PR-01`..`PR-36`) execute through one pipeline:
1. **Field Normalization:** `src/reporting/dataset/caseFields.js` (normalizes `surgeries`, `case_surgeons`, CPTs, payer, OR room, durations, remittance dates, implant/supply costs).
2. **Period & Timezone Boundaries:** `src/reporting/dataset/period.js` (`resolvePeriod`, `previousPeriod`, `inPeriod`, `daysBetween`).
3. **Canonical Financial Engine:** `src/utils/financialMetricEngine.js` (`computeCaseFinancials`, `aggregateFinancials`, `computeFacilityPnl`, `computeBreakEvenModel`, `computeCashFlow`, `allocateCaseToSurgeons`, `arAgingBucket`, `daysSalesOutstanding`).
4. **Shared Case Context:** `src/reporting/providers/context.js` (`buildContext` computes `financialMetricEngine` once per case, enforces `facilityId`, applies `filters`, and builds `coverage` + `issues`).
5. **Document Model & Exporters:** `src/reporting/dataset/reportDocument.js` -> `src/reporting/reportService.js` (`exportReport` with `fn_authorize_report`, `fn_log_export_audit_event`, `fn_record_report_run`) -> `pdfExporter.js`, `xlsxExporter.js`, `csvExporter.js`, `printRenderer.js`.
6. **Facility Inputs:** `src/reporting/inputs/financialInputService.js` (migration 183 `fin_input_values` / `fn_fin_inputs`) and `src/reporting/inputs/operationalService.js` (migration 184 `ops_schedule` / `fn_ops_schedule`).

## 2. 12 Reusable Dataset Families & Authority Boundaries
Every dataset enforces `facility_id` isolation (client `buildContext` + server RLS migrations 176/181/182/184) and labels each metric `ACTUAL`, `EXPECTED`, `ESTIMATED`, `PROJECTED`, `ASSUMPTION`, or `UNAVAILABLE` without fabricating missing clinical or financial inputs.

| # | Dataset Family | Primary Source Tables / Views | Shared Provider / Helper | Active Templates | Authority Boundary |
|---|---|---|---|---|---|
| 1 | Executive & Financial | `surgeries`, `fin_input_values` (183) | `executiveAndCases.js`, `finance.js` | PR-01, PR-02, PR-19, PR-20, PR-21, PR-22, PR-34, PR-35 | Revenue/margin `EXPECTED`; cash `ACTUAL`; GL D&A/tax `UNAVAILABLE` |
| 2 | Revenue & Reimbursement | `surgeries`, `case_financial_ledger_entries` | `revenueCycle.js` | PR-04, PR-05, PR-31 | Expected `EXPECTED`; collections `ACTUAL`; 835 allowed `UNAVAILABLE` |
| 3 | Accounts Receivable & Collections | `surgeries`, `payments` | `arAndClaims.js` | PR-06, PR-07, PR-08, PR-09, PR-10, PR-26 | Pending `ACTUAL` when recorded else `ESTIMATED`; 835 CARC/RARC `UNAVAILABLE` |
| 4 | Surgeon Performance | `surgeries`, `case_surgeons` | `performance.js` (`allocateCaseToSurgeons`) | PR-12, PR-13, PR-28 | Cent-exact multi-surgeon split `ACTUAL`/`EXPECTED` |
| 5 | Payer Performance | `surgeries`, `payer_contracts` | `performance.js`, `arAndClaims.js` | PR-11, PR-14, PR-29, PR-30 | Turnaround `ACTUAL` when `remittance_date` present; 835 allowed `UNAVAILABLE` |
| 6 | Scheduling & Case Volume | `surgeries` (scheduled, performed, cancelled) | `executiveAndCases.js`, `context.js` | PR-01, PR-03 | Status & counts `ACTUAL` |
| 7 | Operating Room Utilization | `surgeries`, `operating_rooms`, `or_block_definitions` (184) | `performance.js` (`orUtilization`, `blockUtilization`, `blockUtilizationBySpecialty`) | PR-17, PR-18, PR-27 | Staffed windows `ACTUAL`; planned hours `ASSUMPTION`; missing -> `UNAVAILABLE` |
| 8 | Case Profitability & CPT Costing | `surgeries`, `surgery_procedures` | `performance.js` (`cptEconomics`) | PR-15 | Primary CPT attribution prevents double counting |
| 9 | Implant & Inventory Costs | `surgeries` (`implants_cost`, `supplies_cost`) | `performance.js` (`implantProfitability`, `implantCostPerCase`, `implantProfitMargin`) | PR-16, PR-32, PR-33 | Case implant cost `ACTUAL`; carve-out revenue `UNAVAILABLE` |
| 10 | Financial Forecasting & Budgeting | `fin_input_values` (183), `surgeries` | `finance.js`, `proForma.js`, `valuation.js` | PR-20, PR-23, PR-24, PR-25, PR-36 | All forward values `PROJECTED`; missing inputs -> `UNAVAILABLE` |
| 11 | Quality & Compliance | External clinical / incident feeds (not captured) | Registry `REQUIRES_ADDITIONAL_DATA` | 10 inventory items (I1–I10) | Blocked until clinical source system & measure definitions exist |
| 12 | Operational Efficiency & Data Integrity | `sis_import_batches`, `surgeries`, `audit_logs` | Proposed `vw_dq_integrity_checks` + `context.js` issues | 22 inventory items (J1–J22) | Server-side SQL views under RLS required for Wave 3 |

## 3. Challenge to the 332 Developer-Day Estimate
`docs/reporting-phase3/PHASE4_PLAN.md` originally estimated **~332 developer-days** for the remaining 163 reports by sizing each report individually (S=0.5d, M=1.5d, M-L=2.5d, L=4d).
- **Evidence from Wave 1:** All 11 Wave-1 reports (`PR-26`..`PR-36`, previously estimated at 5.5 days) were implemented, tested (unit + cross-format PDF/XLSX/CSV/PRINT reconciliation), and sampled in a single wave because `buildContext`, `reportDocument.js`, and `reportService.js` already handle filtering, totals, exports, and authorization.
- **Revised Architecture-Leveraged Effort (Remaining 152 Reports):**
  1. **Wave 2 (37 calculation-dependent reports -> ~12–15 dev-days vs 70+ estimated):** Instead of fixing 37 components one by one, migrating the remaining legacy services (`liveCaseLogAnalyticsService.js`, `cfoFinancialAnalyzers.js`) onto `buildContext` + `financialMetricEngine.js` fixes all 27 calculation-divergent partial reports at once, leaving only lightweight `reportDocument` templates.
  2. **Wave 3 (105 DB-integration reports -> ~65–80 dev-days vs ~250 estimated):** Creating **5 shared RLS-enforced SQL views/RPCs** (`vw_case_financials_base`, `vw_ar_aging_base`, `vw_or_utilization_base`, `vw_surgeon_allocation_base`, `vw_dq_integrity_checks`) feeds ~95 of the 105 reports in Waves 3A–3C without per-report backend endpoints.
  3. **Wave 4 (10 external/clinical/GL reports):** Remains external-system-blocked (no estimate until clinical/GL/835 feeds exist).
- **Total Revised Estimate for Waves 2–3:** **~80–95 developer-days** (a **~70% reduction** from 332 days) by eliminating per-report calculation and export duplication.
