# Financial Metric Dictionary (canonical)

Source of truth: `src/utils/financialMetricEngine.js`. Every metric is returned as `{ value, basis, source, note }`. **basis** ∈ `ACTUAL` (posted transactions/remits), `EXPECTED` (contract/fee schedule), `ESTIMATED` (heuristic), `PROJECTED` (forward-looking), `UNAVAILABLE` (`value: null`, never fabricated).

| Metric | Definition | Inputs (priority) | Basis | Rules |
|---|---|---|---|---|
| Gross charges | Billed charge before any adjustment | `billed_amount` → `gross_charge` → `billed_charges` | ACTUAL | Not revenue. |
| Expected reimbursement | Contract/allowable amount expected | `expected_reimbursement`, or contract ladder via `computeExpectedContractualReimbursement` | EXPECTED | Never treated as cash. |
| Allowed amount | Payer-allowed per 835 | `allowed_amount` | ACTUAL / UNAVAILABLE | No fallback to expected. |
| Contractual adjustment | Gross − allowed/expected | gross, expected, `write_off` classification | ACTUAL/ESTIMATED | Deducted **once**: if expected already net, write-off ≤ (gross − expected) is classified contractual and not re-deducted. |
| Insurance payments | Payer cash | `insurance_paid`, transactions | ACTUAL | Reversals removed, duplicates de-duplicated. |
| Patient payments | Patient cash | `max(patient_paid, patient_prepayment)` | ACTUAL | Prepayment anti-double-count preserved. |
| Prepayments | Pre-DOS patient cash | `patient_prepayment` | ACTUAL | Part of patient payments, not added again. |
| Refunds | Cash returned | transactions type REFUND | ACTUAL | Reduce net collections. |
| Recoupments | Payer take-backs | transactions type RECOUPMENT | ACTUAL | Reduce net collections. |
| Bad debt | Uncollectible patient AR written off | `bad_debt` / non-contractual write-off | ACTUAL/ESTIMATED | Reduces recognized revenue. |
| Charity | Charity/pro-bono write-off | `charity_amount`, `is_probono` | ACTUAL | Reduces recognized revenue. |
| Outstanding insurance | Expected − insurance paid (≥0) | `insurance_pending` or derived | ACTUAL/ESTIMATED | |
| Outstanding patient | Patient responsibility − patient paid | `patient_balance` | ACTUAL | |
| Recognized revenue (net revenue, expected) | Expected − bad debt − charity | | EXPECTED | Labelled "Net Revenue (Expected)" in UI. |
| Net collections | Ins + patient − refunds − recoupments | | ACTUAL | Only cash metric for cash flow. |
| Net collection rate | Net collections ÷ (expected − contractual adj not yet known) | `netCollectionRate()` | ACTUAL | UNAVAILABLE when denominator 0. |
| DSO | AR ÷ (net revenue in period ÷ days) | `daysSalesOutstanding()` 90-day trailing | ESTIMATED | `N/A` when no revenue. |
| AR aging | Days since DOS/remit bucketed | `AR_BUCKETS`: 0-30, 31-60, 61-90, 91-120, 120+ | ACTUAL | Calendar-day difference (DST safe). |
| Direct costs | Supplies + implants + meds + tray (+ labor/room when configured) | case cost fields | ACTUAL/ESTIMATED | Field is `totalDirectCosts`. |
| Operating expenses | Facility OpEx | `facilityOpexConfig` per facility | ACTUAL (configured) | UNAVAILABLE if not configured. |
| Contribution margin | Recognized revenue − direct costs | | EXPECTED | **Not EBITDA.** |
| EBITDA | Contribution margin − OpEx | `computeFacilityPnl()` | EXPECTED | UNAVAILABLE without OpEx. |
| Cash flow / ending cash | Opening cash + net collections − cash outflows | `computeCashFlow()` | ACTUAL | Ending cash UNAVAILABLE without opening cash; never equals accrual EBITDA. |

## Case inclusion
`classifyCaseForReporting`: excludes deleted, cancelled, void, no-show, future-dated and undated cases from financial KPIs (still visible in cancellation/scheduling reports). "Today" is computed in the facility timezone (`todayIso(tz)`).

## Payer-specific procedure reductions
`computeExpectedContractualReimbursement(lines, { method: 'NONE' | 'PERCENT_LADDER', ladder, exemptCpts })` — e.g. 100/50/50 multiple-procedure ladder, highest-rate line first, exempt CPTs at 100%. Method must come from the payer contract; default `NONE` (no assumed reduction).
