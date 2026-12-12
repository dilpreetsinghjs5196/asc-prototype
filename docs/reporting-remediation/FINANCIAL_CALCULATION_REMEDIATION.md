# Financial Calculation Remediation (Phase 1B / 1C)

## Canonical engine (1B) [L]
`src/utils/financialMetricEngine.js` + `tests/financialMetricEngine.test.js` (27/27 pass): 20 required scenarios (fully paid, partial, denied, write-off, prepayment, self-pay/cosmetic, refund, recoupment, reversal, duplicate transaction, cancelled, future, missing cost, multi-CPT ladder, exempt CPT, contractual-only write-off, contractual-plus-bad-debt, AR buckets incl. 91-120 / 120+, DSO, missing OpEx → EBITDA unavailable) plus a 1,500-case aggregation.

## Defects fixed (1C)
| Defect | File(s) | Fix | Tier |
|---|---|---|---|
| Write-off deducted twice from expected net | `App.jsx` (2 precomputes), `liveCaseLogAnalyticsService.getCaseNetRevenue` | Routed through canonical engine (`legacyCaseRevenue`, `computeCaseFinancials`) | L |
| Gross charge preferred expected over billed | `getCaseGrossCharge` | `billed_amount → gross_charge → billed_charges → expected` | L |
| Full write-off (`payment_status=WRITEOFF`, write_off == expected) mis-classified contractual | engine | Strict `>` and explicit status check | L |
| `totalDirectCost` typo | `App.jsx` | `fin.totalDirectCosts ?? fin.totalDirectCost` | S |
| Cancelled cases in KPIs | `App.jsx executiveOverviewMetrics`, `CommandCenter.jsx` | Excluded from revenue/cost | L (build) |
| EBITDA labels on contribution margin | `executiveKpiBreakdowns.js`, `App.jsx` | Relabelled "Case Contribution Margin (not EBITDA)" | S |
| "Gross Revenue" label on expected net | `App.jsx` | "Net Revenue (Expected)" | S |
| OpEx loaded without facility | 9 report views | `loadFacilityOpexConfig(activeFacility?.id)` | S |
| Cash bridge = accrual NPR / closing cash = EBITDA | `liveCaseLogAnalyticsService` H3 | Inflows = actual collections of period cases; ending cash via `computeCashFlow`, `null` + "NOT CONFIGURED" when no opening cash | L |
| DSO hardcoded 0 | H3 edition | 90-day trailing `daysSalesOutstanding`, `N/A` when not computable | L |
| Payer denial rate hardcoded 0 | payer scorecards | Uses computed `firstPassDenialRatePct` | L |
| AR 90+ collapse | claim bucketing | 91-120 and 120+ buckets | L |
| Hardcoded reference date | live analytics | `todayIso('America/New_York')`, `setLiveReferenceDate/TimeZone` exported | L |
| ROI `||` fallback | `roiValueReportService.js`, `RoiValueReportView.jsx` | `??`; negative ROI shown without "+" in red | S |
| Expense variance colour inverted | `ManagementPnlView.jsx` | `isFavorableVariance(line)` | S |
| Pref-card surgeon join | `preferenceCardService.js` | `firstname, lastname` | L |

## Tests changed because they encoded audited defects
- `tests/live-case-log-analytics.test.js`: asserted `closing_cash_usd == EBITDA` → now asserts `null` / `NOT CONFIGURED` for fixture without opening cash.
- `tests/security-hipaa-audit.test.js`: signature regex accepts new `getSurgeries(facilityId, options)`.

## Not fixed (carried forward)
Break-even static SVG; FCOTS 100% (needs wheels-in timestamps — DATA BLOCKED); ReconciliationEngine default `BALANCED`; Booking/CaseCompleteness/BlockRelease field mismatches; VendorCostComparison props; budget assignment to gross lines; first-pass denial (`firstPassDenialRate = 0` in CPT scorecard) needs claim-submission history; 13-week cash forecast.
