/**
 * Zero-PHI Optimization Recommendations Engine for Assistant SHA.
 *
 * Combines live deterministic ASC analytics (OR utilization, block rightsizing,
 * turnover overrun analysis, past-date RCM revenue leakage, CPT margin/OR-hour,
 * and payer performance) into a ranked, dollar-backed action plan.
 *
 * Strict HIPAA Zero-PHI guarantee:
 *  - Never outputs patient names, MRNs, emails, phone numbers, or case-level PHI.
 *  - Never flags future scheduled surgeries as missing revenue / leakage.
 */

import {
  buildLiveEnterpriseReports,
  buildLiveOrAndBlockUtilization,
  isSurgeonHidden
} from './liveCaseLogAnalyticsService.js';
import {
  analyzeModule,
  MODULE_CATALOG,
  getModuleMeta,
  extractFacilitySnapshot
} from './moduleAnalysis/index.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';

const DEFAULT_TURNOVER_BENCHMARK_MINS = 25;
const TARGET_OR_UTIL_PCT = 75;
const UNDERUTILIZED_OR_PCT = 55;
const LOW_BLOCK_UTIL_PCT = 75;
const HIGH_BLOCK_UTIL_PCT = 85;
const MIN_RECOVERABLE_BLOCK_MINS = 60;

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const toNum = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

const fmtUsd = (n) => {
  const val = round2(n);
  const abs = Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return val < 0 ? `-$${abs}` : `$${abs}`;
};

const localIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isCancelledCase = (s) => {
  const st = String(s?.status || '').toLowerCase();
  return st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at) || Boolean(s?.deleted_at);
};

const getCaseRevenue = (s) => {
  const exp = toNum(s?.expected_reimbursement ?? s?.reimbursement);
  if (exp > 0) return exp;
  const billed = toNum(s?.billed_amount ?? s?.revenue);
  if (billed > 0) return billed;
  const paid = toNum(s?.insurance_paid) + toNum(s?.patient_paid);
  return paid > 0 ? paid : 0;
};

const getCaseDurationMins = (s) => {
  const actual = toNum(s?.actual_duration_minutes);
  if (actual > 0) return actual;
  const sched = toNum(s?.duration_minutes ?? s?.scheduled_duration_minutes);
  return sched > 0 ? sched : 60;
};

const getManualTurnoverMins = (s) => {
  const raw = toNum(s?.turnover_time ?? s?.turnover_minutes ?? s?.actual_turnover_minutes);
  return raw > 0 ? raw : 0;
};

const matchesMonthFilter = (dateVal, year, month) => {
  if (!year && !month) return true;
  const ds = String(dateVal || '').slice(0, 10);
  if (!/^\d{4}-\d{2}/.test(ds)) return false;
  const y = Number(ds.slice(0, 4));
  const m = Number(ds.slice(5, 7));
  if (year && y !== Number(year)) return false;
  if (month && m !== Number(month)) return false;
  return true;
};

const normalizeFocus = (focus) => {
  const f = String(focus || 'all').trim().toLowerCase();
  if (['or_utilization', 'utilization', 'or', 'capacity'].includes(f)) return 'or_utilization';
  if (['revenue', 'margin', 'leakage', 'financial', 'payer', 'cpt'].includes(f)) return 'revenue';
  if (['blocks', 'block', 'rightsizing', 'schedule'].includes(f)) return 'blocks';
  if (['turnover', 'turnovers', 'changeover'].includes(f)) return 'turnover';
  return 'all';
};

/**
 * Computes a deterministic, Zero-PHI optimization report and ranked recommendation list.
 */
export function buildOptimizationRecommendations({
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  payers = [],
  cptCodes = [],
  staffList = [],
  facilityOpexConfig = {},
  activeFacility = null,
  hiddenSurgeons = [],
  year = null,
  month = null,
  focus = 'all',
  limit = 8,
  todayIso = null,
  precomputed = null
} = {}) {
  const cleanToday = typeof todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : localIsoDate();
  const normalizedFocus = normalizeFocus(focus);
  const maxItems = Math.max(1, Math.min(15, Math.round(toNum(limit) || 8)));
  const hiddenNames = Array.isArray(hiddenSurgeons) ? hiddenSurgeons.filter(Boolean) : [];

  const periodLabel = year && month
    ? `${year}-${String(month).padStart(2, '0')}`
    : year
      ? String(year)
      : 'All Loaded Periods';

  const scopedSurgeries = (Array.isArray(surgeries) ? surgeries : []).filter((s) => {
    if (!s) return false;
    if (!matchesMonthFilter(s.date, year, month)) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(s, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const scopedBlocks = (Array.isArray(orBlockSchedule) ? orBlockSchedule : []).filter((b) => {
    if (!b) return false;
    if (b.date && !matchesMonthFilter(b.date, year, month)) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(b, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const scopedBlockDefs = (Array.isArray(blockDefinitions) ? blockDefinitions : []).filter((d) => {
    if (!d) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(d, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const activeCases = scopedSurgeries.filter((s) => !isCancelledCase(s));
  const cancelledCases = scopedSurgeries.filter(isCancelledCase);
  const pricedActiveCases = activeCases.filter((s) => getCaseRevenue(s) > 0);
  const totalExpectedRevenue = round2(pricedActiveCases.reduce((sum, s) => sum + getCaseRevenue(s), 0));
  const avgRevenuePerCase = pricedActiveCases.length > 0
    ? round2(totalExpectedRevenue / pricedActiveCases.length)
    : 0;
  const avgCaseDurationMins = activeCases.length > 0
    ? round1(activeCases.reduce((sum, s) => sum + getCaseDurationMins(s), 0) / activeCases.length)
    : 60;
  const effectiveCaseSlotMins = Math.max(30, avgCaseDurationMins + DEFAULT_TURNOVER_BENCHMARK_MINS);

  const orUtil = precomputed?.orUtil || buildLiveOrAndBlockUtilization({
    surgeries: scopedSurgeries,
    operatingRooms,
    orBlockSchedule: scopedBlocks,
    blockDefinitions: scopedBlockDefs,
    roomStaffingWindows,
    surgeonsList
  });

  const enterprise = precomputed?.enterprise || buildLiveEnterpriseReports(
    scopedSurgeries,
    surgeonsList,
    operatingRooms,
    scopedBlocks,
    payers,
    cptCodes,
    staffList,
    facilityOpexConfig,
    activeFacility
  );

  const cap = orUtil?.facilityCapacitySummary || {};
  const rooms = Array.isArray(orUtil?.roomSnapshots) ? orUtil.roomSnapshots : [];
  const activeRooms = rooms.filter((r) => r.is_active_in_period);
  const unusedRooms = rooms.filter((r) => !r.is_active_in_period);
  const ledgers = Array.isArray(orUtil?.surgeonLedgers) ? orUtil.surgeonLedgers : [];

  const totalStaffedMins = toNum(cap.totalStaffedMinutes);
  const totalInRoomMins = toNum(cap.totalInRoomMinutes);
  const totalTurnoverMins = toNum(cap.totalTurnoverMinutes);
  const totalUsedMins = totalInRoomMins + totalTurnoverMins;
  const totalIdleMins = toNum(cap.totalUnusedOrMinutes);
  const currentOrUtilWithToPct = totalStaffedMins > 0
    ? round2((totalUsedMins / totalStaffedMins) * 100)
    : 0;

  // Conservative fill target: fill idle capacity only up to 75% overall utilization
  const targetUsedMins = totalStaffedMins * (TARGET_OR_UTIL_PCT / 100);
  const fillableIdleMins = Math.max(0, round1(targetUsedMins - totalUsedMins));
  const potentialExtraCasesFromIdle = Math.floor(fillableIdleMins / effectiveCaseSlotMins);
  const idleFillPotentialRevUsd = round2(potentialExtraCasesFromIdle * avgRevenuePerCase);

  // Real manual turnover overruns (>25m) — excludes default-imputed 25m cases
  let turnoverOverrunCases = 0;
  let turnoverOverrunMins = 0;
  let backToBackCount = toNum(cap.backToBackZeroGapCasesCount);
  activeCases.forEach((s) => {
    const manualTo = getManualTurnoverMins(s);
    if (manualTo > DEFAULT_TURNOVER_BENCHMARK_MINS) {
      turnoverOverrunCases += 1;
      turnoverOverrunMins += manualTo - DEFAULT_TURNOVER_BENCHMARK_MINS;
    }
  });
  turnoverOverrunMins = round1(turnoverOverrunMins);
  const extraCasesFromTurnover = Math.floor(turnoverOverrunMins / effectiveCaseSlotMins);
  const turnoverRecoveryRevUsd = round2(extraCasesFromTurnover * avgRevenuePerCase);

  // Past-date RCM leakage (strictly excludes future scheduled dates and strips ALL patient fields)
  const rawOpportunities = Array.isArray(enterprise?.weeklyLeakage?.opportunities)
    ? enterprise.weeklyLeakage.opportunities
    : [];
  const pastOpportunities = rawOpportunities.filter((opp) => {
    const dos = String(opp?.dos || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dos) && dos > cleanToday) return false;
    return toNum(opp?.potential_recovery_amount) > 0;
  });

  const leakageByCategory = new Map();
  pastOpportunities.forEach((opp) => {
    const cat = String(opp?.category || 'OTHER').toUpperCase();
    const amt = toNum(opp?.potential_recovery_amount);
    if (!leakageByCategory.has(cat)) {
      leakageByCategory.set(cat, { category: cat, count: 0, totalUsd: 0, payers: new Map(), surgeons: new Map() });
    }
    const bucket = leakageByCategory.get(cat);
    bucket.count += 1;
    bucket.totalUsd = round2(bucket.totalUsd + amt);
    if (opp?.payer_name) bucket.payers.set(opp.payer_name, (bucket.payers.get(opp.payer_name) || 0) + 1);
    if (opp?.surgeon_name) bucket.surgeons.set(opp.surgeon_name, (bucket.surgeons.get(opp.surgeon_name) || 0) + 1);
  });
  const pastLeakageRecoveryUsd = round2(
    Array.from(leakageByCategory.values()).reduce((sum, b) => sum + b.totalUsd, 0)
  );

  const recommendations = [];

  // 1. Block Rightsizing — underutilized block holders (exclude OPEN_POOL)
  const blockHolders = ledgers.filter((l) => l.allocation_mode !== 'OPEN_POOL');
  const underusedBlocks = blockHolders
    .filter((l) => toNum(l.unused_block_minutes) >= MIN_RECOVERABLE_BLOCK_MINS && toNum(l.adjusted_utilization_pct ?? l.adjusted_block_utilization_pct) < LOW_BLOCK_UTIL_PCT)
    .sort((a, b) => toNum(b.opportunity_cost) - toNum(a.opportunity_cost) || toNum(b.unused_block_minutes) - toNum(a.unused_block_minutes));

  underusedBlocks.slice(0, 3).forEach((b, idx) => {
    const unusedHrs = round2(toNum(b.unused_block_minutes) / 60);
    const utilPct = round1(toNum(b.adjusted_utilization_pct ?? b.adjusted_block_utilization_pct));
    const oppUsd = round2(toNum(b.opportunity_cost));
    const actionLabel = b.rightsizing_action === 'RELEASE_OR_REALLOCATE' || utilPct < 45
      ? 'Release unused portion to Open-Pool'
      : 'Trim block duration and auto-release 5 days prior';
    recommendations.push({
      id: `opt-block-release-${idx + 1}`,
      category: 'blocks',
      priority: oppUsd >= 2500 || utilPct < 50 ? 'HIGH' : 'MEDIUM',
      title: `Rightsize ${b.surgeon_name} Block (${utilPct}% used)`,
      rationale: `${unusedHrs} hrs of allocated block time sat unused (${b.rightsizing_action || 'RIGHTSIZE'}).`,
      metric: `${unusedHrs} hrs unused | ${utilPct}% adjusted block util`,
      estimatedImpactUsd: oppUsd,
      estimatedHoursRecovered: unusedHrs,
      estimatedExtraCases: Math.floor(toNum(b.unused_block_minutes) / effectiveCaseSlotMins),
      suggestedAction: `${actionLabel} so Open-Pool surgeons can book the open OR slots without out-of-block warnings.`,
      navigateTab: 'block_utilization'
    });
  });

  // 2. Block Expansion — high-util block holders or active Open-Pool surgeons
  const expandCandidates = blockHolders
    .filter((l) => toNum(l.adjusted_utilization_pct ?? l.adjusted_block_utilization_pct) >= HIGH_BLOCK_UTIL_PCT && toNum(l.case_count) >= 3)
    .sort((a, b) => toNum(b.adjusted_utilization_pct ?? b.adjusted_block_utilization_pct) - toNum(a.adjusted_utilization_pct ?? a.adjusted_block_utilization_pct));
  const openPoolHighVolume = ledgers
    .filter((l) => l.allocation_mode === 'OPEN_POOL' && toNum(l.case_count) >= 3)
    .sort((a, b) => toNum(b.utilized_minutes) - toNum(a.utilized_minutes));

  if (expandCandidates.length > 0) {
    const top = expandCandidates[0];
    recommendations.push({
      id: 'opt-block-expand-holder',
      category: 'blocks',
      priority: 'MEDIUM',
      title: `Expand ${top.surgeon_name} Block (${round1(top.adjusted_utilization_pct ?? top.adjusted_block_utilization_pct)}% used)`,
      rationale: `Consistently exceeds ${HIGH_BLOCK_UTIL_PCT}% block utilization across ${top.case_count} cases.`,
      metric: `${round1(top.adjusted_utilization_pct ?? top.adjusted_block_utilization_pct)}% util | ${top.case_count} cases`,
      estimatedImpactUsd: round2(avgRevenuePerCase * 2),
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 2,
      suggestedAction: 'Reallocate 1–2 hrs/week from underutilized blocks to absorb backlog and grow volume.',
      navigateTab: 'or_block_schedule'
    });
  } else if (openPoolHighVolume.length > 0) {
    const top = openPoolHighVolume[0];
    const hrs = round2(toNum(top.utilized_minutes) / 60);
    recommendations.push({
      id: 'opt-block-grant-openpool',
      category: 'blocks',
      priority: 'MEDIUM',
      title: `Offer Recurring Block to Open-Pool Surgeon ${top.surgeon_name}`,
      rationale: `Completed ${top.case_count} cases (${hrs} hrs) in Open-Pool with no dedicated block.`,
      metric: `${top.case_count} cases | ${hrs} hrs used`,
      estimatedImpactUsd: round2(avgRevenuePerCase),
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 1,
      suggestedAction: 'Consider assigning a recurring slot using released time from low-utilization blocks.',
      navigateTab: 'or_block_schedule'
    });
  }

  // 3. Idle OR Capacity & Room Consolidation
  const lowRooms = activeRooms
    .filter((r) => toNum(r.turnover_inclusive_utilization_pct) < UNDERUTILIZED_OR_PCT && toNum(r.unutilized_staffed_minutes) >= 120)
    .sort((a, b) => toNum(b.unutilized_staffed_minutes) - toNum(a.unutilized_staffed_minutes));

  if (lowRooms.length > 0 && totalIdleMins > 0) {
    const idleHrs = round2(totalIdleMins / 60);
    const lowRoomSummary = lowRooms.slice(0, 3).map((r) => `${r.room_name} (${round1(r.turnover_inclusive_utilization_pct)}%)`).join(', ');
    recommendations.push({
      id: 'opt-or-idle-capacity',
      category: 'or_utilization',
      priority: currentOrUtilWithToPct < UNDERUTILIZED_OR_PCT ? 'HIGH' : 'MEDIUM',
      title: `Recover Idle OR Capacity (${currentOrUtilWithToPct}% Facility Util w/ TO)`,
      rationale: `${lowRoomSummary} running below ${UNDERUTILIZED_OR_PCT}%. ${idleHrs} staffed hrs unutilized across ${activeRooms.length} active OR(s).`,
      metric: `${potentialExtraCasesFromIdle} extra cases fit toward ${TARGET_OR_UTIL_PCT}% target`,
      estimatedImpactUsd: idleFillPotentialRevUsd,
      estimatedHoursRecovered: round2(fillableIdleMins / 60),
      estimatedExtraCases: potentialExtraCasesFromIdle,
      suggestedAction: potentialExtraCasesFromIdle > 0
        ? `Add ${potentialExtraCasesFromIdle} average-length case(s) (~${round1(effectiveCaseSlotMins)}m incl. 25m TO) or consolidate low-volume days into fewer staffed ORs to cut staffing cost.`
        : 'Consolidate low-volume days into fewer staffed OR suites to reduce idle staffing overhead.',
      navigateTab: 'or_utilization'
    });
  }

  if (unusedRooms.length > 0) {
    recommendations.push({
      id: 'opt-or-unused-suites',
      category: 'or_utilization',
      priority: 'LOW',
      title: `${unusedRooms.length} Configured OR Suite(s) Unused`,
      rationale: `${unusedRooms.map((r) => r.room_name).join(', ')} logged 0 active operating days in ${periodLabel}.`,
      metric: `${unusedRooms.length}/${rooms.length} ORs idle`,
      estimatedImpactUsd: 0,
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 0,
      suggestedAction: 'Keep these suites reserved for growth, add-ons, or high-margin block expansion rather than staffing them daily.',
      navigateTab: 'or_utilization'
    });
  }

  // 4. Turnover Time Savings (>25m recorded overruns + missing SIS turnover capture)
  if (turnoverOverrunCases > 0 && turnoverOverrunMins >= 15) {
    recommendations.push({
      id: 'opt-turnover-overruns',
      category: 'turnover',
      priority: turnoverOverrunMins >= 60 ? 'HIGH' : 'MEDIUM',
      title: `Cut Turnover Overruns (${turnoverOverrunCases} cases > 25m)`,
      rationale: `${turnoverOverrunMins} excess minutes (${round2(turnoverOverrunMins / 60)} hrs) lost beyond the 25-minute benchmark on recorded turnovers.`,
      metric: `${turnoverOverrunMins}m recoverable | ${extraCasesFromTurnover} extra case slot(s)`,
      estimatedImpactUsd: turnoverRecoveryRevUsd,
      estimatedHoursRecovered: round2(turnoverOverrunMins / 60),
      estimatedExtraCases: extraCasesFromTurnover,
      suggestedAction: 'Run parallel room-cleaning/case-cart prep and standardize anesthesia handoffs to pull >25m turnarounds down to 25m.',
      navigateTab: 'or_utilization'
    });
  }

  const missingFollowOnCount = toNum(cap.missingTurnoverFollowOnCount);
  if (missingFollowOnCount > 0) {
    recommendations.push({
      id: 'opt-turnover-capture',
      category: 'turnover',
      priority: 'LOW',
      title: `Capture Missing SIS Turnover Times (${missingFollowOnCount} follow-on cases)`,
      rationale: `${missingFollowOnCount} follow-on case(s) lacked recorded SIS turnover and used the 25m/gap default rule.`,
      metric: `${missingFollowOnCount} follow-on cases imputed`,
      estimatedImpactUsd: 0,
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 0,
      suggestedAction: 'Enforce wheels-out / wheels-in timestamps in SIS Complete so true turnover efficiency can be tracked.',
      navigateTab: 'or_utilization'
    });
  }

  // 5. Past-Date Revenue Leakage Recovery (Zero-PHI)
  const categoryLabels = {
    UNBILLED_PROCEDURE: 'Unbilled Past Procedures',
    UNBILLED_IMPLANT: 'Missing Supply / Implant Charges',
    CONTRACT_UNDERPAYMENT: 'Contractual Underpayments'
  };
  Array.from(leakageByCategory.values())
    .sort((a, b) => b.totalUsd - a.totalUsd)
    .forEach((b) => {
      const topPayer = Array.from(b.payers.entries()).sort((x, y) => y[1] - x[1])[0]?.[0];
      const topSurgeon = Array.from(b.surgeons.entries()).sort((x, y) => y[1] - x[1])[0]?.[0];
      const detailBits = [topPayer ? `top payer: ${topPayer}` : '', topSurgeon ? `top surgeon: ${topSurgeon}` : ''].filter(Boolean).join(', ');
      recommendations.push({
        id: `opt-rev-${b.category.toLowerCase()}`,
        category: 'revenue',
        priority: b.totalUsd >= 2500 ? 'HIGH' : 'MEDIUM',
        title: `Recover ${categoryLabels[b.category] || b.category} (${b.count} case${b.count === 1 ? '' : 's'})`,
        rationale: `${fmtUsd(b.totalUsd)} in past-date leakage detected (future scheduled dates excluded)${detailBits ? `; ${detailBits}` : ''}.`,
        metric: `${b.count} cases | ${fmtUsd(b.totalUsd)} potential`,
        estimatedImpactUsd: b.totalUsd,
        estimatedHoursRecovered: 0,
        estimatedExtraCases: 0,
        suggestedAction: b.category === 'UNBILLED_PROCEDURE'
          ? 'Review coding/Op Notes and submit clean claims for past unbilled completed cases.'
          : b.category === 'UNBILLED_IMPLANT'
            ? 'Audit SIS Inventory implants/supplies against submitted charges to capture unbilled carve-outs.'
            : 'Compare ERA/remittance against payer contract fee schedules and submit underpayment appeals.',
        navigateTab: 'revenue_leakage'
      });
    });

  // 6. CPT Economics — Top Margin/OR-Hour Growth & Negative-Margin Review
  const cptRows = Array.isArray(enterprise?.cptEconomics) ? enterprise.cptEconomics : [];
  const topYieldCpts = cptRows
    .filter((c) => toNum(c.annualCaseVolume) > 0 && toNum(c.marginPerOrHour) > 0)
    .sort((a, b) => toNum(b.marginPerOrHour) - toNum(a.marginPerOrHour))
    .slice(0, 3);
  const negativeCpts = cptRows
    .filter((c) => toNum(c.annualCaseVolume) > 0 && toNum(c.contributionMarginPerCase) < 0)
    .sort((a, b) => toNum(a.contributionMarginPerCase) - toNum(b.contributionMarginPerCase))
    .slice(0, 3);

  if (topYieldCpts.length > 0) {
    const topStr = topYieldCpts.map((c) => `CPT ${c.cptCode} (${fmtUsd(c.marginPerOrHour)}/OR hr)`).join(', ');
    recommendations.push({
      id: 'opt-rev-high-yield-cpt',
      category: 'revenue',
      priority: 'MEDIUM',
      title: 'Prioritize High-Margin CPT Mix in Open OR Slots',
      rationale: `Top margin-per-OR-hour procedures: ${topStr}.`,
      metric: `Best yield: ${fmtUsd(topYieldCpts[0].marginPerOrHour)}/OR hr`,
      estimatedImpactUsd: round2(toNum(topYieldCpts[0].marginPerOrHour) * 4),
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 0,
      suggestedAction: 'Steer open-pool and released block time toward these high-yield procedures to maximize margin per staffed hour.',
      navigateTab: 'cpt_economics'
    });
  }

  if (negativeCpts.length > 0) {
    const totalLoss = round2(negativeCpts.reduce((s, c) => s + Math.abs(toNum(c.contributionMarginPerCase) * toNum(c.annualCaseVolume)), 0));
    const negStr = negativeCpts.map((c) => `CPT ${c.cptCode} (${fmtUsd(c.contributionMarginPerCase)}/case)`).join(', ');
    recommendations.push({
      id: 'opt-rev-neg-cpt',
      category: 'revenue',
      priority: totalLoss >= 1000 ? 'HIGH' : 'MEDIUM',
      title: `Review Negative-Margin Procedures (${negativeCpts.length} CPTs)`,
      rationale: `Unprofitable procedure mix: ${negStr}.`,
      metric: `${fmtUsd(totalLoss)} margin drag across period`,
      estimatedImpactUsd: totalLoss,
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 0,
      suggestedAction: 'Renegotiate payer carve-outs/fee schedules or review implant & preference-card supply costs.',
      navigateTab: 'cpt_economics'
    });
  }

  // 7. Payer Mix / Aged AR Optimization
  const payerRows = Array.isArray(enterprise?.payerScorecard) ? enterprise.payerScorecard : [];
  const highFrictionPayers = payerRows
    .filter((p) => toNum(p.claimsCount) >= 2 && (toNum(p.totalUnderpaymentVariance) > 0 || toNum(p.agedArOver90Pct) >= 25))
    .sort((a, b) => toNum(b.totalUnderpaymentVariance) - toNum(a.totalUnderpaymentVariance));
  if (highFrictionPayers.length > 0) {
    const topP = highFrictionPayers[0];
    recommendations.push({
      id: 'opt-rev-payer-friction',
      category: 'revenue',
      priority: toNum(topP.totalUnderpaymentVariance) >= 1500 ? 'HIGH' : 'MEDIUM',
      title: `Address Payer Friction: ${topP.payerName}`,
      rationale: `${round1(topP.realizationRatePct)}% realization rate | ${round1(topP.agedArOver90Pct)}% AR >90 days | ${fmtUsd(topP.totalUnderpaymentVariance)} underpayment variance.`,
      metric: `${round1(topP.realizationRatePct)}% realization | ${topP.claimsCount} claims`,
      estimatedImpactUsd: round2(toNum(topP.totalUnderpaymentVariance)),
      estimatedHoursRecovered: 0,
      estimatedExtraCases: 0,
      suggestedAction: 'Escalate aged claims and bring realization/underpayment data to the next payer contract renegotiation.',
      navigateTab: 'payer_intelligence'
    });
  }

  // 8. Cancellation Backfill
  if (cancelledCases.length >= 2) {
    const estCancelRev = round2(cancelledCases.length * avgRevenuePerCase);
    recommendations.push({
      id: 'opt-or-cancellations',
      category: 'or_utilization',
      priority: cancelledCases.length >= 5 ? 'HIGH' : 'MEDIUM',
      title: `Backfill Cancelled Case Slots (${cancelledCases.length} cancelled)`,
      rationale: `${cancelledCases.length} cancelled case(s) created avoidable schedule gaps in ${periodLabel}.`,
      metric: `${cancelledCases.length} cancellations | ~${fmtUsd(estCancelRev)} exposed`,
      estimatedImpactUsd: estCancelRev,
      estimatedHoursRecovered: round2(cancelledCases.reduce((s, c) => s + getCaseDurationMins(c), 0) / 60),
      estimatedExtraCases: cancelledCases.length,
      suggestedAction: 'Maintain a cleared standby waitlist and use Open-Pool booking to backfill cancellations 48–72 hours prior.',
      navigateTab: 'or_utilization'
    });
  }

  const priorityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const filteredRecs = recommendations
    .filter((r) => normalizedFocus === 'all' || r.category === normalizedFocus)
    .sort((a, b) => {
      const pDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2);
      if (b.estimatedImpactUsd !== a.estimatedImpactUsd) return b.estimatedImpactUsd - a.estimatedImpactUsd;
      return pDiff;
    })
    .slice(0, maxItems);

  const totalWastedBlockOpportunityUsd = round2(toNum(cap.totalWastedBlockOpportunityCost));
  const totalEstimatedUpsideUsd = round2(
    Math.max(idleFillPotentialRevUsd, totalWastedBlockOpportunityUsd) +
    pastLeakageRecoveryUsd +
    turnoverRecoveryRevUsd
  );

  return {
    periodLabel,
    focus: normalizedFocus,
    facilityName: activeFacility?.name || 'Active Surgery Center',
    hiddenSurgeonsApplied: hiddenNames,
    summary: {
      activeCasesCount: activeCases.length,
      cancelledCasesCount: cancelledCases.length,
      avgRevenuePerCase,
      avgCaseDurationMins,
      currentOrUtilWithToPct,
      activeRoomsCount: activeRooms.length,
      configuredRoomsCount: rooms.length,
      totalUnusedOrHours: round2(totalIdleMins / 60),
      totalUnusedBlockHours: round2(toNum(cap.totalUnusedBlockMinutes) / 60),
      totalWastedBlockOpportunityUsd,
      pastLeakageRecoveryUsd,
      pastLeakageCasesCount: pastOpportunities.length,
      turnoverOverrunCasesCount: turnoverOverrunCases,
      turnoverOverrunMinutes: turnoverOverrunMins,
      backToBackZeroGapCount: backToBackCount,
      potentialExtraCasesFromIdle,
      extraCasesFromTurnover,
      totalEstimatedUpsideUsd
    },
    recommendations: filteredRecs
  };
}

/**
 * Formats a concise, Zero-PHI text summary suitable for Assistant SHA Text & Live Voice.
 */
export function formatOptimizationRecommendationsSummary(report) {
  if (!report || !report.summary) {
    return 'No optimization data available for the selected facility and period.';
  }
  const s = report.summary;
  const header = [
    `[Optimization Plan — ${report.facilityName} | ${report.periodLabel} | Focus: ${report.focus}]`,
    `Current OR Util (w/ TO): ${s.currentOrUtilWithToPct}% (${s.activeRoomsCount}/${s.configuredRoomsCount} ORs active, ${s.activeCasesCount} cases, avg ${fmtUsd(s.avgRevenuePerCase)}/case, avg ${s.avgCaseDurationMins}m)`,
    `Opportunity Pool: ${s.totalUnusedOrHours}h idle OR | ${s.totalUnusedBlockHours}h unused block (${fmtUsd(s.totalWastedBlockOpportunityUsd)} opp. cost) | ${fmtUsd(s.pastLeakageRecoveryUsd)} past-date leakage (${s.pastLeakageCasesCount} cases, future excluded) | ${s.turnoverOverrunMinutes}m turnover overruns (${s.turnoverOverrunCasesCount} cases >25m)`,
    `Combined Estimated Upside: ${fmtUsd(s.totalEstimatedUpsideUsd)} (conservative; avoids double-counting idle OR & block opportunity)`
  ].join(' | ');

  const lines = (report.recommendations || []).map((r, i) => {
    const impact = r.estimatedImpactUsd > 0 ? ` | Est. ${fmtUsd(r.estimatedImpactUsd)}` : '';
    return `${i + 1}. [${r.priority}/${r.category}] ${r.title}${impact} — ${r.rationale} Action: ${r.suggestedAction}`;
  });

  if (lines.length === 0) {
    return `${header}\nNo actionable gaps found for focus "${report.focus}" in this period.`;
  }
  return `${header}\n${lines.join('\n')}`;
}

export const SYSTEM_ANALYSIS_DOMAINS = [
  { group: 'dashboard_scheduling', label: 'Command, OR & Block Scheduling', modules: ['dashboard', 'or_utilization', 'block_utilization'] },
  { group: 'clinical_provider', label: 'Clinical & Providers', modules: ['surgeons_manage'] },
  { group: 'payer_vendor', label: 'Payers, Contracts & CPT Economics', modules: ['payer_intelligence', 'cpt_economics'] },
  { group: 'cfo_financial', label: 'CFO & Financials', modules: ['management_pnl'] },
  { group: 'rcm_leakage', label: 'RCM & Revenue Leakage', modules: ['revenue_leakage'] },
  { group: 'ai_governance', label: 'AI Governance & Decision Ops', modules: ['ai_ops_analyst'] },
  { group: 'enterprise_ops', label: 'Data Quality & SIS Integrations', modules: ['data_quality_framework', 'sis_integration'] }
];

const healthTone = (score) => (score >= 82 ? 'Optimal' : score >= 62 ? 'Needs Attention' : 'Critical Risk');

const scrubAnalysisText = (val) => deidentifyTextForAI(String(val ?? '')).trim();

/**
 * Runs a true Zero-PHI whole-system deterministic AI analysis across all 7 ASC domains
 * (covering all 160 catalogued modules when a specific moduleId is supplied).
 */
export function buildSystemWideAnalysis({
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  payers = [],
  cptCodes = [],
  staffList = [],
  patients = [],
  otExtraCosts = [],
  claims = [],
  facilityOpexConfig = {},
  activeFacility = null,
  hiddenSurgeons = [],
  year = null,
  month = null,
  moduleId = null,
  includeRecommendations = true,
  todayIso = null,
  precomputed = null
} = {}) {
  const cleanToday = typeof todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : localIsoDate();
  const hiddenNames = Array.isArray(hiddenSurgeons) ? hiddenSurgeons.filter(Boolean) : [];
  const periodLabel = year && month
    ? `${year}-${String(month).padStart(2, '0')}`
    : year
      ? String(year)
      : 'All Loaded Periods';

  const scopedSurgeries = (Array.isArray(surgeries) ? surgeries : []).filter((s) => {
    if (!s) return false;
    if (!matchesMonthFilter(s.date, year, month)) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(s, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const scopedBlocks = (Array.isArray(orBlockSchedule) ? orBlockSchedule : []).filter((b) => {
    if (!b) return false;
    if (b.date && !matchesMonthFilter(b.date, year, month)) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(b, hiddenNames, surgeonsList)) return false;
    return true;
  });

  const activeCases = scopedSurgeries.filter((s) => !isCancelledCase(s));
  const futureScheduledCases = activeCases.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(ds) && ds > cleanToday;
  });
  const pastActiveCases = activeCases.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return !/^\d{4}-\d{2}-\d{2}$/.test(ds) || ds <= cleanToday;
  });
  const pastUnbilledCases = pastActiveCases.filter((s) => getCaseRevenue(s) <= 0);

  // Build appContext expected by src/services/moduleAnalysis/analysisHelpers.js
  // Strip patient names/MRNs/contact fields from any passed objects for defense-in-depth Zero-PHI.
  const sanitizedSurgeries = scopedSurgeries.map((s) => ({
    ...s,
    patient_name: undefined,
    patientName: undefined,
    mrn: undefined,
    phone: undefined,
    email: undefined,
    ssn: undefined
  }));
  const appContext = {
    activeFacility,
    todayIso: cleanToday,
    filteredSurgeries: sanitizedSurgeries,
    surgeries: sanitizedSurgeries,
    surgeonsList,
    cptCodesList: cptCodes,
    orBlocks: scopedBlocks,
    staffList,
    otExtraCosts,
    operatingRooms,
    payers,
    claims,
    // Only pass count-safe placeholders for patients so zero PHI enters analyzers
    patients: Array.isArray(patients) ? patients.map((p, idx) => ({ id: p?.id ?? idx + 1 })) : []
  };

  // Compute the facility snapshot ONCE and reuse it across focusedModule + all 11 flagship modules
  // (eliminates 11x redundant OR/P&L/RCM/DQ recalculations per system-wide analysis call).
  const sharedSnapshot = extractFacilitySnapshot(appContext);

  // Optional single-module deep dive (supports all 160 catalogued modules)
  let focusedModule = null;
  if (moduleId) {
    const resolvedMeta = getModuleMeta(String(moduleId).trim());
    if (resolvedMeta) {
      const modResult = analyzeModule(String(moduleId).trim(), appContext, sharedSnapshot);
      if (modResult) {
        focusedModule = {
          tabId: modResult.tabId || String(moduleId).trim(),
          title: scrubAnalysisText(modResult.title),
          domain: scrubAnalysisText(modResult.domain),
          healthScore: Math.round(toNum(modResult.healthScore)),
          healthStatus: modResult.healthStatus?.label || healthTone(toNum(modResult.healthScore)),
          executiveThesis: scrubAnalysisText(modResult.executiveThesis),
          kpis: (modResult.kpis || []).slice(0, 8).map((k) => ({
            label: scrubAnalysisText(k.label),
            value: scrubAnalysisText(k.value),
            target: scrubAnalysisText(k.target),
            status: k.status || 'neutral'
          })),
          rootCauses: (modResult.rootCauses || []).slice(0, 6).map((rc) => ({
            driver: scrubAnalysisText(rc.driver),
            count: toNum(rc.count),
            sharePct: round1(rc.sharePct),
            dollarImpact: round2(rc.dollarImpact),
            severity: rc.severity || 'medium',
            detail: scrubAnalysisText(rc.detail)
          })),
          recommendations: (modResult.recommendations || []).slice(0, 6).map((r) => ({
            priority: r.priority || 'P1',
            title: scrubAnalysisText(r.title),
            quantifiedImpact: scrubAnalysisText(r.quantifiedImpact),
            ownerRole: scrubAnalysisText(r.ownerRole),
            timeframe: scrubAnalysisText(r.timeframe),
            rationale: scrubAnalysisText(r.rationale),
            playbookSteps: (r.playbookSteps || []).map(scrubAnalysisText)
          }))
        };
      }
    }
  }

  // Evaluate all 7 system domains via flagship analyzers
  const domainScorecards = [];
  const allRootCauses = [];
  const allModuleRecs = [];

  SYSTEM_ANALYSIS_DOMAINS.forEach((domain) => {
    const modResults = domain.modules
      .map((tabId) => {
        try {
          return analyzeModule(tabId, appContext, sharedSnapshot);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    if (modResults.length === 0) return;

    const avgScore = Math.round(
      modResults.reduce((sum, m) => sum + toNum(m.healthScore), 0) / modResults.length
    );

    const moduleSummaries = modResults.map((m) => ({
      tabId: m.tabId,
      title: scrubAnalysisText(m.title),
      healthScore: Math.round(toNum(m.healthScore)),
      healthStatus: m.healthStatus?.label || healthTone(toNum(m.healthScore)),
      executiveThesis: scrubAnalysisText(m.executiveThesis),
      topKpis: (m.kpis || []).slice(0, 3).map((k) => `${scrubAnalysisText(k.label)}: ${scrubAnalysisText(k.value)}`)
    }));

    modResults.forEach((m) => {
      (m.rootCauses || []).forEach((rc) => {
        if (!rc?.driver) return;
        allRootCauses.push({
          domain: domain.label,
          moduleId: m.tabId,
          driver: scrubAnalysisText(rc.driver),
          count: toNum(rc.count),
          sharePct: round1(rc.sharePct),
          dollarImpact: round2(rc.dollarImpact),
          severity: String(rc.severity || 'medium').toLowerCase(),
          detail: scrubAnalysisText(rc.detail)
        });
      });
      (m.recommendations || []).forEach((r) => {
        if (!r?.title) return;
        allModuleRecs.push({
          domain: domain.label,
          moduleId: m.tabId,
          priority: r.priority || 'P1',
          title: scrubAnalysisText(r.title),
          quantifiedImpact: scrubAnalysisText(r.quantifiedImpact),
          ownerRole: scrubAnalysisText(r.ownerRole),
          timeframe: scrubAnalysisText(r.timeframe),
          rationale: scrubAnalysisText(r.rationale)
        });
      });
    });

    domainScorecards.push({
      group: domain.group,
      label: domain.label,
      healthScore: avgScore,
      healthStatus: healthTone(avgScore),
      modulesEvaluated: moduleSummaries.length,
      primaryThesis: moduleSummaries[0]?.executiveThesis || '',
      modules: moduleSummaries
    });
  });

  const overallHealthScore = domainScorecards.length > 0
    ? Math.round(domainScorecards.reduce((sum, d) => sum + d.healthScore, 0) / domainScorecards.length)
    : 0;

  const weakestDomains = [...domainScorecards]
    .sort((a, b) => a.healthScore - b.healthScore)
    .slice(0, 3);

  const severityRank = { critical: 0, high: 1, medium: 2, low: 3 };
  const topRootCauses = allRootCauses
    .sort((a, b) => {
      if (b.dollarImpact !== a.dollarImpact) return b.dollarImpact - a.dollarImpact;
      return (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3);
    })
    .filter((rc, idx, arr) => arr.findIndex((x) => x.driver.toLowerCase() === rc.driver.toLowerCase()) === idx)
    .slice(0, 8);

  const priorityOrder = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const topPlaybooks = allModuleRecs
    .sort((a, b) => (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3))
    .filter((r, idx, arr) => arr.findIndex((x) => x.title.toLowerCase() === r.title.toLowerCase()) === idx)
    .slice(0, 8);

  const optimizationPlan = includeRecommendations
    ? buildOptimizationRecommendations({
      surgeries: scopedSurgeries,
      surgeonsList,
      operatingRooms,
      orBlockSchedule: scopedBlocks,
      blockDefinitions,
      roomStaffingWindows,
      payers,
      cptCodes,
      staffList,
      facilityOpexConfig,
      activeFacility,
      hiddenSurgeons: hiddenNames,
      year,
      month,
      focus: 'all',
      limit: 6,
      todayIso: cleanToday,
      precomputed
    })
    : null;

  const blindSpots = [];
  if (futureScheduledCases.length > 0) {
    blindSpots.push(`${futureScheduledCases.length} future scheduled case(s) (after ${cleanToday}) excluded from past-date missing-revenue / leakage totals.`);
  }
  if (pastUnbilledCases.length > 0) {
    blindSpots.push(`${pastUnbilledCases.length} past/current active case(s) have $0 recorded revenue and need billing/coding verification.`);
  }
  if (toNum(optimizationPlan?.summary?.backToBackZeroGapCount) > 0) {
    blindSpots.push(`${optimizationPlan.summary.backToBackZeroGapCount} back-to-back (0m gap) case transition(s) detected.`);
  }
  if (Array.isArray(claims) && claims.length === 0) {
    blindSpots.push('No live claims/ERA 835 remittance rows loaded — AR & denial insights rely on case-level billing fields.');
  }

  return {
    facilityName: activeFacility?.name || 'Active Surgery Center',
    periodLabel,
    catalogModulesTotal: Object.keys(MODULE_CATALOG || {}).length,
    domainsEvaluated: domainScorecards.length,
    flagshipModulesEvaluated: domainScorecards.reduce((s, d) => s + d.modulesEvaluated, 0),
    hiddenSurgeonsApplied: hiddenNames,
    overallHealthScore,
    overallHealthStatus: healthTone(overallHealthScore),
    caseCounts: {
      totalScoped: scopedSurgeries.length,
      active: activeCases.length,
      pastActive: pastActiveCases.length,
      futureScheduled: futureScheduledCases.length,
      pastUnbilled: pastUnbilledCases.length
    },
    domainScorecards,
    weakestDomains: weakestDomains.map((d) => ({ label: d.label, healthScore: d.healthScore, healthStatus: d.healthStatus })),
    topRootCauses,
    topPlaybooks,
    optimizationSummary: optimizationPlan?.summary || null,
    topOptimizationActions: optimizationPlan?.recommendations || [],
    focusedModule,
    blindSpots
  };
}

/**
 * Formats a concise, executive-grade Zero-PHI summary for Assistant SHA Text & Live Voice.
 */
export function formatSystemWideAnalysisSummary(report) {
  if (!report || !Array.isArray(report.domainScorecards)) {
    return 'No system-wide analysis data available for the selected facility and period.';
  }

  const lines = [
    `[WHOLE-SYSTEM AI ANALYSIS — ${report.facilityName} | ${report.periodLabel} | Catalog: ${report.catalogModulesTotal} modules across ${report.domainsEvaluated} domains]`,
    `Overall System Health: ${report.overallHealthScore}/100 (${report.overallHealthStatus}) | Cases: ${report.caseCounts.active} active (${report.caseCounts.pastActive} past/today, ${report.caseCounts.futureScheduled} future scheduled, ${report.caseCounts.pastUnbilled} past unbilled $0)`
  ];

  if (report.hiddenSurgeonsApplied?.length > 0) {
    lines.push(`Active Hidden-Surgeon Filter: ${report.hiddenSurgeonsApplied.join(', ')}`);
  }

  lines.push('--- DOMAIN HEALTH SCORECARD (7 DOMAINS) ---');
  report.domainScorecards.forEach((d) => {
    const modBits = d.modules.map((m) => `${m.title}: ${m.healthScore}/100`).join(' | ');
    lines.push(`- ${d.label}: ${d.healthScore}/100 (${d.healthStatus}) — ${modBits}`);
  });

  if (report.focusedModule) {
    const fm = report.focusedModule;
    lines.push(`--- MODULE DEEP DIVE: ${fm.title} (${fm.healthScore}/100, ${fm.healthStatus}) ---`);
    lines.push(`Thesis: ${fm.executiveThesis}`);
    if (fm.kpis.length > 0) {
      lines.push(`KPIs: ${fm.kpis.map((k) => `${k.label}=${k.value}`).join(' | ')}`);
    }
    if (fm.recommendations.length > 0) {
      lines.push(`Module Actions: ${fm.recommendations.slice(0, 4).map((r) => `[${r.priority}] ${r.title} (${r.quantifiedImpact})`).join('; ')}`);
    }
  }

  if (report.topRootCauses?.length > 0) {
    lines.push('--- TOP SYSTEM ROOT CAUSES ---');
    report.topRootCauses.slice(0, 6).forEach((rc, idx) => {
      const impact = rc.dollarImpact > 0 ? ` | ${fmtUsd(rc.dollarImpact)}` : '';
      lines.push(`${idx + 1}. [${rc.severity.toUpperCase()} / ${rc.domain}] ${rc.driver}${impact} (${rc.count} cases) — ${rc.detail}`);
    });
  }

  if (report.optimizationSummary) {
    const os = report.optimizationSummary;
    lines.push('--- QUANTIFIED OPTIMIZATION UPSIDE ---');
    lines.push(`OR Util (w/ TO): ${os.currentOrUtilWithToPct}% | Idle OR: ${os.totalUnusedOrHours}h | Unused Block: ${os.totalUnusedBlockHours}h (${fmtUsd(os.totalWastedBlockOpportunityUsd)}) | Past-Date Leakage: ${fmtUsd(os.pastLeakageRecoveryUsd)} (${os.pastLeakageCasesCount} cases) | Turnover Overruns (>25m): ${os.turnoverOverrunMinutes}m | Combined Est. Upside: ${fmtUsd(os.totalEstimatedUpsideUsd)}`);
  }

  if (report.topPlaybooks?.length > 0) {
    lines.push('--- PRIORITIZED CROSS-DOMAIN PLAYBOOKS ---');
    report.topPlaybooks.slice(0, 5).forEach((p, idx) => {
      lines.push(`${idx + 1}. [${p.priority} / ${p.domain}] ${p.title} (${p.quantifiedImpact}) — Owner: ${p.ownerRole}, Timeframe: ${p.timeframe}`);
    });
  }

  if (report.blindSpots?.length > 0) {
    lines.push('--- DATA COMPLETENESS & BLIND SPOTS ---');
    report.blindSpots.forEach((b) => lines.push(`- ${b}`));
  }

  return lines.join('\n');
}
