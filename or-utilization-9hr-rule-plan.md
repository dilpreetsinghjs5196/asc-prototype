# OR Utilization & Unused OR Time — 9-Hour (540 min) Active-OR-Day Rule Plan

## Goal
Align OR utilization and unused OR time (in minutes) across both the **Reporting Engine** (`src/reporting/`) and the **Live Operational Analytics Engine** (`src/services/liveCaseLogAnalyticsService.js`) to the **9-hour (540-minute) active-OR-day rule**:

1. **Active OR-Day Gate (Used vs. Not Used):**
   - An `(OR, date)` pair is **used** on a given day if and only if it has **at least one non-closed blocktime allocation** OR **at least one performed/active surgery** on that date.
   - If an OR has **no blocktime AND no surgery** on a given day, the OR is **not used** on that day and MUST be **excluded** from available capacity (`available_minutes` / `staffed_minutes`), utilization denominator, and unused OR time (`unused_minutes` / `unutilized_staffed_minutes`).
2. **Daily OR Capacity = 540 Minutes (9 Hours) for Active OR-Days:**
   - When an OR **is used** on a day (even if booked for only 2 hours / 120 min, or has 1 short case), its daily capacity is **540 minutes (9 hrs)** by default — **not** the booked block length (`120` min) and **not** `570` min (`9.5` hrs) / `480` min (`8` hrs).
   - **Example (2-hour booking):** `occupied_minutes = 120`, `available_minutes = 540` → `utilization_pct = 120 / 540 = 22.2%` (or `22.22%` in 2-decimal UI), `unused_minutes = 540 - 120 = 420` minutes.

---

## Current Behavior vs. Target Behavior (Verified Audit)

### 1. Reporting Engine: `src/reporting/providers/performance.js` (`orUtilization`, PR-17, lines 176–227)
- **Current behavior:**
  - `caseDays` only tracks dates with performed cases (`new Set(rr.map((r) => r.dos))`); days with `blockSchedule` allocations and 0 cases are **not** included in `caseDays` when `roomAvailability` is absent.
  - When `ctx.config?.roomAvailability` (`avail`, from `fn_ops_schedule`) is present:
    - Sums `datesIn(m)` across **all calendar dates** in `[period.start, period.end]` that have a staffing window, **even if the OR had no blocktime and no surgery on those days** (inflating `available_minutes` and `unused_minutes`).
    - If any `caseDays` date has `m[d] === null || m[d] === undefined` (`NO_STAFFING_WINDOW`), the entire room's `available_minutes` is set to `null` (`UNAVAILABLE`).
  - When `avail` is absent:
    - Uses `plannedRoomHoursPerDay` (`OPS_PLANNED_ROOM_HOURS_PER_DAY`) × `caseDays.size` × 60, or returns `UNAVAILABLE` (`null`) if neither `avail` nor `planned` is configured.
- **Target behavior:**
  - Define `STANDARD_OR_DAY_MINUTES = 540` (9 hours).
  - For each room (union of rooms in `performed(ctx)`, `ctx.config?.blockSchedule`, and `avail`):
    - Compute `activeDays` = union of `caseDays` (performed cases in room within period) and `blockDays` (non-closed `blockSchedule` entries in room within `[period.start, period.end]`).
    - **If `activeDays.size === 0`:** OR is **not used** in the period → exclude from capacity/utilization and unused minutes (do not include unused rooms in `available_minutes` or `unused_minutes` totals; either omit 0-activity rooms from `byRoom` or record `operating_days: 0, available_minutes: 0, utilization_pct: null`).
    - **For each `d` in `activeDays`:**
      - **Configured `room_staffing_windows` (`avail?.[room]?.[d]`):**
        - If `avail?.[room]?.[d]` is a finite number `> 0`: use `avail[room][d]` (actual net staffed window from `fn_ops_schedule`, e.g., 600 min or 540 min, net of exceptions/partial closures).
        - If `avail?.[room]?.[d] === 0` (explicit all-day closure in `room_closure_events`): respect `0` (closed) unless cases were performed, in which case use `planned ? planned * 60 : 540`.
        - If `avail` is absent OR `avail?.[room]?.[d]` is `null`/`undefined` (`NO_STAFFING_WINDOW`): fall back to `planned ? planned * 60 : 540` (540 min = 9 hrs).
  - Track `basis` / `completeness`:
    - `ACTUAL` / `COMPLETE` when all active OR-days are covered by `avail` (`roomAvailability` with non-null values).
    - `ASSUMPTION` / `ASSUMPTION_BASED` when `planned` (`OPS_PLANNED_ROOM_HOURS_PER_DAY`) or the `540`-minute (9-hour) standard OR day rule is used for any unconfigured active OR-day, with an explicit entry in `assumptions[]` (`Standard OR operating day: 9 hours (540 min)`).

### 2. Reporting Engine: `src/reporting/providers/wave2RcmAndOps.js` (`unusedSurgicalCapacity`, PR-64, lines 323–342)
- **Current behavior:**
  - Delegates to `orUtilization(ctx)` and computes `unused_minutes: r.available_minutes !== null ? Math.max(0, r.available_minutes - r.occupied_minutes) : null`.
- **Target behavior:**
  - Automatically inherits the active-OR-day gate and 540-min capacity from `orUtilization(ctx)`.
  - Verify `unused_minutes = Math.max(0, available_minutes - occupied_minutes)` produces `420` min for a 120-min occupied active OR-day (`540 - 120 = 420`), and excludes days with no blocktime and no surgery.

### 3. Reporting Engine: `src/reporting/providers/wave4Batch.js` (`facilityProductivity` PR-131 & `staffingUtilization` PR-134)
- **`facilityProductivity` (lines 17–65):**
  - Calls `orUtilization(ctx)` for `assumptions` and computes `occupied_hours` and `rev_per_or_hour` on active rooms/days. No denominator bug, but benefits from updated `or.assumptions`.
- **`staffingUtilization` (lines 154–178):**
  - **Bug found:** Reads `r.staffed_hours`, `r.occupied_hours`, and KPIs `staffedHours` / `occupiedHours` from `orUtilization(ctx)`, whereas `orUtilization(ctx)` outputs `r.available_minutes`, `r.occupied_minutes`, and KPIs `availableMinutes` / `occupiedMinutes`. As a result, `staffed_hours` and `staffedUtilPct` were resolving to `null`.
  - **Target fix:** Map `staffed_hours: r.available_minutes !== null ? r2(r.available_minutes / 60) : null`, `occupied_hours: r2((r.occupied_minutes ?? 0) / 60)`, and read `availableMinutes` / `occupiedMinutes` KPIs from `orUtilization(ctx)`.

### 4. Reporting Inputs: `src/reporting/inputs/operationalService.js` & `src/reporting/inputs/toReportConfig.js`
- **`operationalService.js` (lines 17–31):** `toOperationalConfig(schedule)` maps `fn_ops_schedule` (`room_days` → `roomAvailability`, `blocks` → `blockSchedule` filtering `!b.closed` and `b.minutes > 0`). No change needed to `toOperationalConfig` itself; `null` in `roomAvailability` continues to mean `NO_STAFFING_WINDOW` so `orUtilization` knows whether a day came from an explicit `room_staffing_windows` row or needs the 540-min active-OR-day rule.
- **`toReportConfig.js` (lines 92–98):** Maps `OPS_PLANNED_ROOM_HOURS_PER_DAY` → `config.opsAssumptions.plannedRoomHoursPerDay`. No change needed.
- **`supabase/migrations/184_operational_settings_authority.sql` (`fn_ops_schedule`, lines 127–204):** Keep SQL RPC untouched as the authoritative raw schedule/window/closure/block feed; the active-OR-day filtering and 540-min fallback belong in the reporting/analytics JS consumers.

### 5. Live Operational UI & Analytics: `src/services/liveCaseLogAnalyticsService.js` (`buildLiveOrAndBlockUtilization`, lines 4984–5198)
- **Current behavior:**
  - Already gates `dailyRoomBreakdown` on `activeDateKeys = Array.from(new Set([...casesByDate.keys(), ...datedBlocksByDate.keys()]))` (only days with cases or blocks).
  - **Bug 1 (lines 5079–5084):** In `resolveRoomStaffingOnDate`, when `room_staffing_windows` has no entry for that room/day, it checks `if (blocksOnDate.length > 0)` and returns `mergedRoomBlocks.totalMinutes` (`"Scheduled Block"`). Thus, a 2-hour (120-min) block without a staffing window gets `staffedMinutes = 120` instead of `540`, reporting `100%` utilization and `0` unused minutes instead of `22.22%` and `420` unused minutes!
  - **Bug 2 (line 5090):** Falls back to `DEFAULT_STAFFED_MINUTES` imported from `cpSatSchedulerService.js`, which is **`570` (9.5 hours)** instead of **`540` (9 hours)**.
  - **Bug 3 (line 5149):** `primeStaffedTotal += Math.min(dayStaffed, DEFAULT_STAFFED_MINUTES);` uses `570`.
- **Target behavior:**
  - Define `STANDARD_OR_DAY_MINUTES = 540` (9 hours) in `liveCaseLogAnalyticsService.js`.
  - In `resolveRoomStaffingOnDate(room, dateStr, blocksOnDate)`:
    1. If `room_staffing_windows` has an active window (or exception) for that room/day: return `mins` (`"Staffing Window"`, or `0` if `"Closed / Exception"`).
    2. **Remove** the `blocksOnDate.length > 0` → `mergedRoomBlocks.totalMinutes` override so a 2-hour block does **not** shrink daily OR capacity below 9 hours.
    3. If `room.configured_daily_minutes > 0`: return `room.configured_daily_minutes` (`"Room Default"`).
    4. Otherwise return `STANDARD_OR_DAY_MINUTES` (`540` min, `"Standard 9h OR Day"`).
  - Update `primeStaffedTotal` cap from `DEFAULT_STAFFED_MINUTES` (570) to `480` (or `STANDARD_OR_DAY_MINUTES`, matching `orUtilizationMetricsService.js` `480` prime-time default).
- **Related UI helper (`src/utils/executiveKpiBreakdowns.js`, line 227):**
  - Update fallback `const avgMinsPerDay = kpis.avgDailyRoomMins || 540;` (currently `480`).

---

## Exact Files & Tests to Update in Phase 2

### Source Files (`src/`)
1. [`src/reporting/providers/performance.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/reporting/providers/performance.js) — Update `orUtilization` (PR-17) to gate on active OR-days (`caseDays ∪ blockDays`), exclude unused OR-days, apply `540` min default for unconfigured active OR-days (respecting explicit `room_staffing_windows` when > 0), and record standard 9h assumption when used.
2. [`src/reporting/providers/wave4Batch.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/reporting/providers/wave4Batch.js) — Fix `staffingUtilization` (PR-134) to map `available_minutes`/`occupied_minutes` and `availableMinutes`/`occupiedMinutes` from `orUtilization(ctx)`.
3. [`src/services/liveCaseLogAnalyticsService.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/liveCaseLogAnalyticsService.js) — Update `resolveRoomStaffingOnDate` in `buildLiveOrAndBlockUtilization` to remove the `mergedRoomBlocks.totalMinutes` capacity shrink on partial-day blocks and default unconfigured active OR-days to `540` min (9 hrs) instead of `570` (`DEFAULT_STAFFED_MINUTES`).
4. [`src/utils/executiveKpiBreakdowns.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/utils/executiveKpiBreakdowns.js) — Update `avgDailyRoomMins` fallback from `480` to `540` (line 227).

### Test Files (`tests/`)
1. [`tests/reporting/providers.test.js`](file:///d:/asc-prototype%20(2)/asc-prototype/tests/reporting/providers.test.js) — Update PR-17 assertions (lines 77–96) for active-OR-day-only counting and 540-min fallback, and add explicit test cases for:
   - 2-hr (120 min) booked/occupied active OR-day → `available_minutes = 540`, `utilization_pct = 22.2%`, `unused_minutes = 420` (via `PR-17` and `PR-64`).
   - Day with no blocktime and no surgery → excluded from `operating_days`, `available_minutes`, and `unused_minutes` even when `roomAvailability` has a staffing window.
   - Day with blocktime but 0 surgeries → included as active OR-day (`available_minutes = 540` or configured window, `utilization_pct = 0%`, `unused_minutes = 540`).
2. [`tests/reporting/wave4Reports.test.js`](file:///d:/asc-prototype%20(2)/asc-prototype/tests/reporting/wave4Reports.test.js) — Assert `PR-134` (`staffingUtilization`) returns non-null `staffedHours` and `staffedUtilPct` consistent with `PR-17`.
3. [`tests/or-utilization-metrics.test.js`](file:///d:/asc-prototype%20(2)/asc-prototype/tests/or-utilization-metrics.test.js) (or a dedicated `tests/or-utilization-9hr-rule.test.js`) — Add `buildLiveOrAndBlockUtilization` tests verifying:
   - 2-hr block (120 min) + 120 min surgery with no `room_staffing_windows` → `staffed_minutes = 540`, `raw_utilization_pct = 22.22%`, `unused_or_minutes = 420`.
   - Room/day with no block and no surgery → excluded from `dailyRoomBreakdown` and `roomSnapshots.staffed_minutes`.
   - Configured `room_staffing_windows` (e.g. 600 min) → still honored on active OR-days.
4. Regression run: `tests/reporting/operationalInputs.test.js`, `tests/reporting/wave2_reports.test.js`, and `tests/db/operational_settings_184.test.js` (verify no regressions).

---

## Risks & Verification Checks
- **Existing test expectations:** `tests/reporting/providers.test.js` lines 88–95 currently assert that `roomAvailability` sums all calendar days (`rooms.length * days.length * 600`) and that a `null` staffing window makes `utilizationPct` `null`. Both assertions must be updated in Phase 2 to match the new 9-hour active-OR-day rule.
- **Configured `room_staffing_windows` vs. 540-min standard:** When `room_staffing_windows` is explicitly configured for a room on an active day (e.g., 600 min for OR-1 Mon–Thu, 480 min Fri), keeping the configured window on active days preserves facility-specific shift lengths while ensuring unconfigured active OR-days and partial-day blocks always use `540` min (9 hrs), and inactive days (no block, no surgery) are always excluded.
