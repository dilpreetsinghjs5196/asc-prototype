import { isCancelledSurgery, normalizeDateStr } from '../agentHelpers.js';
import { NOTIFICATION_CATEGORIES } from '../../services/notificationCenterService.js';
import {
  buildSurgeonPattern,
  evaluateCaseAgainstPattern,
  getCaseStartMinutes,
  isCaseForSurgeon,
  isCompletedCase,
  localIsoDate
} from '../../services/surgeonPatternService.js';

const HORIZON_DAYS = 60;

const addDays = (isoDate, days) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return localIsoDate(new Date(y, m - 1, d + days));
};

// Notification dismissals are stored by id, so the id must change when the problem changes.
const fingerprint = (text) => {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
};

const slotOf = (s) => ({ date: normalizeDateStr(s.date), start: getCaseStartMinutes(s) });

/**
 * Check every upcoming case against its surgeon's learned pattern.
 * Returns one notification per surgeon per day. Messages carry no patient data.
 */
export function scanSurgeonSchedule({
  surgeries = [],
  surgeons = [],
  privileges = null,
  previousSlots = new Map(),
  today = localIsoDate(),
  ranAt = new Date().toISOString()
} = {}) {
  const lastDay = addDays(today, HORIZON_DAYS);
  const upcoming = surgeries.filter((s) => {
    const date = normalizeDateStr(s.date);
    return date >= today && date <= lastDay && !isCancelledSurgery(s);
  });

  const alerts = [];
  surgeons.forEach((surgeon) => {
    const cases = upcoming.filter((s) => isCaseForSurgeon(s, surgeon));
    if (cases.length === 0) return;

    const pattern = buildSurgeonPattern({ surgeon, surgeries, asOfDate: today });
    const ownPrivileges = Array.isArray(privileges)
      ? privileges.filter((p) => String(p.surgeon_id) === String(surgeon.id))
      : null;

    const byDate = new Map();
    cases.forEach((s) => {
      const date = normalizeDateStr(s.date);
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(s);
    });

    byDate.forEach((dayCases, date) => {
      const messages = new Set();
      const flaggedIds = new Set();
      let severity = 'info';
      dayCases.filter((s) => !isCompletedCase(s)).forEach((surgery) => {
        evaluateCaseAgainstPattern({
          surgery,
          pattern,
          casesThatDay: dayCases.length,
          privileges: ownPrivileges,
          previousSlot: previousSlots.get(String(surgery.id)) || null
        }).forEach((flag) => {
          messages.add(flag.message);
          flaggedIds.add(surgery.id);
          if (flag.severity === 'warning') severity = 'warning';
        });
      });
      if (messages.size === 0) return;
      alerts.push({
        id: `surgeon-pattern-${surgeon.id}-${date}-${fingerprint([...flaggedIds, ...messages].join('|'))}`,
        category: NOTIFICATION_CATEGORIES.SURGEON_SCHEDULE,
        severity,
        title: `Unexpected Schedule: ${pattern.surgeonName}, ${date}`,
        message: [...messages].join(' '),
        count: flaggedIds.size,
        amount: 0,
        targetTab: 'caselog_scheduling',
        actionLabel: 'Review Schedule',
        agentPipeline: ['surgeonSchedule'],
        surgeryId: flaggedIds.size === 1 ? [...flaggedIds][0] : null,
        createdAt: ranAt
      });
    });
  });

  const rank = { warning: 0, info: 1 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity] || a.id.localeCompare(b.id));
}

/**
 * Active monitor. Rescans when the loaded data changes, when a realtime case event arrives,
 * and on a timer that re-reads upcoming cases, so it keeps working without realtime.
 * Each scan rebuilds the full alert list, so alerts clear once a case is corrected.
 * It only reads data and raises notifications; it never changes the schedule.
 */
export function createSurgeonScheduleAgent({
  onAlerts,
  fetchUpcoming = null,
  fetchPrivileges = null,
  intervalMs = 5 * 60 * 1000,
  debounceMs = 750,
  getToday = () => localIsoDate()
} = {}) {
  let disposed = false;
  let surgeons = [];
  let privileges = null;
  let scanTimer = null;
  let refreshTimer = null;
  let refreshing = false;
  let refreshAgain = false;
  let revision = 0;
  const cases = new Map();
  const lastSlots = new Map();
  const movedFrom = new Map();

  const recordCase = (row) => {
    if (row?.id == null) return;
    const id = String(row.id);
    const merged = { ...(cases.get(id) || {}), ...row };
    cases.set(id, merged);
    const next = slotOf(merged);
    const last = lastSlots.get(id);
    if (last && (last.date !== next.date || last.start !== next.start)) {
      // Keep the original slot across several edits; forget it if the case goes back.
      const origin = movedFrom.get(id) || last;
      if (origin.date === next.date && origin.start === next.start) movedFrom.delete(id);
      else movedFrom.set(id, origin);
    }
    lastSlots.set(id, next);
  };

  const scan = () => {
    if (disposed) return [];
    const alerts = scanSurgeonSchedule({
      surgeries: [...cases.values()],
      surgeons,
      privileges,
      previousSlots: movedFrom,
      today: getToday()
    });
    onAlerts?.(alerts);
    return alerts;
  };

  const scheduleScan = () => {
    if (disposed) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, debounceMs);
  };

  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, debounceMs);
  };

  const removeMissing = (keep, inScope = () => true) => {
    [...cases.entries()].forEach(([id, row]) => {
      if (!keep.has(id) && inScope(row)) cases.delete(id);
    });
  };

  async function refresh() {
    if (disposed) return;
    if (refreshing) {
      refreshAgain = true;
      return;
    }
    refreshing = true;
    const startedAt = revision;
    const today = getToday();
    try {
      const [upcoming, grants] = await Promise.all([
        fetchUpcoming ? fetchUpcoming(today, addDays(today, HORIZON_DAYS)) : null,
        fetchPrivileges ? fetchPrivileges() : null
      ]);
      if (disposed) return;
      if (Array.isArray(grants)) privileges = grants;
      // Skip a read that a newer local or realtime change has overtaken; the next one catches up.
      if (Array.isArray(upcoming) && startedAt === revision) {
        upcoming.forEach(recordCase);
        const lastDay = addDays(today, HORIZON_DAYS);
        removeMissing(new Set(upcoming.map((s) => String(s.id))), (row) => {
          const date = normalizeDateStr(row.date);
          return date >= today && date <= lastDay;
        });
      }
      scan();
    } catch (err) {
      console.warn('Surgeon schedule agent refresh failed:', err?.message || err);
    } finally {
      refreshing = false;
      if (refreshAgain && !disposed) {
        refreshAgain = false;
        scheduleRefresh();
      }
    }
  }

  const interval = setInterval(refresh, intervalMs);

  return {
    /** Replace the working set with the data the app has loaded. */
    setData({ surgeries: nextCases = [], surgeons: nextSurgeons = [] } = {}) {
      if (disposed) return;
      revision += 1;
      surgeons = nextSurgeons;
      nextCases.forEach(recordCase);
      removeMissing(new Set(nextCases.map((s) => String(s.id))));
      scheduleScan();
      // The app's list can be older than realtime changes already seen, so confirm with a fresh read.
      scheduleRefresh();
    },
    handleEvent(event) {
      if (disposed || event?.table !== 'surgeries') return;
      revision += 1;
      const row = event.new;
      const removed = event.eventType === 'DELETE' || row?.deleted_at || row?.is_active === false;
      if (removed) cases.delete(String(row?.id ?? event.old?.id));
      else recordCase(row);
      scheduleScan();
    },
    refresh,
    scan,
    dispose() {
      disposed = true;
      clearTimeout(scanTimer);
      clearTimeout(refreshTimer);
      clearInterval(interval);
    }
  };
}
