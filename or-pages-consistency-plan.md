# OR & Block Utilization Pages Consistency Plan

> **Scope:** Phase 1 Audit & Phase 2 Implementation Plan across `src/components/`, `src/App.jsx`, `src/services/`, and `src/reporting/`.
> **Baseline:** Commit `cca8f20` (`fix/reporting-remediation-phase1`) already enforced the **9-hour (540-min) active-OR-day rule** in `src/reporting/providers/performance.js` (`PR-17`), `src/reporting/providers/wave4Batch.js` (`PR-134`), `src/services/liveCaseLogAnalyticsService.js` (`buildLiveOrAndBlockUtilization`), and `src/utils/executiveKpiBreakdowns.js`.

---

## 1. Canonical Definitions (Target Standard)

| Metric | Formula | Active-Day / Denominator Rule |
| :--- | :--- | :--- |
| **OR Utilization %** | `occupied_minutes / available_minutes * 100` | Only **active OR-days** (`>= 1` performed surgery OR `>= 1` non-closed block). Unconfigured active OR-days default to **540 min (9 hrs)**; days with 0 cases and 0 blocks are **excluded**. |
| **Unused OR Time** | `Math.max(0, available_minutes - occupied_minutes)` | Summed across **active OR-days only** (e.g., 120m occupied on an active OR-day → `540 - 120 = 420m` unused OR time). |
| **Block Utilization %** | `utilized_in_block_minutes / net_allocated_minutes * 100` | `net_allocated = allocated_minutes - on_time_released_minutes`. |
| **Unused Block Time** | `Math.max(0, net_allocated_minutes - utilized_in_block_minutes)` | Block-holder unused/abandoned capacity (`allocated - released - used`), distinct from facility-wide Unused OR Time. |

---

## 2. Complete Inventory of Pages & Components (16 Pages / Views)

We identified **16 pages/views** (plus 1 modal) displaying OR Utilization, Unused OR Time, Block Utilization, or Unused Block Time.

### Summary Counts
- **Fully Aligned (3):** `OrUtilizationMetricsView.jsx`, `ReportCenterView.jsx`, `BlockReleaseEventsView.jsx`
- **Aligned for Block Math / Needs Labeling or Fallback Polish (4):** `BlockUtilizationMetricsView.jsx`, `OrBlockReportView.jsx`, `BlockScheduleModelView.jsx`, `RoomStaffingWindowsView.jsx`
- **Partially Aligned / Stale `480`/`570` Fallbacks or Mislabeling (5):** `CommandCenter.jsx`, `App.jsx` (OR Performance tab), `App.jsx` (Surgeon Detail tab), `SurgeonIntelligenceView.jsx`, `RollingForecastView.jsx`
- **Not Aligned / Stale `480` or `570` Denominators (4 + 1 Modal):** `BoardReportingView.jsx`, `RecoverableCapacityView.jsx`, `ScenarioModelingView.jsx`, `CaseLogScheduler.jsx`, plus `AIAnalystModal.jsx`
- **Master Data / Non-Utilization (Verified No Bug):** `OperatingRoomModelView.jsx` (`square_footage: 480` is room sq ft, not minutes), `BusinessAnalysis.jsx` (consumes `orPerformanceMetrics.roomUtilization` from `App.jsx`), `BookingAccuracyView.jsx` (per-case over-padding idle gap, not room-day utilization).

---

### Detailed Page-by-Page Audit

| # | Page / Component | Source Function(s) | 540m Active-OR-Day Rule? | Unused-Day Exclusion? | OR-Unused vs Block-Unused Labeling | Identified Gaps / Inconsistencies |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | [`OrUtilizationMetricsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/OrUtilizationMetricsView.jsx) | `buildLiveOrAndBlockUtilization` (`liveCaseLogAnalyticsService.js`), `calculateFacilityUtilizationKpis` (`orUtilizationMetricsService.js`) | **Yes** (540m in `buildLiveOrAndBlockUtilization`) | **Yes** (`activeDateKeys` gate; View 1B explicitly notes exclusion) | Clear (`Idle Staffed Time` / `Daily Unused OR Time`) | `orUtilizationMetricsService.js` L181 defaults `prime_time_staffed_minutes` to `480` (acceptable for 8h prime-time). Top KPI cards lack an explicit **Unused OR Time** summary card/subtext alongside Gross Staffed Util. |
| 2 | [`CommandCenter.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/CommandCenter.jsx) | `buildLiveOrAndBlockUtilization`, `getExecutiveKpiBreakdowns` (`executiveKpiBreakdowns.js`) | **Partial** (`liveCapacity` uses 540m; fallbacks use `480`) | **Partial** (trend fallback uses `activeRoomCount * avgDailyRoomMins * 20` on 0-activity months) | `OR Utilization` card; `totalUnusedOrMins` only shown inside breakdown modal | L95–103 (`parseBlockMins` & `dailyMins`) default to `480` instead of `540`. L165 falls back to `480`-based calendar days if `totalStaffedMinutes === 0`. L322 `orUtilTrend` falls back to `activeRoomCount * avgDailyRoomMins * 20` on empty months instead of `0`. |
| 3 | [`App.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L1322-L1400) — **OR Performance Tab** (`activeTab === 'or'`) | `buildLiveOrAndBlockUtilization` (`orPerformanceMetrics` memo) | **Partial** (primary uses 540m; fallbacks use `480`) | **Yes** (when `activeRoomSnapshots` is non-empty) | **Mislabeled:** L5403 KPI card says **"Unused Block Time"** but displays `effectiveLeakageMins` (which falls back to `totalUnusedOrMinutes` = OR unused time!) | L1356 (`distinctDays * 480`) and L1388 (`datesSet.size * 480 * rooms`) use `480` instead of `540`. L5403 should be relabeled **"Unused OR Time"** (or split into Unused OR Time + Unused Block Time). |
| 4 | [`ReportCenterView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/ReportCenterView.jsx) | `orUtilization` (`PR-17`), `unusedSurgicalCapacity` (`PR-64`), `facilityProductivity` (`PR-131`), `staffingUtilization` (`PR-134`) | **Yes** (`cca8f20`) | **Yes** (`cca8f20`) | Clear (`Unused surgical capacity` in min) | Aligned in `cca8f20`. No calculation gaps. |
| 5 | [`BoardReportingView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/BoardReportingView.jsx#L90-L92) | `liveBundle.boardReport` & `liveBundle.scenarioBaseline` (`liveCaseLogAnalyticsService.js` L2980–2982, L3185–3209) | **No** (`resolveRoomCapacityMinutes` returns `DEFAULT_STAFFED_MINUTES = 570`) | **No** (sums all `operatingRooms` × `21` `operatingDaysPerMonth`) | Shows `OR UTILIZATION` (`orMinutesUtilized / availableOrMinutes mins`); no unused OR breakdown | `liveCaseLogAnalyticsService.js` L2981–2982 uses `570` min/day across **all** rooms × 21 days instead of `buildLiveOrAndBlockUtilization` active-OR-day capacity. |
| 6 | [`BlockUtilizationMetricsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/BlockUtilizationMetricsView.jsx) | `buildLiveOrAndBlockUtilization`, `blockUtilizationMetricsService.js` | N/A (Block-based: `allocated - released`) | N/A (Surgeon block ledgers) | Clear (`Block Hrs Unused`, `Unused Block Time`, `Abandoned Unused Hours`) | `liveCaseLogAnalyticsService.js` L4666 (`parseBlockDurationMins`) & L4768 (`pushInstance`) default untimed blocks to `DEFAULT_STAFFED_MINUTES` (`570`) instead of `540`. |
| 7 | [`OrBlockReportView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/OrBlockReportView.jsx) | `orBlockReportService.js` (`evaluateOrBlockPerformance`) | N/A (Block-based) | N/A | Clear (`Abandoned Idle Unfilled Hours`) | Subtitle says "OR Utilization, Block Releases..." — clarify in tooltip/subtext that utilization % is **Block Utilization** (`utilized / net_allocated`). |
| 8 | [`BlockScheduleModelView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/BlockScheduleModelView.jsx) | `blockScheduleModelService.js` (`calculateBlockScheduleKpis`) | N/A (Schedule template config) | N/A | Clear (`Total Blocked Hours`, `Block vs Staffed Ratio`) | Seed blocks use `480`m (`07:30–15:30`); no calculation bug. |
| 9 | [`BlockReleaseEventsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/BlockReleaseEventsView.jsx) | `blockReleaseEventsService.js` | N/A (Release pool) | N/A | Clear (released / reallocated / downstaffed) | Aligned; no denominator bugs. |
| 10 | [`SurgeonIntelligenceView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeonIntelligenceView.jsx) | `surgeonIntelligenceService.js` (L533) | N/A (Block-based) | N/A | `Block Utilization` | `surgeonIntelligenceService.js` L533 falls back to `480` when `b.allocated_minutes` is missing (update fallback to `540` for full-day blocks). |
| 11 | [`App.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx#L786-L815) — **Surgeon Detail Card** (`surgeons` tab) | Inline `surgeonsDetailsObj` (`App.jsx` L2356–2361) | **No** (uses synthetic `actualOrHours / 0.85`) | N/A | `Unutilized Block Hours` | Uses synthetic `actualOrHours / 0.85` instead of `utilBundle.surgeonLedgers` when block data exists. |
| 12 | [`RecoverableCapacityView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/RecoverableCapacityView.jsx#L110-L137) | `recoverableCapacityService.js` + inline gap scanner | **No** (L110 falls back to `480`) | **No** (scans all rooms passed in, even with 0 activity) | `Total Gross Unused Time` | L110 `roomCapacityMins` falls back to `480` instead of `540`; L122/136 default day start to `480` (08:00). Should default capacity to `540` and gate on active OR-days. |
| 13 | [`RoomStaffingWindowsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/RoomStaffingWindowsView.jsx) | `roomStaffingWindowService.js` | Config UI (explicit windows) | N/A | `Weekly Staffed Capacity`, `Net Denominator` | Form default for `deducted_denominator_minutes` (L59, 287, 301) is `480`; consider `540` default for full-day closure. |
| 14 | [`RollingForecastView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/RollingForecastView.jsx) | `rollingForecastService.js` (`STAFFED_HOURS_PER_DAY: 9` = `540`m) + `liveBundle.rollingForecast` | **Mixed** (service uses `540`m; `liveBundle` uses `570`m) | **No** (`liveBundle` uses `rooms * 21`) | `STAFFED HOURS / DAY` | Fixing `liveCaseLogAnalyticsService.js` L2981–2982 (`540`m) aligns `liveBundle.rollingForecast`. |
| 15 | [`ScenarioModelingView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/ScenarioModelingView.jsx) | `scenarioModelingService.js` (L76: `MINUTES_PER_OR_DAY: 480`) + `liveBundle.scenarioBaseline` | **No** (`480` in service, `570` in `liveBundle`) | **No** | `Available OR Minutes` | Update `scenarioModelingService.js` L76 `MINUTES_PER_OR_DAY` from `480` to `540` (and `TOTAL_AVAILABLE_OR_MINUTES` accordingly). |
| 16 | [`CaseLogScheduler.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/CaseLogScheduler.jsx#L46) & [`AIAnalystModal.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/AIAnalystModal.jsx#L95) | Inline optimization config | **No** (`480` hardcoded) | N/A | `Available Minutes` / `Projected OR Utilization` | `CaseLogScheduler.jsx` L46 (`dailyMinutes: 480`) and `AIAnalystModal.jsx` L95 (`MINUTES_PER_OR = 480`) should default to `540`. |

---

## 3. Exact Phase 2 Implementation Plan

### Step 1: Align Core Analytics & Services (`src/services/`)
1. **[`src/services/liveCaseLogAnalyticsService.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/liveCaseLogAnalyticsService.js)**
   - In `resolveRoomCapacityMinutes` (L876): change final fallback from `DEFAULT_STAFFED_MINUTES` (`570`) to `STANDARD_OR_DAY_MINUTES` (`540`).
   - In `parseBlockDurationMins` (L4666) and `pushInstance` (L4768): change untimed block fallback from `DEFAULT_STAFFED_MINUTES` (`570`) to `STANDARD_OR_DAY_MINUTES` (`540`).
   - In `buildLiveBoardAndScenarioBundle` (L2981–2982): compute `totalAvailableMinutesPerMonth` from `buildLiveOrAndBlockUtilization(...).facilityCapacitySummary.totalStaffedMinutes` when active OR-days exist (falling back to `rooms.length * 540 * operatingDaysPerMonth` only when no live case/block dates exist), so `BoardReportingView.jsx` and `RollingForecastView.jsx` reflect the 540m active-OR-day rule.
2. **[`src/services/scenarioModelingService.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/scenarioModelingService.js)**
   - Update `MINUTES_PER_OR_DAY` (L76) from `480` to `540` (and `TOTAL_AVAILABLE_OR_MINUTES` from `40320` to `45360`).
3. **[`src/services/surgeonIntelligenceService.js`](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/surgeonIntelligenceService.js)**
   - Update fallback block duration (L533) from `480` to `540`.

### Step 2: Align UI Pages & Labeling (`src/App.jsx` & `src/components/`)
1. **[`src/App.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx)**
   - Update `480` capacity fallbacks at L1356 and L1388 to `540`.
   - Relabel L5403 KPI card from **"Unused Block Time"** to **"Unused OR Time"** (displaying hours + minutes from `totalUnusedOrMins`, with subtext noting active-OR-day 540m basis), and optionally surface `totalUnusedBlockMinutes` in the subtext when blocks exist.
   - In Surgeon Detail (`surgeons` tab, L2357), prefer `utilBundle.surgeonLedgers` when available before falling back to synthetic `actualOrHours / 0.85`.
2. **[`src/components/CommandCenter.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/CommandCenter.jsx)**
   - Update `parseBlockMins` (L95–100) and `dailyMins` default (L103) from `480` to `540`.
   - In `orUtilTrend` (L322), remove the `activeRoomCount * avgDailyRoomMins * 20` fallback on months where `mCap.facilityCapacitySummary.totalStaffedMinutes === 0` so inactive months report `0%` instead of a synthetic denominator.
   - Surface `kpis.totalUnusedOrMins` (e.g., `Unused OR: Xh (Ym)`) on the `Operating Room Utilization` KPI card subtext.
3. **[`src/components/OrUtilizationMetricsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/OrUtilizationMetricsView.jsx)**
   - Add `Unused OR Time` (hours + minutes) to the `Gross Staffed Util` KPI card subtext so facility-level unused OR time is immediately visible without switching to View 1B.
4. **[`src/components/RecoverableCapacityView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/RecoverableCapacityView.jsx)**
   - Update `roomCapacityMins` fallback (L110) from `480` to `540`, and align default shift start (`450` = 07:30) / capacity (`540`m) while gating gap generation on active OR-days (`cases` or `blocks` present).
5. **[`src/components/CaseLogScheduler.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/CaseLogScheduler.jsx) & [`src/components/AIAnalystModal.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/AIAnalystModal.jsx)**
   - Update `dailyMinutes: 480` (`CaseLogScheduler.jsx` L46) and `MINUTES_PER_OR = 480` (`AIAnalystModal.jsx` L95) to `540`.
6. **[`src/components/OrBlockReportView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/OrBlockReportView.jsx) & [`src/components/BlockUtilizationMetricsView.jsx`](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/BlockUtilizationMetricsView.jsx)**
   - Ensure tooltips/subtitles clearly distinguish **Block Utilization** (`used / net_allocated`) from **OR Utilization** (`occupied / 540m active-OR-day`).

### Step 3: Verification & Regression Tests (`tests/`)
1. Add/update unit tests covering:
   - `liveCaseLogAnalyticsService.js` (`resolveRoomCapacityMinutes` = `540`, `scenarioBaseline.availableOrMinutes` active-OR-day gating).
   - `scenarioModelingService.js` (`MINUTES_PER_OR_DAY === 540`).
   - Run full test suite (`npm test`) and build (`npm run build`) to confirm zero regressions.

---

## 4. Risks & Checks
- **`cpSatSchedulerService.js` (`DEFAULT_STAFFED_MINUTES = 570`):** `cpSatSchedulerService.js` models a specific `07:30–17:00` (9.5h) solver horizon (`570` min). Keep `570` inside `cpSatSchedulerService.js` if intentional for the CP-SAT solver, while decoupling `liveCaseLogAnalyticsService.js` fallbacks to `STANDARD_OR_DAY_MINUTES` (`540`).
- **Existing tests expecting `480` or `570`:** Check `tests/` for any assertions tied to `scenarioModelingService.MINUTES_PER_OR_DAY` or `resolveRoomCapacityMinutes` before editing, and update them alongside Phase 2 changes.
