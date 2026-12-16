const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Parses a date input into a local-midnight Date (`00:00:00.000`) without UTC date-shift.
 * Parses `YYYY-MM-DD` (including ISO datetime prefixes) manually using local calendar fields.
 *
 * @param {string|Date|number|null|undefined} input - Date string, Date instance, or epoch timestamp.
 * @returns {Date|null} Local-midnight Date instance, or `null` if invalid/empty.
 */
export function parseLocalCalendarDate(input) {
  if (input === null || input === undefined || input === '') return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(input.getFullYear(), input.getMonth(), input.getDate(), 0, 0, 0, 0);
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;

    const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      const year = Number(match[1]);
      const monthIndex = Number(match[2]) - 1;
      const day = Number(match[3]);
      if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;

      const candidate = new Date(year, monthIndex, day, 0, 0, 0, 0);
      if (
        candidate.getFullYear() !== year ||
        candidate.getMonth() !== monthIndex ||
        candidate.getDate() !== day
      ) {
        return null;
      }
      return candidate;
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
  }

  if (typeof input === 'number' && Number.isFinite(input)) {
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
  }

  return null;
}

/**
 * Resolves a valid local-midnight anchor date, falling back to today's local date.
 *
 * @param {string|Date|number|null|undefined} dateInput - Candidate date input.
 * @returns {Date} Valid local-midnight Date.
 */
function resolveAnchorDate(dateInput) {
  return parseLocalCalendarDate(dateInput) || parseLocalCalendarDate(new Date());
}

/**
 * Returns the number of calendar days in a given year and 0-based month index.
 *
 * @param {number} year - Full four-digit year.
 * @param {number} monthIndex - Zero-based month index (`0` = Jan .. `11` = Dec).
 * @returns {number} Number of days (`28`..`31`).
 */
export function getDaysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Splits a month into Monday–Sunday calendar-row week buckets (`W1`..`W4`/`W5`/`W6`).
 * Days remain strictly bounded inside the target month (`1..daysInMonth`).
 *
 * @param {string|Date|number|null|undefined} dateInput - Any date within the target month.
 * @returns {Array<{
 *   week: number,
 *   label: string,
 *   fullLabel: string,
 *   shortRange: string,
 *   startDay: number,
 *   endDay: number,
 *   startDate: Date,
 *   endDate: Date,
 *   calendarDays: number,
 *   businessDays: number
 * }>} Ordered calendar-row week buckets for the month.
 */
export function getWeekBucketsForMonth(dateInput) {
  const anchor = resolveAnchorDate(dateInput);
  const year = anchor.getFullYear();
  const monthIndex = anchor.getMonth();
  const daysInMonth = getDaysInMonth(year, monthIndex);
  const firstDay = new Date(year, monthIndex, 1);
  const offsetFromMon = (firstDay.getDay() + 6) % 7;

  const buckets = [];
  let startDay = 1;
  let week = 1;

  while (startDay <= daysInMonth) {
    const endDay = Math.min(daysInMonth, week === 1 ? 7 - offsetFromMon : startDay + 6);
    let businessDays = 0;

    for (let day = startDay; day <= endDay; day += 1) {
      const dow = new Date(year, monthIndex, day).getDay();
      if (dow >= 1 && dow <= 5) businessDays += 1;
    }

    buckets.push({
      week,
      label: `W${week}`,
      fullLabel: `Week ${week}`,
      shortRange: startDay === endDay ? String(startDay) : `${startDay}-${endDay}`,
      startDay,
      endDay,
      startDate: new Date(year, monthIndex, startDay, 0, 0, 0, 0),
      endDate: new Date(year, monthIndex, endDay, 23, 59, 59, 999),
      calendarDays: endDay - startDay + 1,
      businessDays
    });

    startDay = endDay + 1;
    week += 1;
  }

  return buckets;
}

/**
 * Computes the 1-based Monday–Sunday calendar-row week index (`1`..`6`) for a date within its month.
 * Matches the row index produced by `getWeekBucketsForMonth`.
 *
 * @param {string|Date|number|null|undefined} dateInput - Date to locate within its month.
 * @returns {number|null} Calendar-row week index (`1`..`6`), or `null` if `dateInput` is invalid.
 */
export function getWeekOfMonth(dateInput) {
  const parsed = parseLocalCalendarDate(dateInput);
  if (!parsed) return null;

  const firstDay = new Date(parsed.getFullYear(), parsed.getMonth(), 1);
  const offsetFromMon = (firstDay.getDay() + 6) % 7;
  return Math.floor((offsetFromMon + parsed.getDate() - 1) / 7) + 1;
}

/**
 * Clamps a requested week index to `[1, buckets.length]` for the month of `dateInput`.
 * Falls back to `getWeekOfMonth(dateInput) || 1` when `requestedWeek` is null/invalid.
 *
 * @param {string|Date|number|null|undefined} dateInput - Anchor date identifying the month.
 * @param {number|string|null|undefined} requestedWeek - Requested 1-based week index.
 * @returns {number} Clamped 1-based week index within the month's row count.
 */
export function getEffectiveWeekOfMonth(dateInput, requestedWeek) {
  const buckets = getWeekBucketsForMonth(dateInput);
  const fallbackWeek = getWeekOfMonth(dateInput) || 1;
  const isValidNumeric =
    requestedWeek !== null &&
    requestedWeek !== undefined &&
    requestedWeek !== '' &&
    typeof requestedWeek !== 'boolean' &&
    Number.isFinite(Number(requestedWeek));

  const rawWeek = isValidNumeric ? Math.trunc(Number(requestedWeek)) : fallbackWeek;
  return Math.min(buckets.length, Math.max(1, rawWeek));
}

/**
 * Returns the clamped Monday–Sunday calendar-row bucket for `dateInput` and `requestedWeek`.
 *
 * @param {string|Date|number|null|undefined} dateInput - Anchor date identifying the month.
 * @param {number|string|null|undefined} requestedWeek - Requested 1-based week index.
 * @returns {{
 *   week: number,
 *   label: string,
 *   fullLabel: string,
 *   shortRange: string,
 *   startDay: number,
 *   endDay: number,
 *   startDate: Date,
 *   endDate: Date,
 *   calendarDays: number,
 *   businessDays: number
 * }} Active calendar-row week bucket.
 */
export function getWeekOfMonthRange(dateInput, requestedWeek) {
  const buckets = getWeekBucketsForMonth(dateInput);
  const effectiveWeek = getEffectiveWeekOfMonth(dateInput, requestedWeek);
  return buckets[effectiveWeek - 1];
}

/**
 * Evaluates whether a surgery/case date falls within the active global timeframe filter.
 *
 * @param {string|Date|number|null|undefined} surgDateStr - Surgery/case date value.
 * @param {string|Date|number|null|undefined} filterDate - Active calendar anchor date.
 * @param {'Day'|'Week'|'Month'|'Year'|'All'} timeFilter - Global timeframe mode.
 * @param {number|null} [selectedWeek=null] - Optional explicit week-of-month index (`1`..`6`) for `'Week'`.
 * @returns {boolean} `true` if the date matches the filter window.
 */
export function isDateInFilter(surgDateStr, filterDate, timeFilter, selectedWeek = null) {
  if (!timeFilter || timeFilter === 'All') return true;

  const sDate = parseLocalCalendarDate(surgDateStr);
  if (!sDate) return false;

  const fDate = resolveAnchorDate(filterDate);

  switch (timeFilter) {
    case 'Day':
      return (
        sDate.getFullYear() === fDate.getFullYear() &&
        sDate.getMonth() === fDate.getMonth() &&
        sDate.getDate() === fDate.getDate()
      );
    case 'Month':
      return (
        sDate.getFullYear() === fDate.getFullYear() &&
        sDate.getMonth() === fDate.getMonth()
      );
    case 'Year':
      return sDate.getFullYear() === fDate.getFullYear();
    case 'Week': {
      if (
        sDate.getFullYear() !== fDate.getFullYear() ||
        sDate.getMonth() !== fDate.getMonth()
      ) {
        return false;
      }
      const range = getWeekOfMonthRange(fDate, selectedWeek ?? getWeekOfMonth(fDate));
      const day = sDate.getDate();
      return day >= range.startDay && day <= range.endDay;
    }
    default:
      return true;
  }
}

/**
 * Formats a Date as a local calendar `YYYY-MM-DD` string.
 *
 * @param {string|Date|number|null|undefined} dateInput - Candidate date input.
 * @returns {string|null} Formatted `YYYY-MM-DD` string or `null`.
 */
export function formatLocalIsoDate(dateInput) {
  const d = parseLocalCalendarDate(dateInput);
  if (!d) return null;
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Resolves inclusive `[windowStartDate, windowEndDate]` (`YYYY-MM-DD`) bounds for the active timeframe.
 *
 * @param {'Day'|'Week'|'Month'|'Year'|'All'} timeFilter - Global timeframe mode.
 * @param {string|Date|number|null|undefined} filterDate - Active calendar anchor date.
 * @param {number|null} [selectedWeek=null] - Optional explicit week-of-month index (`1`..`6`) for `'Week'`.
 * @returns {{ windowStartDate: string|null, windowEndDate: string|null }} Bounded ISO date window.
 */
export function getTimeframeDateWindow(timeFilter, filterDate, selectedWeek = null) {
  if (!timeFilter || timeFilter === 'All') {
    return { windowStartDate: null, windowEndDate: null };
  }

  const fDate = resolveAnchorDate(filterDate);
  const year = fDate.getFullYear();
  const monthIndex = fDate.getMonth();

  switch (timeFilter) {
    case 'Day': {
      const iso = formatLocalIsoDate(fDate);
      return { windowStartDate: iso, windowEndDate: iso };
    }
    case 'Week': {
      const range = getWeekOfMonthRange(fDate, selectedWeek ?? getWeekOfMonth(fDate));
      return {
        windowStartDate: formatLocalIsoDate(range.startDate),
        windowEndDate: formatLocalIsoDate(range.endDate)
      };
    }
    case 'Month': {
      const days = getDaysInMonth(year, monthIndex);
      return {
        windowStartDate: formatLocalIsoDate(new Date(year, monthIndex, 1)),
        windowEndDate: formatLocalIsoDate(new Date(year, monthIndex, days))
      };
    }
    case 'Year':
      return {
        windowStartDate: `${String(year).padStart(4, '0')}-01-01`,
        windowEndDate: `${String(year).padStart(4, '0')}-12-31`
      };
    default:
      return { windowStartDate: null, windowEndDate: null };
  }
}

/**
 * Computes the available operating weekday count for OR capacity scaling across timeframes.
 *
 * @param {'Day'|'Week'|'Month'|'Year'|'All'} timeFilter - Global timeframe mode.
 * @param {string|Date|number|null|undefined} filterDate - Active calendar anchor date.
 * @param {number|null} [selectedWeek=null] - Optional explicit week-of-month index (`1`..`6`) for `'Week'`.
 * @returns {number} Available operating day count (`>= 1`).
 */
export function getAvailableDayCountForTimeframe(timeFilter, filterDate, selectedWeek = null) {
  const fDate = resolveAnchorDate(filterDate);

  switch (timeFilter) {
    case 'Day':
      return 1;
    case 'Week': {
      const range = getWeekOfMonthRange(fDate, selectedWeek ?? getWeekOfMonth(fDate));
      return Math.max(1, range.businessDays || range.calendarDays);
    }
    case 'Month': {
      const buckets = getWeekBucketsForMonth(fDate);
      const weekdays = buckets.reduce((sum, bucket) => sum + bucket.businessDays, 0);
      return Math.max(1, weekdays || 20);
    }
    case 'Year':
    case 'All':
    default:
      return 250;
  }
}

/**
 * Formats a human-readable period label for the active global timeframe and calendar anchor.
 *
 * @param {'Day'|'Week'|'Month'|'Year'|'All'} timeFilter - Global timeframe mode.
 * @param {string|Date|number|null|undefined} filterDate - Active calendar anchor date.
 * @param {number|null} [selectedWeek=null] - Optional explicit week-of-month index (`1`..`6`) for `'Week'`.
 * @returns {string} Formatted label (e.g. `'All Time'`, `'2026'`, `'Dec 2026'`, `'Week 2 (Dec 7–13, 2026)'`, `'Dec 10, 2026'`).
 */
export function formatTimeFilterPeriodLabel(timeFilter, filterDate, selectedWeek = null) {
  if (timeFilter === 'All') return 'All Time';

  const fDate = resolveAnchorDate(filterDate);
  const monthName = MONTH_SHORT_NAMES[fDate.getMonth()];
  const year = fDate.getFullYear();

  switch (timeFilter) {
    case 'Year':
      return String(year);
    case 'Month':
      return `${monthName} ${year}`;
    case 'Day':
      return `${monthName} ${fDate.getDate()}, ${year}`;
    case 'Week': {
      const range = getWeekOfMonthRange(fDate, selectedWeek ?? getWeekOfMonth(fDate));
      if (range.startDay === range.endDay) {
        return `${range.fullLabel} (${monthName} ${range.startDay}, ${year})`;
      }
      return `${range.fullLabel} (${monthName} ${range.startDay}\u2013${range.endDay}, ${year})`;
    }
    default:
      return String(timeFilter || 'All Time');
  }
}

/**
 * Filters surgical records by a relative rolling horizon (`ALL`, `30D`, `90D`, `180D`, `365D`, `YTD`)
 * using local calendar date parsing so `YYYY-MM-DD` strings never shift across UTC boundaries.
 *
 * @param {Array<object>} surgeries - Array of surgical case records with `date`.
 * @param {'ALL'|'30D'|'90D'|'180D'|'365D'|'YTD'|string|null|undefined} timeHorizon - Horizon selector.
 * @param {number} [defaultDays=90] - Fallback window in days when `timeHorizon` is unrecognized.
 * @returns {Array<object>} Filtered surgeries array (returns `surgeries` unmodified for `'ALL'` or falsy horizon).
 */
export function filterSurgeriesByHorizon(surgeries, timeHorizon, defaultDays = 90) {
  if (!Array.isArray(surgeries) || surgeries.length === 0) return [];
  if (!timeHorizon || String(timeHorizon).toUpperCase() === 'ALL') return surgeries;

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const currentYear = todayMidnight.getFullYear();

  if (timeHorizon === 'YTD') {
    return surgeries.filter((s) => {
      const d = parseLocalCalendarDate(s?.date);
      return d !== null && d.getFullYear() === currentYear;
    });
  }

  const daysMap = { '30D': 30, '90D': 90, '180D': 180, '365D': 365 };
  const days = daysMap[timeHorizon] || defaultDays;
  const msWindow = days * 24 * 60 * 60 * 1000;
  const nowMs = todayMidnight.getTime();

  return surgeries.filter((s) => {
    const d = parseLocalCalendarDate(s?.date);
    if (!d) return false;
    return Math.abs(d.getTime() - nowMs) <= msWindow;
  });
}
