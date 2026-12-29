/**
 * Pure, zero-dependency, timezone-safe US Federal Holiday Calculator (5 U.S.C. § 6103).
 *
 * Covers all 11 US Federal Holidays with actual and observed Fri/Mon dates
 * (including cross-year edge case when Jan 1 of year+1 falls on Saturday → observed Dec 31 of year).
 * All date operations use YYYY-MM-DD strings and UTC noon Date objects to avoid UTC-shift bugs.
 */

export const US_FEDERAL_HOLIDAYS = [
  { key: 'new_years_day', name: "New Year's Day", shortName: "New Year's", month: 1, day: 1, isFixed: true },
  { key: 'mlk_day', name: 'Martin Luther King Jr. Day', shortName: 'MLK Day', month: 1, weekday: 1, nth: 3, isFixed: false },
  { key: 'presidents_day', name: "Presidents' Day (Washington's Birthday)", shortName: "Presidents' Day", month: 2, weekday: 1, nth: 3, isFixed: false },
  { key: 'memorial_day', name: 'Memorial Day', shortName: 'Memorial Day', month: 5, weekday: 1, nth: -1, isFixed: false },
  { key: 'juneteenth', name: 'Juneteenth National Independence Day', shortName: 'Juneteenth', month: 6, day: 19, isFixed: true },
  { key: 'independence_day', name: 'Independence Day', shortName: 'July 4th', month: 7, day: 4, isFixed: true },
  { key: 'labor_day', name: 'Labor Day', shortName: 'Labor Day', month: 9, weekday: 1, nth: 1, isFixed: false },
  { key: 'columbus_day', name: "Columbus Day / Indigenous Peoples' Day", shortName: 'Columbus Day', month: 10, weekday: 1, nth: 2, isFixed: false },
  { key: 'veterans_day', name: 'Veterans Day', shortName: 'Veterans Day', month: 11, day: 11, isFixed: true },
  { key: 'thanksgiving_day', name: 'Thanksgiving Day', shortName: 'Thanksgiving', month: 11, weekday: 4, nth: 4, isFixed: false },
  { key: 'christmas_day', name: 'Christmas Day', shortName: 'Christmas', month: 12, day: 25, isFixed: true }
];

const HOLIDAY_NAME_ALIASES = [
  { key: 'new_years_day', rx: /new\s+year'?s?(?:\s+day)?/i },
  { key: 'mlk_day', rx: /\bmlk\b|martin\s+luther\s+king/i },
  { key: 'presidents_day', rx: /president'?s?\s+day|washington'?s?\s+birthday/i },
  { key: 'memorial_day', rx: /memorial\s+day/i },
  { key: 'juneteenth', rx: /juneteenth/i },
  { key: 'independence_day', rx: /independence\s+day|july\s*4(?:th)?|4th\s+of\s+july|fourth\s+of\s+july/i },
  { key: 'labor_day', rx: /labor\s+day/i },
  { key: 'columbus_day', rx: /columbus\s+day|indigenous\s+peoples'?\s+day/i },
  { key: 'veterans_day', rx: /veteran'?s?\s+day/i },
  { key: 'thanksgiving_day', rx: /thanksgiving/i },
  { key: 'christmas_day', rx: /christmas|\bxmas\b/i }
];

const pad2 = (n) => String(n).padStart(2, '0');
const toIso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

const addDaysIso = (iso, delta) => {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
};

const nthWeekdayOfMonth = (year, month, targetDow, nth) => {
  if (nth > 0) {
    const firstDow = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
    const offset = (targetDow - firstDow + 7) % 7;
    return toIso(year, month, 1 + offset + (nth - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month - 1, lastDay, 12)).getUTCDay();
  const back = (lastDow - targetDow + 7) % 7;
  return toIso(year, month, lastDay - back);
};

const computeObservedDate = (isoDate) => {
  const dow = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  if (dow === 6) return addDaysIso(isoDate, -1); // Saturday → Friday
  if (dow === 0) return addDaysIso(isoDate, 1);  // Sunday → Monday
  return isoDate;
};

const YEAR_CACHE = new Map();

/**
 * Returns all US Federal Holidays (actual + observed dates) falling in `year`,
 * including cross-year observed New Year's Day (Dec 31 when Jan 1 of year+1 is Saturday).
 */
export function getUsHolidaysForYear(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1970 || y > 2200) return [];
  if (YEAR_CACHE.has(y)) return YEAR_CACHE.get(y);

  const list = US_FEDERAL_HOLIDAYS.map((def) => {
    const actualDate = def.isFixed
      ? toIso(y, def.month, def.day)
      : nthWeekdayOfMonth(y, def.month, def.weekday, def.nth);
    const observedDate = computeObservedDate(actualDate);
    return {
      key: def.key,
      name: def.name,
      shortName: def.shortName,
      date: actualDate,
      actualDate,
      observedDate,
      isObservedDifferent: observedDate !== actualDate,
      isFixed: def.isFixed
    };
  });

  // Cross-year edge case: New Year's Day of (y + 1) observed on Dec 31 of y when Jan 1 is Saturday
  const nextNewYears = toIso(y + 1, 1, 1);
  const nextObserved = computeObservedDate(nextNewYears);
  if (nextObserved.startsWith(`${y}-`)) {
    list.push({
      key: 'new_years_day',
      name: `New Year's Day ${y + 1} (Observed)`,
      shortName: "New Year's (Obs.)",
      date: nextObserved,
      actualDate: nextNewYears,
      observedDate: nextObserved,
      isObservedDifferent: true,
      isFixed: true
    });
  }

  list.sort((a, b) => a.observedDate.localeCompare(b.observedDate));
  YEAR_CACHE.set(y, list);
  return list;
}

/**
 * Looks up whether `isoDate` (YYYY-MM-DD) is an actual or observed US Federal Holiday.
 */
export function getUsHolidayInfo(isoDate, { includeObserved = true } = {}) {
  const clean = String(isoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const year = Number(clean.slice(0, 4));
  const holidays = getUsHolidaysForYear(year);

  for (const h of holidays) {
    const isActual = h.actualDate === clean;
    const isObserved = h.observedDate === clean && h.observedDate !== h.actualDate;
    if (isActual) {
      return {
        ...h,
        matchedDate: clean,
        isActual: true,
        isObserved: false,
        label: h.name
      };
    }
    if (includeObserved && isObserved) {
      return {
        ...h,
        matchedDate: clean,
        isActual: false,
        isObserved: true,
        label: h.name.includes('(Observed)') ? h.name : `${h.name} (Observed)`
      };
    }
  }
  return null;
}

export function isUsHoliday(isoDate, options = {}) {
  return Boolean(getUsHolidayInfo(isoDate, options));
}

/**
 * Returns all actual/observed US holiday dates falling within [startIso, endIso] inclusive.
 */
export function getUsHolidaysInRange(startIso, endIso) {
  const s = String(startIso || '').slice(0, 10);
  const e = String(endIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e) || s > e) return [];
  const startYear = Number(s.slice(0, 4));
  const endYear = Number(e.slice(0, 4));
  const results = [];
  for (let y = startYear; y <= endYear; y += 1) {
    for (const h of getUsHolidaysForYear(y)) {
      if (h.actualDate >= s && h.actualDate <= e) {
        results.push({ ...h, matchedDate: h.actualDate, isActual: true, isObserved: false, label: h.name });
      } else if (h.observedDate >= s && h.observedDate <= e && h.observedDate !== h.actualDate) {
        results.push({
          ...h,
          matchedDate: h.observedDate,
          isActual: false,
          isObserved: true,
          label: h.name.includes('(Observed)') ? h.name : `${h.name} (Observed)`
        });
      }
    }
  }
  results.sort((a, b) => a.matchedDate.localeCompare(b.matchedDate));
  return results;
}

export function getUpcomingUsHolidays(fromIso, daysAhead = 60) {
  const clean = String(fromIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return [];
  const endIso = addDaysIso(clean, Math.max(0, Number(daysAhead) || 60));
  return getUsHolidaysInRange(clean, endIso);
}

/**
 * Matches a holiday name mentioned in natural language text (e.g., "Thanksgiving", "July 4th").
 */
export function findUsHolidayByNameOrMonth(text = '', year = new Date().getFullYear()) {
  const q = String(text || '');
  if (!q) return null;
  const yrMatch = q.match(/\b(20\d{2})\b/);
  const targetYear = yrMatch ? Number(yrMatch[1]) : Number(year);
  const holidays = getUsHolidaysForYear(targetYear);
  for (const alias of HOLIDAY_NAME_ALIASES) {
    if (alias.rx.test(q)) {
      return holidays.find((h) => h.key === alias.key) || null;
    }
  }
  return null;
}

/**
 * Compact Zero-PHI US Federal Holiday context block injected into Assistant SHA prompts/memory.
 */
export function buildUsHolidayContextBlock(todayIso, { daysAhead = 60 } = {}) {
  const cleanToday = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || '').slice(0, 10))
    ? String(todayIso).slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const year = Number(cleanToday.slice(0, 4));
  const todayHoliday = getUsHolidayInfo(cleanToday);
  const upcoming = getUpcomingUsHolidays(cleanToday, daysAhead);
  const fullYear = getUsHolidaysForYear(year)
    .map((h) => `${h.shortName}: ${h.actualDate}${h.isObservedDifferent ? ` (obs ${h.observedDate})` : ''}`)
    .join(' | ');

  return [
    `--- US FEDERAL HOLIDAY MEMORY (${year}, 5 U.S.C. § 6103 — ZERO-PHI) ---`,
    todayHoliday
      ? `TODAY (${cleanToday}) IS A US FEDERAL HOLIDAY: ${todayHoliday.label}.`
      : `Today (${cleanToday}): Not a US Federal Holiday.`,
    upcoming.length > 0
      ? `Upcoming (next ${daysAhead}d): ${upcoming.map((h) => `${h.label} on ${h.matchedDate}`).join('; ')}.`
      : `Upcoming (next ${daysAhead}d): None.`,
    `${year} Full Calendar: ${fullYear}.`
  ].join('\n');
}
