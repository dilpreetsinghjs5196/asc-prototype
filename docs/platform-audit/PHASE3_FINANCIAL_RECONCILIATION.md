# Phase 3 — Financial Reconciliation & Consistency Audit

**Audit Baseline:** Commit `90b7589`

---

## 1. Cross-Module Consistency Findings

| Module Pair Compared | Metric(s) | Current Behavior / Discrepancy Risk | Resolution |
|---|---|---|---|
| **Surgical Case Log vs. Executive Dashboard** | Total Cases, Completed, Cancelled | `CaseLogScheduler` filters by `scheduled_date` in local view while `CommandCenter` summarizes `surgeries` via `liveCaseLogAnalyticsService` | Standardize both on `classifyCaseForReporting` + identical facility timezone (`America/New_York` / facility config) |
| **Surgeon Financial Scorecard vs. Surgeon Scorecard Report (`PR-13`)** | Surgeon Net Revenue, Case Count, Margin | Interactive scorecard can render live `surgeries` directly while `PR-13` uses `generateReport.js` + `financial_inputs` approval state | Pass identical `selectedFacilityId`, `dateRange`, and `approvedFinancialInputs` into both; label `Estimated` vs `Approved Actual` |
| **CPT Economics vs. Financial Ledger** | CPT Net Revenue & Direct Cost | `CptEconomicsView` reads `buildLiveCptEconomics`; `CaseFinancialLedgerView` reads `buildLiveCaseLedgerAndMargins` | Both consume `getCaseNetRevenue` and `getCaseVariableCost` from `liveCaseLogAnalyticsService.js` (consistent when `surgeries` prop is passed; guard against `SEED_*` fallback) |
| **Contribution Margin Engine vs. Monthly CFO Report (`PR-19`)** | Contribution Margin, EBITDA | `ContributionMarginEngineView` shows case-level margin; `MonthlyCfoReportView` / `PR-19` incorporates facility fixed OpEx from `financial_inputs` | Explicitly distinguish **Case Contribution Margin** (variable costs only) from **Facility EBITDA** (includes approved fixed OpEx) |
| **OR Utilization (`OrUtilizationMetricsView`) vs. Command Center** | OR Utilization %, Unused Minutes | Aligned in Phase 1–2 on `540` minutes/day (`9 hrs`) for active ORs only (excluded when `0` cases and `0` block) | Verified consistent across `OrUtilizationMetricsView`, `BlockUtilizationMetricsView`, `ReportCenterView`, and `liveCaseLogAnalyticsService` |

---

## 2. Revenue Basis Labeling Standard (Enforced in Stage C)
Every financial KPI card and table column must display its accounting basis badge via `metricDefinitionRegistry.js` / `TermTooltip.jsx`:
- **BILLED** (`Gross Charges`)
- **ESTIMATED / EXPECTED** (`Expected Reimbursement` from contract/Medicare fee schedule)
- **ACCRUAL / RECOGNIZED** (`Net Revenue`, `Contribution Margin`, `EBITDA`)
- **CASH / COLLECTED** (`Actual Collections`, `Patient Prepayments`)
