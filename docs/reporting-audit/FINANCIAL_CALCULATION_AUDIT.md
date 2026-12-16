# Financial & Analytical Calculation Audit

**Primary Inspection Files:** [src/App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx), [src/services/liveCaseLogAnalyticsService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/liveCaseLogAnalyticsService.js), [src/utils/facilityOpexConfig.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/utils/facilityOpexConfig.js), [src/utils/patientPrepaymentUtils.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/utils/patientPrepaymentUtils.js), [src/utils/executiveKpiBreakdowns.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/utils/executiveKpiBreakdowns.js), and CFO/RCM/OR/Surgeon service & component files.

---

## 1. Revenue Recognition & Case Billing Hierarchy Defects

### 1.1 Double-Deduction / Zeroing Risk (`App.jsx` Pre-Computation)
- In [App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L1931-L1935) (`loadDatabaseData`) and `handleBillingPatchApplied` (`L2347-L2350`):
  ```js
  const rawReimb = Number(surg.expected_reimbursement || 0);
  const writeOff = Number(surg.write_off || 0);
  const revenue = surg.is_probono ? 0 : Math.max(0, rawReimb - writeOff);
  ```
- **Defect:** `surg.revenue` is pre-computed by subtracting `write_off` from `expected_reimbursement`. If a case stores **gross billed charge** in `billed_amount` and **net contracted allowable** in `expected_reimbursement` while also storing the contractual `write_off`, subtracting `write_off` from `expected_reimbursement` double-deducts the contractual adjustment and can zero out `revenue` (`Math.max(0, 4000 - 6000) = 0`).

### 1.2 Gross Charge Precedence Defect (`getCaseGrossCharge`)
- In [liveCaseLogAnalyticsService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/liveCaseLogAnalyticsService.js#L461-L473), `getCaseGrossCharge` checks `expected_reimbursement` **before** `gross_charge`, `billed_charges`, and `billed_amount`, and `getCaseNetRevenue` (`L486-L492`) returns `surgery.revenue` directly when finite.
- **Defect:** `expectedNet` is overloaded as Expected Net Revenue, Contract Allowable (`L2370`), Actual Allowed (`L3785`), and Average Allowed Amount (`L1609`), conflating Gross Charges, Expected Contract Allowable, and Actual Collections whenever 835 ERA data is absent.

### 1.3 Net Revenue Mislabeled as "Gross Revenue" in Executive UI
- `executiveOverviewMetrics` (`App.jsx:1342-1494`) accumulates `netRevenue` (after `write_off`), yet renders and documents it as **Gross Revenue / Gross Billing**:
  - `App.jsx:4889`: `<Bar dataKey="revenue" name="Gross Revenue" />`
  - `App.jsx:4984`: `"...generating $X in gross billing."`
  - `App.jsx:5017`: `<th>Gross Revenue</th>` in `ASC Facility Scorecard` (which actually groups by `surg.or || surg.or_room` at `L1401` rather than ASC facilities!)
  - `executiveKpiBreakdowns.js:599, 656-658`: defines `Net Margin = Facility Gross Revenue − Direct & Allocated Case Costs` using `netRevenue`.

---

## 2. Payments, Patient Prepayments (Migration 175), Refunds & Balances

- **Prepayment Anti-Double-Counting (Verified Sound):** `getCaseBillingPaymentBreakdown` (`liveCaseLogAnalyticsService.js:247-276`) and [patientPrepaymentUtils.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/utils/patientPrepaymentUtils.js) compute `patientPaid = Math.max(rawPatientPaid, patientPrepayment)`, preventing double-counting pre-DOS collections on top of `patient_paid`. Post-DOS patient cash is `Math.max(0, patientPaid - patientPrepayment)`.
- **Self-Pay / Cosmetic vs. Insured Allocation:** Correctly routes self-pay/cosmetic unpaid amounts to `patientBalance` (`L263-267`) and insured residual unpaid amounts to `insurancePending` (`L269-273`), with legacy paid-signal fallback (`expectedNet - patientPaid`) only when explicit `insurance_paid` is absent.
- **Critical Omission — Refunds, Recoupments & Charity/Bad Debt Write-Offs:**
  - `getCaseBillingPaymentBreakdown`, `buildLiveCaseLedgerAndMargins`, `buildLiveManagementPnlAndCash`, and `buildLiveRcmAndLeakage` perform **zero** subtraction of `REFUND` or `RECOUPMENT` transactions. Overpayment refunds in [PaymentAdjustmentView.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/PaymentAdjustmentView.jsx#L606-L650) (`handleApproveRefund`) execute only in React state with hardcoded `approver = 'user-cfo-99'`.
  - `getCaseWriteOff` (`L478-L481`) collapses contractual allowances, bad debt, charity care, and denial write-offs into a single `DED_CONTRACTUAL_WRITE_OFF` line.

---

## 3. Multi-CPT Case Revenue & Cost Allocation

- **Facility-Level Sums:** `buildLiveCaseLedgerAndMargins` (`L2306`) and `buildLiveManagementPnlAndCash` (`L2975`) iterate **once per surgery**, so multi-CPT cases do **not** double-count facility total revenue or cost.
- **CPT-Level Defects:**
  1. `aggregateCasesByCpt` (`liveCaseLogAnalyticsService.js:987-1090`) allocates case revenue/cost proportionally via catalog rates or `1/N`, with **no MPPR 50% secondary procedure reduction**, and (`L1086-1090`) flags an underpayment if `fullCatalogRate - weightedCaseShare > 1`, artificially inflating apparent underpayments on multi-CPT surgeries.
  2. `groupCasesByPayer` (`L965-967`) sums 100% of each CPT's Medicare baseline without MPPR reduction against case collections.
  3. `buildDynamicCptRows` (`executiveKpiBreakdowns.js:1022-1082`, powering `App.jsx` CPT Breakdown tab) attributes **100% of case revenue and cost solely to `cpt_codes[0]`** (ignoring `surgery_procedures` & secondary CPTs) and fabricates missing Medicare rates as `Math.round(avgFee * 0.8)`.

---

## 4. Clinical Cost, Direct Overhead & Financial Performance Tab Bugs

- **`$0` Direct Clinical Cost Typo (`App.jsx:5511, 5538`):**
  - `Financial Performance` tab calls `buildLiveCaseLedgerAndMargins(...).summary || {}` (`L5511`) and renders `fin.totalDirectCost` (singular, `L5538`). Because `buildLiveCaseLedgerAndMargins` returns **`totalDirectCosts`** (plural, `L2583`), the Financial tab **always renders `$0`** for Direct Clinical Costs.
- **Cancelled Cases Leaked into KPIs (`App.jsx:1342-1494` & `CommandCenter.jsx:166-241`):**
  - Unlike `liveCaseLogAnalyticsService.js`, neither `executiveOverviewMetrics` nor `CommandCenter` filters out `status === 'cancelled'`, inflating total revenue, total cost, margin, and case profitability metrics. Both also mislabel Case Contribution Margin (`totalRevenue - totalCosts`, excluding fixed OpEx) as **EBITDA** (`L1418`, `CommandCenter.jsx:195`).
- **Disconnected Rate & Cost Settings:**
  - `FacilityFinancialSettingsView` writes `orMinuteRate ($10)`, `indirectCostPerCase ($125)`, and `equipmentDepreciationHourlyRate ($85)` to in-memory `facilityFinancialSettingsService.js`, which `buildLiveManagementPnlAndCash` and `App.jsx` (`L5511` passes `{}`) ignore. Elsewhere, `buildLiveCptEconomics` defaults overhead to `$450/hr` (`L1549`), `cfoFinancialAnalyzers.js:16-19` hardcodes `fixedMonthlyOverhead = 145000 * 0.45`, and `buildLiveDecisionActions:3457` hardcodes `$1,800/hr` delay savings.

---

## 5. Management P&L, Budget Variance, EBITDA, Cash Flow, Break-Even & ROI

1. **Broken `loadFacilityOpexConfig()` Without `facilityId`:** `MonthlyCfoReportView.jsx:50`, `DailyAdminBriefView.jsx:50`, `WeeklyRevenueLeakageReportView.jsx:51`, and `BoardPackageReportView.jsx:64` omit `facilityId`, reading `asc_facility_opex_config_default` instead of `asc_facility_opex_config_${facilityId}` and ignoring configured Fixed OpEx, Opening Cash, and Budgets. Meanwhile `FacilityBaselineInputsBar` exposes only 8 of 13 config fields—omitting inputs for `monthlyVariableFacilityOpex`, `budgetDirectCost`, `monthlyDebtService`, `monthlyRent`, and `platformInvestment`.
2. **Management P&L & BvA Defects (`liveCaseLogAnalyticsService.js:2597-2706, 3046` & `ManagementPnlView.jsx:566`):**
   - `buildLiveManagementPnlAndCash` discards `surgery.revenue` and recomputes `calculateNpr(gross, write_off)`, diverging from `buildLiveCaseLedgerAndMargins`.
   - `buildPnlStatementLinesForPeriod` & `buildBudgetVarianceForPeriod` assign `config.budgetNpr` to **Gross Revenue** (`L2601, L2659`) and `0` to all cost lines (triggering false `CRITICAL` unfavorable alerts via `calculatePercentVariance(actual, 0) === 100%`).
   - `ManagementPnlView.jsx:566` renders `line.varianceAmount >= 0 ? 'text-emerald' : 'text-crimson'` on positive expense lines, painting **expense overruns green**.
   - `MonthlyCfoReportView` sets `budget_usd = actual_usd` and `variance_usd = 0` (`L5807-5814`).
3. **Cash Flow = Accrual EBITDA (`liveCaseLogAnalyticsService.js:5788, 5981-5988` & `CashForecastView.jsx`):**
   - Monthly CFO sets `mcClosingCash = round2(mcNet - mcOutflows)`, making `ending_cash_usd` identical to single-month accrual `mcEbitda` and `cash_to_ebitda_conversion_pct` ~`100%`, with `opening_cash_usd: 0` and `capex_debt_outflows_usd: 0`.
   - `buildLive13WeekCash` (`L2819-2932`) assumes **100% of accrual NPR converts linearly into weekly cash** (`NPR / 4.33`) with zero DSO/AR lag and synthetic `65/30/5/0%` payer splits (`CashForecastView.jsx:78-81`), plus subtracts `rent` while `monthlyFixedOpex` may already include rent (double-count risk). `CashForecastView.jsx:119` computes covenant headroom at Week 13 rather than the minimum week trough (`Math.min`).
4. **Hardcoded Break-Even Chart & Math (`BreakEvenView.jsx:90, 314-362`, `breakEvenService.js:79`):**
   - `BreakEvenView` renders **100% static SVG coordinates & labels** (`$240k`, `120 Cases`, `$575k`) from Naples seed fixtures; `avgVarPerCase` excludes `variableFacilityCosts` (`liveCaseLogAnalyticsService.js:3114`); and `calculateContributionMarginRatio` divides by `1` instead of returning `0` when `revenuePerCase === 0`.
5. **ROI `+-100%` Bug (`roiValueReportService.js:91, 113` & `RoiValueReportView.jsx:234`):**
   - Falsy `|| 42000.00` and `|| 164500.00` fallbacks override `0` inputs in live mode, producing `-100%`, which JSX renders with a literal `+` prefix (`"+-100%"`), while Board Package `realized_roi_value_usd` passes total cumulative `contributionMargin` (`L6083`).
6. **Rolling Forecast & Scenario Defects:** `buildLiveRollingForecast:2763` caps capacity at `0.85` while `RollingForecastView:298` displays `"78.0%"` and drops `variableFacilityCosts` (`L75`); `calculateScenarioProjections` (`scenarioModelingService.js:145`) hardcodes `avgDurationMinutes = 76`; `AccountingIntegrationView.jsx:45,84` passes wrong arguments and reads `.ledger` instead of `.ledgerCases`.
7. **Investor & Multi-Facility Reporting:** Zero 5-year pro forma, DCF/EV-EBITDA valuation, working capital, or consolidated multi-facility rollup (`App.jsx` selects one `activeFacility` at a time). DSCR (`2.42x`) and CapEx (`$185k C-Arm`) exist **only** in static Naples seed stores (`boardPackageReportService.js:143, 238`), hardcoded `0` / omitted live.

---

## 6. RCM, OR & Surgeon Formula Defects

- **RCM (`liveCaseLogAnalyticsService.js` & RCM Views):**
  - **Days in AR (DSO):** Hardcoded `0` in `MonthlyCfoReportView` (`L5699`) and `DenialArReportView` (`L6060`); `arAgingService.js:235` defaults to `$15,000/day`; `computeDosAgeDays` defaults reference date to `'2026-12-10'` (`L135`).
  - **AR Aging Granularity:** `addCaseToArBuckets` (`L891-909`) computes 5 buckets (`<=30`, `31-60`, `61-90`, `91-120`, `>120`), but `arAgingClaims` (`L3825`) and `DenialArReportView` (`L6050-6055`) collapse `91-120` & `120+` into `90+`.
  - **Clean Claim Rate:** Four conflicting definitions (`isCaseCleanComplete`, `100 - denialRate`, `999/277CA` mock statuses, `scrubStatus !== 'SCRUB_FAILED'`).
  - **Net Collection Rate:** `buildLivePayerMetrics:1222` divides `collections / billedAmount` instead of contractual allowable (`financialDataDictionaryService.js:301-311`).
  - **Reconciliation Match Bug:** `ReconciliationEngineView.jsx:69` sets `status: 'BALANCED'` while `reconciliationService.js:190` counts `'FULLY_RECONCILED'` / `'CLOSED_BALANCED'`.
  - **Zeroed Denials:** `buildLiveCptDenialPayment` (`L1676-1705`) and `H5 Payer Scorecard` (`L5756, L5853`) hardcode `denial_rate_pct: 0` / `firstPassDenialRate = 0`. No Denial Rate by Surgeon (`B11`) exists.
- **OR & Surgeon (`buildLiveOrAndBlockUtilization`, `Surgeon*Service`):**
  - **Prime-Time Utilization (`L5139`):** Passes `prime_time_case_minutes = inRoomTotal` without filtering surgeries to the `07:00–15:00` prime window.
  - **FCOTS Stubbed (`L5714, L5737, L5901, App.jsx:2074`):** Computed from `actual_start_time` **only** in `surgeonIntelligenceService.js:516-525`; hardcoded `100%` / `0` delay in H1 Daily Brief, H7 OR Block Report, and Surgeon Profile.
  - **Actual vs. Projected Confusion (`surgeonFinancialScorecardService.js:257-262` & `surgeonIntelligenceService.js:599-602`):** `SurgeonFinancialScorecardView` labels columns `"Net Cash Collections"` while summing `expected_reimbursement` across mixed completed + future scheduled surgeries (`Math.abs` date window). `SurgeonIntelligenceService` sets `netCollections = billedCharges`, forcing 100% realization, defaults block util to `~85%` when `surgeon_id` isn't matched, and hardcodes `volumeGrowthPct: 0` (`L678`), `hospitalTransfersCount: 0` (`L626`), and `wastePct: 1.5`.
