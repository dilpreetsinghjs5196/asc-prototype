# Phase 3 — Shared Metric Registry & One Source of Truth

**Canonical Engine:** `src/utils/financialMetricEngine.js` (19 exports) + `src/services/liveCaseLogAnalyticsService.js` (34 exports)  
**Tooltip & Definition Registry:** `src/utils/metricDefinitionRegistry.js` (`280` metrics) + `src/components/TermTooltip.jsx`

---

## 1. Adoption Audit
- **Direct `financialMetricEngine.js` Imports in `src/components/`:** **4** components (`AIEvidenceCitationsView.jsx`, `BreakEvenView.jsx`, `FinancialInputsCenter.jsx`, `ReportCenterView.jsx`)
- **Indirect via `liveCaseLogAnalyticsService.js`:** **83** components
- **Inline / Component-Level Calculations Requiring Centralization (Stage C):** Legacy views such as `CommandCenter.jsx`, `BusinessAnalysis.jsx`, `SurgeonManagement.jsx`, `CaseLogScheduler.jsx`, and `SurgeryScheduler.jsx` still compute summary counts or revenue totals locally in component state/memos.

---

## 2. Canonical Definitions for the 17 Prioritized Metrics

| # | Metric | Canonical Formula & Basis (`financialMetricEngine.js` / `liveCaseLogAnalyticsService.js`) | Authority / Basis Label | Notes / Denominator Guard |
|---:|---|---|---|---|
| 1 | **Total Cases** | Count of non-deleted `surgeries` in facility & period (`classifyCaseForReporting`) | Operational Actual / Scheduled | Excludes `deleted_at != null`; separates historical from future scheduled |
| 2 | **Completed Cases** | Cases with status `Completed` (or completed date ≤ `todayIso`) | Operational Actual | Primary denominator for realized productivity |
| 3 | **Cancelled Cases** | Cases with status `Cancelled` / `Canceled` | Operational Actual | Excluded from revenue totals; tracked in Cancellations drilldown |
| 4 | **Gross Charges** | `getCaseGrossCharge(c)` / `computeCaseFinancials().grossCharge` | Billed (`BILLED`) | Sum of CPT/case billed charges before contractual write-offs |
| 5 | **Expected Reimbursement** | `computeExpectedContractualReimbursement` (`contract_rate` or `medicare_rate`) | Expected (`ESTIMATED`) | Clearly labeled `Expected`; never mixed with collected cash |
| 6 | **Net Revenue** | `getCaseNetRevenue(c)` (`grossCharge - contractualAdjustment` or recognized net) | Recognized (`ACCRUAL`) | Distinct from `Actual Collections` (`CASH`) |
| 7 | **Actual Collections** | Sum of posted payer + patient payments (`getCaseBillingPaymentBreakdown().totalPaid`) | Collected (`CASH`) | Includes prepayments/patient payments; excludes pending AR |
| 8 | **Direct Costs** | `getCaseVariableCost(c)` (implants + supplies + case-variable labor) | Actual / Standard | Driven by approved `financial_inputs` or case implant ledger |
| 9 | **Implant Costs** | Sum of `case_implant_usage` / case `implant_cost` | Actual / Estimated | Flags missing vendor SKU pricing instead of silently zeroing |
| 10 | **Contribution Margin** | `Net Revenue - Direct Variable Costs` (`computeCaseFinancials().contributionMargin`) | Recognized Margin | Excludes fixed facility overhead |
| 11 | **Net Operating Income (EBITDA)** | `Total Net Revenue - Total Operating Expenses` (`computeFacilityPnl`) | Accounting (`ACCRUAL`) | Requires approved GL/operating expenses in `financial_inputs` |
| 12 | **Revenue per OR Hour** | `Net Revenue / (Occupied OR Minutes / 60)` | Derived Ratio | Guards `occupiedMinutes === 0` (returns `null` / `N/A`, never `Infinity`) |
| 13 | **Contribution Margin per OR Hour** | `Contribution Margin / (Occupied OR Minutes / 60)` | Derived Ratio | Guards `occupiedMinutes === 0` |
| 14 | **OR Utilization** | `Occupied OR Minutes / (Active ORs × 540 min/day) × 100` (`buildLiveOrAndBlockUtilization`) | Operational Actual (`9h/day` rule) | Unused ORs on a day (`0` cases & `0` block) are excluded from active-OR denominator |
| 15 | **Block Utilization** | `In-Block Occupied Minutes / Allocated Block Minutes × 100` | Operational Actual | Distinct from Room Utilization (540m) |
| 16 | **Denial Rate** | `Denied Claims / Total Submitted Claims × 100` (`buildLiveRcmViewPayloads`) | RCM Actual | Guards `submittedClaims === 0` |
| 17 | **Days in Accounts Receivable** | `daysSalesOutstanding(totalAR, annualizedNetRevenue)` | RCM Ratio | Uses 90/180/365-day window consistently; guards zero revenue |
