# Financial and Operational Fixes (Phase 1B, Step 5)

| Item | Before | After | Tests |
|---|---|---|---|
| Break-even chart | Static SVG `$240k / 120 cases / $575k` | `computeBreakEvenModel` (engine) drives `buildBreakEvenChart`: revenue/case, variable cost/case, fixed OpEx, contribution and ratio, break-even volume (ceil) and revenue, margin of safety. "Insufficient data" when revenue or fixed OpEx is missing; "not reachable" when contribution ≤ 0. | `break-even-chart.test.js` (5) |
| Reconciliation default | Live `BALANCED` whenever an 835 existed and outstanding ≤ $0.01 | `deriveLiveReconciliationStatus`: `FULLY_RECONCILED` only with 835 + expected > 0 + posted payment = expected + components tie out. Otherwise `PARTIALLY_RECONCILED` (missing evidence listed), under/overpayment, or `AWAITING_835_ERA`. | `reconciliation-engine.test.js` (+1) |
| BookingAccuracy | snake_case vs camelCase, so blank cells and zero KPIs; missing actual defaulted to scheduled | camelCase fields; cases without actuals excluded; CPT sample-size note | `fcots-and-field-mapping.test.js` |
| CaseCompleteness | Gap keys never set; mock telemetry shown in live mode; staffing hardcoded 100; capped at 120; cancelled cases scored | Keys aligned; no mock spread; evidence-based staffing; all non-cancelled cases scored | same |
| BlockReleaseEvents | Table keys undefined; invented reason/trigger; lead time 0 and timestamp "now" when unknown | Keys emitted; recorded reason or `NOT_RECORDED`; `LEAD_TIME_UNKNOWN` shown as "Not recorded" | same |
| VendorCostComparison | App never passed implant usage/pricing | View loads `case_devices` and active `facility_implant_sku_prices` for the facility (RLS) | same |
| FCOTS | Hardcoded 100 | `computeFcots` (first case per room/day, on time if ≤ 5 min late); `null` → "Insufficient data" | same |

## FCOTS required source fields
- `surgeries.date`
- room (`operating_room_id` / `or_room`)
- scheduled start (`scheduled_start_time` / `start_time`)
- **actual patient-in-room time** (`patient_in_room_time` / `wheels_in_time` / `actual_start_time`). This must be captured by SIS extraction.

## Not changed here
- The `v_surgeon_performance_summary` DB view counts future cases (see the view validation CSV).
- First-pass denial rate needs claim history.
