# OR Utilization Methodology Reconciliation

## 1. Resolution of the 420-Minute vs. 395-Minute Unused-Capacity Discrepancy
- **Scenario Tested:** Available staffed capacity = `540 min`, Surgical duration = `120 min`, Approved default turnover = `25 min` (when no actual turnover is recorded).
- **Root Cause:** The authoritative utilization engine (`src/services/liveCaseLogAnalyticsService.js:5557`) computes **total occupied time** = `120 + 25 = 145 min`, leaving **`395 min`** of `unused_or_minutes`, whereas a pure **surgical-only** calculation (`540 - 120`) yields **`420 min`**.
- **Resolution (No Silent Formula Changes):** Both metrics are now explicitly exposed side by side with clear definitions:
  - `unused_or_minutes` = **`395 min`** (approved total occupied time basis including recorded or 25m estimated turnover).
  - `surgical_unused_or_minutes` = **`420 min`** (surgical duration only, excluding turnover).
  - `recorded_only_unused_or_minutes` = available capacity minus surgical duration minus **recorded** turnover only (excludes estimated defaults).

## 2. Hardcoded 5th OR Check (Naples Surgery Center)
- Searched `src/components/**/*.jsx` and `src/services/*.js` for `Naples.*5`, `5 ORs`, and `OR 5`.
- **Result:** No hardcoded 5th OR exists in active Naples utilization/scheduling engines (OR lists come from `operating_rooms` master data). Matches to `"OR 5"` appeared only in unrelated synthetic test fixtures / masked secret examples / product names (`HEALICOIL`).
- **Action Required in Live Narrative Seed Text:** Review `boardReportingService.js:109` and `roiValueReportService.js:163` executive narrative strings during customer pilot setup to ensure they reflect live facility config rather than static seed text.

## 3. Timezone Shift Bug Fix (Verified)
- `src/services/roomStaffingWindowService.js:187` previously parsed ISO date strings with local timezone + `getDay()`, causing Monday→Sunday drift in US timezones (`2400m !== 2880m` test failure).
- Fixed using UTC-safe parsing + `cur.getUTCDay()`. Verified passing in `tests/room-staffing-windows.test.js`.

## 4. Verified Consistency Coverage
All OR utilization regression tests (`tests/or-utilization-metrics.test.js`, `tests/room-staffing-windows.test.js`, `tests/block-utilization-metrics.test.js`) are executed as part of the full 265-file suite recorded in `COMPLETE_REGRESSION_TEST_REPORT.md`.
