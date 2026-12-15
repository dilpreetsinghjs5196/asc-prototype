import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseLocalCalendarDate,
  getDaysInMonth,
  getWeekBucketsForMonth,
  getWeekOfMonth,
  getEffectiveWeekOfMonth,
  getWeekOfMonthRange,
  isDateInFilter,
  getAvailableDayCountForTimeframe,
  formatTimeFilterPeriodLabel,
  filterSurgeriesByHorizon,
  formatLocalIsoDate,
  getTimeframeDateWindow
} from '../src/utils/timeframeFilter.js';
import { buildLiveOrAndBlockUtilization } from '../src/services/liveCaseLogAnalyticsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function toLocalYyyyMmDd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

describe('timeframeFilter - calendar-row week buckets & timeframe filtering', () => {
  test('getWeekBucketsForMonth splits 4-row Monday-start Feb (Feb 2021 & Feb 2027) into 4 rows (1-7..22-28)', () => {
    for (const anchor of ['2021-02-15', '2027-02-10']) {
      const buckets = getWeekBucketsForMonth(anchor);
      assert.equal(buckets.length, 4);
      assert.deepEqual(
        buckets.map((b) => ({ week: b.week, label: b.label, shortRange: b.shortRange, startDay: b.startDay, endDay: b.endDay, businessDays: b.businessDays })),
        [
          { week: 1, label: 'W1', shortRange: '1-7', startDay: 1, endDay: 7, businessDays: 5 },
          { week: 2, label: 'W2', shortRange: '8-14', startDay: 8, endDay: 14, businessDays: 5 },
          { week: 3, label: 'W3', shortRange: '15-21', startDay: 15, endDay: 21, businessDays: 5 },
          { week: 4, label: 'W4', shortRange: '22-28', startDay: 22, endDay: 28, businessDays: 5 }
        ]
      );
    }
  });

  test('getWeekBucketsForMonth splits 5-row months (Dec 2026 & leap Feb 2024) strictly within month bounds', () => {
    const dec2026 = getWeekBucketsForMonth('2026-12-10');
    assert.equal(dec2026.length, 5);
    assert.deepEqual(
      dec2026.map((b) => ({ week: b.week, shortRange: b.shortRange, startDay: b.startDay, endDay: b.endDay, businessDays: b.businessDays })),
      [
        { week: 1, shortRange: '1-6', startDay: 1, endDay: 6, businessDays: 4 },
        { week: 2, shortRange: '7-13', startDay: 7, endDay: 13, businessDays: 5 },
        { week: 3, shortRange: '14-20', startDay: 14, endDay: 20, businessDays: 5 },
        { week: 4, shortRange: '21-27', startDay: 21, endDay: 27, businessDays: 5 },
        { week: 5, shortRange: '28-31', startDay: 28, endDay: 31, businessDays: 4 }
      ]
    );

    const feb2024 = getWeekBucketsForMonth('2024-02-15');
    assert.equal(getDaysInMonth(2024, 1), 29);
    assert.equal(feb2024.length, 5);
    assert.deepEqual(
      feb2024.map((b) => ({ week: b.week, shortRange: b.shortRange, startDay: b.startDay, endDay: b.endDay })),
      [
        { week: 1, shortRange: '1-4', startDay: 1, endDay: 4 },
        { week: 2, shortRange: '5-11', startDay: 5, endDay: 11 },
        { week: 3, shortRange: '12-18', startDay: 12, endDay: 18 },
        { week: 4, shortRange: '19-25', startDay: 19, endDay: 25 },
        { week: 5, shortRange: '26-29', startDay: 26, endDay: 29 }
      ]
    );
  });

  test('getWeekBucketsForMonth splits 6-row month (Aug 2026) with weekend W1=1-2 and single-day W6=31', () => {
    const aug2026 = getWeekBucketsForMonth('2026-08-15');
    assert.equal(aug2026.length, 6);
    assert.deepEqual(
      aug2026.map((b) => ({ week: b.week, shortRange: b.shortRange, startDay: b.startDay, endDay: b.endDay, calendarDays: b.calendarDays, businessDays: b.businessDays })),
      [
        { week: 1, shortRange: '1-2', startDay: 1, endDay: 2, calendarDays: 2, businessDays: 0 },
        { week: 2, shortRange: '3-9', startDay: 3, endDay: 9, calendarDays: 7, businessDays: 5 },
        { week: 3, shortRange: '10-16', startDay: 10, endDay: 16, calendarDays: 7, businessDays: 5 },
        { week: 4, shortRange: '17-23', startDay: 17, endDay: 23, calendarDays: 7, businessDays: 5 },
        { week: 5, shortRange: '24-30', startDay: 24, endDay: 30, calendarDays: 7, businessDays: 5 },
        { week: 6, shortRange: '31', startDay: 31, endDay: 31, calendarDays: 1, businessDays: 1 }
      ]
    );
  });

  test('getWeekOfMonth and getEffectiveWeekOfMonth clamp W6/W5 to W4 for Feb 2027', () => {
    assert.equal(getWeekOfMonth('2026-08-31'), 6);
    assert.equal(getWeekOfMonth('2026-12-31'), 5);
    assert.equal(getWeekOfMonth('2027-02-01'), 1);
    assert.equal(getWeekOfMonth('invalid-date'), null);

    assert.equal(getEffectiveWeekOfMonth('2027-02-01', 6), 4);
    assert.equal(getEffectiveWeekOfMonth('2027-02-01', 5), 4);
    assert.equal(getEffectiveWeekOfMonth('2027-02-01', 0), 1);
    assert.equal(getEffectiveWeekOfMonth('2027-02-01', -2), 1);
    assert.equal(getEffectiveWeekOfMonth('2027-02-10', null), 2);
    assert.equal(getEffectiveWeekOfMonth('2027-02-10', false), 2);

    const clampedRange = getWeekOfMonthRange('2027-02-01', 6);
    assert.equal(clampedRange.week, 4);
    assert.equal(clampedRange.shortRange, '22-28');
  });

  test('parseLocalCalendarDate prevents UTC-shift and rejects invalid calendar dates', () => {
    const dec1 = parseLocalCalendarDate('2026-12-01');
    assert.ok(dec1 instanceof Date);
    assert.equal(dec1.getFullYear(), 2026);
    assert.equal(dec1.getMonth(), 11);
    assert.equal(dec1.getDate(), 1);
    assert.equal(dec1.getHours(), 0);
    assert.equal(dec1.getMinutes(), 0);

    const isoUtc = parseLocalCalendarDate('2026-12-07T00:00:00Z');
    assert.ok(isoUtc instanceof Date);
    assert.equal(isoUtc.getFullYear(), 2026);
    assert.equal(isoUtc.getMonth(), 11);
    assert.equal(isoUtc.getDate(), 7);

    assert.equal(parseLocalCalendarDate('2026-02-30'), null);
    assert.equal(parseLocalCalendarDate('2026-13-01'), null);
    assert.equal(parseLocalCalendarDate(''), null);
    assert.equal(parseLocalCalendarDate(null), null);
    assert.equal(parseLocalCalendarDate(undefined), null);
  });

  test('isDateInFilter handles Day, Week (with strict month containment), Month, Year, and All', () => {
    // Day
    assert.equal(isDateInFilter('2026-12-07T00:00:00Z', '2026-12-07', 'Day'), true);
    assert.equal(isDateInFilter('2026-12-08', '2026-12-07', 'Day'), false);

    // Week: Dec 2026 W1 = Dec 1..6 (Nov 30 must be excluded even though it is Monday of that calendar row)
    assert.equal(isDateInFilter('2026-11-30', '2026-12-02', 'Week', 1), false);
    assert.equal(isDateInFilter('2026-12-01', '2026-12-02', 'Week', 1), true);
    assert.equal(isDateInFilter('2026-12-06', '2026-12-02', 'Week', 1), true);
    assert.equal(isDateInFilter('2026-12-07', '2026-12-02', 'Week', 1), false);

    // Week: Dec 2026 W5 = Dec 28..31 (Jan 1, 2027 must be excluded even though it is Friday of that row)
    assert.equal(isDateInFilter('2026-12-28', '2026-12-29', 'Week', 5), true);
    assert.equal(isDateInFilter('2026-12-31', '2026-12-29', 'Week', 5), true);
    assert.equal(isDateInFilter('2027-01-01', '2026-12-29', 'Week', 5), false);

    // Month
    assert.equal(isDateInFilter('2026-12-31', '2026-12-01', 'Month'), true);
    assert.equal(isDateInFilter('2027-01-01', '2026-12-01', 'Month'), false);

    // Year
    assert.equal(isDateInFilter('2026-01-01', '2026-12-01', 'Year'), true);
    assert.equal(isDateInFilter('2025-12-31', '2026-12-01', 'Year'), false);

    // All
    assert.equal(isDateInFilter('2021-02-01', '2026-12-01', 'All'), true);
    assert.equal(isDateInFilter('invalid-date', '2026-12-01', 'Day'), false);
  });

  test('getAvailableDayCountForTimeframe computes Mon-Fri weekdays with >= 1 fallback on weekend-only rows', () => {
    assert.equal(getAvailableDayCountForTimeframe('Day', '2026-12-10'), 1);
    assert.equal(getAvailableDayCountForTimeframe('Week', '2026-12-02', 1), 4);
    assert.equal(getAvailableDayCountForTimeframe('Week', '2026-12-10', 2), 5);
    // Aug 1-2, 2026 is Sat-Sun (0 weekdays -> falls back to calendarDays=2 >= 1)
    assert.equal(getAvailableDayCountForTimeframe('Week', '2026-08-01', 1), 2);
    // Aug 31, 2026 is Monday -> 1 weekday
    assert.equal(getAvailableDayCountForTimeframe('Week', '2026-08-31', 6), 1);

    assert.equal(getAvailableDayCountForTimeframe('Month', '2026-12-01'), 23);
    assert.equal(getAvailableDayCountForTimeframe('Month', '2027-02-01'), 20);
    assert.equal(getAvailableDayCountForTimeframe('Year', '2026-12-01'), 250);
    assert.equal(getAvailableDayCountForTimeframe('All', '2026-12-01'), 250);
  });

  test('formatTimeFilterPeriodLabel formats All, Year, Month, Day, Week, and single-day W6', () => {
    assert.equal(formatTimeFilterPeriodLabel('All', '2026-12-10'), 'All Time');
    assert.equal(formatTimeFilterPeriodLabel('Year', '2026-12-10'), '2026');
    assert.equal(formatTimeFilterPeriodLabel('Month', '2026-12-10'), 'Dec 2026');
    assert.equal(formatTimeFilterPeriodLabel('Day', '2026-12-10'), 'Dec 10, 2026');
    assert.equal(formatTimeFilterPeriodLabel('Week', '2026-12-10', 2), 'Week 2 (Dec 7\u201313, 2026)');
    assert.equal(formatTimeFilterPeriodLabel('Week', '2026-08-31', 6), 'Week 6 (Aug 31, 2026)');
  });

  test('filterSurgeriesByHorizon preserves historical dates on ALL and filters relative YYYY-MM-DD horizons locally', () => {
    const today = new Date();
    const tenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 10);
    const hundredDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 100);
    const historicalDate = `${today.getFullYear() - 2}-05-14`;
    const currentYearJan1 = `${today.getFullYear()}-01-01`;

    const surgeries = [
      { id: 'today', date: toLocalYyyyMmDd(today) },
      { id: '10d', date: toLocalYyyyMmDd(tenDaysAgo) },
      { id: '100d', date: toLocalYyyyMmDd(hundredDaysAgo) },
      { id: 'jan1', date: currentYearJan1 },
      { id: 'hist', date: historicalDate }
    ];

    assert.equal(filterSurgeriesByHorizon(surgeries, 'ALL').length, surgeries.length);
    assert.deepEqual(
      filterSurgeriesByHorizon(surgeries, '30D').map((s) => s.id).includes('today'),
      true
    );
    assert.deepEqual(
      filterSurgeriesByHorizon(surgeries, '30D').map((s) => s.id).includes('10d'),
      true
    );
    assert.deepEqual(
      filterSurgeriesByHorizon(surgeries, '30D').map((s) => s.id).includes('100d'),
      false
    );
    assert.deepEqual(
      filterSurgeriesByHorizon(surgeries, '30D').map((s) => s.id).includes('hist'),
      false
    );
    assert.equal(
      filterSurgeriesByHorizon(surgeries, 'YTD').some((s) => s.id === 'jan1'),
      true
    );
    assert.equal(
      filterSurgeriesByHorizon(surgeries, 'YTD').some((s) => s.id === 'hist'),
      false
    );
    assert.deepEqual(filterSurgeriesByHorizon([], '30D'), []);
  });
});

describe('Static wiring checks for calendar-row week filter and Module 11 timeframe integration', () => {
  test('App.jsx configures Monday-start calendar, removes Monday lock, renders week pills, and passes globalTimeframe to Module 11', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');

    assert.ok(appSrc.includes('calendarStartDay={1}'), 'App.jsx must set calendarStartDay={1} on DatePicker');
    assert.equal(/date\.getDay\(\)\s*===\s*1/.test(appSrc), false, 'App.jsx must not hard-lock selection to Mondays');
    assert.ok(appSrc.includes('week-pill-btn'), 'App.jsx must render .week-pill-btn week pills');

    for (const viewTag of [
      '<SurgeonIntelligenceView',
      '<SurgeonFinancialScorecardView',
      '<SurgeonImplantVarianceView'
    ]) {
      const idx = appSrc.indexOf(viewTag);
      assert.notEqual(idx, -1, `${viewTag} missing in App.jsx`);
      const block = appSrc.slice(idx, idx + 450);
      assert.ok(block.includes('globalTimeframe={timeFilter}'), `${viewTag} must receive globalTimeframe={timeFilter}`);
    }
  });

  test('Module 11 views default timeHorizon state to ALL', () => {
    for (const relPath of [
      'src/components/SurgeonIntelligenceView.jsx',
      'src/components/SurgeonFinancialScorecardView.jsx',
      'src/components/SurgeonImplantVarianceView.jsx'
    ]) {
      const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
      assert.ok(
        /useState\(['"]ALL['"]\)/.test(src) && src.includes('const [timeHorizon, setTimeHorizon] = useState(\'ALL\')'),
        `${relPath} must default timeHorizon to 'ALL'`
      );
    }
  });

  test('getTimeframeDateWindow resolves exact inclusive date bounds for Week, Month, Day, Year, All', () => {
    assert.deepEqual(getTimeframeDateWindow('All', '2026-12-10'), { windowStartDate: null, windowEndDate: null });
    assert.deepEqual(getTimeframeDateWindow('Day', '2026-12-10'), { windowStartDate: '2026-12-10', windowEndDate: '2026-12-10' });
    assert.deepEqual(getTimeframeDateWindow('Week', '2026-12-10', 2), { windowStartDate: '2026-12-07', windowEndDate: '2026-12-13' });
    assert.deepEqual(getTimeframeDateWindow('Week', '2026-08-15', 6), { windowStartDate: '2026-08-31', windowEndDate: '2026-08-31' });
    assert.deepEqual(getTimeframeDateWindow('Month', '2026-02-15'), { windowStartDate: '2026-02-01', windowEndDate: '2026-02-28' });
    assert.deepEqual(getTimeframeDateWindow('Year', '2026-07-04'), { windowStartDate: '2026-01-01', windowEndDate: '2026-12-31' });
    assert.equal(formatLocalIsoDate('2026-12-07T23:59:00Z'), '2026-12-07');
  });

  test('buildLiveOrAndBlockUtilization bounds empty-surgery weeks cleanly to windowStartDate..windowEndDate', () => {
    const blocks = [
      { id: 1, date: '2026-11-18', room_name: 'OR 1', surgeon_name: 'Dr. Past Month', start_time: '08:00', end_time: '16:00' },
      { id: 2, date: '2026-12-09', room_name: 'OR 1', surgeon_name: 'Dr. Week Two', start_time: '08:00', end_time: '12:00' },
      { id: 3, date: '2026-12-22', room_name: 'OR 1', surgeon_name: 'Dr. Week Four', start_time: '08:00', end_time: '16:00' }
    ];
    const util = buildLiveOrAndBlockUtilization({
      surgeries: [],
      operatingRooms: [{ id: 1, room_name: 'OR 1', room_number: '1' }],
      orBlockSchedule: blocks,
      windowStartDate: '2026-12-07',
      windowEndDate: '2026-12-13'
    });
    assert.equal(util.surgeonSnapshots.length, 1);
    assert.equal(util.surgeonSnapshots[0].surgeon_name, 'Dr. Week Two');
    assert.equal(util.surgeonSnapshots[0].allocated_block_minutes, 240);
  });

  test('App.jsx syncs DatePicker month changes cleanly, avoids nested hooks in useMemo, and index.css wraps header actions', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('onMonthChange={handleDatePickerMonthChange}'));
    assert.ok(!/executiveOverviewMetrics[\s\S]{0,600}const dailyWeekBuckets = useMemo/.test(appSrc));

    const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    const headerBlock = cssSrc.slice(cssSrc.indexOf('.main-header {'), cssSrc.indexOf('.main-header {') + 450);
    assert.ok(headerBlock.includes('min-height: var(--header-height)'));
    assert.ok(headerBlock.includes('flex-wrap: wrap'));
  });
});
