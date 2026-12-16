# ASCANALYST — Financial & Operational Calculation Audit

## 1. Authoritative Calculation Engines
1. **`src/utils/financialMetricEngine.js` (`fme-1d.1`):** Canonical integer-cent case-level engine for `grossCharges`, `expectedReimbursement`, `recognizedRevenue` (accrual, excludes future & cancelled), `netCollections` (actual cash minus refunds/recoupments), `directClinicalCost`, `contributionMargin`, `contractualAdjustment`, `insurancePending`, `patientBalance`, and `allocateCaseToSurgeons` (cent-exact multi-surgeon split).
2. **`src/services/liveCaseLogAnalyticsService.js`:** Live facility analytics & OR/Block utilization (`buildLiveOrAndBlockUtilization`, `buildLiveManagementPnlAndCash`, `buildLivePayerMetrics`, `buildLiveCptEconomics`).
3. **`src/reporting/generateReport.js` + `src/reporting/dataset/reportDocument.js`:** Single-pass report document compiler (exporters render pre-computed document totals and never recompute).

## 2. Verified Consistency Rules
- **Accrual vs. Cash Separation:** `recognizedRevenue` never equals `netCollections` unless fully paid; cancelled and future cases are excluded from historical actuals.
- **Multi-CPT & Multi-Surgeon Non-Duplication:** Primary CPT attribution prevents revenue inflation; `allocateCaseToSurgeons` rounds half-up to cents so surgeon rows sum exactly to facility totals.
- **9-Hour Active-OR-Day Rule (`833e057`):** Unused OR-days (no blocktime and no surgery) contribute `0` minutes; active OR-days use `540` minutes (`9` hrs) or explicit `room_staffing_windows`, keeping **Unused OR Time** (`540 - occupied`) distinct from **Unused Block Time** (`allocated - released - used`).
- **Missing Inputs:** Missing OpEx, Budgets, Cash, Debt, Forecast Assumptions, or EDI 835 allowed amounts stay `UNAVAILABLE` / `NOT_CAPTURED` — never zero-filled.
