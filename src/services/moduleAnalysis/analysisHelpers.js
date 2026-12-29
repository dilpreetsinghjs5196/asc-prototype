/**
 * Shared deterministic helpers for In-Depth Module Overview & AI Analysis.
 * Pure browser-safe ES module (zero Node-only imports).
 */
import {
  buildLiveOrAndBlockUtilization,
  buildLiveManagementPnlAndCash,
  buildLiveRcmViewPayloads,
  buildLiveDataQualityAudit,
  normalizeOrRoomLabel
} from '../liveCaseLogAnalyticsService.js';

export const EXCLUDED_UTILITY_TABS = new Set([
  'profile',
  'help',
  'instruction',
  'settings',
  'facility_management',
  'user_management',
  'role_management',
  'audit_logs'
]);

export function clamp(val, min = 0, max = 100) {
  const num = Number(val);
  if (Number.isNaN(num)) return min;
  return Math.max(min, Math.min(max, num));
}

export function roundTo(val, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round((Number(val) || 0) * factor) / factor;
}

export function formatMoney(amount, decimals = 2) {
  const num = Number(amount) || 0;
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })}`;
}

export function getHealthStatus(score) {
  const s = clamp(score);
  if (s >= 82) return { label: 'Optimal', tone: 'emerald', code: 'OPTIMAL' };
  if (s >= 62) return { label: 'Needs Attention', tone: 'amber', code: 'ATTENTION' };
  return { label: 'Critical Risk', tone: 'red', code: 'CRITICAL' };
}

export function buildKpi({ label, value, target = '', delta = '', status = 'neutral', hint = '' }) {
  return { label, value, target, delta, status, hint };
}

export function buildRootCause({ driver, count = 0, sharePct = 0, dollarImpact = 0, severity = 'medium', detail = '', calculation = null }) {
  return {
    driver,
    count: Number(count) || 0,
    sharePct: roundTo(clamp(sharePct, 0, 100), 1),
    dollarImpact: Math.round(Number(dollarImpact) || 0),
    severity,
    detail,
    calculation
  };
}

export function buildOutlier({ entity, metric, value, benchmark, impact = '', severity = 'medium', note = '', calculation = null }) {
  return { entity, metric, value, benchmark, impact, severity, note, calculation };
}

export function buildBenchmark({ metric, current, facilityTarget, industryBenchmark, gapLabel = '', status = 'neutral' }) {
  return { metric, current, facilityTarget, industryBenchmark, gapLabel, status };
}

export function buildRecommendation({
  id,
  priority = 'P1',
  title,
  rationale,
  quantifiedImpact,
  ownerRole = 'ASC Administrator',
  timeframe = 'This Week',
  playbookSteps = [],
  targetTab = null,
  actionLabel = 'Open Module'
}) {
  return {
    id,
    priority,
    title,
    rationale,
    quantifiedImpact,
    ownerRole,
    timeframe,
    playbookSteps: playbookSteps.slice(0, 4),
    action: targetTab ? { label: actionLabel, targetTab } : null
  };
}

/**
 * Extracts normalized operational metrics from live App.jsx context.
 */
export function extractFacilitySnapshot(appContext = {}) {
  const rawSurgeries = Array.isArray(appContext.filteredSurgeries) && appContext.filteredSurgeries.length > 0
    ? appContext.filteredSurgeries
    : (Array.isArray(appContext.surgeries) ? appContext.surgeries : []);

  const allSurgeries = Array.isArray(appContext.surgeries) ? appContext.surgeries : rawSurgeries;
  const surgeons = Array.isArray(appContext.surgeonsList) ? appContext.surgeonsList : [];
  const surgeonRows = Array.isArray(appContext.dynamicSurgeonTableData) ? appContext.dynamicSurgeonTableData : [];
  const patients = Array.isArray(appContext.patients) ? appContext.patients : [];
  const cptCodes = Array.isArray(appContext.cptCodesList) ? appContext.cptCodesList : [];
  const cptRows = Array.isArray(appContext.cptTableData) ? appContext.cptTableData : [];
  const orBlocks = Array.isArray(appContext.orBlocks) ? appContext.orBlocks : [];
  const waitlist = Array.isArray(appContext.waitlist) ? appContext.waitlist : [];
  const staff = Array.isArray(appContext.staffList) ? appContext.staffList : [];
  const otExtraCosts = Array.isArray(appContext.otExtraCosts) ? appContext.otExtraCosts : [];
  const supplyBreakdown = Array.isArray(appContext.supplyBreakdown) ? appContext.supplyBreakdown : [];
  const orPerf = appContext.orPerformanceMetrics || {};
  const fin = appContext.financialMetrics || {};
  const facilityName = appContext.activeFacility?.name || 'Naples Surgery Center';

  const isCancelledCase = (s) => {
    const st = String(s.status || '').toLowerCase();
    return st === 'cancelled' || st === 'canceled' || s.marginType === 'cancelled';
  };
  const cancelled = rawSurgeries.filter(isCancelledCase);
  const completed = rawSurgeries.filter((s) => ['completed', 'billed'].includes(String(s.status || '').toLowerCase()));
  const scheduled = rawSurgeries.filter((s) => String(s.status || '').toLowerCase() === 'scheduled');
  const active = rawSurgeries.filter((s) => !isCancelledCase(s) && String(s.status || '').toLowerCase() !== 'void');

  const now = new Date();
  const todayIso = typeof appContext.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(appContext.todayIso)
    ? appContext.todayIso
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const isFutureScheduledCase = (s) => {
    if (isCancelledCase(s)) return false;
    const st = String(s.status || 'Scheduled').toLowerCase();
    if (st !== 'scheduled') return false;
    const ds = String(s.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(ds) && ds > todayIso;
  };
  const futureScheduled = active.filter(isFutureScheduledCase);
  const pastActive = active.filter((s) => !isFutureScheduledCase(s));

  let totalRevenue = 0;
  let totalSupplies = 0;
  let totalImplants = 0;
  let totalLabor = 0;
  let totalRoom = 0;
  let totalMargin = 0;
  let totalDuration = 0;
  let totalTurnover = 0;
  let turnoverCount = 0;
  let slowTurnoverCount = 0;
  let negativeMarginCount = 0;
  let missingCptCount = 0;
  let missingCostCount = 0;
  let missingPatientCount = 0;
  let highImplantCount = 0;
  const byRoom = {};
  const bySurgeon = {};
  const byCpt = {};

  active.forEach((s) => {
    const rev = Number(s.revenue ?? s.expected_reimbursement ?? 0);
    const sup = Number(s.supplies ?? s.supplies_cost ?? 0);
    const imp = Number(s.implants ?? s.implants_cost ?? 0);
    const lab = Number(s.labor ?? s.actual_labor_cost ?? s.labour_cost ?? 0);
    const rmCost = Number(s.roomCost ?? s.actual_room_cost ?? s.or_room_cost ?? 0);
    const meds = Number(s.medications_cost ?? 0);
    const tray = Number(s.tray_cost ?? 0);
    const directCostTotal = sup + imp + lab + meds + tray;
    const totalLoadedCost = directCostTotal + rmCost;
    const isFuture = isFutureScheduledCase(s);
    const margin = Number.isFinite(Number(s.margin))
      ? Number(s.margin)
      : rev - totalLoadedCost;
    const dur = Number(s.actual_duration_minutes || s.duration_minutes || 60);
    const rawTurn = s.turnover_time;
    const turn = rawTurn !== null && rawTurn !== undefined && rawTurn !== '' && Number.isFinite(Number(rawTurn)) ? Number(rawTurn) : 0;
    const room = normalizeOrRoomLabel(s.or || s.or_room || 'OR 1');
    const doc = String(s.doctor || s.doctor_name || 'Unassigned Surgeon').trim();
    let rawCpt = s.code || '';
    if (!rawCpt && s.cpt_codes) {
      if (Array.isArray(s.cpt_codes)) {
        rawCpt = s.cpt_codes[0] || '';
      } else {
        const str = String(s.cpt_codes).trim();
        if (str.startsWith('[')) {
          try {
            const parsed = JSON.parse(str);
            rawCpt = Array.isArray(parsed) ? (parsed[0] || '') : str;
          } catch {
            rawCpt = str.replace(/[\[\]"']/g, '').split(',')[0] || '';
          }
        } else {
          rawCpt = str.split(',')[0] || '';
        }
      }
    }
    const code = String(rawCpt || 'Unmapped').replace(/[\[\]"']/g, '').trim() || 'Unmapped';

    totalRevenue += rev;
    totalSupplies += sup;
    totalImplants += imp;
    totalLabor += lab;
    totalRoom += rmCost;
    totalMargin += margin;
    totalDuration += dur;
    if (turn > 0) {
      totalTurnover += turn;
      turnoverCount++;
    }

    if (turn > 25) slowTurnoverCount++;
    if (!isFuture) {
      if (margin < 0) negativeMarginCount++;
      if (!s.cpt_codes && !s.code) missingCptCount++;
      if (rev > 0 && directCostTotal === 0) missingCostCount++;
    }
    if (!s.patient_id) missingPatientCount++;
    if (rev > 0 && imp / rev > 0.35) highImplantCount++;

    if (!byRoom[room]) byRoom[room] = { room, cases: 0, mins: 0, turnover: 0, turnoverCount: 0, margin: 0, rev: 0 };
    byRoom[room].cases++;
    byRoom[room].mins += dur;
    if (turn > 0) {
      byRoom[room].turnover += turn;
      byRoom[room].turnoverCount++;
    }
    byRoom[room].margin += margin;
    byRoom[room].rev += rev;

    if (!bySurgeon[doc]) bySurgeon[doc] = { doctor: doc, cases: 0, rev: 0, margin: 0, supplies: 0, implants: 0, mins: 0, turnover: 0, turnoverCount: 0 };
    bySurgeon[doc].cases++;
    bySurgeon[doc].rev += rev;
    bySurgeon[doc].margin += margin;
    bySurgeon[doc].supplies += sup;
    bySurgeon[doc].implants += imp;
    bySurgeon[doc].mins += dur;
    if (turn > 0) {
      bySurgeon[doc].turnover += turn;
      bySurgeon[doc].turnoverCount++;
    }

    if (!byCpt[code]) byCpt[code] = { code, cases: 0, rev: 0, margin: 0, mins: 0, implants: 0 };
    byCpt[code].cases++;
    byCpt[code].rev += rev;
    byCpt[code].margin += margin;
    byCpt[code].mins += dur;
    byCpt[code].implants += imp;
  });

  const activeCount = active.length;
  const avgTurnover = turnoverCount > 0 ? roundTo(totalTurnover / turnoverCount, 1) : Number(orPerf.avgTurnover || 0);
  const avgDuration = activeCount > 0 ? Math.round(totalDuration / activeCount) : 0;
  const marginPct = totalRevenue > 0 ? roundTo((totalMargin / totalRevenue) * 100, 1) : 0;
  const supplyRatioPct = totalRevenue > 0 ? roundTo(((totalSupplies + totalImplants) / totalRevenue) * 100, 1) : 0;
  const totalOrHours = roundTo(totalDuration / 60, 1);
  const marginPerOrHour = totalOrHours > 0 ? Math.round(totalMargin / totalOrHours) : 0;
  const cancelledMargin = cancelled.reduce((acc, c) => acc + Math.abs(Number(c.margin || c.revenue || 2400)), 0);
  const cancellationRate = rawSurgeries.length > 0 ? roundTo((cancelled.length / rawSurgeries.length) * 100, 1) : 0;
  const waitlistMargin = waitlist
    .filter((w) => Number(w.margin || 0) > 0)
    .reduce((acc, w) => acc + Number(w.margin || 0), 0);

  const operatingRooms = Array.isArray(appContext.operatingRooms)
    ? appContext.operatingRooms
    : (Array.isArray(appContext.operatingRoomsList) ? appContext.operatingRoomsList : []);
  const orBlockSchedule = Array.isArray(appContext.orBlockSchedule)
    ? appContext.orBlockSchedule
    : (Array.isArray(appContext.orBlockScheduleList) ? appContext.orBlockScheduleList : orBlocks);
  const blockDefinitions = Array.isArray(appContext.blockDefinitions)
    ? appContext.blockDefinitions
    : (Array.isArray(appContext.orBlockDefinitionsList) ? appContext.orBlockDefinitionsList : []);
  const roomStaffingWindows = Array.isArray(appContext.roomStaffingWindows)
    ? appContext.roomStaffingWindows
    : (Array.isArray(appContext.roomStaffingWindowsList) ? appContext.roomStaffingWindowsList : []);

  let liveOrBlock = null;
  let livePnl = null;
  let liveRcm = null;
  let liveDq = null;
  try {
    liveOrBlock = buildLiveOrAndBlockUtilization({
      surgeries: rawSurgeries,
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      surgeonsList: surgeons,
      windowStartDate: appContext.windowStartDate || null,
      windowEndDate: appContext.windowEndDate || null
    });
  } catch { /* safe fallback */ }
  try { livePnl = buildLiveManagementPnlAndCash(rawSurgeries); } catch { /* safe fallback */ }
  try { liveRcm = buildLiveRcmViewPayloads(rawSurgeries); } catch { /* safe fallback */ }
  try { liveDq = buildLiveDataQualityAudit(rawSurgeries, patients, surgeons, cptCodes, [], { todayIso }); } catch { /* safe fallback */ }

  return {
    facilityName,
    todayIso,
    liveOrBlock,
    livePnl,
    liveRcm,
    liveDq,
    approvedFixedOverhead: Number(appContext.approvedFixedOverhead ?? livePnl?.fixedOverhead ?? 0),
    rawSurgeries,
    allSurgeries,
    active,
    pastActive,
    futureScheduled,
    futureScheduledCount: futureScheduled.length,
    cancelled,
    completed,
    scheduled,
    activeCount,
    totalCases: rawSurgeries.length,
    surgeons,
    surgeonRows,
    patients,
    cptCodes,
    cptRows,
    orBlocks,
    waitlist,
    waitlistMargin,
    staff,
    otExtraCosts,
    supplyBreakdown,
    orPerf,
    fin,
    totalRevenue,
    totalSupplies,
    totalImplants,
    totalLabor,
    totalRoom,
    totalMargin,
    marginPct,
    supplyRatioPct,
    totalOrHours,
    marginPerOrHour,
    avgTurnover,
    avgDuration,
    slowTurnoverCount,
    negativeMarginCount,
    missingCptCount,
    missingCostCount,
    missingPatientCount,
    highImplantCount,
    cancelledMargin,
    cancellationRate,
    roomStats: Object.values(byRoom).sort((a, b) => b.cases - a.cases),
    surgeonStats: Object.values(bySurgeon).sort((a, b) => b.margin - a.margin),
    cptStats: Object.values(byCpt).sort((a, b) => b.cases - a.cases)
  };
}
