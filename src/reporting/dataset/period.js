// Reporting period resolution. Dates of service are facility-local calendar dates (YYYY-MM-DD), so
// periods are resolved as inclusive calendar-date ranges; "today" comes from the facility timezone.
import { todayIso } from '../../utils/financialMetricEngine.js';

const pad = (n) => String(n).padStart(2, '0');
const toIso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (iso) => String(iso).slice(0, 10).split('-').map(Number);
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const addDays = (iso, n) => {
  const [y, m, d] = parts(iso);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return toIso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const PERIOD_TYPES = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'YTD', 'CUSTOM'];

/**
 * @param {object} p { type, anchorDate?, start?, end?, timezone? }
 *   anchorDate defaults to "today" in the facility timezone. WEEKLY is Monday–Sunday.
 */
export function resolvePeriod({ type = 'MONTHLY', anchorDate, start, end, timezone = 'UTC' } = {}) {
  const anchor = (anchorDate || todayIso(timezone)).slice(0, 10);
  const [y, m] = parts(anchor);
  let s; let e; let label;
  switch (type) {
    case 'DAILY': s = anchor; e = anchor; label = anchor; break;
    case 'WEEKLY': {
      const dow = new Date(`${anchor}T00:00:00Z`).getUTCDay();
      s = addDays(anchor, -((dow + 6) % 7)); e = addDays(s, 6); label = `Week of ${s}`; break;
    }
    case 'MONTHLY': s = toIso(y, m, 1); e = toIso(y, m, daysInMonth(y, m)); label = `${MONTHS[m - 1]} ${y}`; break;
    case 'QUARTERLY': {
      const q = Math.floor((m - 1) / 3);
      s = toIso(y, q * 3 + 1, 1); e = toIso(y, q * 3 + 3, daysInMonth(y, q * 3 + 3)); label = `Q${q + 1} ${y}`; break;
    }
    case 'ANNUAL': s = toIso(y, 1, 1); e = toIso(y, 12, 31); label = `${y}`; break;
    case 'YTD': s = toIso(y, 1, 1); e = anchor; label = `${y} year to date (through ${anchor})`; break;
    case 'CUSTOM': {
      if (!start || !end) throw new Error('CUSTOM period requires start and end');
      if (String(start) > String(end)) throw new Error('Period start is after end');
      s = String(start).slice(0, 10); e = String(end).slice(0, 10); label = `${s} to ${e}`; break;
    }
    default: throw new Error(`Unknown period type ${type}`);
  }
  return { type, start: s, end: e, label, timezone, days: daysBetween(s, e) + 1 };
}

export function daysBetween(a, b) {
  const [y1, m1, d1] = parts(a);
  const [y2, m2, d2] = parts(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** The same-length period immediately before `period` (MONTHLY → previous month, etc.). */
export function previousPeriod(period) {
  if (period.type === 'MONTHLY' || period.type === 'QUARTERLY' || period.type === 'ANNUAL') {
    return resolvePeriod({ type: period.type, anchorDate: addDays(period.start, -1), timezone: period.timezone });
  }
  const end = addDays(period.start, -1);
  return resolvePeriod({ type: 'CUSTOM', start: addDays(end, -(period.days - 1)), end, timezone: period.timezone });
}

export const inPeriod = (iso, period) => Boolean(iso) && iso >= period.start && iso <= period.end;
export const monthKey = (iso) => String(iso).slice(0, 7);
export { addDays };
