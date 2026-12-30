/**
 * Unified Module Action Summary & Schedule-Time Optimization Engine.
 *
 * Powers plain-English summary pages for all 8 customer-facing navigation modules,
 * surfacing concrete actions (including exact surgery time shifts, room consolidations,
 * overrun moves, turnover reductions, and past-date RCM/supply recoveries).
 *
 * Strict guarantees:
 *  - Zero-PHI: never outputs patient names, MRNs, SSNs, DOBs, emails, or phone numbers.
 *  - Future-date safe: excludes future scheduled surgeries (date > todayIso) from billing/leakage counts.
 *  - NaN-free empty handling: returns neutral/no_activity summaries with null healthScore on zero cases.
 *  - Conservative upside math: avoids double-counting overlapping idle OR & unused block opportunity.
 *  - Verified routes: every targetTab and childPagesGuide tabId is a primary tab in NAVIGATION_GROUPS.
 */

import { NAVIGATION_GROUPS } from '../data/navigationConfig.js';
import { getUpcomingUsHolidays } from '../utils/usHolidays.js';
import {
  buildLiveOrAndBlockUtilization,
  buildLiveEnterpriseReports,
  buildLiveManagementPnlAndCash,
  buildLiveRcmViewPayloads,
  buildLiveDecisionActions,
  buildLiveDataQualityAudit,
  normalizeOrRoomLabel,
  parseTimeToMinutes,
  getCaseCptCodes,
  getCaseNetRevenue,
  getCaseDurationMins,
  isSurgeonHidden
} from './liveCaseLogAnalyticsService.js';
import { buildOptimizationRecommendations } from './assistantOptimizationService.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';

export const MODULE_SUMMARY_IDS = [
  'executive_overview',
  'surgical_operations',
  'surgeons_workforce',
  'financial_intelligence',
  'billing_collections',
  'contracts_supplies',
  'reports_analytics',
  'data_settings'
];

const DEFAULT_SHIFT_START_MINS = 420; // 07:00
const DEFAULT_SHIFT_END_MINS = 960;   // 16:00
const DEFAULT_CONSOLIDATION_MAX_MINS = 480; // 8 hrs (safe buffer inside 7-4 shift)
const DEFAULT_IDLE_GAP_THRESHOLD_MINS = 45;
const DEFAULT_TURNOVER_TARGET_MINS = 25;
const DEFAULT_ESTIMATED_OR_HOUR_VALUE = 1500;
const DEFAULT_ESTIMATED_STAFFED_ROOM_DAY_COST = 2400;

const round1 = (n) => {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num * 10) / 10 : 0;
};

const round2 = (n) => {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
};

const toNum = (n) => {
  const num = Number(n);
  return Number.isFinite(num) ? num : 0;
};

const clampScore = (n) => Math.max(0, Math.min(100, Math.round(toNum(n))));

const fmtUsd = (n, decimals = 0) => {
  const val = toNum(n);
  const abs = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  return val < 0 ? `-$${abs}` : `$${abs}`;
};

const fmtPct = (n) => `${round1(n)}%`;

const fmtHours = (mins) => `${round1(toNum(mins) / 60)}h`;

const localIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const cleanPhiText = (val) => deidentifyTextForAI(String(val ?? '')).replace(/\s+/g, ' ').trim();

const isCancelledOrVoid = (s) => {
  const st = String(s?.status || '').toLowerCase().trim();
  return (
    st === 'cancelled' ||
    st === 'canceled' ||
    st === 'void' ||
    Boolean(s?.cancelled_at) ||
    Boolean(s?.deleted_at) ||
    s?.marginType === 'cancelled'
  );
};

const getRecordedTurnoverMins = (s) => {
  const raw = s?.turnover_time ?? s?.turnover_minutes ?? s?.actual_turnover_minutes;
  if (raw === null || raw === undefined || raw === '') return 0;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const getCaseDateIso = (s) => {
  const ds = String(s?.date || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ds) ? ds : '';
};

const isFutureDate = (dateIso, todayIso) => (
  /^\d{4}-\d{2}-\d{2}$/.test(dateIso) && dateIso > todayIso
);

const classifyDateHorizon = (dateIso, todayIso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return 'ACTION_NOW';
  if (dateIso === todayIso) return 'TODAY';
  if (dateIso > todayIso) return 'UPCOMING';
  return 'PAST';
};

const HORIZON_RANK = {
  TODAY: 0,
  UPCOMING: 1,
  PREDICTIVE: 2,
  ACTION_NOW: 3,
  PAST: 4
};

const getCaseRevenueSafe = (s) => {
  const exp = toNum(s?.expected_reimbursement ?? s?.reimbursement);
  if (exp > 0) return exp;
  const billed = toNum(s?.billed_amount ?? s?.revenue);
  if (billed > 0) return billed;
  const paid = toNum(s?.insurance_paid) + toNum(s?.patient_paid);
  if (paid > 0) return paid;
  return Math.max(0, getCaseNetRevenue(s));
};

const getCaseStartMinutes = (s) => {
  const actual = parseTimeToMinutes(s?.actual_start_time);
  if (actual !== null) return actual;
  return parseTimeToMinutes(s?.start_time ?? s?.startTime ?? s?.scheduled_start_time);
};

const getCaseDurationMinutesSafe = (s) => {
  const actual = toNum(s?.actual_duration_minutes);
  if (actual > 0) return Math.round(actual);
  const dur = toNum(s?.duration_minutes ?? s?.scheduled_duration_minutes);
  if (dur > 0) return Math.round(dur);
  const fallback = toNum(getCaseDurationMins(s));
  return fallback > 0 ? Math.round(fallback) : 60;
};

const formatMinutesToHHMM = (mins) => {
  const total = Math.max(0, Math.round(toNum(mins)));
  const wrapped = total % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

const formatDrSurname = (surgery, surgeonsById = new Map()) => {
  let raw = surgery?.doctor_name || surgery?.doctor || surgery?.surgeon_name || surgery?.provider_name || '';
  if (!raw && surgery?.surgeon_id != null && surgeonsById.has(String(surgery.surgeon_id))) {
    const rec = surgeonsById.get(String(surgery.surgeon_id));
    raw = rec?.lastname || rec?.last_name || rec?.name || '';
  }
  const cleaned = String(raw || '')
    .replace(/\b(MD|M\.D\.|DO|D\.O\.|DPM|DDS|DMD|PA-C|NP|RN|JR\.?|SR\.?|II|III|IV)\b/gi, '')
    .replace(/^dr\.?\s+/i, '')
    .replace(/[,]+/g, ' ')
    .trim();
  if (!cleaned) return 'Dr. Assigned';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  const surname = parts[parts.length - 1] || 'Assigned';
  return `Dr. ${surname.charAt(0).toUpperCase()}${surname.slice(1)}`;
};

const formatCaseLabel = (surgery, fallbackIndex = 0) => {
  const id = surgery?.id ?? surgery?.case_id ?? surgery?.case_number;
  if (id !== null && id !== undefined && String(id).trim() !== '') {
    return `Case #${String(id).trim()}`;
  }
  return `Case #${fallbackIndex + 1}`;
};

const formatPrimaryCpt = (surgery) => {
  const cpts = getCaseCptCodes(surgery);
  const code = String(cpts?.[0] || surgery?.code || '').replace(/[[\]"']/g, '').trim();
  return code && code.toUpperCase() !== 'GENERAL' ? `CPT ${code}` : '';
};

const buildEntityTag = ({ room, date, drLabel, cptLabel, caseLabel }) => (
  [room, date, drLabel, cptLabel, caseLabel].filter(Boolean).join(' · ')
);

const resolveRoomShiftWindow = (roomLabel, operatingRooms = [], orBlockSchedule = [], dateIso = '') => {
  const matchedRoom = (Array.isArray(operatingRooms) ? operatingRooms : []).find((r) => (
    r && normalizeOrRoomLabel(r) === roomLabel
  ));

  if (matchedRoom) {
    if (
      Number.isFinite(matchedRoom.shiftStartMinutes) &&
      Number.isFinite(matchedRoom.shiftEndMinutes) &&
      matchedRoom.shiftEndMinutes > matchedRoom.shiftStartMinutes
    ) {
      return { startMin: matchedRoom.shiftStartMinutes, endMin: matchedRoom.shiftEndMinutes };
    }
    const rs = parseTimeToMinutes(matchedRoom.shift_start || matchedRoom.start_time);
    const re = parseTimeToMinutes(matchedRoom.shift_end || matchedRoom.end_time);
    if (rs !== null && re !== null && re > rs) {
      return { startMin: rs, endMin: re };
    }
  }

  // Only adopt block schedule bounds if explicitly configured wider/custom on the same room-date
  const matchingBlocks = (Array.isArray(orBlockSchedule) ? orBlockSchedule : []).filter((b) => {
    if (!b) return false;
    const bRoom = normalizeOrRoomLabel(b.room_name || b.or || b.room);
    if (bRoom !== roomLabel) return false;
    const bDate = String(b.date || b.block_date || '').slice(0, 10);
    return bDate && bDate === dateIso;
  });
  if (matchingBlocks.length > 0) {
    let minS = Infinity;
    let maxE = -Infinity;
    matchingBlocks.forEach((b) => {
      const s = parseTimeToMinutes(b.start_time || b.startTime);
      const e = parseTimeToMinutes(b.end_time || b.endTime);
      if (s !== null && e !== null && e > s) {
        minS = Math.min(minS, s);
        maxE = Math.max(maxE, e);
      }
    });
    if (Number.isFinite(minS) && Number.isFinite(maxE) && maxE > minS) {
      return {
        startMin: Math.min(DEFAULT_SHIFT_START_MINS, minS),
        endMin: Math.max(DEFAULT_SHIFT_END_MINS, maxE)
      };
    }
  }

  return { startMin: DEFAULT_SHIFT_START_MINS, endMin: DEFAULT_SHIFT_END_MINS };
};

const getHealthTone = (score) => {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return 'neutral';
  if (score >= 82) return 'good';
  if (score >= 62) return 'warn';
  return 'critical';
};

const priorityRank = { DO_FIRST: 0, DO_SOON: 1, MONITOR: 2 };

const sortActions = (actions) => (
  [...actions].sort((a, b) => {
    const pDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    if (toNum(b.impactUsd) !== toNum(a.impactUsd)) return toNum(b.impactUsd) - toNum(a.impactUsd);
    return toNum(b.minutesSaved) - toNum(a.minutesSaved);
  })
);

const dedupeActions = (actions) => {
  const seen = new Set();
  return actions.filter((a) => {
    if (!a || !a.id) return false;
    if (seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });
};

const summarizeActionTotals = (actions, { conservativeCapUsd = null } = {}) => {
  const unique = dedupeActions(actions);
  const actionable = unique.filter((a) => a.horizon !== 'PAST');
  const directUsd = round2(actionable.reduce((sum, a) => sum + Math.max(0, toNum(a.impactUsd)), 0));
  const totalUpsideUsd = conservativeCapUsd !== null && Number.isFinite(conservativeCapUsd)
    ? round2(Math.min(directUsd, Math.max(0, conservativeCapUsd)))
    : directUsd;
  // Count concrete future/today schedule-shift minutes first so capacity-level optimization recs
  // never double-count against individual surgery-time shifts / consolidations, and past dates
  // never inflate recoverable future OR hours.
  const hasScheduleMinutes = actionable.some((a) => a.sourceType === 'live_schedule' && toNum(a.minutesSaved) > 0);
  const totalHoursRecovered = round1(
    actionable
      .filter((a) => (hasScheduleMinutes ? a.sourceType === 'live_schedule' : true))
      .reduce((sum, a) => sum + Math.max(0, toNum(a.minutesSaved)), 0) / 60
  );
  return { unique, totalUpsideUsd, totalHoursRecovered };
};

const CHILD_PAGE_DESCRIPTIONS = {
  // Executive Overview
  dashboard: 'Daily snapshot of revenue, case volume, OR fill, and urgent priorities.',
  overview: 'High-level financial health across revenue, collections, and margin.',
  business_analysis: 'Trends in case volume, room utilization, and operational bottlenecks.',
  targets_governance: 'Set and monitor center targets for utilization, turnover, and margin.',
  next_best_financial_action: 'Ranked worklist of highest-dollar operational and billing actions.',
  ai_analyst: 'Ask plain-English questions about your center data with Zero-PHI guardrails.',
  voice_commands: 'Hands-free voice control to navigate views and read live summaries.',

  // Surgical Operations
  scheduler: 'Complete case log with times, CPT codes, room assignments, and status.',
  or_block_schedule: 'Day-by-day visual surgery and block calendar across operating rooms.',
  or_model: 'Configure operating rooms, daily shifts, and staffing coverage windows.',
  or_utilization: 'Room-by-room fill percentages, idle hours, and overtime exposure.',
  block_utilization: 'See which surgeon blocks are underused, full, or ready to release.',
  recoverable_capacity: 'Open staffed OR hours available to fill with extra or moved cases.',
  cancellations: 'Track cancelled cases, root causes, and waitlist backfill opportunities.',
  turnover_metrics: 'Compare room changeover minutes and booking accuracy vs benchmarks.',
  duration_prediction: 'Historical P50–P90 surgery length estimates to curb overruns.',
  caselog_scheduling: 'Smart schedule optimizer and open-slot case finder.',
  patients: 'Patient directory supporting scheduling readiness and insurance checks.',

  // Surgeons & Workforce
  surgeons_manage: 'Add, edit, and organize surgeon profiles and specialties.',
  surgeon_intelligence: 'Compare surgeon volume, room usage, revenue, and retention risk.',
  surgeon_financial_scorecard: 'Contribution margin, cost per case, and revenue per OR hour by surgeon.',
  surgeon_implant_variance: 'Spot implant and supply cost differences across surgeons for the same CPT.',
  staff_manage: 'Manage clinical staff roster, roles, and shift coverage.',

  // Financial Intelligence
  management_pnl: 'Revenue, direct surgical costs, overhead, and budget variance P&L.',
  case_ledger: 'Case-level profit and loss ledger with contribution margin per OR hour.',
  cpt_economics: 'Profitability, denial risk, and margin/OR-hour rankings by CPT procedure.',
  rolling_forecast: 'Forward revenue and 13-week cash flow projections.',
  scenario_modeling: 'Test volume, payer rate, and break-even what-if scenarios.',
  facility_financial_settings: 'Configure overhead, labor rates, and overtime cost assumptions.',

  // Billing & Collections
  claims_model: 'Track claim submission status, scrubbing edits, and EDI 837 intake.',
  edi_835_remittance: 'Reconcile insurance ERA 835 payments, patient payments, and adjustments.',
  denials_model: 'Prioritize denied claims, CARC/RARC root causes, and appeal deadlines.',
  ar_aging: 'Monitor aging buckets (0–30, 31–60, 61–90, 90+ days) and patient balances.',
  revenue_leakage: 'Worklist of unbilled cases, missing charges, and payer underpayments.',
  payer_intelligence: 'Compare payer realization rates, payment speed, and friction.',

  // Contracts & Supplies
  payer_contract_performance: 'Measure contracted rates vs actual paid amounts by insurance plan.',
  medicare_rates: 'Reference Medicare ASC base rates, fee schedules, and CPT pricing.',
  case_implant_usage: 'Track implant usage, carve-out eligibility, and vendor price gaps.',
  facility_vendor_contracts: 'Manage vendor contract terms, tiers, and implant mappings.',
  vendor_invoice_import: 'Upload purchase orders and invoices to validate true supply costs.',

  // Reports & Analytics
  report_center: 'Browse and export the full library of ASC operational and finance reports.',
  daily_admin_brief: 'One-page morning huddle summary of yesterday and today.',
  weekly_revenue_leakage_report: 'Weekly digest of recoverable unbilled charges and underpayments.',
  monthly_cfo_report: 'Executive monthly packet covering margin, payers, and volume.',
  surgeon_scorecard_report: 'Exportable performance summary for surgeon review meetings.',
  denial_ar_report: 'Detailed breakdown of denials, appeals, and aged receivables.',
  board_package_report: 'Quarterly board-ready strategic and financial briefing.',

  // Data & Settings
  sis_integration: 'Manage SIS, HST, clearinghouse, accounting, and inventory connectors.',
  excel_csv_import: 'Upload case logs, schedules, and code files with validation checks.',
  data_quality_framework: 'Track completeness scores, duplicates, and financial readiness.',
  import_exception_queue: 'Resolve flagged missing codes, costs, or malformed import rows.',
  source_provenance: 'Inspect data lineage, upload history, and source freshness.',
  settings: 'Configure facility profile, hours, and operational defaults.',
  help: 'User guides, metric definitions, and financial dictionary.',
  profile: 'Manage your account preferences and session settings.'
};

const MODULE_META = {
  executive_overview: {
    subtitle: 'Center-wide health, top priorities, and the fastest path to higher OR fill and cash collected.'
  },
  surgical_operations: {
    subtitle: 'Exact surgery time shifts, room consolidations, overrun moves, and turnover fixes for every OR day.'
  },
  surgeons_workforce: {
    subtitle: 'Surgeon block fit, implant cost alignment, and clinical staffing balance.'
  },
  financial_intelligence: {
    subtitle: 'Margin per OR hour, negative-margin cases, CPT mix priorities, and profit drivers.'
  },
  billing_collections: {
    subtitle: 'Past-date unbilled cases, payer underpayments, denials, and aged receivables to collect first.'
  },
  contracts_supplies: {
    subtitle: 'Implant carve-outs, high-cost supply cases, and insurance contract gaps.'
  },
  reports_analytics: {
    subtitle: 'Which executive packet to run today and what numbers need attention before board or surgeon reviews.'
  },
  data_settings: {
    subtitle: 'Missing timestamps, unmapped CPTs, data readiness issues, and configuration gaps skewing KPIs.'
  }
};

function getGroupMeta(moduleId) {
  return NAVIGATION_GROUPS.find((g) => g.id === moduleId) || null;
}

function getChildPagesGuide(moduleId) {
  const group = getGroupMeta(moduleId);
  if (!group) return [];
  return group.items.map((item) => ({
    tabId: item.tabId,
    label: item.label,
    oneLiner: CHILD_PAGE_DESCRIPTIONS[item.tabId] || `Open ${item.label} for detailed records and controls.`
  }));
}

/**
 * Deterministic, Zero-PHI schedule-time optimization detector.
 *
 * Detects 4 concrete actions on active surgeries grouped by date + OR room:
 *  1. idle_gap_shift       — >45m idle gap between sequential cases (or between shift start and first case)
 *  2. room_consolidation   — 2+ active rooms on the same day whose combined op + turnover mins fit in 480m
 *  3. overrun_shift        — case ending past shift end (default 16:00) while another OR has open capacity
 *  4. turnover_reduction   — recorded turnover >25m between sequential cases on the same OR-day
 */
export function detectScheduleTimeOptimizations(
  surgeries = [],
  operatingRooms = [],
  orBlockSchedule = [],
  options = {}
) {
  const list = Array.isArray(surgeries) ? surgeries : [];
  const surgeonsList = Array.isArray(options.surgeonsList) ? options.surgeonsList : [];
  const surgeonsById = new Map();
  surgeonsList.forEach((sg) => {
    if (sg?.id != null) surgeonsById.set(String(sg.id), sg);
  });

  const idleThreshold = toNum(options.idleGapThresholdMins) > 0
    ? toNum(options.idleGapThresholdMins)
    : DEFAULT_IDLE_GAP_THRESHOLD_MINS;
  const turnoverTarget = toNum(options.turnoverTargetMins) > 0
    ? toNum(options.turnoverTargetMins)
    : DEFAULT_TURNOVER_TARGET_MINS;
  const consolidationCap = toNum(options.consolidationMaxMins) > 0
    ? toNum(options.consolidationMaxMins)
    : DEFAULT_CONSOLIDATION_MAX_MINS;
  const orHourValue = toNum(options.orHourValueUsd) > 0
    ? toNum(options.orHourValueUsd)
    : DEFAULT_ESTIMATED_OR_HOUR_VALUE;
  const roomDayCost = toNum(options.staffedRoomDayCostUsd) > 0
    ? toNum(options.staffedRoomDayCostUsd)
    : DEFAULT_ESTIMATED_STAFFED_ROOM_DAY_COST;
  const hiddenNames = Array.isArray(options.hiddenSurgeons) ? options.hiddenSurgeons.filter(Boolean) : [];

  const active = list.filter((s) => {
    if (!s || isCancelledOrVoid(s)) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(s, hiddenNames, surgeonsList)) return false;
    return true;
  });

  if (active.length === 0) return [];

  // Group by date -> room -> cases
  const byDate = new Map();
  active.forEach((s, idx) => {
    const dateIso = getCaseDateIso(s);
    if (!dateIso) return;
    const roomLabel = normalizeOrRoomLabel(s.or_room || s.or || 'OR 1');
    const startMin = getCaseStartMinutes(s);
    const durationMin = getCaseDurationMinutesSafe(s);
    const recordedTurnover = getRecordedTurnoverMins(s);
    const caseEntry = {
      raw: s,
      id: s.id ?? idx + 1,
      caseLabel: formatCaseLabel(s, idx),
      drLabel: formatDrSurname(s, surgeonsById),
      cptLabel: formatPrimaryCpt(s),
      dateIso,
      roomLabel,
      startMin,
      durationMin,
      endMin: startMin !== null ? startMin + durationMin : null,
      recordedTurnover
    };

    if (!byDate.has(dateIso)) byDate.set(dateIso, new Map());
    const dateMap = byDate.get(dateIso);
    if (!dateMap.has(roomLabel)) dateMap.set(roomLabel, []);
    dateMap.get(roomLabel).push(caseEntry);
  });

  const actions = [];
  const sortedDates = [...byDate.keys()].sort();

  sortedDates.forEach((dateIso) => {
    const roomMap = byDate.get(dateIso);
    const roomSummaries = [];

    const sortedRooms = [...roomMap.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    sortedRooms.forEach((roomLabel) => {
      const cases = roomMap.get(roomLabel);
      const shift = resolveRoomShiftWindow(roomLabel, operatingRooms, orBlockSchedule, dateIso);
      const shiftStartHHMM = formatMinutesToHHMM(shift.startMin);
      const shiftMins = Math.max(60, shift.endMin - shift.startMin);

      // Sort timed cases chronologically
      const timedCases = cases
        .filter((c) => c.startMin !== null)
        .sort((a, b) => a.startMin - b.startMin || String(a.id).localeCompare(String(b.id)));

      // Compute total operative + turnover workload for consolidation check (includes untimed cases too)
      const totalOpMins = cases.reduce((sum, c) => sum + c.durationMin, 0);
      let estimatedFollowOnTurnoverMins = 0;
      const orderedForLoad = timedCases.length === cases.length ? timedCases : cases;
      for (let i = 1; i < orderedForLoad.length; i += 1) {
        const prev = orderedForLoad[i - 1];
        const curr = orderedForLoad[i];
        const rec = curr.recordedTurnover > 0 ? curr.recordedTurnover : prev.recordedTurnover;
        estimatedFollowOnTurnoverMins += rec > 0 ? rec : turnoverTarget;
      }

      const lastTimedEnd = timedCases.length > 0 ? Math.max(...timedCases.map((c) => c.endMin)) : null;
      const firstTimedStart = timedCases.length > 0 ? timedCases[0].startMin : null;
      const hasOverrun = lastTimedEnd !== null && lastTimedEnd > shift.endMin;

      // Measure free capacity inside the room's shift window
      const occupiedMins = timedCases.reduce((sum, c) => {
        const clippedStart = Math.max(shift.startMin, c.startMin);
        const clippedEnd = Math.min(shift.endMin, c.endMin);
        return sum + Math.max(0, clippedEnd - clippedStart);
      }, 0) + estimatedFollowOnTurnoverMins;
      const openCapacityMins = Math.max(0, shiftMins - occupiedMins);

      roomSummaries.push({
        roomLabel,
        dateIso,
        shift,
        caseCount: cases.length,
        timedCases,
        totalOpMins,
        totalWorkloadMins: totalOpMins + estimatedFollowOnTurnoverMins,
        firstTimedStart,
        lastTimedEnd,
        hasOverrun,
        openCapacityMins
      });

      // 1a. Late first-case start idle gap (>45m past shift start)
      if (timedCases.length > 0) {
        const first = timedCases[0];
        const firstGap = first.startMin - shift.startMin;
        if (firstGap > idleThreshold) {
          const fromHHMM = formatMinutesToHHMM(first.startMin);
          const estUsd = round2((firstGap / 60) * orHourValue * 0.5);
          actions.push({
            id: `sched-idle-start-${dateIso}-${roomLabel.replace(/\s+/g, '')}-${first.id}`,
            type: 'idle_gap_shift',
            date: dateIso,
            room: roomLabel,
            targetRoom: roomLabel,
            caseId: first.id,
            relatedCaseId: null,
            surgeonLabel: first.drLabel,
            cptCode: first.cptLabel,
            fromTime: fromHHMM,
            toTime: shiftStartHHMM,
            gapMinutes: Math.round(firstGap),
            minutesSaved: Math.round(firstGap),
            priority: firstGap >= 90 ? 'DO_FIRST' : 'DO_SOON',
            title: `Start ${roomLabel} earlier on ${dateIso} (${Math.round(firstGap)}m late start)`,
            plainAction: cleanPhiText(
              `Shift Start (${first.caseLabel}) in ${roomLabel} on ${dateIso} from ${fromHHMM} to ${shiftStartHHMM} to close ${Math.round(firstGap)}m idle gap`
            ),
            whyItMatters: `Leaves ${Math.round(firstGap)}m of staffed OR time idle before first case begins (${shiftStartHHMM} shift start).`,
            entityTag: buildEntityTag({
              room: roomLabel,
              date: dateIso,
              drLabel: first.drLabel,
              cptLabel: first.cptLabel,
              caseLabel: first.caseLabel
            }),
            impactUsd: estUsd,
            impactLabel: `${Math.round(firstGap)}m freed (est. ${fmtUsd(estUsd)})`,
            ownerRole: 'OR Scheduler / Charge Nurse',
            targetTab: 'or_block_schedule',
            actionLabel: 'Adjust Start Time',
            sourceType: 'live_schedule'
          });
        }
      }

      // 1b. Sequential idle gaps (>45m) & 4. Recorded turnover >25m
      for (let i = 0; i < timedCases.length - 1; i += 1) {
        const prev = timedCases[i];
        const next = timedCases[i + 1];
        const rawGap = next.startMin - prev.endMin;

        // Recorded turnover between sequential cases: prefer incoming case's recorded value, fallback to outgoing
        const seqRecordedTurnover = next.recordedTurnover > 0
          ? next.recordedTurnover
          : (prev.recordedTurnover > 0 ? prev.recordedTurnover : 0);

        // Idle gap excludes the expected changeover time when checking shift opportunity
        if (rawGap > idleThreshold) {
          const bufferMins = seqRecordedTurnover > 0
            ? Math.min(seqRecordedTurnover, rawGap)
            : Math.min(turnoverTarget, rawGap);
          const targetStartMin = prev.endMin + Math.min(turnoverTarget, Math.max(0, rawGap - 1));
          const idleMins = Math.max(0, Math.round(rawGap - bufferMins));
          const shouldFlagGap = seqRecordedTurnover > 0 ? idleMins > idleThreshold : rawGap > idleThreshold;
          if (shouldFlagGap && targetStartMin < next.startMin) {
            const fromHHMM = formatMinutesToHHMM(next.startMin);
            const toHHMM = formatMinutesToHHMM(targetStartMin);
            const reportedGap = Math.round(seqRecordedTurnover > 0 ? idleMins : rawGap);
            const minsRecovered = Math.max(0, Math.round(next.startMin - targetStartMin));
            const estUsd = round2((minsRecovered / 60) * orHourValue * 0.5);
            actions.push({
              id: `sched-idle-gap-${dateIso}-${roomLabel.replace(/\s+/g, '')}-${prev.id}-${next.id}`,
              type: 'idle_gap_shift',
              date: dateIso,
              room: roomLabel,
              targetRoom: roomLabel,
              caseId: next.id,
              relatedCaseId: prev.id,
              surgeonLabel: next.drLabel,
              cptCode: next.cptLabel,
              fromTime: fromHHMM,
              toTime: toHHMM,
              gapMinutes: reportedGap,
              minutesSaved: minsRecovered,
              priority: reportedGap >= 75 ? 'DO_FIRST' : 'DO_SOON',
              title: `Close ${reportedGap}m gap in ${roomLabel} on ${dateIso}`,
              plainAction: cleanPhiText(
                `Shift ${next.caseLabel} in ${roomLabel} on ${dateIso} from ${fromHHMM} to ${toHHMM} to close ${reportedGap}m idle gap`
              ),
              whyItMatters: `${prev.caseLabel} ends at ${formatMinutesToHHMM(prev.endMin)}, leaving dead staffed time before ${next.caseLabel} starts at ${fromHHMM}.`,
              entityTag: buildEntityTag({
                room: roomLabel,
                date: dateIso,
                drLabel: next.drLabel,
                cptLabel: next.cptLabel,
                caseLabel: next.caseLabel
              }),
              impactUsd: estUsd,
              impactLabel: `${minsRecovered}m earlier finish (est. ${fmtUsd(estUsd)})`,
              ownerRole: 'OR Scheduler',
              targetTab: 'or_block_schedule',
              actionLabel: 'Shift Case Time',
              sourceType: 'live_schedule'
            });
          }
        }

        // 4. Turnover reduction (>25m recorded changeover)
        if (seqRecordedTurnover > turnoverTarget) {
          const excessMins = Math.round(seqRecordedTurnover - turnoverTarget);
          const estUsd = round2((excessMins / 60) * orHourValue * 0.5);
          actions.push({
            id: `sched-turnover-${dateIso}-${roomLabel.replace(/\s+/g, '')}-${prev.id}-${next.id}`,
            type: 'turnover_reduction',
            date: dateIso,
            room: roomLabel,
            targetRoom: roomLabel,
            caseId: next.id,
            relatedCaseId: prev.id,
            surgeonLabel: next.drLabel,
            cptCode: next.cptLabel,
            fromTime: `${Math.round(seqRecordedTurnover)}m`,
            toTime: `≤${turnoverTarget}m`,
            gapMinutes: Math.round(seqRecordedTurnover),
            minutesSaved: excessMins,
            priority: excessMins >= 25 ? 'DO_FIRST' : 'DO_SOON',
            title: `Trim ${excessMins}m changeover in ${roomLabel} on ${dateIso}`,
            plainAction: cleanPhiText(
              `Trim ${excessMins}m changeover between ${prev.caseLabel} & ${next.caseLabel} in ${roomLabel} on ${dateIso} (target ≤${turnoverTarget}m)`
            ),
            whyItMatters: `Recorded turnover of ${Math.round(seqRecordedTurnover)}m exceeds the ${turnoverTarget}m ASC target, delaying downstream cases.`,
            entityTag: buildEntityTag({
              room: roomLabel,
              date: dateIso,
              drLabel: next.drLabel,
              cptLabel: prev.cptLabel || next.cptLabel,
              caseLabel: `${prev.caseLabel} → ${next.caseLabel}`
            }),
            impactUsd: estUsd,
            impactLabel: `${excessMins}m saved (est. ${fmtUsd(estUsd)})`,
            ownerRole: 'Charge Nurse / Turnover Team',
            targetTab: 'turnover_metrics',
            actionLabel: 'Inspect Turnovers',
            sourceType: 'live_schedule'
          });
        }
      }
    });

    // 2. Room consolidation (2+ active rooms on same day whose combined op + turnover mins <= 480m)
    if (roomSummaries.length >= 2) {
      const sortedByLoad = [...roomSummaries].sort((a, b) => a.totalWorkloadMins - b.totalWorkloadMins);
      const usedRooms = new Set();
      for (let i = 0; i < sortedByLoad.length; i += 1) {
        const roomA = sortedByLoad[i];
        if (usedRooms.has(roomA.roomLabel)) continue;
        for (let j = i + 1; j < sortedByLoad.length; j += 1) {
          const roomB = sortedByLoad[j];
          if (usedRooms.has(roomB.roomLabel)) continue;
          const combinedMins = Math.round(roomA.totalWorkloadMins + roomB.totalWorkloadMins + turnoverTarget);
          if (combinedMins <= consolidationCap) {
            usedRooms.add(roomA.roomLabel);
            usedRooms.add(roomB.roomLabel);
            const [firstName, secondName] = [roomA.roomLabel, roomB.roomLabel].sort((x, y) => (
              x.localeCompare(y, undefined, { numeric: true })
            ));
            actions.push({
              id: `sched-consolidate-${dateIso}-${firstName.replace(/\s+/g, '')}-${secondName.replace(/\s+/g, '')}`,
              type: 'room_consolidation',
              date: dateIso,
              room: firstName,
              targetRoom: secondName,
              caseId: null,
              relatedCaseId: null,
              surgeonLabel: null,
              cptCode: null,
              fromTime: `${roomA.caseCount + roomB.caseCount} cases / 2 ORs`,
              toTime: `${round1(combinedMins / 60)}h in 1 OR`,
              gapMinutes: Math.max(0, Math.round(consolidationCap - combinedMins)),
              minutesSaved: Math.round(consolidationCap),
              priority: 'DO_FIRST',
              title: `Consolidate ${firstName} & ${secondName} on ${dateIso}`,
              plainAction: cleanPhiText(
                `Consolidate ${firstName} & ${secondName} on ${dateIso} into 1 room to free a full staffed OR team`
              ),
              whyItMatters: `Combined workload is ${combinedMins}m (${round1(combinedMins / 60)}h incl. ${turnoverTarget}m changeover), fitting comfortably inside a ${round1(consolidationCap / 60)}h shift.`,
              entityTag: `${firstName} + ${secondName} · ${dateIso} · ${roomA.caseCount + roomB.caseCount} cases`,
              impactUsd: roomDayCost,
              impactLabel: `1 staffed OR day saved (est. ${fmtUsd(roomDayCost)})`,
              ownerRole: 'ASC Administrator / Scheduler',
              targetTab: 'or_model',
              actionLabel: 'Review Staffing',
              sourceType: 'live_schedule'
            });
            break;
          }
        }
      }
    }

    // 3. Overrun shifts (case ending past shiftEnd while another OR on same day has open capacity)
    if (roomSummaries.length >= 2) {
      roomSummaries.forEach((rm) => {
        const shiftEndHHMM = formatMinutesToHHMM(rm.shift.endMin);
        rm.timedCases.forEach((c) => {
          if (c.endMin <= rm.shift.endMin) return;
          const overrunMins = Math.round(c.endMin - rm.shift.endMin);
          const candidate = roomSummaries
            .filter((other) => other.roomLabel !== rm.roomLabel && !other.hasOverrun && other.openCapacityMins >= c.durationMin + turnoverTarget)
            .sort((a, b) => b.openCapacityMins - a.openCapacityMins)[0];
          if (!candidate) return;
          const endHHMM = formatMinutesToHHMM(c.endMin);
          const estUsd = round2((overrunMins / 60) * orHourValue * 0.6);
          actions.push({
            id: `sched-overrun-${dateIso}-${rm.roomLabel.replace(/\s+/g, '')}-${c.id}`,
            type: 'overrun_shift',
            date: dateIso,
            room: rm.roomLabel,
            targetRoom: candidate.roomLabel,
            caseId: c.id,
            relatedCaseId: null,
            surgeonLabel: c.drLabel,
            cptCode: c.cptLabel,
            fromTime: `${formatMinutesToHHMM(c.startMin)}–${endHHMM}`,
            toTime: candidate.roomLabel,
            gapMinutes: overrunMins,
            minutesSaved: overrunMins,
            priority: overrunMins >= 30 ? 'DO_FIRST' : 'DO_SOON',
            title: `Avoid ${overrunMins}m overrun in ${rm.roomLabel} on ${dateIso}`,
            plainAction: cleanPhiText(
              `Move/shift ${c.caseLabel} in ${rm.roomLabel} (ends ${endHHMM}, ${overrunMins}m past ${shiftEndHHMM}) to ${candidate.roomLabel} or start earlier`
            ),
            whyItMatters: `${candidate.roomLabel} has ${Math.round(candidate.openCapacityMins)}m open inside ${shiftEndHHMM} shift — moving this case avoids overtime pay.`,
            entityTag: buildEntityTag({
              room: rm.roomLabel,
              date: dateIso,
              drLabel: c.drLabel,
              cptLabel: c.cptLabel,
              caseLabel: c.caseLabel
            }),
            impactUsd: estUsd,
            impactLabel: `${overrunMins}m OT avoided (est. ${fmtUsd(estUsd)})`,
            ownerRole: 'OR Scheduler / Charge Nurse',
            targetTab: 'caselog_scheduling',
            actionLabel: 'Rebalance Schedule',
            sourceType: 'live_schedule'
          });
        });
      });
    }
  });

  const todayIso = typeof options.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.todayIso)
    ? options.todayIso
    : null;

  const tagged = dedupeActions(actions).map((a) => {
    if (!todayIso) return a;
    const horizon = classifyDateHorizon(a.date, todayIso);
    if (horizon === 'PAST') {
      return {
        ...a,
        horizon: 'PAST',
        priority: 'MONITOR',
        title: a.title.startsWith('Past · ') ? a.title : `Past · ${a.title}`,
        plainAction: `${a.plainAction} (Already passed on ${a.date} — apply this lesson to future schedules.)`,
        actionLabel: 'Review Pattern'
      };
    }
    return {
      ...a,
      horizon,
      priority: horizon === 'TODAY' ? 'DO_FIRST' : a.priority
    };
  });

  return tagged.sort((a, b) => {
    const ha = HORIZON_RANK[a.horizon] ?? 3;
    const hb = HORIZON_RANK[b.horizon] ?? 3;
    if (ha !== hb) return ha - hb;
    const pa = priorityRank[a.priority] ?? 2;
    const pb = priorityRank[b.priority] ?? 2;
    if (pa !== pb) return pa - pb;
    const imp = toNum(b.impactUsd) - toNum(a.impactUsd);
    if (Math.abs(imp) > 0.01) return imp;
    return toNum(b.minutesSaved) - toNum(a.minutesSaved);
  });
}

function buildPredictiveActions(state) {
  if (state.isEmpty) return [];
  const preds = [];
  const todayIso = state.todayIso;
  const optSum = state.optimization?.summary || {};
  const sched = state.scheduleActions || [];
  const pastSched = sched.filter((a) => a.horizon === 'PAST');
  const futureCount = state.futureCases.length;

  // 1. Upcoming US Federal Holidays (next 30 days from todayIso)
  const upcomingHolidays = getUpcomingUsHolidays(todayIso, 30);
  upcomingHolidays.slice(0, 2).forEach((hol) => {
    const holidayCases = state.futureCases.filter((c) => getCaseDateIso(c) === hol.matchedDate).length;
    preds.push({
      id: `pred-holiday-${hol.key}-${hol.matchedDate}`,
      priority: holidayCases > 0 ? 'DO_FIRST' : 'DO_SOON',
      horizon: 'PREDICTIVE',
      date: hol.matchedDate,
      title: `Plan for ${hol.label} (${hol.matchedDate})`,
      plainAction: holidayCases > 0
        ? `${holidayCases} case(s) are currently scheduled on ${hol.matchedDate} (${hol.label}). Confirm OR closure/holiday staffing or move those cases now.`
        : `Upcoming US Federal Holiday on ${hol.matchedDate}. Block holiday staffing/OR closure in the calendar ahead of booking.`,
      whyItMatters: 'Preventing accidental holiday bookings avoids last-minute cancellations, overtime pay, and staffing gaps.',
      entityTag: `US Holiday · ${hol.matchedDate}${holidayCases > 0 ? ` · ${holidayCases} booked` : ''}`,
      impactLabel: holidayCases > 0 ? `${holidayCases} case(s) to confirm` : 'Preventive staffing plan',
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'ASC Administrator / Scheduler',
      targetTab: 'or_block_schedule',
      actionLabel: 'Check Holiday Calendar',
      sourceType: 'predictive'
    });
  });

  // 2. Recurring past schedule pattern forecast
  const pastIdleCount = pastSched.filter((a) => a.type === 'idle_gap_shift').length;
  const pastConsCount = pastSched.filter((a) => a.type === 'room_consolidation').length;
  const pastTurnCount = pastSched.filter((a) => a.type === 'turnover_reduction').length;
  if (pastIdleCount + pastConsCount >= 2) {
    const estHrs = round1(pastSched.reduce((s, a) => s + Math.max(0, toNum(a.minutesSaved)), 0) / 60);
    preds.push({
      id: `pred-pattern-schedule-${todayIso.slice(0, 7)}`,
      priority: 'DO_SOON',
      horizon: 'PREDICTIVE',
      date: null,
      title: `Next-Month Template Forecast: Fix recurring idle/split OR days`,
      plainAction: `Historical data showed ${pastIdleCount} late/idle gap(s) and ${pastConsCount} consolidatable OR pair(s) (~${estHrs}h). Tighten upcoming templates and shift first-case starts toward 07:00 before releasing next month's schedule.`,
      whyItMatters: 'Past days cannot be changed retroactively, so applying these recurring patterns forward captures the highest future OR savings.',
      entityTag: `Predictive · Based on ${pastSched.length} past pattern(s)`,
      impactLabel: `~${estHrs}h/mo template upside`,
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'ASC Administrator / OR Scheduler',
      targetTab: 'caselog_scheduling',
      actionLabel: 'Optimize Future Schedule',
      sourceType: 'predictive'
    });
  }
  if (pastTurnCount >= 2) {
    preds.push({
      id: `pred-pattern-turnover-${todayIso.slice(0, 7)}`,
      priority: 'DO_SOON',
      horizon: 'PREDICTIVE',
      date: null,
      title: `Turnover Forecast: Pre-stage parallel prep (${pastTurnCount} slow past gaps)`,
      plainAction: `${pastTurnCount} past changeovers exceeded 25m. Pre-assign EVS + anesthesia parallel turnover support on upcoming busy OR days to keep cases finishing before 16:00.`,
      whyItMatters: 'Preventing >25m turnarounds proactively protects late-afternoon slots and eliminates overtime risk.',
      entityTag: `Predictive · ${pastTurnCount} >25m past changeover(s)`,
      impactLabel: 'Protect on-time finish',
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'Charge Nurse / EVS Lead',
      targetTab: 'turnover_metrics',
      actionLabel: 'Review Turnover Trends',
      sourceType: 'predictive'
    });
  }

  // 3. Proactive upcoming capacity & backfill forecast
  const orUtilPct = toNum(optSum.currentOrUtilWithToPct);
  const potentialExtra = Math.max(0, Number(optSum.potentialExtraCasesFromIdle || 0));
  if (orUtilPct > 0 && orUtilPct < 70 && potentialExtra >= 3) {
    preds.push({
      id: `pred-capacity-forecast-${todayIso.slice(0, 7)}`,
      priority: 'DO_SOON',
      horizon: 'PREDICTIVE',
      date: null,
      title: `Upcoming Capacity Forecast: Target high-margin add-ons (${fmtPct(orUtilPct)} trend)`,
      plainAction: `At the current ${fmtPct(orUtilPct)} utilization trend (${futureCount} upcoming case(s) booked after ${todayIso}), proactively pull ${Math.min(potentialExtra, 12)} waitlist / high-margin CPT cases into upcoming open slots.`,
      whyItMatters: 'Forward-looking slot backfill lifts next-period utilization toward the 75% benchmark without adding staffed OR rooms.',
      entityTag: `Predictive · ${futureCount} upcoming · Target ≥75%`,
      impactLabel: `Up to ${potentialExtra} case slot(s)`,
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'OR Scheduler / Growth Lead',
      targetTab: 'next_best_case',
      actionLabel: 'Find Standby Cases',
      sourceType: 'predictive'
    });
  }

  return preds;
}

function buildSharedContextState(context = {}) {
  if (context.__moduleActionShared) return context.__moduleActionShared;

  const todayIso = typeof context.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(context.todayIso)
    ? context.todayIso
    : localIsoDate();

  // Honor explicit empty filteredSurgeries array — never fall back to unfiltered surgeries.
  const rawSurgeries = Array.isArray(context.filteredSurgeries)
    ? context.filteredSurgeries
    : (Array.isArray(context.surgeries) ? context.surgeries : []);

  const surgeonsList = Array.isArray(context.surgeonsList) ? context.surgeonsList : [];
  const operatingRooms = Array.isArray(context.operatingRooms)
    ? context.operatingRooms
    : (Array.isArray(context.operatingRoomsList) ? context.operatingRoomsList : []);
  const orBlockSchedule = Array.isArray(context.orBlockSchedule)
    ? context.orBlockSchedule
    : (Array.isArray(context.orBlocks)
      ? context.orBlocks
      : (Array.isArray(context.orBlockScheduleList) ? context.orBlockScheduleList : []));
  const blockDefinitions = Array.isArray(context.blockDefinitions)
    ? context.blockDefinitions
    : (Array.isArray(context.orBlockDefinitionsList) ? context.orBlockDefinitionsList : []);
  const roomStaffingWindows = Array.isArray(context.roomStaffingWindows)
    ? context.roomStaffingWindows
    : (Array.isArray(context.roomStaffingWindowsList) ? context.roomStaffingWindowsList : []);
  const payers = Array.isArray(context.payers) ? context.payers : [];
  const cptCodes = Array.isArray(context.cptCodes)
    ? context.cptCodes
    : (Array.isArray(context.cptCodesList) ? context.cptCodesList : []);
  const staffList = Array.isArray(context.staffList) ? context.staffList : [];
  const patients = Array.isArray(context.patients) ? context.patients : [];
  const facilityOpexConfig = context.facilityOpexConfig || {};
  const activeFacility = context.activeFacility || null;
  const hiddenSurgeons = Array.isArray(context.hiddenSurgeons) ? context.hiddenSurgeons.filter(Boolean) : [];
  const year = context.year ?? null;
  const month = context.month ?? null;

  // Defense-in-depth Zero-PHI copy of surgeries
  const sanitizedSurgeries = rawSurgeries
    .filter((s) => s && (hiddenSurgeons.length === 0 || !isSurgeonHidden(s, hiddenSurgeons, surgeonsList)))
    .map((s) => ({
      ...s,
      patient_name: undefined,
      patientName: undefined,
      mrn: undefined,
      dob: undefined,
      ssn: undefined,
      phone: undefined,
      email: undefined
    }));

  const activeCases = sanitizedSurgeries.filter((s) => !isCancelledOrVoid(s));
  const cancelledCases = sanitizedSurgeries.filter(isCancelledOrVoid);
  const pastActiveCases = activeCases.filter((s) => !isFutureDate(getCaseDateIso(s), todayIso));
  const futureCases = activeCases.filter((s) => isFutureDate(getCaseDateIso(s), todayIso));

  const surgeonsById = new Map();
  surgeonsList.forEach((sg) => {
    if (sg?.id != null) surgeonsById.set(String(sg.id), sg);
  });

  if (activeCases.length === 0 && cancelledCases.length === 0) {
    return {
      isEmpty: true,
      todayIso,
      activeFacilityName: activeFacility?.name || 'Active Surgery Center',
      rawSurgeries: sanitizedSurgeries,
      activeCases: [],
      pastActiveCases: [],
      futureCases: [],
      cancelledCases: [],
      surgeonsList,
      surgeonsById,
      operatingRooms,
      orBlockSchedule,
      staffList,
      patientsCount: patients.length,
      scheduleActions: [],
      optimization: null,
      decisionActions: [],
      orUtil: null,
      enterprise: null,
      pnl: null,
      rcm: null,
      dqAudit: null,
      hasRecordedTimestamps: false,
      hasRecordedTurnovers: false
    };
  }

  let orUtil = null;
  let enterprise = null;
  let pnl = null;
  let rcm = null;
  let dqAudit = null;
  let optimization = null;
  let decisionActions = [];

  try {
    orUtil = buildLiveOrAndBlockUtilization({
      surgeries: sanitizedSurgeries,
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      surgeonsList,
      windowStartDate: context.windowStartDate || null,
      windowEndDate: context.windowEndDate || null
    });
  } catch { /* keep null */ }

  try {
    enterprise = buildLiveEnterpriseReports(
      sanitizedSurgeries,
      surgeonsList,
      operatingRooms,
      orBlockSchedule,
      payers,
      cptCodes,
      staffList,
      facilityOpexConfig,
      activeFacility
    );
  } catch { /* keep null */ }

  try { pnl = buildLiveManagementPnlAndCash(sanitizedSurgeries); } catch { /* keep null */ }
  try { rcm = buildLiveRcmViewPayloads(sanitizedSurgeries); } catch { /* keep null */ }

  try {
    // Pass ID-only patient stubs for Zero-PHI DQ audit
    const safePatientStubs = patients.map((p, idx) => ({ id: p?.id ?? idx + 1 }));
    dqAudit = buildLiveDataQualityAudit(sanitizedSurgeries, safePatientStubs, surgeonsList, cptCodes, [], { todayIso });
  } catch { /* keep null */ }

  try {
    optimization = buildOptimizationRecommendations({
      surgeries: sanitizedSurgeries,
      surgeonsList,
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      payers,
      cptCodes,
      staffList,
      facilityOpexConfig,
      activeFacility,
      hiddenSurgeons,
      year,
      month,
      focus: 'all',
      limit: 12,
      todayIso,
      precomputed: orUtil && enterprise ? { orUtil, enterprise } : null
    });
  } catch { /* keep null */ }

  try {
    // Strictly exclude future scheduled cases from live billing/leakage decision actions
    const rawDecision = buildLiveDecisionActions(
      sanitizedSurgeries,
      surgeonsList,
      operatingRooms,
      orBlockSchedule,
      cptCodes
    );
    const futureIds = new Set(futureCases.map((s) => String(s.id ?? '')));
    decisionActions = (rawDecision?.actions || []).filter((a) => {
      if (!a) return false;
      const isBillingCat = ['UNBILLED_CASE_EXPEDITE', 'IMPLANT_CARVEOUT_CLAIM', 'UNDERPAYMENT_RECOVERY'].includes(
        String(a.category || '').toUpperCase()
      );
      if (isBillingCat && a.surgeryId != null && futureIds.has(String(a.surgeryId))) {
        return false;
      }
      return true;
    });
  } catch { /* keep [] */ }

  const scheduleActions = detectScheduleTimeOptimizations(
    sanitizedSurgeries,
    operatingRooms,
    orBlockSchedule,
    {
      surgeonsList,
      hiddenSurgeons,
      orHourValueUsd: toNum(facilityOpexConfig?.or_hour_value) > 0
        ? toNum(facilityOpexConfig.or_hour_value)
        : DEFAULT_ESTIMATED_OR_HOUR_VALUE,
      staffedRoomDayCostUsd: toNum(facilityOpexConfig?.staffed_room_day_cost) > 0
        ? toNum(facilityOpexConfig.staffed_room_day_cost)
        : DEFAULT_ESTIMATED_STAFFED_ROOM_DAY_COST,
      todayIso
    }
  );

  const hasRecordedTimestamps = activeCases.some((s) => Boolean(s.actual_start_time && s.actual_end_time) || toNum(s.actual_duration_minutes) > 0);
  const hasRecordedTurnovers = activeCases.some((s) => getRecordedTurnoverMins(s) > 0);

  return {
    isEmpty: false,
    todayIso,
    activeFacilityName: activeFacility?.name || 'Active Surgery Center',
    rawSurgeries: sanitizedSurgeries,
    activeCases,
    pastActiveCases,
    futureCases,
    cancelledCases,
    surgeonsList,
    surgeonsById,
    operatingRooms,
    orBlockSchedule,
    staffList,
    patientsCount: patients.length,
    scheduleActions,
    optimization,
    decisionActions,
    orUtil,
    enterprise,
    pnl,
    rcm,
    dqAudit,
    hasRecordedTimestamps,
    hasRecordedTurnovers
  };
}

function mapOptRecToAction(rec, fallbackTab = 'dashboard') {
  const cat = String(rec.category || '').toLowerCase();
  const priority = rec.priority === 'HIGH' ? 'DO_FIRST' : rec.priority === 'MEDIUM' ? 'DO_SOON' : 'MONITOR';
  const ownerRole = cat === 'blocks' || cat === 'or_utilization'
    ? 'OR Scheduler / Admin'
    : cat === 'turnover'
      ? 'Charge Nurse'
      : 'RCM / Billing Lead';
  return {
    id: rec.id,
    priority,
    title: cleanPhiText(rec.title),
    plainAction: cleanPhiText(rec.suggestedAction),
    whyItMatters: cleanPhiText(rec.rationale),
    entityTag: cleanPhiText(rec.metric || ''),
    impactLabel: rec.estimatedImpactUsd > 0
      ? `Est. ${fmtUsd(rec.estimatedImpactUsd)}`
      : (rec.estimatedHoursRecovered > 0 ? `${rec.estimatedHoursRecovered}h recoverable` : 'Process fix'),
    impactUsd: Math.max(0, round2(rec.estimatedImpactUsd)),
    minutesSaved: Math.max(0, Math.round(toNum(rec.estimatedHoursRecovered) * 60)),
    ownerRole,
    targetTab: rec.navigateTab || fallbackTab,
    actionLabel: cat === 'blocks'
      ? 'Open Block Schedule'
      : cat === 'revenue'
        ? 'Open Recovery View'
        : 'Open OR View',
    sourceType: 'live_optimization'
  };
}

function mapDecisionToAction(act, defaultTab = 'revenue_leakage') {
  const cat = String(act.category || '').toUpperCase();
  let targetTab = defaultTab;
  let actionLabel = 'Review Case';
  let ownerRole = 'RCM Lead';
  if (cat === 'UNBILLED_CASE_EXPEDITE') {
    targetTab = 'revenue_leakage';
    actionLabel = 'Submit Missing Charge';
    ownerRole = 'Coding / Billing';
  } else if (cat === 'IMPLANT_CARVEOUT_CLAIM') {
    targetTab = 'case_implant_usage';
    actionLabel = 'Audit Carve-Out';
    ownerRole = 'Materials / Billing';
  } else if (cat === 'UNDERPAYMENT_RECOVERY') {
    targetTab = 'payer_contract_performance';
    actionLabel = 'Review Contract Rate';
    ownerRole = 'Managed Care / RCM';
  } else if (cat === 'OR_BLOCK_RELEASE') {
    targetTab = String(act.id || '').includes('turn') ? 'turnover_metrics' : 'cancellations';
    actionLabel = String(act.id || '').includes('turn') ? 'Check Turnover' : 'Backfill Slot';
    ownerRole = 'OR Scheduler';
  }

  const amt = Math.max(0, round2(act.expectedFinancialValue));
  const priority = act.priorityTier === 'P0' || amt >= 2500
    ? 'DO_FIRST'
    : (act.priorityTier === 'P1' || amt >= 800 ? 'DO_SOON' : 'MONITOR');

  return {
    id: act.id,
    priority,
    title: cleanPhiText(act.title),
    plainAction: cleanPhiText(act.description || act.recommendationText || act.title),
    whyItMatters: `Flagged from live case evidence (${act.cptCode || 'CASE'}${act.surgeryId != null ? ` · Case #${act.surgeryId}` : ''}).`,
    entityTag: cleanPhiText([
      act.surgeryId != null ? `Case #${act.surgeryId}` : '',
      act.cptCode && act.cptCode !== 'GENERAL' ? `CPT ${act.cptCode}` : '',
      act.surgeonName ? formatDrSurname({ doctor_name: act.surgeonName }) : ''
    ].filter(Boolean).join(' · ')),
    impactLabel: amt > 0 ? `Est. ${fmtUsd(amt)}` : 'Action required',
    impactUsd: amt,
    minutesSaved: 0,
    ownerRole,
    targetTab,
    actionLabel,
    sourceType: 'live_case'
  };
}

function buildEmptyModuleSummary(moduleId, state) {
  const group = getGroupMeta(moduleId);
  const label = group?.label || moduleId;
  const meta = MODULE_META[moduleId] || { subtitle: 'Action summary and navigation guide.' };
  const childPagesGuide = getChildPagesGuide(moduleId);
  const defaultActions = [];

  if (moduleId === 'data_settings' || moduleId === 'executive_overview' || moduleId === 'surgical_operations') {
    defaultActions.push({
      id: `playbook-empty-import-${moduleId}`,
      priority: 'DO_FIRST',
      title: 'Import surgical case logs to activate live recommendations',
      plainAction: 'Upload a case log CSV/Excel file or connect your SIS feed so this summary can detect schedule shifts, idle gaps, and missing revenue.',
      whyItMatters: 'Zero cases are currently loaded for the active facility and date filter.',
      entityTag: state.activeFacilityName,
      impactLabel: 'Required for live data',
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'ASC Administrator',
      targetTab: 'excel_csv_import',
      actionLabel: 'Import Data',
      sourceType: 'module_playbook'
    });
  } else {
    const firstTab = childPagesGuide[0]?.tabId || 'dashboard';
    defaultActions.push({
      id: `playbook-empty-check-${moduleId}`,
      priority: 'MONITOR',
      title: 'Widen filters or wait for case activity',
      plainAction: `No surgical cases match the current filter. Adjust the period/surgeon filter or open ${childPagesGuide[0]?.label || label} to configure setup.`,
      whyItMatters: 'Action priorities stay blank rather than showing fabricated or unfiltered numbers.',
      entityTag: state.activeFacilityName,
      impactLabel: 'No activity',
      impactUsd: 0,
      minutesSaved: 0,
      ownerRole: 'ASC Administrator',
      targetTab: firstTab,
      actionLabel: 'Open Page',
      sourceType: 'module_playbook'
    });
  }

  return {
    moduleId,
    label,
    subtitle: meta.subtitle,
    todayIso: state.todayIso,
    plainEnglishHeadline: `No surgical activity matches the current filter for ${label}. Load case logs or widen the date range to see concrete actions.`,
    statusTone: 'neutral',
    healthScore: null,
    dataConfidence: 'no_activity',
    keyNumbers: [
      { label: 'Active Cases', value: '0', tone: 'neutral', hint: 'Filtered cohort', confidence: 'no_activity' },
      { label: 'Actions Found', value: '0', tone: 'neutral', hint: 'No live issues', confidence: 'no_activity' },
      { label: 'Est. Upside', value: '$0', tone: 'neutral', hint: 'No cases in range', confidence: 'no_activity' }
    ],
    actions: defaultActions,
    horizonCounts: {
      total: defaultActions.length,
      actionableNow: defaultActions.length,
      today: 0,
      upcoming: 0,
      predictive: 0,
      past: 0
    },
    childPagesGuide,
    totalUpsideUsd: 0,
    totalHoursRecovered: 0,
    dataCaveats: ['No surgeries matched the active facility/date/surgeon filter. Values are intentionally neutral rather than falling back to unfiltered data.'],
    centerOverview: {
      todayIso: state.todayIso,
      totalActions: 0,
      doFirstCount: 0,
      pastPatternCount: 0,
      predictiveCount: 0,
      totalUpsideUsd: 0,
      totalHoursRecovered: 0,
      activeCasesCount: 0
    }
  };
}

function getCommonDataCaveats(state) {
  const caveats = [];
  if (state.futureCases.length > 0) {
    caveats.push(`${state.futureCases.length} future scheduled case(s) (after ${state.todayIso}) are excluded from past-date billing and revenue leakage alerts.`);
  }
  if (!state.hasRecordedTimestamps) {
    caveats.push('Actual wheels-in/wheels-out timestamps are not recorded on these cases; schedule shifts rely on scheduled times and durations.');
  }
  if (!state.hasRecordedTurnovers) {
    caveats.push('Recorded room turnovers are missing; changeover estimates use a conservative 25m benchmark where noted.');
  }
  return caveats;
}

function buildModulePayload(moduleId, state) {
  if (state.isEmpty) return buildEmptyModuleSummary(moduleId, state);

  const group = getGroupMeta(moduleId);
  const label = group?.label || moduleId;
  const meta = MODULE_META[moduleId] || { subtitle: '' };
  const childPagesGuide = getChildPagesGuide(moduleId);
  const opt = state.optimization;
  const optSum = opt?.summary || {};
  const optRecs = opt?.recommendations || [];
  const cap = state.orUtil?.facilityCapacitySummary || {};
  const dataConfidence = state.hasRecordedTimestamps ? 'recorded_actual' : 'estimated';
  const baseCaveats = getCommonDataCaveats(state);
  const caveats = [...baseCaveats];

  const centerUpsideUsd = round2(toNum(optSum.totalEstimatedUpsideUsd));
  const schedActions = state.scheduleActions || [];
  const actionableSchedActions = schedActions.filter((a) => a.horizon !== 'PAST');
  const pastSchedActions = schedActions.filter((a) => a.horizon === 'PAST');
  const allSchedMinutes = actionableSchedActions.reduce((s, a) => s + toNum(a.minutesSaved), 0);
  const predictiveActions = buildPredictiveActions(state);

  let headline;
  let healthScore;
  let keyNumbers;
  let rawActions = [];
  let conservativeCapUsd = null;

  switch (moduleId) {
    case 'executive_overview': {
      const topSched = actionableSchedActions.slice(0, 3);
      const topOpt = optRecs.slice(0, 4).map((r) => mapOptRecToAction(r, 'next_best_financial_action'));
      const topCase = state.decisionActions
        .filter((a) => ['UNBILLED_CASE_EXPEDITE', 'UNDERPAYMENT_RECOVERY', 'IMPLANT_CARVEOUT_CLAIM'].includes(String(a.category || '').toUpperCase()))
        .slice(0, 3)
        .map((a) => mapDecisionToAction(a, 'revenue_leakage'));
      rawActions = sortActions(dedupeActions([...topSched, ...predictiveActions.slice(0, 2), ...topOpt, ...topCase])).slice(0, 10);
      conservativeCapUsd = centerUpsideUsd > 0 ? centerUpsideUsd : null;

      const orUtilPct = toNum(optSum.currentOrUtilWithToPct);
      const dqScore = toNum(state.dqAudit?.overallReadinessScore ?? state.dqAudit?.overallScore);
      const leakUsd = toNum(optSum.pastLeakageRecoveryUsd);
      healthScore = clampScore(
        (orUtilPct * 0.45) +
        ((dqScore > 0 ? dqScore : 75) * 0.25) +
        (leakUsd > 5000 ? 10 : leakUsd > 0 ? 20 : 30)
      );

      keyNumbers = [
        { label: 'Active Cases', value: String(state.activeCases.length), tone: 'neutral', hint: `${state.pastActiveCases.length} past/today · ${state.futureCases.length} upcoming`, confidence: 'recorded_actual' },
        { label: 'OR Util (w/ TO)', value: fmtPct(orUtilPct), tone: orUtilPct >= 75 ? 'good' : orUtilPct >= 55 ? 'warn' : 'critical', hint: `${optSum.activeRoomsCount || 0}/${optSum.configuredRoomsCount || 0} ORs active`, confidence: dataConfidence },
        { label: 'Past Leakage', value: fmtUsd(leakUsd), tone: leakUsd === 0 ? 'good' : leakUsd >= 2500 ? 'critical' : 'warn', hint: `${optSum.pastLeakageCasesCount || 0} past cases`, confidence: 'estimated' },
        { label: 'Est. Upside', value: fmtUsd(centerUpsideUsd), tone: centerUpsideUsd > 0 ? 'good' : 'neutral', hint: 'Deduplicated total', confidence: 'estimated' }
      ];

      if (rawActions.length > 0) {
        const doFirst = rawActions.filter((a) => a.priority === 'DO_FIRST').length;
        headline = `Your center has ${doFirst} urgent action${doFirst === 1 ? '' : 's'} right now with ${fmtUsd(centerUpsideUsd)} in estimated upside — start with ${rawActions[0].title.toLowerCase()}.`;
      } else {
        headline = `Operations are running steadily across ${state.activeCases.length} active cases with no urgent schedule or billing flags.`;
      }
      if (conservativeCapUsd !== null) {
        caveats.push('Combined upside avoids double-counting overlapping idle OR capacity and unused surgeon block time.');
      }
      break;
    }

    case 'surgical_operations': {
      const orOptRecs = optRecs
        .filter((r) => ['or_utilization', 'blocks', 'turnover'].includes(String(r.category || '').toLowerCase()))
        .map((r) => mapOptRecToAction(r, 'or_utilization'));
      const cancelActions = state.decisionActions
        .filter((a) => String(a.id || '').startsWith('nbfa-canc-'))
        .slice(0, 3)
        .map((a) => mapDecisionToAction(a, 'cancellations'));
      rawActions = sortActions(dedupeActions([...actionableSchedActions, ...predictiveActions, ...orOptRecs, ...cancelActions, ...pastSchedActions])).slice(0, 14);

      const idleCount = schedActions.filter((a) => a.type === 'idle_gap_shift').length;
      const consCount = schedActions.filter((a) => a.type === 'room_consolidation').length;
      const overCount = schedActions.filter((a) => a.type === 'overrun_shift').length;
      const turnCount = schedActions.filter((a) => a.type === 'turnover_reduction').length;
      const orUtilPct = toNum(optSum.currentOrUtilWithToPct);

      healthScore = clampScore(orUtilPct - Math.min(20, (overCount * 5) + (consCount * 4) + (turnCount * 2)) + 15);
      conservativeCapUsd = Math.max(
        toNum(optSum.totalWastedBlockOpportunityUsd),
        actionableSchedActions.reduce((s, a) => s + toNum(a.impactUsd), 0)
      );

      keyNumbers = [
        { label: 'OR Util (w/ TO)', value: fmtPct(orUtilPct), tone: orUtilPct >= 75 ? 'good' : orUtilPct >= 55 ? 'warn' : 'critical', hint: 'Target ≥75%', confidence: dataConfidence },
        { label: 'Time Shifts', value: String(idleCount + overCount), tone: (idleCount + overCount) === 0 ? 'good' : 'warn', hint: `${idleCount} idle gaps · ${overCount} overruns`, confidence: dataConfidence },
        { label: 'Consolidations', value: String(consCount), tone: consCount === 0 ? 'good' : 'warn', hint: 'Pairs fitting in 8 hrs', confidence: 'estimated' },
        { label: 'Slow Turnovers', value: String(turnCount), tone: turnCount === 0 ? 'good' : 'warn', hint: '>25m recorded changeover', confidence: state.hasRecordedTurnovers ? 'recorded_actual' : 'no_activity' }
      ];

      if (actionableSchedActions.length > 0) {
        const upIdle = actionableSchedActions.filter((a) => a.type === 'idle_gap_shift').length;
        const upCons = actionableSchedActions.filter((a) => a.type === 'room_consolidation').length;
        const upOver = actionableSchedActions.filter((a) => a.type === 'overrun_shift').length;
        const upTurn = actionableSchedActions.filter((a) => a.type === 'turnover_reduction').length;
        const parts = [];
        if (upCons > 0) parts.push(`${upCons} room consolidation${upCons === 1 ? '' : 's'}`);
        if (upIdle > 0) parts.push(`${upIdle} idle-gap shift${upIdle === 1 ? '' : 's'}`);
        if (upOver > 0) parts.push(`${upOver} overrun move${upOver === 1 ? '' : 's'}`);
        if (upTurn > 0) parts.push(`${upTurn} slow changeover${upTurn === 1 ? '' : 's'}`);
        const pastNote = pastSchedActions.length > 0 ? ` (${pastSchedActions.length} past pattern(s) moved to Monitor)` : '';
        headline = `Actionable today/upcoming: ${parts.join(', ')} (${fmtHours(allSchedMinutes)} recoverable)${pastNote}.`;
      } else if (pastSchedActions.length > 0) {
        headline = `All ${pastSchedActions.length} detected schedule gap(s)/consolidation(s) occurred before ${state.todayIso} — apply those lessons and the ${predictiveActions.length} predictive forecast(s) to upcoming schedules.`;
      } else {
        headline = `No >45m idle gaps, >25m recorded turnovers, overruns, or room consolidations detected across ${state.activeCases.length} active cases.`;
      }
      break;
    }

    case 'surgeons_workforce': {
      const blockRecs = optRecs
        .filter((r) => r.category === 'blocks')
        .map((r) => mapOptRecToAction(r, 'block_utilization'));

      const ledgers = Array.isArray(state.orUtil?.surgeonLedgers) ? state.orUtil.surgeonLedgers : [];
      const lowBlockSurgeons = ledgers.filter((l) => l.allocation_mode !== 'OPEN_POOL' && toNum(l.unused_block_minutes) >= 60);
      const implantRows = Array.isArray(state.enterprise?.implantVariance) ? state.enterprise.implantVariance : [];
      const implantVarianceActions = implantRows
        .filter((r) => toNum(r.variance) > 250 || toNum(r.varianceAmount) > 250)
        .slice(0, 3)
        .map((r, i) => ({
          id: `sw-impvar-${i + 1}`,
          priority: 'DO_SOON',
          title: `Review implant variance for ${formatDrSurname({ doctor_name: r.surgeonName || r.surgeon })}`,
          plainAction: `Align preference cards for ${r.cptCode || 'high-cost cases'} to close ${fmtUsd(r.variance ?? r.varianceAmount)} supply variance.`,
          whyItMatters: 'Reducing implant variation across surgeons lowers per-case supply cost without changing volume.',
          entityTag: cleanPhiText([formatDrSurname({ doctor_name: r.surgeonName || r.surgeon }), r.cptCode ? `CPT ${r.cptCode}` : ''].filter(Boolean).join(' · ')),
          impactLabel: `Est. ${fmtUsd(r.variance ?? r.varianceAmount)}`,
          impactUsd: round2(toNum(r.variance ?? r.varianceAmount)),
          minutesSaved: 0,
          ownerRole: 'Clinical Manager / Surgeon Champion',
          targetTab: 'surgeon_implant_variance',
          actionLabel: 'Compare Cards',
          sourceType: 'live_optimization'
        }));

      const staffingConsolidations = actionableSchedActions
        .filter((a) => a.type === 'room_consolidation')
        .slice(0, 2);

      rawActions = sortActions(dedupeActions([...blockRecs, ...implantVarianceActions, ...staffingConsolidations])).slice(0, 8);
      const avgBlockUtil = toNum(cap.facilityAdjustedBlockUtilizationPct ?? optSum.currentOrUtilWithToPct);
      healthScore = clampScore(avgBlockUtil > 0 ? Math.min(100, avgBlockUtil + 10) : 70);

      const distinctSurgeons = new Set(state.activeCases.map((s) => formatDrSurname(s, state.surgeonsById))).size;
      keyNumbers = [
        { label: 'Active Surgeons', value: String(distinctSurgeons), tone: 'neutral', hint: 'Performing in range', confidence: 'recorded_actual' },
        { label: 'Unused Block Hrs', value: `${round1(optSum.totalUnusedBlockHours)}h`, tone: toNum(optSum.totalUnusedBlockHours) < 2 ? 'good' : 'warn', hint: `${lowBlockSurgeons.length} holder(s) underused`, confidence: dataConfidence },
        { label: 'Staffed Roster', value: String(state.staffList.length), tone: state.staffList.length > 0 ? 'neutral' : 'warn', hint: 'Loaded clinical staff', confidence: 'recorded_actual' },
        { label: 'Block Opp. Cost', value: fmtUsd(optSum.totalWastedBlockOpportunityUsd), tone: toNum(optSum.totalWastedBlockOpportunityUsd) === 0 ? 'good' : 'warn', hint: 'Conservative estimate', confidence: 'estimated' }
      ];

      headline = lowBlockSurgeons.length > 0
        ? `${lowBlockSurgeons.length} surgeon block holder(s) left ${round1(optSum.totalUnusedBlockHours)}h unused — release or rightsize blocks to free room for waiting cases.`
        : `Surgeon block allocation looks balanced across ${distinctSurgeons} active surgeon(s); focus on preference-card cost discipline.`;
      break;
    }

    case 'financial_intelligence': {
      const cptRecs = optRecs
        .filter((r) => String(r.id || '').includes('cpt') || String(r.id || '').includes('high-yield'))
        .map((r) => mapOptRecToAction(r, 'cpt_economics'));
      const totalRev = toNum(state.pnl?.totalRevenue ?? state.activeCases.reduce((s, c) => s + getCaseRevenueSafe(c), 0));
      const totalMargin = toNum(state.pnl?.contributionMargin ?? state.pnl?.netOperatingIncome ?? 0);
      const marginPct = totalRev > 0 ? round1((totalMargin / totalRev) * 100) : 0;
      const totalOrHrs = toNum(optSum.activeCasesCount) > 0
        ? round1(state.activeCases.reduce((s, c) => s + getCaseDurationMinutesSafe(c), 0) / 60)
        : 0;
      const marginPerOrHr = totalOrHrs > 0 ? Math.round(totalMargin / totalOrHrs) : 0;

      const negPastCases = state.pastActiveCases.filter((s) => {
        const rev = getCaseRevenueSafe(s);
        const cost = toNum(s.supplies ?? s.supplies_cost) + toNum(s.implants ?? s.implants_cost) + toNum(s.labor ?? s.actual_labor_cost);
        return rev > 0 && cost > rev;
      });
      if (negPastCases.length > 0 && cptRecs.every((r) => !r.id.includes('neg'))) {
        const drag = round2(negPastCases.reduce((s, c) => {
          const rev = getCaseRevenueSafe(c);
          const cost = toNum(c.supplies ?? c.supplies_cost) + toNum(c.implants ?? c.implants_cost) + toNum(c.labor ?? c.actual_labor_cost);
          return s + (cost - rev);
        }, 0));
        rawActions.push({
          id: 'fin-neg-margin-cases',
          priority: drag >= 1500 ? 'DO_FIRST' : 'DO_SOON',
          title: `Inspect ${negPastCases.length} negative-margin past case${negPastCases.length === 1 ? '' : 's'}`,
          plainAction: `Open Case Profitability to check whether low payer rates or high implant/supply costs drove the ${fmtUsd(drag)} loss.`,
          whyItMatters: 'Direct costs exceeded expected reimbursement on completed/past cases (future scheduled cases excluded).',
          entityTag: `${negPastCases.length} past cases`,
          impactLabel: `${fmtUsd(drag)} drag`,
          impactUsd: drag,
          minutesSaved: 0,
          ownerRole: 'CFO / ASC Administrator',
          targetTab: 'case_ledger',
          actionLabel: 'Inspect Cases',
          sourceType: 'live_case'
        });
      }

      const revOptRecs = optRecs
        .filter((r) => r.category === 'revenue' && !String(r.id || '').includes('payer'))
        .map((r) => mapOptRecToAction(r, 'cpt_economics'));
      rawActions = sortActions(dedupeActions([...rawActions, ...cptRecs, ...revOptRecs])).slice(0, 8);
      healthScore = clampScore(marginPct >= 35 ? 88 : marginPct >= 20 ? 74 : marginPct > 0 ? 58 : 42);

      keyNumbers = [
        { label: 'Est. Revenue', value: fmtUsd(totalRev), tone: totalRev > 0 ? 'neutral' : 'warn', hint: `${state.activeCases.length} active cases`, confidence: 'estimated' },
        { label: 'Contrib. Margin', value: fmtPct(marginPct), tone: marginPct >= 30 ? 'good' : marginPct >= 15 ? 'warn' : 'critical', hint: fmtUsd(totalMargin), confidence: 'estimated' },
        { label: 'Margin / OR Hr', value: `${fmtUsd(marginPerOrHr)}/hr`, tone: marginPerOrHr >= 1000 ? 'good' : marginPerOrHr >= 500 ? 'warn' : 'neutral', hint: `${totalOrHrs} total OR hrs`, confidence: dataConfidence },
        { label: 'Negative Cases', value: String(negPastCases.length), tone: negPastCases.length === 0 ? 'good' : 'critical', hint: 'Past cases only', confidence: 'estimated' }
      ];

      headline = negPastCases.length > 0
        ? `${negPastCases.length} past case(s) lost money against direct costs — prioritize high-margin CPTs and renegotiate underwater procedures.`
        : `Estimated contribution margin is ${fmtPct(marginPct)} (${fmtUsd(marginPerOrHr)}/OR hr); steer open slots toward your top-yielding CPTs.`;
      break;
    }

    case 'billing_collections': {
      const leakRecs = optRecs
        .filter((r) => String(r.id || '').startsWith('opt-rev-unbilled') || String(r.id || '').startsWith('opt-rev-contract') || String(r.id || '').includes('payer'))
        .map((r) => mapOptRecToAction(r, 'revenue_leakage'));
      const caseBillingActions = state.decisionActions
        .filter((a) => ['UNBILLED_CASE_EXPEDITE', 'UNDERPAYMENT_RECOVERY'].includes(String(a.category || '').toUpperCase()))
        .slice(0, 6)
        .map((a) => mapDecisionToAction(a, 'revenue_leakage'));
      rawActions = sortActions(dedupeActions([...leakRecs, ...caseBillingActions])).slice(0, 10);

      const pastLeakUsd = toNum(optSum.pastLeakageRecoveryUsd);
      const pastLeakCount = toNum(optSum.pastLeakageCasesCount);
      const unbilledPast = state.pastActiveCases.filter((s) => getCaseRevenueSafe(s) <= 0).length;
      const collectionPct = toNum(state.rcm?.collectionRatePct ?? state.rcm?.netCollectionRate ?? 0);
      conservativeCapUsd = pastLeakUsd > 0 ? Math.max(pastLeakUsd, rawActions.reduce((s, a) => s + a.impactUsd, 0) * 0.65) : null;

      healthScore = clampScore(
        (unbilledPast === 0 ? 45 : Math.max(10, 45 - unbilledPast * 5)) +
        (pastLeakUsd === 0 ? 35 : pastLeakUsd < 2500 ? 22 : 10) +
        (collectionPct >= 90 ? 20 : collectionPct >= 75 ? 12 : 8)
      );

      keyNumbers = [
        { label: 'Past Leakage', value: fmtUsd(pastLeakUsd), tone: pastLeakUsd === 0 ? 'good' : 'critical', hint: `${pastLeakCount} past case(s)`, confidence: 'estimated' },
        { label: 'Unbilled Past', value: String(unbilledPast), tone: unbilledPast === 0 ? 'good' : 'critical', hint: 'Excludes future cases', confidence: 'recorded_actual' },
        { label: 'Future Excluded', value: String(state.futureCases.length), tone: 'neutral', hint: 'Scheduled after today', confidence: 'recorded_actual' },
        { label: 'Billing Flags', value: String(caseBillingActions.length), tone: caseBillingActions.length === 0 ? 'good' : 'warn', hint: 'Case-level queue', confidence: 'estimated' }
      ];

      headline = pastLeakUsd > 0 || unbilledPast > 0
        ? `Collect ${fmtUsd(pastLeakUsd)} across ${pastLeakCount} past case(s) (${unbilledPast} unbilled). Future scheduled cases are safely excluded.`
        : `No past-date unbilled cases or contract underpayments flagged in the current filter.`;
      if (state.decisionActions.length === 0 && rawActions.length === 0) {
        rawActions.push({
          id: 'rcm-monitor-era',
          priority: 'MONITOR',
          title: 'Reconcile latest ERA 835 remittances',
          plainAction: 'Import recent payer remittance files to verify paid amounts match contracted fee schedules.',
          whyItMatters: 'Prevents silent payer underpayments from aging past appeal deadlines.',
          entityTag: state.activeFacilityName,
          impactLabel: 'Preventive check',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'Billing Lead',
          targetTab: 'edi_835_remittance',
          actionLabel: 'Open Payments',
          sourceType: 'module_playbook'
        });
      }
      break;
    }

    case 'contracts_supplies': {
      const carveActions = state.decisionActions
        .filter((a) => String(a.category || '').toUpperCase() === 'IMPLANT_CARVEOUT_CLAIM')
        .slice(0, 5)
        .map((a) => mapDecisionToAction(a, 'case_implant_usage'));
      const payerRecs = optRecs
        .filter((r) => String(r.id || '').includes('payer'))
        .map((r) => ({ ...mapOptRecToAction(r, 'payer_contract_performance'), targetTab: 'payer_contract_performance', actionLabel: 'Review Contract' }));
      const supplyLeakRecs = optRecs
        .filter((r) => String(r.id || '').includes('unbilled_implant'))
        .map((r) => ({ ...mapOptRecToAction(r, 'case_implant_usage'), targetTab: 'case_implant_usage', actionLabel: 'Audit Implants' }));

      rawActions = sortActions(dedupeActions([...supplyLeakRecs, ...carveActions, ...payerRecs])).slice(0, 8);

      const totalSupplies = state.activeCases.reduce((s, c) => s + toNum(c.supplies ?? c.supplies_cost), 0);
      const totalImplants = state.activeCases.reduce((s, c) => s + toNum(c.implants ?? c.implants_cost), 0);
      const totalRev = state.activeCases.reduce((s, c) => s + getCaseRevenueSafe(c), 0);
      const supplyPct = totalRev > 0 ? round1(((totalSupplies + totalImplants) / totalRev) * 100) : 0;

      healthScore = clampScore(
        (supplyPct <= 25 ? 85 : supplyPct <= 35 ? 72 : 55) - Math.min(20, carveActions.length * 5)
      );

      keyNumbers = [
        { label: 'Supply + Implant %', value: fmtPct(supplyPct), tone: supplyPct <= 25 ? 'good' : supplyPct <= 35 ? 'warn' : 'critical', hint: 'Share of est. revenue', confidence: 'estimated' },
        { label: 'Total Implants', value: fmtUsd(totalImplants), tone: 'neutral', hint: 'Across active cases', confidence: 'recorded_actual' },
        { label: 'Carve-Out Alerts', value: String(carveActions.length), tone: carveActions.length === 0 ? 'good' : 'critical', hint: 'Cost > reimbursement', confidence: 'estimated' },
        { label: 'Contract Actions', value: String(payerRecs.length), tone: payerRecs.length === 0 ? 'good' : 'warn', hint: 'Payer friction flags', confidence: 'estimated' }
      ];

      headline = carveActions.length > 0
        ? `${carveActions.length} case(s) have implant + supply spend exceeding reimbursement — audit carve-outs and vendor invoices first.`
        : `Supply and implant costs represent ${fmtPct(supplyPct)} of revenue; keep vendor pricing and contract rates up to date.`;

      if (rawActions.length === 0) {
        rawActions.push({
          id: 'cs-upload-invoices',
          priority: 'MONITOR',
          title: 'Validate implant costs against vendor invoices',
          plainAction: 'Upload recent purchase orders/invoices to verify actual unit prices match contracted vendor tiers.',
          whyItMatters: 'Catches off-contract markups before they erode case margins.',
          entityTag: state.activeFacilityName,
          impactLabel: 'Cost protection',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'Materials Manager',
          targetTab: 'vendor_invoice_import',
          actionLabel: 'Import Invoices',
          sourceType: 'module_playbook'
        });
      }
      break;
    }

    case 'reports_analytics': {
      const doFirstCount = schedActions.filter((a) => a.priority === 'DO_FIRST').length;
      const pastLeakUsd = toNum(optSum.pastLeakageRecoveryUsd);
      rawActions = [
        {
          id: 'rep-daily-brief',
          priority: doFirstCount > 0 ? 'DO_FIRST' : 'DO_SOON',
          title: 'Run Daily Administrator Brief',
          plainAction: 'Open today’s one-page brief to align charge nurse, scheduler, and billing leads on immediate room shifts and delays.',
          whyItMatters: `${schedActions.length} live schedule optimization(s) detected across your current filter.`,
          entityTag: state.todayIso,
          impactLabel: `${schedActions.length} live flags`,
          impactUsd: 0,
          minutesSaved: Math.round(allSchedMinutes),
          ownerRole: 'ASC Administrator',
          targetTab: 'daily_admin_brief',
          actionLabel: 'Open Daily Brief',
          sourceType: 'module_playbook'
        },
        {
          id: 'rep-leakage-weekly',
          priority: pastLeakUsd > 0 ? 'DO_FIRST' : 'MONITOR',
          title: 'Export Revenue Recovery Report',
          plainAction: pastLeakUsd > 0
            ? `Generate the recovery packet covering ${fmtUsd(pastLeakUsd)} across ${optSum.pastLeakageCasesCount || 0} past-date cases.`
            : 'Archive a clean weekly check confirming zero past-date leakage.',
          whyItMatters: 'Gives billers a single auditable worklist excluding future scheduled dates.',
          entityTag: `${optSum.pastLeakageCasesCount || 0} past cases`,
          impactLabel: pastLeakUsd > 0 ? fmtUsd(pastLeakUsd) : 'Clean week',
          impactUsd: round2(pastLeakUsd),
          minutesSaved: 0,
          ownerRole: 'Billing Lead / CFO',
          targetTab: 'weekly_revenue_leakage_report',
          actionLabel: 'Run Report',
          sourceType: pastLeakUsd > 0 ? 'live_optimization' : 'module_playbook'
        },
        {
          id: 'rep-monthly-cfo',
          priority: 'DO_SOON',
          title: 'Prepare Executive Monthly Report',
          plainAction: 'Bundle margin, OR utilization, and payer realization trends for leadership review.',
          whyItMatters: 'Connects daily schedule shifts directly to monthly cash flow outcomes.',
          entityTag: state.activeFacilityName,
          impactLabel: 'Leadership packet',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'CFO / Administrator',
          targetTab: 'monthly_cfo_report',
          actionLabel: 'Open CFO Report',
          sourceType: 'module_playbook'
        }
      ];

      healthScore = clampScore(state.dqAudit?.overallReadinessScore ?? 80);
      keyNumbers = [
        { label: 'Core Packets', value: '6', tone: 'neutral', hint: 'Ready-to-run briefs', confidence: 'recorded_actual' },
        { label: 'Live Schedule Flags', value: String(schedActions.length), tone: schedActions.length > 0 ? 'warn' : 'good', hint: 'Feed into Daily Brief', confidence: dataConfidence },
        { label: 'Past Leakage', value: fmtUsd(pastLeakUsd), tone: pastLeakUsd > 0 ? 'critical' : 'good', hint: 'Feed into Weekly Report', confidence: 'estimated' },
        { label: 'Data Readiness', value: fmtPct(state.dqAudit?.overallReadinessScore ?? 0), tone: toNum(state.dqAudit?.overallReadinessScore) >= 80 ? 'good' : 'warn', hint: 'Before board export', confidence: 'recorded_actual' }
      ];
      headline = pastLeakUsd > 0
        ? `Start with the Daily Admin Brief and Weekly Revenue Recovery Report (${fmtUsd(pastLeakUsd)} flagged for follow-up).`
        : `Data is ready to package — run the Daily Admin Brief for huddle and Monthly CFO Report for leadership review.`;
      break;
    }

    case 'data_settings': {
      const missingTsCount = state.activeCases.filter((s) => !s.actual_start_time && toNum(s.actual_duration_minutes) <= 0).length;
      const missingToCount = toNum(cap.missingTurnoverFollowOnCount);
      const tickets = Array.isArray(state.dqAudit?.exceptionTickets) ? state.dqAudit.exceptionTickets : [];
      const dqScore = toNum(state.dqAudit?.overallReadinessScore ?? state.dqAudit?.overallScore ?? 0);

      if (missingTsCount > 0) {
        rawActions.push({
          id: 'dq-missing-timestamps',
          priority: missingTsCount >= 5 ? 'DO_FIRST' : 'DO_SOON',
          title: `Record actual room times on ${missingTsCount} case${missingTsCount === 1 ? '' : 's'}`,
          plainAction: 'Ensure wheels-in/wheels-out or actual duration minutes are imported from your SIS feed so schedule shifts use real timing.',
          whyItMatters: 'Without actual room times, utilization and gap calculations rely on scheduled estimates.',
          entityTag: `${missingTsCount} cases`,
          impactLabel: 'Accuracy fix',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'OR Charge Nurse / IT',
          targetTab: 'sis_integration',
          actionLabel: 'Check SIS Feed',
          sourceType: 'live_case'
        });
      }
      if (missingToCount > 0) {
        rawActions.push({
          id: 'dq-missing-turnovers',
          priority: 'DO_SOON',
          title: `Capture missing turnover times (${missingToCount} follow-on cases)`,
          plainAction: 'Fill room changeover timestamps so real >25m bottlenecks stand out instead of using default 25m assumptions.',
          whyItMatters: 'True changeover visibility lets teams cut avoidable delays.',
          entityTag: `${missingToCount} follow-on cases`,
          impactLabel: 'Tracking fix',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'OR Charge Nurse',
          targetTab: 'data_quality_framework',
          actionLabel: 'View Readiness',
          sourceType: 'live_case'
        });
      }
      if (tickets.length > 0) {
        rawActions.push({
          id: 'dq-exception-queue',
          priority: tickets.length >= 10 ? 'DO_FIRST' : 'DO_SOON',
          title: `Resolve ${tickets.length} data issue ticket${tickets.length === 1 ? '' : 's'}`,
          plainAction: 'Open Data Issues to fix missing CPT codes, zero costs, or unmapped records on past cases.',
          whyItMatters: 'Clean inputs make every financial and utilization KPI trustworthy for board decisions.',
          entityTag: `${tickets.length} flagged tickets`,
          impactLabel: 'Data quality',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'Data Admin / Coding',
          targetTab: 'import_exception_queue',
          actionLabel: 'Fix Issues',
          sourceType: 'live_case'
        });
      }
      if (state.operatingRooms.length === 0) {
        rawActions.push({
          id: 'dq-configure-ors',
          priority: 'DO_FIRST',
          title: 'Configure operating room shifts',
          plainAction: 'Add your OR suites and shift hours (defaulting to 07:00–16:00) so idle capacity and overrun checks match your real center.',
          whyItMatters: 'Prevents misstating daily staffed room hours.',
          entityTag: state.activeFacilityName,
          impactLabel: 'Setup fix',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'ASC Administrator',
          targetTab: 'settings',
          actionLabel: 'Open Settings',
          sourceType: 'module_playbook'
        });
      }
      if (rawActions.length === 0) {
        rawActions.push({
          id: 'dq-all-clean',
          priority: 'MONITOR',
          title: 'Spot-check data source freshness',
          plainAction: 'Confirm your last SIS or CSV upload is current before sharing leadership reports.',
          whyItMatters: 'Keeps daily shift recommendations accurate.',
          entityTag: state.activeFacilityName,
          impactLabel: 'Routine check',
          impactUsd: 0,
          minutesSaved: 0,
          ownerRole: 'ASC Administrator',
          targetTab: 'source_provenance',
          actionLabel: 'View History',
          sourceType: 'module_playbook'
        });
      }

      healthScore = clampScore(dqScore > 0 ? dqScore : (tickets.length === 0 ? 85 : 65));
      keyNumbers = [
        { label: 'Readiness Score', value: fmtPct(dqScore), tone: dqScore >= 82 ? 'good' : dqScore >= 62 ? 'warn' : 'critical', hint: 'Overall data health', confidence: 'recorded_actual' },
        { label: 'Open Tickets', value: String(tickets.length), tone: tickets.length === 0 ? 'good' : 'warn', hint: 'Past cases only', confidence: 'recorded_actual' },
        { label: 'No Actual Times', value: String(missingTsCount), tone: missingTsCount === 0 ? 'good' : 'warn', hint: 'Using scheduled mins', confidence: 'recorded_actual' },
        { label: 'Missing Turnovers', value: String(missingToCount), tone: missingToCount === 0 ? 'good' : 'warn', hint: 'Imputed at 25m', confidence: 'recorded_actual' }
      ];
      headline = tickets.length > 0 || missingTsCount > 0
        ? `Fix ${tickets.length} data ticket(s) and capture actual room times on ${missingTsCount} case(s) to sharpen every score across the app.`
        : `Core case data looks clean (${fmtPct(dqScore)} readiness). Keep SIS/CSV feeds synced regularly.`;
      break;
    }

    default:
      return buildEmptyModuleSummary(moduleId, state);
  }

  const orderedActions = sortActions(dedupeActions(rawActions)).map((a) => (
    a.horizon ? a : { ...a, horizon: a.sourceType === 'predictive' ? 'PREDICTIVE' : 'ACTION_NOW' }
  ));
  const { totalUpsideUsd, totalHoursRecovered } = summarizeActionTotals(orderedActions, { conservativeCapUsd });

  const horizonCounts = {
    total: orderedActions.length,
    actionableNow: orderedActions.filter((a) => a.horizon !== 'PAST').length,
    today: orderedActions.filter((a) => a.horizon === 'TODAY').length,
    upcoming: orderedActions.filter((a) => a.horizon === 'UPCOMING').length,
    predictive: orderedActions.filter((a) => a.horizon === 'PREDICTIVE').length,
    past: orderedActions.filter((a) => a.horizon === 'PAST').length
  };

  const centerDoFirst = sortActions(dedupeActions([
    ...actionableSchedActions,
    ...predictiveActions,
    ...optRecs.map((r) => mapOptRecToAction(r, 'dashboard'))
  ])).filter((a) => a.priority === 'DO_FIRST' && a.horizon !== 'PAST').length;

  return {
    moduleId,
    label,
    subtitle: meta.subtitle,
    todayIso: state.todayIso,
    plainEnglishHeadline: cleanPhiText(headline),
    statusTone: getHealthTone(healthScore),
    healthScore,
    dataConfidence,
    keyNumbers,
    actions: orderedActions,
    horizonCounts,
    childPagesGuide,
    totalUpsideUsd,
    totalHoursRecovered,
    dataCaveats: caveats,
    centerOverview: {
      todayIso: state.todayIso,
      totalActions: actionableSchedActions.length + predictiveActions.length + optRecs.length,
      doFirstCount: centerDoFirst,
      pastPatternCount: pastSchedActions.length,
      predictiveCount: predictiveActions.length,
      totalUpsideUsd: centerUpsideUsd,
      totalHoursRecovered: round1(allSchedMinutes / 60),
      activeCasesCount: state.activeCases.length
    }
  };
}

/**
 * Builds the plain-English action summary payload for a single module ID.
 */
export function buildModuleActionSummary(moduleId, context = {}) {
  const safeId = MODULE_SUMMARY_IDS.includes(moduleId) ? moduleId : 'executive_overview';
  const state = buildSharedContextState(context);
  return buildModulePayload(safeId, state);
}

/**
 * Builds plain-English action summaries for all 8 customer-facing modules
 * plus deduplicated center-wide totals (computing heavy analytics only once).
 */
export function buildAllModuleActionSummaries(context = {}) {
  const state = buildSharedContextState(context);
  const modules = {};
  const allActionMap = new Map();

  MODULE_SUMMARY_IDS.forEach((id) => {
    const summary = buildModulePayload(id, state);
    modules[id] = summary;
    summary.actions.forEach((a) => {
      if (a && a.id && !allActionMap.has(a.id)) {
        allActionMap.set(a.id, a);
      }
    });
  });

  const allUniqueActions = sortActions([...allActionMap.values()]);
  const centerUpsideUsd = state.isEmpty
    ? 0
    : round2(toNum(state.optimization?.summary?.totalEstimatedUpsideUsd));
  const actionableScheduleMinutes = (state.scheduleActions || [])
    .filter((a) => a.horizon !== 'PAST')
    .reduce((sum, a) => sum + toNum(a.minutesSaved), 0);

  return {
    modules,
    centerTotals: {
      todayIso: state.todayIso,
      totalActions: allUniqueActions.length,
      doFirstCount: allUniqueActions.filter((a) => a.priority === 'DO_FIRST' && a.horizon !== 'PAST').length,
      scheduleShiftsCount: (state.scheduleActions || []).filter((a) => a.horizon !== 'PAST').length,
      pastPatternCount: (state.scheduleActions || []).filter((a) => a.horizon === 'PAST').length,
      predictiveCount: allUniqueActions.filter((a) => a.horizon === 'PREDICTIVE').length,
      totalUpsideUsd: centerUpsideUsd,
      totalHoursRecovered: round1(actionableScheduleMinutes / 60),
      activeCasesCount: state.activeCases.length,
      futureCasesExcluded: state.futureCases.length,
      dataConfidence: state.isEmpty ? 'no_activity' : (state.hasRecordedTimestamps ? 'recorded_actual' : 'estimated')
    }
  };
}
