# Phase 4 Plan: remaining 163 reports

Source: `REMAINING_163_REPORT_BACKLOG.csv` (per report: existing calculations, components, DB support, reusable dataset, new logic, evidence). Not started. Starts only after consolidation (INTEGRATION_AND_VISIBILITY_PLAN.md §2) so new work lands in the one application.

## Rules for every report

1. Before writing code, check the backlog row's `existing_calculations`, `existing_components`, `reusable_datasets` and the `vw_*` SQL views; extend an existing provider / dataset, never a second engine.
2. One template per report on the shared document model; exports only through `reportService.exportReport` (authorization 178/181, audit, run history).
3. Financial figures come from `financialMetricEngine.js`; inputs only from approved DB rows (183/184); missing data → UNAVAILABLE.
4. Acceptance (same as PR-01..25): engine parity test; cross-format reconciliation (preview/PDF/XLSX/CSV/print) with 0 failures; missing-data test; access-level test; sample files; Excel COM 0 errors. Then browser check on the staging stack before any "verified" status.

## Order and effort

Effort in developer-days, by complexity (S 0.5, M 1.5, M-L 2.5, L 4; XL needs an external system and is not estimated).

### Wave 1: 11 ready reports (~5.5 days)

Registry entry + template on an existing dataset; no new data.

| ID | Report | Reuses |
|---|---|---|
| B22 | Appeals and resubmission tracking | PR-08/PR-09 RCM dataset |
| D5 | Block utilization by specialty | PR-18 + `fn_ops_schedule` |
| E3 | Monthly surgeon production | PR-12 surgeon dataset |
| F9 | Payer payment turnaround time | PR-14 payer dataset |
| F12 | Payer profitability | PR-14 + engine contribution margin |
| F13 | Reimbursement variance analysis | PR-10 variance dataset |
| G2 | Implant cost per case | PR-16 supplies dataset |
| G8 | Implant profit margin | PR-16 + engine |
| H6 | Facility financial health report | PR-19/PR-20 |
| H8 | Financial risk report | PR-21/PR-23 |
| H19 | Cash runway analysis | PR-23 13-week cash + approved cash inputs |

### Wave 2: 37 calculation-dependent reports

Fix the calculation the 2026-12-11 audit marked incorrect, move it into the engine/provider, then template. Mostly F1 (12) and F2 (7).

### Wave 3: 105 database-integration reports

Need server-side datasets (views/RPCs with RLS) instead of client-only data. Largest families: F12 data quality (21), F4 case logs (18), F2 RCM/AR (12), F5 OR capacity (12). Dependency: staging stack, to verify each view under RLS.

### Wave 4: 2 source-data reports, 8 integration reports

F10 (2): need investor/board source data not captured today. F11 clinical quality (7) and F9 (1): need a clinical system or accounting (GL) feed. Blocked on business decisions and data agreements; not estimated.

## By family

| Family | Reports | Ready | Calc | DB | Source | Integr. | Est. days | Key dependency |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| F1 Financial statements & revenue | 18 | 0 | 12 | 6 | 0 | 0 | 33 | engine revenue/write-off fixes |
| F2 Revenue cycle & AR | 20 | 1 | 7 | 12 | 0 | 0 | 41 | claims/payment tables under RLS |
| F3 CPT economics | 3 | 0 | 2 | 1 | 0 | 0 | 5.5 | CPT cost allocation |
| F4 Case logs & volume | 20 | 0 | 2 | 18 | 0 | 0 | 48 | server-side case dataset |
| F5 OR capacity & blocks | 16 | 1 | 3 | 12 | 0 | 0 | 35 | facility schedule data entered (184) |
| F6 Forecast & valuation | 8 | 1 | 2 | 5 | 0 | 0 | 16 | approved finance inputs |
| F7 Surgeon scorecards | 12 | 1 | 3 | 8 | 0 | 0 | 25 | multi-surgeon attribution in DB |
| F8 Payer performance | 12 | 3 | 1 | 8 | 0 | 0 | 23 | 835 allowed amounts |
| F9 Supplies & implants | 12 | 2 | 2 | 7 | 0 | 1 | 21.5 + ext. | implant/supply cost source |
| F10 Executive & board packs | 10 | 2 | 2 | 4 | 2 | 0 | 22 | board/investor data |
| F11 Clinical quality | 10 | 0 | 0 | 3 | 0 | 7 | 7.5 + ext. | clinical source system |
| F12 Data quality & integrity | 22 | 0 | 1 | 21 | 0 | 0 | 54 | validation datasets |
| **Total** | **163** | **11** | **37** | **105** | **2** | **8** | **≈ 332 + external** | |

Estimates are planning figures for build + automated tests per report; browser/staging verification and finance sign-off are additional and depend on the staging stack.
