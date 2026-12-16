# 13-Week Cash Forecast Implementation (Phase 1B, Step 6)

No duplicate system was added. `buildThirteenWeekCashForecast` and `deriveCollectionLagDays` were added to the existing `src/services/cashForecastService.js`. The existing `CashForecastView` (`cash_forecast`) uses them in live mode; demo mode is unchanged.

## Defects replaced
- Receipts were recognized revenue / 4.33, with no collection lag and no AR.
- A 65/30/5 payer split was invented.
- Covenant headroom was measured at the ending week.
- Scenarios scaled receipts by arbitrary ±8%/12%.

## Inputs
| Input | Source | Basis |
|---|---|---|
| Opening cash | Facility Baseline Inputs (no bank feed) | ASSUMPTION |
| Open insurance / patient AR | `getCaseBillingPaymentBreakdown` per performed case | ACTUAL |
| Insurance collection timing | Median DOS→remittance days on paid cases | ACTUAL (null if none) |
| Patient timing; insurance and patient collection rates | Baseline Inputs | ASSUMPTION |
| Scheduled-case receipts; variable clinical cost (supplies + implants) | Future cases | FORECAST |
| Payroll (bi-weekly + next date), rent, fixed OpEx, vendor, debt, capex (amount + date), minimum cash | Baseline Inputs (new fields) | ASSUMPTION |

## Rules and outputs
- **Missing input:**
  - It is listed in `missingInputs` and contributes 0.
  - `complete=false` shows "Partial forecast".
  - No invented defaults.
- **AR handling:**
  - AR without a rate or timing is excluded, with warning `AR_NOT_SCHEDULED`.
  - Past-due AR is placed in week 1, with warning `AR_PAST_EXPECTED_DATE`.
- **Fixed dates:** rent on the 1st, debt on the 10th, fixed OpEx on the 15th, vendors on the 20th. Payroll every 14 days.
- **Scenarios:** prompt pay shifts insurance timing −7 days; slow collections +14 days.
- **Outputs:**
  - Weekly inflows and outflows by line; opening, net and closing cash.
  - Minimum balance week; headroom at the minimum week.
  - Shortfall list (`NEGATIVE_CASH` / `BELOW_MINIMUM_BALANCE`) shown as a red warning.
  - Line basis map.
  - A basis banner; row labels describe their contents in live mode.

## Limitations
- Assumptions live in browser localStorage per facility. They are not shared or audited server-side.
- `readOnly` exists on the inputs bar, but role gating is not yet wired.
- Enter fixed OpEx **excluding** rent and debt, otherwise they are double counted.
- There is no bank feed, so opening cash is never ACTUAL.

## Tests
`tests/cash-forecast-13-week.test.js` (7)
