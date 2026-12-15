import {
  extractSurgeryCptCodes,
  formatMinutesTo24h,
  isCancelledSurgery,
  normalizeDateStr,
  normalizeText,
  parseTimeToMinutes
} from '../agents/agentHelpers.js';

/**
 * Surgeon pattern ("DNA") service.
 *
 * Learns each surgeon's normal working pattern from past cases (usual start window,
 * weekdays, cases per day, time per procedure) and compares new or changed cases to it.
 * Every result is advisory: nothing here blocks a booking.
 */

// Fewer past cases than this is not enough evidence to call anything "unusual".
export const MIN_PATTERN_CASES = 10;
// Fewer completed cases of the same procedure than this is not used to suggest a duration.
export const MIN_DURATION_CASES = 3;

const NOON = 12 * 60;
const NEARBY_MINUTES = 60;
const RARE_SHARE = 0.05;
const HABIT_SHARE = 0.9;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COMPLETED_STATUSES = new Set(['completed', 'billed', 'posted', 'closed', 'performed']);

export const PATTERN_FLAGS = {
  UNUSUAL_TIME: 'UNUSUAL_TIME',
  UNUSUAL_DAY: 'UNUSUAL_DAY',
  HEAVY_DAY: 'HEAVY_DAY',
  NEW_PROCEDURE: 'NEW_PROCEDURE',
  NO_PRIVILEGE: 'NO_PRIVILEGE',
  HALF_DAY_MOVE: 'HALF_DAY_MOVE'
};

export const localIsoDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const isCompletedCase = (s) =>
  COMPLETED_STATUSES.has(String(s?.status || '').trim().toLowerCase());

export const getCaseStartMinutes = (s) =>
  parseTimeToMinutes(s?.start_time || s?.startTime || s?.scheduled_start_time);

const getWeekday = (isoDate) => {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d).getDay() : null;
};

// Word order varies between "Dr. Last First" and "First Last", so compare sorted words.
const nameKey = (name) =>
  normalizeText(name)
    .replace(/^dr\.?\s*/, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ');

const surgeonNameKey = (surgeon) => {
  const first = surgeon?.firstname || surgeon?.first_name || '';
  const last = surgeon?.lastname || surgeon?.last_name || '';
  return nameKey(`${first} ${last}`.trim() || surgeon?.name || '');
};

export const getSurgeonDisplayName = (surgeon) => {
  const full = `${surgeon?.firstname || surgeon?.first_name || ''} ${surgeon?.lastname || surgeon?.last_name || ''}`.trim();
  const name = full || String(surgeon?.name || '').trim() || `Surgeon #${surgeon?.id}`;
  return /^(dr\.?\s|surgeon #)/i.test(name) ? name : `Dr. ${name}`;
};

export const isCaseForSurgeon = (surgery, surgeon) => {
  if (!surgery || !surgeon) return false;
  if (surgery.surgeon_id != null && surgeon.id != null) {
    return String(surgery.surgeon_id) === String(surgeon.id);
  }
  const key = surgeonNameKey(surgeon);
  return Boolean(key) && nameKey(surgery.doctor_name || surgery.doctorName || surgery.surgeon_name) === key;
};

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const procedureKey = (codes = []) => [...new Set(codes.map(String))].sort().join('+');

/** Build one surgeon's pattern from cases dated before `asOfDate` (default: today). */
export function buildSurgeonPattern({ surgeon, surgeries = [], asOfDate = localIsoDate(), excludeSurgeryId = null } = {}) {
  const past = (Array.isArray(surgeries) ? surgeries : []).filter((s) => {
    if (!isCaseForSurgeon(s, surgeon) || isCancelledSurgery(s)) return false;
    if (excludeSurgeryId != null && String(s.id) === String(excludeSurgeryId)) return false;
    const date = normalizeDateStr(s.date);
    return Boolean(date) && date < asOfDate;
  });

  const starts = [];
  const weekdayCounts = Array(7).fill(0);
  const casesByDate = new Map();
  const cptCounts = new Map();
  const durationsByProcedure = new Map();

  past.forEach((s) => {
    const date = normalizeDateStr(s.date);
    const start = getCaseStartMinutes(s);
    if (start != null) starts.push(start);
    const weekday = getWeekday(date);
    if (weekday != null) weekdayCounts[weekday] += 1;
    casesByDate.set(date, (casesByDate.get(date) || 0) + 1);

    const codes = extractSurgeryCptCodes(s);
    codes.forEach((c) => cptCounts.set(c, (cptCounts.get(c) || 0) + 1));

    const actual = Number(s.actual_duration_minutes ?? s.actual_duration);
    if (codes.length > 0 && isCompletedCase(s) && Number.isFinite(actual) && actual > 0) {
      const key = procedureKey(codes);
      if (!durationsByProcedure.has(key)) durationsByProcedure.set(key, []);
      durationsByProcedure.get(key).push(actual);
    }
  });

  starts.sort((a, b) => a - b);
  const dayLoads = [...casesByDate.values()];
  const morning = starts.filter((m) => m < NOON).length;

  return {
    surgeonId: surgeon?.id ?? null,
    surgeonName: getSurgeonDisplayName(surgeon),
    caseCount: past.length,
    hasEnoughHistory: past.length >= MIN_PATTERN_CASES,
    starts,
    usualStart: starts.length ? percentile(starts, 0.1) : null,
    usualEnd: starts.length ? percentile(starts, 0.9) : null,
    morningShare: starts.length ? morning / starts.length : null,
    weekdayCounts,
    usualDays: WEEKDAYS.filter((_, i) => past.length > 0 && weekdayCounts[i] / past.length >= 0.1),
    daysWorked: dayLoads.length,
    avgCasesPerDay: dayLoads.length ? Math.round((past.length / dayLoads.length) * 10) / 10 : 0,
    maxCasesPerDay: dayLoads.length ? Math.max(...dayLoads) : 0,
    cptCounts,
    durationsByProcedure,
    procedures: [...cptCounts.entries()]
      .map(([code, cases]) => {
        const durations = durationsByProcedure.get(code) || [];
        return { code, cases, timedCases: durations.length, medianMinutes: durations.length ? median(durations) : null };
      })
      .sort((a, b) => b.cases - a.cases)
  };
}

/**
 * Typical time for exactly this procedure (or combination) by this surgeon.
 * Returns null when there are too few completed cases with a recorded actual time.
 */
export function suggestDurationFromPattern(pattern, codes = []) {
  const key = procedureKey(codes);
  const durations = key ? pattern?.durationsByProcedure?.get(key) || [] : [];
  if (durations.length < MIN_DURATION_CASES) return null;
  return { minutes: median(durations), sampleSize: durations.length };
}

const isPrivilegeActive = (p, date) => {
  if (p.is_active === false) return false;
  const status = normalizeText(p.privilege_status || 'active');
  if (!['active', 'provisional'].includes(status)) return false;
  if (p.effective_date && normalizeDateStr(p.effective_date) > date) return false;
  return !(p.expiration_date && normalizeDateStr(p.expiration_date) < date);
};

/**
 * CPT codes on the case without an active privilege.
 * Returns [] when privileges cannot be judged: none recorded for the surgeon, or any active
 * one is granted by procedure group, which cannot be matched to a single CPT code.
 */
export function findUnprivilegedCodes({ codes = [], privileges, date = localIsoDate() }) {
  if (!Array.isArray(privileges) || privileges.length === 0) return [];
  const active = privileges.filter((p) => isPrivilegeActive(p, date));
  const codeOf = (p) => p.cpt_codes?.code ?? p.cpt_code ?? null;
  if (active.some((p) => codeOf(p) == null)) return [];
  const granted = new Set(active.map((p) => String(codeOf(p))));
  return codes.filter((c) => !granted.has(String(c)));
}

/** Compare one case with the surgeon's pattern. Returns [{ type, severity, message }]. */
export function evaluateCaseAgainstPattern({ surgery, pattern, casesThatDay = 0, privileges = null, previousSlot = null }) {
  const flags = [];
  const date = normalizeDateStr(surgery?.date);
  const start = getCaseStartMinutes(surgery);
  const codes = extractSurgeryCptCodes(surgery);
  const at = start != null ? formatMinutesTo24h(start) : null;

  const moved = previousSlot && previousSlot.start != null && start != null &&
    (previousSlot.start !== start || previousSlot.date !== date);
  const movedText = moved
    ? ` Moved from ${previousSlot.date !== date ? `${previousSlot.date} ` : ''}${formatMinutesTo24h(previousSlot.start)}.`
    : '';

  const missing = findUnprivilegedCodes({ codes, privileges, date });
  if (missing.length > 0) {
    flags.push({
      type: PATTERN_FLAGS.NO_PRIVILEGE,
      severity: 'warning',
      message: `No active privilege on file for CPT ${missing.join(', ')}.`
    });
  }

  if (!pattern?.hasEnoughHistory) {
    if (moved && (previousSlot.start < NOON) !== (start < NOON)) {
      flags.push({
        type: PATTERN_FLAGS.HALF_DAY_MOVE,
        severity: 'info',
        message: `Case now starts in the ${start < NOON ? 'morning' : 'afternoon'} (${at}).${movedText} Too few past cases (${pattern?.caseCount || 0}) to know the usual hours.`
      });
    }
    return flags;
  }

  if (start != null && pattern.starts.length >= MIN_PATTERN_CASES) {
    const total = pattern.starts.length;
    const nearby = pattern.starts.filter((m) => Math.abs(m - start) <= NEARBY_MINUTES).length;
    const sameHalfShare = start < NOON ? pattern.morningShare : 1 - pattern.morningShare;
    const wrongHalf = sameHalfShare <= 1 - HABIT_SHARE + 1e-9;
    if (nearby / total <= RARE_SHARE || wrongHalf) {
      const habit = wrongHalf ? `${start < NOON ? 'afternoon' : 'morning'} ` : '';
      flags.push({
        type: PATTERN_FLAGS.UNUSUAL_TIME,
        severity: 'warning',
        message: `Case at ${at} is outside the usual ${habit}hours (normally starts ${formatMinutesTo24h(pattern.usualStart)}–${formatMinutesTo24h(pattern.usualEnd)}; ${nearby} of ${total} past cases started near this time).${movedText}`
      });
    }
  }

  const weekday = date ? getWeekday(date) : null;
  if (weekday != null && pattern.weekdayCounts[weekday] / pattern.caseCount <= RARE_SHARE) {
    flags.push({
      type: PATTERN_FLAGS.UNUSUAL_DAY,
      severity: 'warning',
      message: `${WEEKDAYS[weekday]} is not a usual day (${pattern.weekdayCounts[weekday]} of ${pattern.caseCount} past cases).`
    });
  }

  if (casesThatDay > pattern.maxCasesPerDay) {
    flags.push({
      type: PATTERN_FLAGS.HEAVY_DAY,
      severity: 'info',
      message: `${casesThatDay} cases that day; the busiest past day had ${pattern.maxCasesPerDay}.`
    });
  }

  const newCodes = codes.filter((c) => !pattern.cptCounts.has(c));
  if (newCodes.length > 0) {
    flags.push({
      type: PATTERN_FLAGS.NEW_PROCEDURE,
      severity: 'info',
      message: `First recorded case of CPT ${newCodes.join(', ')} for this surgeon.`
    });
  }

  return flags;
}
