# Week-of-Month Calendar Filter & Display Preferences Implementation Plan

## Goal
1. **Calendar-Row Week Selector (`W1–W4/W5/W6`)**: Extend the global `Day | Week | Month | Year | All` toolbar and calendar (`DatePicker`) so selecting `Week` exposes interactive Monday–Sunday calendar-row Week pills for the active month (`calendarStartDay={1}`), synced bidirectionally with any picked calendar date across all global-filtered modules (`App.jsx`, `CommandCenter.jsx`, `executiveKpiBreakdowns.js`, and Module 11).
2. **Global Font Size & Brightness Controls (`85%–125%` / `70%–130%`)**: Add a compact **Display** (`A± / Brightness`) toolbar popover in `src/App.jsx` + matching controls in `src/components/Settings.jsx`, persisted in `localStorage` and applied safely across light/dark themes without breaking fixed modals or dropdowns.

---

## 1. Shared Utilities

### A. `src/utils/timeframeFilter.js`
Single source of truth imported by `App.jsx`, `CommandCenter.jsx`, `executiveKpiBreakdowns.js`, and Module 11 services:
- `parseLocalCalendarDate(input)` — UTC-safe local `YYYY-MM-DD` / Date / ISO parser returning local midnight `00:00:00.000` (or `null` if invalid).
- `getDaysInMonth(year, monthIndex)` — `new Date(year, monthIndex + 1, 0).getDate()`.
- `getWeekBucketsForMonth(dateInput)`:
  - Uses **Monday–Sunday calendar rows** (`offsetFromMon = (new Date(year, monthIndex, 1).getDay() + 6) % 7`).
  - Splits days `1..daysInMonth` into calendar rows `W1`, `W2`, `W3`, `W4`, plus `W5` / `W6` dynamically whenever the month spans a 5th or 6th Mon–Sun row (4 rows for Monday-start non-leap Feb; 5 or 6 rows for other months).
  - Returns array of `{ week, label: 'W1', fullLabel: 'Week 1', shortRange: '1-6', startDay, endDay, startDate, endDate, calendarDays, businessDays }`.
- `getWeekOfMonth(dateInput)`:
  - Resolves `Math.floor((offsetFromMon + day - 1) / 7) + 1` matching the exact calendar row in `getWeekBucketsForMonth`.
- `getEffectiveWeekOfMonth(dateInput, requestedWeek)` — clamps `requestedWeek` to `[1, buckets.length]`.
- `getWeekOfMonthRange(dateInput, requestedWeek)` — returns clamped calendar-row bucket (`startDate` `00:00:00.000`, `endDate` `23:59:59.999`).
- `isDateInFilter(surgDateStr, filterDate, timeFilter, selectedWeek)`:
  - `'All'` → `true`, `'Year'` → same year, `'Month'` → same month & year, `'Day'` → exact year/month/day, `'Week'` → same month & year and `day` within clamped `startDay..endDay` of `selectedWeek` (or `getWeekOfMonth(filterDate)` if unset).
- `getAvailableDayCountForTimeframe(timeFilter, filterDate, selectedWeek)` — returns weekdays in active calendar-row week (`Math.max(1, businessDays)` guard), active month (`20–23`), `1` for `'Day'`, `250` for `'Year'`/`'All'`.
- `formatTimeFilterPeriodLabel(timeFilter, filterDate, selectedWeek)` — returns `'All Time'`, `'2026'`, `'Dec 2026'`, `'Week 2 (Dec 7–13, 2026)'` (or single-day `'Week 6 (Aug 31, 2026)'`), `'Dec 10, 2026'`.

*(Note: Keep `resolveDateWeekOfMonth` in `src/services/liveCaseLogAnalyticsService.js:4682` untouched — it specifically resolves nth-weekday-of-month recurring block rules `Math.ceil(dayNum / 7)`.)*

### B. `src/utils/displayPreferences.js`
Pure state + persistence + DOM application helper:
- Bounds & defaults:
  - `FONT_SCALE_MIN = 85`, `FONT_SCALE_MAX = 125`, `FONT_SCALE_STEP = 5`, `DEFAULT_FONT_SCALE = 100`
  - `BRIGHTNESS_MIN = 70`, `BRIGHTNESS_MAX = 130`, `BRIGHTNESS_STEP = 5`, `DEFAULT_BRIGHTNESS = 100`
  - Storage keys: `'asc_font_scale'`, `'asc_brightness'`
- Exports: `clampFontScale`, `clampBrightness`, `loadDisplayPreferences`, `saveDisplayPreferences`, `applyDisplayPreferencesToDocument(prefs)`, `DISPLAY_PREFS_EVENT = 'display-prefs-updated'`.
- Applies `document.documentElement.style.fontSize = `${(16 * fontScale) / 100}px`` plus CSS vars `--app-font-scale` and `--app-brightness` (without mutating root `filter` so `position: fixed` modals/popovers keep exact viewport positioning; brightness renders via click-through `.app-brightness-overlay`).

---

## 2. Frontend Integration (`App.jsx`, `CommandCenter.jsx`, `Settings.jsx`, `index.css`, Module 11)

- **`src/App.jsx`:**
  - Add `selectedWeek` (`getWeekOfMonth(new Date())`), `displayPrefs` (`loadDisplayPreferences()`), and compact header Display popover (`A- / 100% / A+`, `Brightness - / 100% / +`, `Reset`).
  - Listen for `'display-prefs-updated'` so Header and `Settings.jsx` stay synced in real time; apply DOM settings on change and mount; render `<div className="app-brightness-overlay" aria-hidden="true" />` when `brightness !== 100`.
  - Switch `DatePicker` to `calendarStartDay={1}`, remove Monday-only `filterDate`, highlight active calendar-row dates (`highlightDates`), and render dynamic `W1..WN` pill buttons (`role="group" aria-label="Select calendar week of month"`) beside `DatePicker` when `timeFilter === 'Week'`.
  - Keep selected Month/Year when toggling between `'Month'` and `'Week'`; clamp `selectedWeek` cleanly when changing month/year in `DatePicker`.
  - Replace index-slice quartile `financialsTrend` (`L1351-1390`) with calendar-row week buckets when viewing `'Month'` or `'Week'`; replace `({timeFilter})` card headers with `({periodLabel})`.
  - Pass `selectedWeek`, `periodLabel`, `orBlocks={orBlockScheduleList}`, `globalTimeframe={timeFilter}`, and `filterDate` to `CommandCenter` and Module 11 views (`SurgeonIntelligenceView`, `SurgeonFinancialScorecardView`, `SurgeonImplantVarianceView`).
- **`src/index.css`:** Add `.app-brightness-overlay` (`position: fixed; inset: 0; pointer-events: none; z-index: 2147483640; backdrop-filter: brightness(var(--app-brightness, 1));`) and Zero-Purple styles for `.week-pill-strip`, `.week-pill-btn`, `.calendar-week-highlight`, and `.header-display-popover`.
- **`src/components/CommandCenter.jsx`:** Import `isDateInFilter`, `getAvailableDayCountForTimeframe`, `formatTimeFilterPeriodLabel`; remove duplicate inline `filteredSurgeries` date logic and hardcoded `5`-day multiplier; show `displayPeriod`.
- **`src/components/Settings.jsx`:** Add a "Display Scale & Brightness" card in General Settings synced with `displayPreferences.js`.
- **Module 11 Views & Services (`SurgeonIntelligenceView`, `SurgeonFinancialScorecardView`, `SurgeonImplantVarianceView`):**
  - Default `timeHorizon` to `'ALL'` (`['ALL', '30D', '90D', '180D', '365D', 'YTD']`); parse dates via `parseLocalCalendarDate`; never overwrite empty `propSurgeries` (`[]`) on `globalTimeframe` views with unfiltered DB fetches; apply active global filter on manual refresh.

---

## 3. Phase 2 Parallel Agent Ownership & Verification

1. **`phase2-backend-engineer` (`EnableWriteTools: true`):**
   - Creates `src/utils/timeframeFilter.js`, `src/utils/displayPreferences.js`.
   - Updates `src/utils/executiveKpiBreakdowns.js`, `src/services/surgeonIntelligenceService.js`, `src/services/surgeonFinancialScorecardService.js`, `src/services/surgeonImplantVarianceService.js`.
2. **`phase2-frontend-engineer` (`EnableWriteTools: true`):**
   - Edits `src/index.css`, `src/App.jsx`, `src/components/CommandCenter.jsx`, `src/components/Settings.jsx`, `src/components/SurgeonIntelligenceView.jsx`, `src/components/SurgeonFinancialScorecardView.jsx`, `src/components/SurgeonImplantVarianceView.jsx`.
3. **`phase2-test-engineer` (`EnableWriteTools: true`):**
   - Creates `tests/timeframe-filter.test.js` & `tests/display-preferences.test.js`.
   - Updates `tests/executive-drilldown-and-fixes.test.js` (line 293 `CommandCenter` assertion).
   - Runs verification suite (`security_scan.py`, `npx eslint`, `npm test`, `npm run build`).
