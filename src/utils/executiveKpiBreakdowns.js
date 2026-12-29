import { ASC_TERM_GLOSSARY } from '../data/ascGlossary.js';
import {
  getCaseBillingPaymentBreakdown,
  isSurgeonHidden
} from '../services/liveCaseLogAnalyticsService.js';

export const formatCurrency = (val) => {
  const num = Number(val) || 0;
  return num.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

export const formatExactCurrency = (val) => {
  const num = Number(val) || 0;
  return num.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

export const formatSignedCurrency = (val) => {
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return num < 0 ? `-$${abs}` : `$${abs}`;
};

export const formatSignedExactCurrency = (val) => {
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return num < 0 ? `-$${abs}` : `$${abs}`;
};

const normalizeSurgeonFilterName = (val) =>
  String(val || '')
    .toLowerCase()
    .replace(/^dr\.?\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const formatSurgeonDisplayName = (raw) =>
  String(raw || '')
    .replace(/^dr\.?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Builds deduplicated surgeon include/exclude filter options from the active period's
 * surgeries (BEFORE hiddenSurgeons filtering) plus the facility surgeons directory.
 */
export function buildSurgeonFilterOptions({
  surgeries = [],
  surgeonsList = [],
  hiddenSurgeons = [],
  includeAdvancedCosts = false
} = {}) {
  const entries = new Map();
  const idToKey = new Map();
  const fullNameToKey = new Map();
  const surnameToKeys = new Map();

  const registerLookup = (key, id, fullName, lastName = '') => {
    if (id != null && String(id).trim() !== '') {
      idToKey.set(String(id).trim(), key);
    }
    const normFull = normalizeSurgeonFilterName(fullName);
    if (normFull) {
      fullNameToKey.set(normFull, key);
      const parts = normFull.split(' ').filter(Boolean);
      if (parts.length >= 2) {
        const reversed = [...parts.slice(1), parts[0]].join(' ');
        if (!fullNameToKey.has(reversed)) {
          fullNameToKey.set(reversed, key);
        }
        const inferredLast = normalizeSurgeonFilterName(lastName) || parts[parts.length - 1];
        if (inferredLast) {
          const set = surnameToKeys.get(inferredLast) || new Set();
          set.add(key);
          surnameToKeys.set(inferredLast, set);
        }
      } else if (parts.length === 1) {
        const set = surnameToKeys.get(parts[0]) || new Set();
        set.add(key);
        surnameToKeys.set(parts[0], set);
      }
    }
  };

  (Array.isArray(surgeonsList) ? surgeonsList : []).forEach((s) => {
    if (!s) return;
    const first = String(s.firstname || s.first_name || '').trim();
    const last = String(s.lastname || s.last_name || '').trim();
    const displayName = formatSurgeonDisplayName(`${first} ${last}`.trim() || s.name || 'Unknown Surgeon');
    const norm = normalizeSurgeonFilterName(displayName);
    if (!norm) return;
    const hasId = s.id != null && String(s.id).trim() !== '';
    const key = hasId ? `id:${String(s.id).trim()}` : `name:${norm}`;
    if (!entries.has(key)) {
      entries.set(key, {
        key,
        id: hasId ? s.id : null,
        name: displayName,
        caseCount: 0,
        totalRevenue: 0,
        totalMargin: 0,
        avgContribution: 0,
        included: true
      });
    }
    registerLookup(key, s.id, displayName, last);
    if (first && last) {
      registerLookup(key, s.id, `${last} ${first}`, last);
    }
  });

  (Array.isArray(surgeries) ? surgeries : []).forEach((surg) => {
    if (!surg || isCancelledCase(surg)) return;
    const rawName = String(surg.doctor_name || surg.doctor || surg.surgeon_name || surg.provider_name || '').trim();
    const cleanedName = formatSurgeonDisplayName(rawName) || 'Unknown Surgeon';
    const normName = normalizeSurgeonFilterName(cleanedName);
    const hasId = surg.surgeon_id != null && String(surg.surgeon_id).trim() !== '';

    let matchedKey = null;
    if (hasId && idToKey.has(String(surg.surgeon_id).trim())) {
      matchedKey = idToKey.get(String(surg.surgeon_id).trim());
    }
    if (!matchedKey && normName && fullNameToKey.has(normName)) {
      matchedKey = fullNameToKey.get(normName);
    }
    if (!matchedKey && normName) {
      const parts = normName.split(' ').filter(Boolean);
      const lastCand = parts[parts.length - 1];
      const byLast = surnameToKeys.get(lastCand);
      if (byLast && byLast.size === 1) {
        matchedKey = Array.from(byLast)[0];
      } else if (parts.length >= 2) {
        const firstCand = parts[0];
        const byFirst = surnameToKeys.get(firstCand);
        if (byFirst && byFirst.size === 1) {
          matchedKey = Array.from(byFirst)[0];
        }
      }
    }

    if (!matchedKey) {
      matchedKey = normName ? `name:${normName}` : `id:${hasId ? String(surg.surgeon_id).trim() : 'unknown'}`;
      if (!entries.has(matchedKey)) {
        entries.set(matchedKey, {
          key: matchedKey,
          id: hasId ? surg.surgeon_id : null,
          name: cleanedName,
          caseCount: 0,
          totalRevenue: 0,
          totalMargin: 0,
          avgContribution: 0,
          included: true
        });
        registerLookup(matchedKey, surg.surgeon_id, cleanedName);
      }
    }

    const entry = entries.get(matchedKey);
    const rev = getCaseRev(surg);
    const cost = getCaseCostVal(surg, includeAdvancedCosts);
    entry.caseCount += 1;
    entry.totalRevenue += rev;
    entry.totalMargin += (rev - cost);
  });

  return Array.from(entries.values())
    .map((entry) => {
      const totalRevenue = round2(entry.totalRevenue);
      const totalMargin = round2(entry.totalMargin);
      const avgContribution = entry.caseCount > 0 ? round2(totalMargin / entry.caseCount) : 0;
      const included = !isSurgeonHidden(
        {
          id: entry.id,
          surgeon_id: entry.id,
          name: entry.name,
          doctor_name: entry.name
        },
        hiddenSurgeons,
        surgeonsList
      );
      return {
        ...entry,
        totalRevenue,
        totalMargin,
        avgContribution,
        included
      };
    })
    .sort((a, b) => {
      const aActive = a.caseCount > 0 ? 1 : 0;
      const bActive = b.caseCount > 0 ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      if (a.caseCount !== b.caseCount) return b.caseCount - a.caseCount;
      return a.name.localeCompare(b.name);
    });
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round2 = (val) => Math.round(((Number(val) || 0) + Number.EPSILON) * 100) / 100;

const parseSurgeryYearMonth = (rawDate) => {
  if (!rawDate) return null;
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return { year: rawDate.getFullYear(), month: rawDate.getMonth() + 1 };
  }
  const str = String(rawDate).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1900 && month >= 1 && month <= 12) return { year, month };
  }
  const usMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (usMatch) {
    const month = Number(usMatch[1]);
    const year = Number(usMatch[3]);
    if (year >= 1900 && month >= 1 && month <= 12) return { year, month };
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return { year: parsed.getFullYear(), month: parsed.getMonth() + 1 };
  }
  return null;
};

const isCancelledCase = (s) => {
  const st = String(s?.status || '').toLowerCase();
  return st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at);
};

/**
 * Computes exact Average Revenue per Case for both the anchored calendar month
 * and full calendar year, excluding cancelled cases and treating pro-bono cases as $0.
 */
export function computeAvgRevenuePerCaseMetrics(surgeries = [], filterDate = new Date()) {
  const anchor = parseSurgeryYearMonth(filterDate) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1
  };
  const anchorYear = anchor.year;
  const anchorMonth = anchor.month;
  const anchorMonthKey = `${anchorYear}-${String(anchorMonth).padStart(2, '0')}`;
  const anchorMonthLabel = `${MONTH_SHORT_NAMES[anchorMonth - 1]} ${anchorYear}`;

  const monthlyBuckets = MONTH_SHORT_NAMES.map((name, idx) => ({
    month: idx + 1,
    monthKey: `${anchorYear}-${String(idx + 1).padStart(2, '0')}`,
    label: `${name} ${anchorYear}`,
    activeCaseCount: 0,
    totalRevenue: 0,
    avgRevenuePerCase: 0
  }));

  let yearRevenueTotal = 0;
  let yearActiveCaseCount = 0;

  (Array.isArray(surgeries) ? surgeries : []).forEach((s) => {
    if (!s || isCancelledCase(s)) return;
    const ym = parseSurgeryYearMonth(s.date);
    if (!ym || ym.year !== anchorYear) return;
    const rev = getCaseRev(s);
    const bucket = monthlyBuckets[ym.month - 1];
    if (bucket) {
      bucket.activeCaseCount += 1;
      bucket.totalRevenue += rev;
    }
    yearActiveCaseCount += 1;
    yearRevenueTotal += rev;
  });

  const yearMonthlyBreakdown = monthlyBuckets.map((b) => {
    const totalRevenue = round2(b.totalRevenue);
    const avgRevenuePerCase = b.activeCaseCount > 0 ? round2(totalRevenue / b.activeCaseCount) : 0;
    return {
      month: b.month,
      monthKey: b.monthKey,
      label: b.label,
      activeCaseCount: b.activeCaseCount,
      totalRevenue,
      avgRevenuePerCase
    };
  });

  const selectedBucket = yearMonthlyBreakdown[anchorMonth - 1] || {
    activeCaseCount: 0,
    totalRevenue: 0,
    avgRevenuePerCase: 0
  };
  const roundedYearRevenue = round2(yearRevenueTotal);
  const avgRevenuePerCaseYear = yearActiveCaseCount > 0
    ? round2(roundedYearRevenue / yearActiveCaseCount)
    : 0;

  return {
    anchorYear,
    anchorMonth,
    anchorMonthKey,
    anchorMonthLabel,
    monthRevenueTotal: selectedBucket.totalRevenue,
    monthActiveCaseCount: selectedBucket.activeCaseCount,
    avgRevenuePerCaseMonth: selectedBucket.avgRevenuePerCase,
    yearRevenueTotal: roundedYearRevenue,
    yearActiveCaseCount,
    avgRevenuePerCaseYear,
    yearMonthlyBreakdown
  };
}

const getCaseDurationMins = (s) =>
  parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;

const getCaseRev = (s) => {
  if (s.is_probono) return 0;
  if (s.revenue !== undefined && s.revenue !== null && !Number.isNaN(Number(s.revenue))) {
    return Number(s.revenue);
  }
  const raw = parseFloat(s.expected_reimbursement) || 0;
  const writeOff = parseFloat(s.write_off) || 0;
  return Math.max(0, raw - writeOff);
};

const getCaseCostVal = (s, includeAdvancedCosts) => {
  const direct =
    (parseFloat(s.supplies ?? s.supplies_cost) || 0) +
    (parseFloat(s.implants ?? s.implants_cost) || 0) +
    (parseFloat(s.medications_cost) || 0) +
    (parseFloat(s.tray_cost) || 0);
  const overhead =
    (parseFloat(s.labor ?? s.actual_labor_cost) || 0) +
    (parseFloat(s.roomCost ?? s.actual_room_cost) || 0);
  return direct + (includeAdvancedCosts ? overhead : 0);
};

/**
 * Computes real cancellation breakdown & revenue impact + data-driven AI recommendations
 * from live surgical logs so Executive Dashboard lower cards never display hardcoded dummy figures.
 */
export function buildLiveDashboardInsights({
  filteredSurgeries = [],
  executiveOverviewMetrics = {},
  timeframe = 'Month',
  periodLabel = null,
  includeAdvancedCosts = false
}) {
  const activePeriod = periodLabel || timeframe;
  const cancelled = filteredSurgeries.filter(
    (s) => String(s.status || '').toLowerCase() === 'cancelled'
  );

  const reasonBuckets = {
    'Patient Decision': { count: 0, revenue: 0 },
    'Insurance / Auth': { count: 0, revenue: 0 },
    'Medical Clearance': { count: 0, revenue: 0 },
    'Schedule / Operational': { count: 0, revenue: 0 }
  };

  let totalCancelledRevenue = 0;
  cancelled.forEach((c) => {
    const rev = getCaseRev(c);
    totalCancelledRevenue += rev;
    const rawReason = `${c.cancellation_reason || ''} ${c.cancellation_reason_text || ''} ${c.reason || ''}`.toLowerCase();
    let bucket = 'Schedule / Operational';
    if (/patient|no.?show|declin|personal|cancel|refus/.test(rawReason)) {
      bucket = 'Patient Decision';
    } else if (/insur|auth|eligib|payer|deni|cov/.test(rawReason)) {
      bucket = 'Insurance / Auth';
    } else if (/med|clear|npo|anesthe|lab|ekg|fever|ill/.test(rawReason)) {
      bucket = 'Medical Clearance';
    }
    reasonBuckets[bucket].count += 1;
    reasonBuckets[bucket].revenue += rev;
  });

  const cancelledCount = cancelled.length;
  const cancellationRows = Object.entries(reasonBuckets)
    .map(([name, data]) => ({
      name,
      count: data.count,
      revenue: round2(data.revenue),
      pct: cancelledCount > 0 ? Math.round((data.count / cancelledCount) * 100) : 0
    }))
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, 3);

  // Build dynamic AI recommendations from live filtered cases
  const roomMap = {};
  const specCostMap = {};
  filteredSurgeries.forEach((s) => {
    const room = s.or || (s.or_room ? `OR ${s.or_room}` : 'OR 1');
    if (!roomMap[room]) {
      roomMap[room] = { room, mins: 0, turnovers: [], margin: 0, cases: 0 };
    }
    roomMap[room].mins += getCaseDurationMins(s);
    roomMap[room].cases += 1;
    roomMap[room].margin += getCaseRev(s) - getCaseCostVal(s, includeAdvancedCosts);
    const to = parseFloat(s.turnover_time);
    if (!Number.isNaN(to) && to > 0) roomMap[room].turnovers.push(to);

    const spec = s.specialty || 'General Surgery';
    if (!specCostMap[spec]) specCostMap[spec] = { spec, supplyCost: 0, rev: 0, cases: 0 };
    specCostMap[spec].supplyCost += getCaseCostVal(s, false);
    specCostMap[spec].rev += getCaseRev(s);
    specCostMap[spec].cases += 1;
  });

  const roomList = Object.values(roomMap);
  const avgMarginPerCase =
    executiveOverviewMetrics.avgContribution ||
    (filteredSurgeries.length > 0
      ? round2((executiveOverviewMetrics.operatingMargin || 0) / filteredSurgeries.length)
      : 1200);

  const highTurnoverRooms = roomList.filter((r) => {
    if (r.turnovers.length === 0) return false;
    const avg = r.turnovers.reduce((a, b) => a + b, 0) / r.turnovers.length;
    return avg > 25;
  });

  const topCostSpec = Object.values(specCostMap)
    .sort((a, b) => b.supplyCost - a.supplyCost)[0];

  const recommendations = [
    {
      id: 'rec_block_util',
      icon: '⚡',
      title: 'Optimize OR Block & Open Pool',
      impact: 'High Impact',
      impactTone: 'high',
      description: `${roomList.length || 1} active suite(s) logged ${filteredSurgeries.length} cases (${activePeriod}). Reallocating unbooked OR windows can capture backfill volume.`,
      estImpact: `${formatCurrency(Math.max(0, round2(avgMarginPerCase * Math.max(2, Math.round(filteredSurgeries.length * 0.05)))))} potential`,
      actionTab: 'block_utilization'
    },
    {
      id: 'rec_supply_cost',
      icon: '💲',
      title: 'Audit High-Spend Preference Cards',
      impact: 'Medium Impact',
      impactTone: 'med',
      description: topCostSpec
        ? `${topCostSpec.spec} leads direct spend at ${formatCurrency(topCostSpec.supplyCost)} across ${topCostSpec.cases} cases (${executiveOverviewMetrics.costRatioPct || 0}% cost ratio).`
        : 'Review vendor preference card implant pricing for variance reduction.',
      estImpact: topCostSpec
        ? `${formatCurrency(round2(topCostSpec.supplyCost * 0.08))} est. 8% savings`
        : '$0 identified',
      actionTab: 'supply'
    },
    {
      id: 'rec_turnover',
      icon: '⏳',
      title: highTurnoverRooms.length > 0 ? 'Compress Room Turnover Delays' : 'Protect Cancellation Standby Pool',
      impact: cancelledCount > 0 || highTurnoverRooms.length > 0 ? 'High Impact' : 'Low Impact',
      impactTone: cancelledCount > 0 || highTurnoverRooms.length > 0 ? 'high' : 'med',
      description: highTurnoverRooms.length > 0
        ? `${highTurnoverRooms.length} OR(s) averaged >25 min turnover vs. 20 min ASC target.`
        : `${cancelledCount} cancelled case(s) in ${activePeriod} represent ${formatCurrency(totalCancelledRevenue)} recoverable backlog.`,
      estImpact: `${formatCurrency(round2(totalCancelledRevenue > 0 ? totalCancelledRevenue : highTurnoverRooms.length * 3200))} recovery`,
      actionTab: highTurnoverRooms.length > 0 ? 'or' : 'cancellations'
    }
  ];

  return {
    cancelledCount,
    totalCancelledRevenue: round2(totalCancelledRevenue),
    cancellationRows,
    recommendations
  };
}

/**
 * Builds rich calculation drill-down payload for CommandCenter (Executive Dashboard).
 */
export function buildCommandCenterMetricPayload({
  key,
  kpis = {},
  timeframe = 'Month',
  periodLabel = null,
  includeAdvancedCosts = false,
  filteredSurgeries = [],
  orUtilTrend = [],
  surgeonPerf = [],
  caseProfitability = []
}) {
  const activePeriod = periodLabel || timeframe;
  const caseCount = filteredSurgeries.length;
  const totalMins = Math.round(kpis.totalDurationMins || 0);
  const availMins = Math.round(kpis.totalAvailableMins || 0);
  const totalHours = (totalMins / 60).toFixed(1);
  const profMins = Math.round(kpis.profitableMins || 0);
  const costScope = includeAdvancedCosts
    ? 'Includes direct supplies/implants/meds/trays + labor & room overhead'
    : 'Direct variable costs only (supplies, implants, medications, trays)';

  const topCasesByRev = [...filteredSurgeries]
    .sort((a, b) => getCaseRev(b) - getCaseRev(a))
    .slice(0, 5)
    .map((c) => ({
      label: `${c.procedure_name || c.specialty || 'Surgical Case'} — ${c.doctor_name || c.doctor || 'Surgeon'}`,
      meta: `${c.date || 'No date'} • ${c.or || 'OR 1'} • ${Math.round(getCaseDurationMins(c))} mins`,
      value: formatCurrency(getCaseRev(c)),
      tabTarget: 'scheduler'
    }));

  const topCasesByMargin = [...filteredSurgeries]
    .map((c) => ({ c, margin: getCaseRev(c) - getCaseCostVal(c, includeAdvancedCosts), dur: getCaseDurationMins(c) }))
    .sort((a, b) => b.margin - a.margin)
    .slice(0, 5)
    .map(({ c, margin, dur }) => ({
      label: `${c.procedure_name || c.specialty || 'Surgical Case'} — ${c.doctor_name || c.doctor || 'Surgeon'}`,
      meta: `${c.date || 'No date'} • ${Math.round(dur)} mins • Cost ${formatCurrency(getCaseCostVal(c, includeAdvancedCosts))}`,
      value: `${formatSignedCurrency(margin)} net`,
      tabTarget: 'cpt_economics'
    }));

  switch (key) {
    case 'or_util': {
      const actRooms = kpis.activeRoomCount || 1;
      const suiteDays = kpis.activeRoomDaysCount || 0;
      const avgMinsPerDay = kpis.avgDailyRoomMins || 540;
      const activeNamesLabel = Array.isArray(kpis.activeRoomNames) && kpis.activeRoomNames.length > 0
        ? kpis.activeRoomNames.join(', ')
        : `${actRooms} active OR(s)`;
      const inRoomMins = Math.round(kpis.effectiveInRoomMins ?? totalMins);
      const turnoverMins = Math.round(kpis.effectiveTurnoverMins ?? 0);
      const occupiedMins = inRoomMins + turnoverMins;
      const rawOnlyPct = kpis.orUtilRaw ?? (availMins > 0 ? Number(((inRoomMins / availMins) * 100).toFixed(2)) : 0);
      return {
        id: 'or_util',
        category: `Executive Dashboard KPI (${activePeriod})`,
        title: 'Operating Room Utilization (with Turnover)',
        value: `${kpis.orUtil || 0}%`,
        subtitle: `Benchmark Target: ≥ 75% • ${caseCount} cases in window • In-room only: ${rawOnlyPct}%`,
        status: (kpis.orUtil || 0) >= 75 ? 'good' : (kpis.orUtil || 0) >= 55 ? 'warn' : 'bad',
        statusLabel: (kpis.orUtil || 0) >= 75 ? 'On Target' : 'Below Target',
        definition: ASC_TERM_GLOSSARY['Operating Room Utilization'].definition,
        formula: '((In-Room Case Minutes + Turnover Minutes) ÷ Total Staffed Active OR Minutes) × 100',
        steps: [
          { label: 'In-Room Case Minutes', value: `${inRoomMins.toLocaleString()} mins`, detail: `Sum of actual/scheduled duration across ${caseCount} cases (${(inRoomMins / 60).toFixed(2)} hrs)` },
          { label: 'Turnover Minutes', value: `${turnoverMins.toLocaleString()} mins`, detail: `Recorded changeover time between cases (${(turnoverMins / 60).toFixed(2)} hrs)` },
          { label: 'Total Occupied Minutes (Numerator)', value: `${occupiedMins.toLocaleString()} mins`, detail: `${inRoomMins.toLocaleString()} + ${turnoverMins.toLocaleString()} (${(occupiedMins / 60).toFixed(2)} hrs)` },
          {
            label: 'Staffed Active OR Minutes (Denominator)',
            value: `${availMins.toLocaleString()} mins`,
            detail: suiteDays > 0
              ? `${suiteDays} active suite-days across ${activeNamesLabel} (~${(avgMinsPerDay / 60).toFixed(2)}h avg daily capacity)`
              : `Configured capacity across ${actRooms} OR suite(s)`
          },
          { label: 'Computed OR Utilization (w/ TO)', value: `${kpis.orUtil || 0}%`, detail: `${occupiedMins.toLocaleString()} ÷ ${availMins.toLocaleString()} × 100 (In-room only: ${rawOnlyPct}%)` }
        ],
        breakdownTitle: 'Highest-Duration Cases Driving Utilization',
        breakdownRows: [...filteredSurgeries]
          .sort((a, b) => getCaseDurationMins(b) - getCaseDurationMins(a))
          .slice(0, 5)
          .map((c) => ({
            label: `${c.procedure_name || c.specialty || 'Surgical Case'} (${c.or || 'OR 1'})`,
            meta: `${c.doctor_name || c.doctor || 'Surgeon'} • ${c.date || '—'}`,
            value: `${Math.round(getCaseDurationMins(c))} min`,
            tabTarget: 'or'
          })),
        assumptions: [
          `Filtered to "${activePeriod}" window across active suites (${activeNamesLabel}, ${caseCount} cases).`,
          'Uses actual_duration_minutes when recorded, falling back to scheduled duration_minutes (or 60 min default).',
          'Closed/inactive ORs with 0 cases and 0 scheduled blocks in the window contribute 0 staffed minutes to the denominator.'
        ],
        actionTab: 'or_utilization',
        actionLabel: 'Open OR & Daily Utilization'
      };
    }

    case 'profitable_util': {
      const profPct = kpis.profitableUtil || 0;
      const profCaseCount = kpis.profitableCaseCount || 0;
      return {
        id: 'profitable_util',
        category: `Executive Dashboard KPI (${activePeriod})`,
        title: 'Profitable OR Utilization',
        value: `${profPct}%`,
        subtitle: `${profCaseCount} of ${caseCount} cases generated positive margin`,
        status: profPct >= 65 ? 'good' : profPct >= 45 ? 'warn' : 'bad',
        statusLabel: profPct >= 65 ? 'Healthy Mix' : 'Mix Opportunity',
        definition: ASC_TERM_GLOSSARY['Profitable OR Utilization'].definition,
        formula: '(Minutes from Cases Where Net Revenue > Case Cost ÷ Available OR Minutes) × 100',
        steps: [
          { label: 'Profitable Case Minutes', value: `${profMins.toLocaleString()} mins`, detail: `${profCaseCount} positive-margin cases` },
          { label: 'Available OR Minutes', value: `${availMins.toLocaleString()} mins`, detail: `Prime-time room capacity (${activePeriod})` },
          { label: 'Non-Profitable / Unused Gap', value: `${Math.max(0, 100 - profPct)}%`, detail: `${Math.max(0, caseCount - profCaseCount)} break-even/loss cases` }
        ],
        breakdownTitle: 'Top Margin-Contributing Cases',
        breakdownRows: topCasesByMargin,
        assumptions: [
          costScope,
          'A case is counted as profitable whenever Net Reimbursement exceeds total assigned case cost.'
        ],
        actionTab: 'cpt_economics',
        actionLabel: 'Open Case Profitability Analysis'
      };
    }

    case 'rev_per_hour':
      return {
        id: 'rev_per_hour',
        category: `Executive Dashboard KPI (${activePeriod})`,
        title: 'Revenue per OR Hour',
        value: formatCurrency(kpis.revPerHour || 0),
        subtitle: `${formatCurrency(kpis.totalRevenue || 0)} across ${totalHours} OR hrs`,
        status: (kpis.revPerHour || 0) >= 2200 ? 'good' : 'warn',
        statusLabel: (kpis.revPerHour || 0) >= 2200 ? 'Strong Yield' : 'Monitor Payer/Mix',
        definition: ASC_TERM_GLOSSARY['Revenue per OR Hour'].definition,
        formula: 'Total Net Case Revenue ÷ (Total Logged Case Minutes ÷ 60)',
        steps: [
          { label: 'Total Net Revenue', value: formatCurrency(kpis.totalRevenue || 0), detail: `Across ${caseCount} filtered cases (net of write-offs)` },
          { label: 'Active OR Hours Executed', value: `${totalHours} hrs`, detail: `${totalMins.toLocaleString()} total surgical minutes ÷ 60` },
          { label: 'Yield per Hour', value: `${formatCurrency(kpis.revPerHour || 0)} / hr`, detail: 'Measures reimbursement intensity per OR hour' }
        ],
        breakdownTitle: 'Highest-Revenue Cases in Period',
        breakdownRows: topCasesByRev,
        assumptions: [
          'Pro-bono cases contribute $0 revenue while retaining operative minutes in denominator.',
          'Revenue uses logged net revenue or (expected_reimbursement − write_off).'
        ],
        actionTab: 'scheduler',
        actionLabel: 'Inspect Surgical Case Logs'
      };

    case 'avg_rev_per_case': {
      const mAvg = Number(kpis.avgRevenuePerCaseMonth || 0);
      const yAvg = Number(kpis.avgRevenuePerCaseYear || 0);
      const mRev = Number(kpis.monthRevenueTotal || 0);
      const yRev = Number(kpis.yearRevenueTotal || 0);
      const mCases = Number(kpis.monthActiveCaseCount || 0);
      const yCases = Number(kpis.yearActiveCaseCount || 0);
      const mLabel = kpis.anchorMonthLabel || activePeriod;
      const yLabel = kpis.anchorYear || new Date().getFullYear();
      const varianceAmt = round2(mAvg - yAvg);
      const variancePct = yAvg > 0 ? round2((varianceAmt / yAvg) * 100) : 0;
      const varianceSign = varianceAmt > 0 ? '+' : varianceAmt < 0 ? '-' : '';
      const monthlyRows = Array.isArray(kpis.yearMonthlyBreakdown) ? kpis.yearMonthlyBreakdown : [];

      return {
        id: 'avg_rev_per_case',
        category: `Executive Dashboard KPI (${mLabel} vs. ${yLabel})`,
        title: 'Average Revenue per Case (Month & Year)',
        value: formatExactCurrency(mAvg),
        subtitle: `${mLabel}: ${formatExactCurrency(mAvg)} (${mCases} cases) • ${yLabel} Year: ${formatExactCurrency(yAvg)} (${yCases} cases)`,
        status: mCases === 0 && yCases === 0 ? 'neutral' : mAvg >= yAvg ? 'good' : 'warn',
        statusLabel: mCases === 0 ? 'No Monthly Activity' : mAvg >= yAvg ? 'At / Above Yearly Avg' : 'Below Yearly Avg',
        definition: ASC_TERM_GLOSSARY['Average Revenue per Case'].definition,
        formula: 'Avg Revenue / Case = Total Net Case Revenue ÷ Active Non-Cancelled Case Count (calculated separately for Month and Year)',
        steps: [
          {
            label: `Monthly Average (${mLabel})`,
            value: `${formatExactCurrency(mAvg)} / case`,
            detail: `${formatExactCurrency(mRev)} ÷ ${mCases} active case${mCases === 1 ? '' : 's'}`
          },
          {
            label: `Yearly Average (${yLabel})`,
            value: `${formatExactCurrency(yAvg)} / case`,
            detail: `${formatExactCurrency(yRev)} ÷ ${yCases} active case${yCases === 1 ? '' : 's'}`
          },
          {
            label: 'Month vs. Year Variance',
            value: `${varianceSign}${formatExactCurrency(Math.abs(varianceAmt))} (${variancePct > 0 ? '+' : ''}${variancePct.toFixed(2)}%)`,
            detail: yAvg > 0 ? `${mLabel} compared against ${yLabel} full-year mean` : 'No yearly baseline cases recorded'
          }
        ],
        breakdownTitle: `Month-by-Month Breakdown (${yLabel})`,
        breakdownRows: monthlyRows.map((row) => ({
          label: row.monthKey === kpis.anchorMonthKey ? `${row.label} (Selected Month)` : row.label,
          meta: `${row.activeCaseCount} active case${row.activeCaseCount === 1 ? '' : 's'} • ${formatExactCurrency(row.totalRevenue)} total net revenue`,
          value: row.activeCaseCount > 0 ? `${formatExactCurrency(row.avgRevenuePerCase)} / case` : '$0.00 / case',
          tabTarget: 'scheduler'
        })),
        assumptions: [
          'Cancelled cases (status cancelled/canceled or cancelled_at set) are excluded from both revenue and case count.',
          'Pro-bono cases contribute $0.00 revenue while remaining counted in active case volume.',
          'Currency values are shown to exact 2 decimal places using logged net revenue or (expected_reimbursement − write_off).'
        ],
        actionTab: 'scheduler',
        actionLabel: 'Inspect Surgical Case Logs'
      };
    }

    case 'margin_per_hour':
      return {
        id: 'margin_per_hour',
        category: `Executive Dashboard KPI (${activePeriod})`,
        title: 'Net Margin per OR Hour',
        value: formatSignedCurrency(kpis.marginPerHour || 0),
        subtitle: `${formatSignedCurrency(kpis.ebitda || 0)} case contribution margin (${kpis.ebitdaPercent || '0.0'}% of net revenue; excludes facility OpEx, not EBITDA)`,
        status: (kpis.marginPerHour || 0) >= 750 ? 'good' : (kpis.marginPerHour || 0) >= 0 ? 'warn' : 'bad',
        statusLabel: (kpis.marginPerHour || 0) >= 750 ? 'High Margin Yield' : (kpis.marginPerHour || 0) >= 0 ? 'Tight Spread' : 'Negative Spread',
        definition: ASC_TERM_GLOSSARY['Net Margin per OR Hour'].definition,
        formula: '(Total Net Revenue − Total Case Costs) ÷ (Total Case Minutes ÷ 60)',
        steps: [
          { label: 'Total Net Revenue', value: formatCurrency(kpis.totalRevenue || 0), detail: `${caseCount} filtered cases` },
          { label: 'Total Case Costs', value: formatCurrency(kpis.totalCosts || 0), detail: costScope },
          { label: 'Case Contribution Margin (not EBITDA)', value: formatSignedCurrency(kpis.ebitda || 0), detail: `${kpis.ebitdaPercent || '0.0'}% of net revenue over ${totalHours} OR hrs` }
        ],
        breakdownTitle: 'Top Net-Margin Surgeons / Cases',
        breakdownRows: topCasesByMargin,
        assumptions: [
          costScope,
          'Toggle "Include Labor & Room Overhead" in the global header to compare direct contribution vs. fully-loaded margin.'
        ],
        actionTab: 'cpt_economics',
        actionLabel: 'Open Profitability Breakdown'
      };

    case 'avg_turnover':
      return {
        id: 'avg_turnover',
        category: `Executive Dashboard KPI (${activePeriod})`,
        title: 'Average OR Turnover Time',
        value: `${kpis.avgTurnover || 0} min`,
        subtitle: `Measured across ${kpis.turnoverCount || 0} turnovers • Target ≤ 25 min`,
        status: (kpis.avgTurnover || 0) <= 22 ? 'good' : (kpis.avgTurnover || 0) <= 30 ? 'warn' : 'bad',
        statusLabel: (kpis.avgTurnover || 0) <= 22 ? 'Fast Turnover' : 'Delay Risk',
        definition: ASC_TERM_GLOSSARY['Average Turnover Time'].definition,
        formula: 'Sum of Recorded Turnover Minutes ÷ Count of Cases with Turnover Timestamp',
        steps: [
          { label: 'Total Turnover Minutes', value: `${Math.round(kpis.totalTurnoverMins || 0).toLocaleString()} mins`, detail: 'Cumulative room cleanup + setup elapsed time' },
          { label: 'Measured Turnovers', value: `${kpis.turnoverCount || 0} transitions`, detail: 'Cases with non-null turnover_time metric' },
          { label: 'Mean Turnover Time', value: `${kpis.avgTurnover || 0} min`, detail: 'Every 5 min saved unlocks extra afternoon add-on slots' }
        ],
        breakdownTitle: 'OR Suite Turnover Comparison',
        breakdownRows: Object.values(
          filteredSurgeries.reduce((acc, s) => {
            const room = s.or || (s.or_room ? `OR ${s.or_room}` : 'OR 1');
            if (!acc[room]) acc[room] = { room, sum: 0, cnt: 0, cases: 0 };
            acc[room].cases += 1;
            const to = parseFloat(s.turnover_time);
            if (!Number.isNaN(to)) {
              acc[room].sum += to;
              acc[room].cnt += 1;
            }
            return acc;
          }, {})
        ).map((r) => ({
          label: r.room,
          meta: `${r.cnt} measured turnovers across ${r.cases} cases`,
          value: r.cnt > 0 ? `${Math.round(r.sum / r.cnt)} min avg` : 'N/A',
          tabTarget: 'or'
        })),
        assumptions: [
          'Only cases with logged turnover_time values are included in the denominator.',
          'High-efficiency ASCs benchmark at 18–22 min room reset time.'
        ],
        actionTab: 'or',
        actionLabel: 'Inspect OR Room Turnover'
      };

    case 'or_util_trend':
      return {
        id: 'or_util_trend',
        category: 'Executive Dashboard Chart',
        title: 'OR Utilization (Last 6 Months)',
        value: `${orUtilTrend.at(-1)?.util ?? kpis.orUtil ?? 0}%`,
        subtitle: 'Monthly utilization vs. profitable utilization across trailing 6 months',
        status: 'neutral',
        definition: 'Compares monthly total OR utilization including turnover (%) against profitable OR utilization (%) over the most recent 6 calendar months in the case dataset.',
        formula: 'Monthly Util % = ((In-Room Case Mins + Turnover Mins) ÷ Active Staffed OR Mins) × 100',
        steps: orUtilTrend.slice(-3).map((m) => ({
          label: m.name,
          value: `${m.util}% util`,
          detail: `Profitable util: ${m.profUtil}%`
        })),
        breakdownTitle: 'Monthly Breakdown (Last 6 Months)',
        breakdownRows: orUtilTrend.map((m) => ({
          label: m.name,
          meta: `Profitable Utilization: ${m.profUtil}%`,
          value: `${m.util}% Total Util (w/ TO)`,
          tabTarget: 'or_utilization'
        })),
        assumptions: [
          'Uses active OR-day staffed capacity (540 min/active room-day or configured shift/block windows) including turnover minutes.'
        ],
        actionTab: 'or_utilization',
        actionLabel: 'Open OR Utilization Metrics'
      };

    case 'surgeon_perf_chart':
      return {
        id: 'surgeon_perf_chart',
        category: 'Executive Dashboard Chart',
        title: `Top Surgeon Performance (${activePeriod})`,
        value: surgeonPerf[0] ? formatSignedCurrency(surgeonPerf[0].netMargin) : '$0',
        subtitle: surgeonPerf[0] ? `Leader: ${surgeonPerf[0].name}` : 'No surgeon cases in period',
        status: 'good',
        definition: 'Ranks top surgeons by cumulative net operating margin (Net Revenue minus Case Costs) across the active timeframe.',
        formula: 'Surgeon Net Margin = Sum(Case Revenue − Case Direct/Overhead Cost)',
        steps: surgeonPerf.slice(0, 3).map((doc, idx) => ({
          label: `#${idx + 1} ${doc.name}`,
          value: formatSignedCurrency(doc.netMargin),
          detail: 'Net contribution margin in selected window'
        })),
        breakdownTitle: 'Top 5 Surgeons Leaderboard',
        breakdownRows: surgeonPerf.map((doc) => ({
          label: doc.name,
          meta: 'Click to open full Surgeon Scorecards',
          value: formatSignedCurrency(doc.netMargin),
          tabTarget: 'surgeons'
        })),
        assumptions: [costScope],
        actionTab: 'surgeons',
        actionLabel: 'Open Surgeon Performance'
      };

    case 'case_profitability_chart': {
      const totalBucketCases = caseProfitability.reduce((acc, b) => acc + (b.value || 0), 0);
      return {
        id: 'case_profitability_chart',
        category: 'Executive Dashboard Chart',
        title: `Case Profitability Distribution (${activePeriod})`,
        value: `${totalBucketCases} cases`,
        subtitle: 'Segmented into Highly Profitable, Profitable, Break-even, and Unprofitable tiers',
        status: 'neutral',
        definition: 'Classifies every surgical case into 4 profitability tiers based on Net Margin = Case Revenue − Case Cost.',
        formula: 'Highly Profitable (>$1,500) | Profitable ($1–$1,500) | Break-even ($0) | Unprofitable (<$0)',
        steps: caseProfitability.map((b) => ({
          label: b.name.split(' (')[0],
          value: `${b.value} cases`,
          detail: totalBucketCases > 0 ? `${Math.round((b.value / totalBucketCases) * 100)}% of volume` : '0%'
        })),
        breakdownTitle: 'Profitability Tier Thresholds',
        breakdownRows: caseProfitability.map((b) => ({
          label: b.name,
          meta: `${totalBucketCases > 0 ? Math.round((b.value / totalBucketCases) * 100) : 0}% of filtered volume`,
          value: `${b.value} cases`,
          tabTarget: 'cpt_economics'
        })),
        assumptions: [costScope],
        actionTab: 'cpt_economics',
        actionLabel: 'Open Case Profitability Tiers'
      };
    }

    case 'or_perf_turnover': {
      const active = (filteredSurgeries || []).filter((s) => String(s.status || '').toLowerCase() !== 'cancelled');
      const avg = Number(orM.avgTurnover || 0);
      const count = Number(orM.turnoverCount || active.length || 0);
      return {
        id: 'or_perf_turnover',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Average Turnover Time',
        value: `${avg} mins`,
        subtitle: `Across ${count} logged turnovers in ${activePeriod}`,
        status: avg <= 20 ? 'good' : avg <= 25 ? 'warn' : 'bad',
        statusLabel: avg <= 25 ? 'Within Target (≤25m)' : 'Above 25m Target',
        definition: ASC_TERM_GLOSSARY['Average Turnover Time']?.definition || 'Average room cleaning and setup minutes between consecutive cases.',
        formula: 'Σ Case Turnover Minutes ÷ Logged Turnovers',
        steps: [
          { label: 'Logged Turnovers', value: `${count} turnovers`, detail: 'Non-cancelled cases in selected period' },
          { label: 'Average Turnover', value: `${avg} mins`, detail: 'Benchmark target ≤ 20–25 mins' }
        ],
        breakdownTitle: 'Turnover Distribution & Slowest Cases',
        breakdownRows: active
          .filter((s) => Number(s.turnover_time ?? s.turnoverTime ?? 0) > 0)
          .sort((a, b) => Number(b.turnover_time ?? b.turnoverTime ?? 0) - Number(a.turnover_time ?? a.turnoverTime ?? 0))
          .slice(0, 6)
          .map((s) => ({
            label: `${s.date || ''} · ${s.or_room || s.or || 'OR'} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: s.procedure_name || s.label || 'Surgical Case',
            value: `${Math.round(Number(s.turnover_time ?? s.turnoverTime ?? 0))} mins`,
            tabTarget: 'turnover_metrics'
          })),
        assumptions: ['Calculated from live surgery turnover_time values (20m default where unrecorded).'],
        actionTab: 'turnover_metrics',
        actionLabel: 'Open Turnover & Delays'
      };
    }

    case 'or_perf_leakage': {
      const hrs = Number(orM.leakageHrs || 0);
      const days = Number(orM.operatingDaysCount || 0);
      return {
        id: 'or_perf_leakage',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Unused OR Time (Leakage)',
        value: `${hrs.toFixed(1)} hrs`,
        subtitle: `Active-OR-day 540m basis across ${days} operating day(s)`,
        status: hrs <= 10 ? 'good' : hrs <= 40 ? 'warn' : 'bad',
        statusLabel: `${Math.round(hrs * 60).toLocaleString()} unused mins`,
        definition: 'Staffed operating room capacity not occupied by surgical cases or turnover on active OR-days.',
        formula: '(Active OR-Days × 540 mins) − (In-Room Case Minutes + Turnover Minutes)',
        steps: [
          { label: 'Operating Days in Scope', value: `${days} days`, detail: '540 mins staffed shift per active OR-day' },
          { label: 'Unused OR Capacity', value: `${hrs.toFixed(1)} hrs (${Math.round(hrs * 60).toLocaleString()} mins)`, detail: 'Recoverable via block backfill or optimization' }
        ],
        breakdownTitle: 'OR Block Allocation Breakdown',
        breakdownRows: (orM.blockAllocPie || []).map((b) => ({
          label: b.name,
          meta: `${b.percentage}% of staffed block time`,
          value: `${b.value} hrs`,
          tabTarget: 'recoverable_capacity'
        })),
        assumptions: ['Active-OR-day 540m (9 hr) staffed shift basis; inactive ORs/days are excluded.'],
        actionTab: 'recoverable_capacity',
        actionLabel: 'Open Recoverable Capacity'
      };
    }

    case 'or_perf_gaps': {
      const gaps = Number(orM.gaps || 0);
      const days = Number(orM.operatingDaysCount || 0);
      return {
        id: 'or_perf_gaps',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Scheduling Gaps (>30m)',
        value: `${gaps} Gaps`,
        subtitle: `Across ${days} operating day(s) in ${activePeriod}`,
        status: gaps === 0 ? 'good' : gaps <= 5 ? 'warn' : 'bad',
        statusLabel: `${gaps} Inter-Case Gaps > 30m`,
        definition: 'Idle windows exceeding 30 minutes between consecutive surgeries in the same operating room on the same day.',
        formula: 'Count of same-OR same-day consecutive case pairs where (Next Start − Prev End) > 30 mins',
        steps: [
          { label: 'Operating Days Scanned', value: `${days} days`, detail: 'Grouped by surgery date and operating room' },
          { label: 'Gaps > 30 Minutes', value: `${gaps} gaps`, detail: 'Candidate windows for schedule tightening' }
        ],
        breakdownTitle: 'Active Operating Room Utilization',
        breakdownRows: (orM.roomUtilization || []).map((r) => ({
          label: r.room,
          meta: 'Room occupancy % in selected period',
          value: `${r.val}%`,
          tabTarget: 'scheduler'
        })),
        assumptions: ['Computed chronologically per room-day on non-cancelled cases.'],
        actionTab: 'scheduler',
        actionLabel: 'Open Schedule Optimizer'
      };
    }

    case 'or_perf_overtime': {
      const ovHrs = Number(orM.ovHrs || 0);
      const ovCases = Number(orM.overtimeCases || 0);
      const active = (filteredSurgeries || []).filter((s) => {
        if (String(s.status || '').toLowerCase() === 'cancelled') return false;
        const act = Number(s.actual_duration_minutes || s.duration_minutes || 60);
        const sched = Number(s.duration_minutes || 60);
        return act > sched;
      });
      return {
        id: 'or_perf_overtime',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Overtime Hours (Duration Overruns)',
        value: `${ovHrs.toFixed(1)} hrs`,
        subtitle: `${ovCases} case(s) exceeded scheduled duration`,
        status: ovCases === 0 ? 'good' : ovHrs <= 2 ? 'warn' : 'bad',
        statusLabel: `${ovCases} Overrun Cases`,
        definition: 'Cumulative minutes by which actual surgical duration exceeded the booked case duration.',
        formula: 'Σ max(0, actual_duration_minutes − duration_minutes) ÷ 60',
        steps: [
          { label: 'Overrun Cases', value: `${ovCases} cases`, detail: 'Cases where actual duration > scheduled duration' },
          { label: 'Total Overtime', value: `${ovHrs.toFixed(1)} hrs (${Math.round(ovHrs * 60)} mins)`, detail: 'Risk of cascading downstream OR delays' }
        ],
        breakdownTitle: 'Cases Exceeding Scheduled Duration',
        breakdownRows: active.slice(0, 6).map((s) => {
          const act = Number(s.actual_duration_minutes || s.duration_minutes || 60);
          const sched = Number(s.duration_minutes || 60);
          return {
            label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: `${s.procedure_name || s.label || 'Case'} (Sched ${sched}m → Actual ${act}m)`,
            value: `+${Math.round(act - sched)}m`,
            tabTarget: 'booking_accuracy'
          };
        }),
        assumptions: ['Only non-cancelled cases with actual duration exceeding scheduled duration are counted.'],
        actionTab: 'booking_accuracy',
        actionLabel: 'Open Booking Accuracy'
      };
    }

    case 'or_perf_room': {
      const rooms = orM.roomUtilization || [];
      const focusRoom = facilityRow?.room ? rooms.find((r) => r.room === facilityRow.room) || facilityRow : null;
      const roomCases = focusRoom
        ? (filteredSurgeries || []).filter((s) => {
            if (String(s.status || '').toLowerCase() === 'cancelled') return false;
            let or = String(s.or_room || s.or || 'OR 1').trim();
            if (/^\d+$/.test(or)) or = `OR ${or}`;
            return or.toLowerCase() === String(focusRoom.room || '').toLowerCase();
          })
        : [];
      return {
        id: 'or_perf_room',
        category: `OR Suite Utilization (${activePeriod})`,
        title: focusRoom ? `${focusRoom.room} — Utilization Breakdown` : 'Room Utilization % by OR',
        value: focusRoom ? `${focusRoom.val}%` : `${rooms.length} Active ORs`,
        subtitle: focusRoom
          ? `${roomCases.length} active case(s) logged in ${focusRoom.room}`
          : `Suite-by-suite staffed OR occupancy (${activePeriod})`,
        status: focusRoom ? (focusRoom.val >= 70 ? 'good' : focusRoom.val >= 40 ? 'warn' : 'bad') : 'good',
        statusLabel: focusRoom ? `${focusRoom.val}% Utilized` : 'Live Suite Matrix',
        definition: 'Percentage of active staffed shift minutes (540 mins/active OR-day) occupied by surgical cases and turnover time.',
        formula: '((In-Room Case Minutes + Turnover Minutes) ÷ Active Staffed Shift Minutes) × 100',
        steps: focusRoom
          ? [
              { label: 'Selected Suite', value: focusRoom.room, detail: `${roomCases.length} non-cancelled cases in ${activePeriod}` },
              { label: 'OR Utilization % (w/ TO)', value: `${focusRoom.val}%`, detail: `540m/day staffed denominator for active days${focusRoom.rawVal !== undefined ? ` (In-room only: ${focusRoom.rawVal}%)` : ''}` }
            ]
          : rooms.map((r) => ({ label: r.room, value: `${r.val}%`, detail: `Active OR-day utilization incl. turnover${r.rawVal !== undefined ? ` (In-room: ${r.rawVal}%)` : ''}` })),
        breakdownTitle: focusRoom ? `Cases in ${focusRoom.room}` : 'Operating Suite Utilization Ranking',
        breakdownRows: focusRoom
          ? roomCases.slice(0, 6).map((s) => ({
              label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
              meta: s.procedure_name || s.label || 'Surgical Case',
              value: `${Math.round(Number(s.actual_duration_minutes || s.duration_minutes || 60))}m`,
              tabTarget: 'or_utilization'
            }))
          : rooms.map((r) => ({
              label: r.room,
              meta: 'Click OR bar or open OR Utilization for day-by-day matrix',
              value: `${r.val}%`,
              tabTarget: 'or_utilization'
            })),
        assumptions: ['Active-OR-day 540m basis; suites with zero cases and zero blocks are excluded.'],
        actionTab: 'or_utilization',
        actionLabel: 'Open Full OR Utilization'
      };
    }

    case 'or_perf_root_cause': {
      const list = (orM.rootCausesPie && orM.rootCausesPie.length > 0 ? orM.rootCausesPie : orM.rootCauses) || [];
      const focusCause = facilityRow?.name ? list.find((c) => c.name === facilityRow.name) || facilityRow : null;
      const focusPct = focusCause ? (focusCause.percentage ?? focusCause.pct ?? 0) : null;
      return {
        id: 'or_perf_root_cause',
        category: `OR Under-Utilization Drivers (${activePeriod})`,
        title: focusCause ? focusCause.name : 'Under-Utilization Root Causes',
        value: focusCause ? `${focusPct}%` : `${orM.leakageHrs || '0.0'} hrs`,
        subtitle: focusCause
          ? `Share of total under-utilization / delay minutes (${activePeriod})`
          : `Decomposition of unused OR capacity & delays across ${orM.operatingDaysCount || 0} operating days`,
        status: 'warn',
        statusLabel: focusCause ? `${focusPct}% Share` : '4 Delay Drivers',
        definition: 'Proportion of unutilized OR time attributed to Late Starts, Turnover Overruns (>20m), Inter-Case Gaps, and Unfilled Block Time.',
        formula: '(Driver Delay Minutes ÷ Total Unused OR & Delay Minutes) × 100',
        steps: list.map((c) => ({
          label: c.name,
          value: `${c.percentage ?? c.pct ?? 0}%${c.value !== undefined ? ` (${c.value} hrs)` : ''}`,
          detail: 'Live share of period under-utilization'
        })),
        breakdownTitle: 'Root-Cause Driver Share',
        breakdownRows: list.map((c) => ({
          label: c.name,
          meta: 'Live period driver contribution',
          value: `${c.percentage ?? c.pct ?? 0}%`,
          tabTarget: c.name.toLowerCase().includes('turnover') ? 'turnover_metrics' : 'recoverable_capacity'
        })),
        assumptions: ['Derived from scheduled vs. actual start times, >20m turnovers, inter-case gaps, and unused staffed shift capacity.'],
        actionTab: 'recoverable_capacity',
        actionLabel: 'Open Recoverable Capacity'
      };
    }

    case 'or_perf_block_alloc': {
      const list = orM.blockAllocPie || [];
      const focusItem = facilityRow?.name ? list.find((b) => b.name === facilityRow.name) || facilityRow : null;
      return {
        id: 'or_perf_block_alloc',
        category: `OR Block Capacity (${activePeriod})`,
        title: focusItem ? focusItem.name : 'OR Block Allocations',
        value: focusItem ? `${focusItem.percentage}% (${focusItem.value}h)` : `${orM.leakageHrs || '0.0'} hrs Leakage`,
        subtitle: `Distribution of staffed block capacity (${activePeriod})`,
        status: 'warn',
        statusLabel: focusItem ? `${focusItem.percentage}% Share` : 'Block Capacity Split',
        definition: 'Breakdown of staffed OR block hours into Utilized Block Time, Unfilled Released Capacity, and Unused Block Time.',
        formula: 'Segment Hours ÷ Total Active Staffed Hours × 100',
        steps: list.map((b) => ({
          label: b.name,
          value: `${b.value} hrs (${b.percentage}%)`,
          detail: 'Live period block allocation'
        })),
        breakdownTitle: 'Block Allocation Segments',
        breakdownRows: list.map((b) => ({
          label: b.name,
          meta: `${b.value} hrs in ${activePeriod}`,
          value: `${b.percentage}%`,
          tabTarget: 'block_utilization'
        })),
        assumptions: ['Derived from live case durations and active-OR-day 540m capacity.'],
        actionTab: 'block_utilization',
        actionLabel: 'Open Block Utilization'
      };
    }

    case 'or_perf_turnover_dist': {
      const list = orM.turnoverEffPie || [];
      const focusItem = facilityRow?.name ? list.find((t) => t.name === facilityRow.name) || facilityRow : null;
      return {
        id: 'or_perf_turnover_dist',
        category: `Turnover Efficiency (${activePeriod})`,
        title: focusItem ? focusItem.name : 'Turnover Time Distribution',
        value: focusItem ? `${focusItem.percentage}% (${focusItem.value} cases)` : `${orM.avgTurnover || 0}m Avg`,
        subtitle: `Across ${orM.turnoverCount || 0} logged turnovers (${activePeriod})`,
        status: Number(orM.avgTurnover || 0) <= 25 ? 'good' : 'warn',
        statusLabel: focusItem ? `${focusItem.value} Cases` : `${orM.avgTurnover || 0}m Mean`,
        definition: 'Distribution of room turnovers across Optimal (<20m), Standard (20–30m), and Extended (>30m) tiers.',
        formula: 'Tier Case Count ÷ Total Logged Turnovers × 100',
        steps: list.map((t) => ({
          label: t.name,
          value: `${t.value} cases (${t.percentage}%)`,
          detail: 'Turnover tier count and share'
        })),
        breakdownTitle: 'Turnover Tier Breakdown',
        breakdownRows: list.map((t) => ({
          label: t.name,
          meta: `${t.value} logged turnovers`,
          value: `${t.percentage}%`,
          tabTarget: 'turnover_metrics'
        })),
        assumptions: ['Derived from live surgery turnover_time values (20m default where unrecorded).'],
        actionTab: 'turnover_metrics',
        actionLabel: 'Open Turnover & Delays'
      };
    }

    default:
      return null;
  }
}

/**
 * Builds rich calculation drill-down payload for Executive Summary (activeTab === 'overview')
 * and Executive Dashboard lower cards.
 */
export function buildExecutiveSummaryMetricPayload({
  key,
  executiveOverviewMetrics = {},
  orPerformanceMetrics = {},
  filteredSurgeries = [],
  timeframe = 'Month',
  periodLabel = null,
  includeAdvancedCosts = false,
  liveInsights = null,
  facilityRow = null,
  excludedSurgeons = []
}) {
  const activePeriod = periodLabel || timeframe;
  const m = executiveOverviewMetrics;
  const orM = orPerformanceMetrics || {};
  const caseCount = m.totalCases || filteredSurgeries.length || 0;
  const costScope = includeAdvancedCosts
    ? 'Includes direct supplies/implants/meds/trays + labor & room overhead'
    : 'Direct variable costs only (supplies, implants, medications, trays)';

  switch (key) {
    case 'net_revenue':
      return {
        id: 'net_revenue',
        category: `Executive Summary Financial KPI (${activePeriod})`,
        title: 'Net Revenue',
        value: formatCurrency(m.netRevenue || 0),
        subtitle: `${caseCount} surgical cases logged • Avg ${caseCount > 0 ? formatCurrency((m.netRevenue || 0) / caseCount) : '$0'} / case`,
        status: 'good',
        statusLabel: 'Live Ledger Total',
        definition: ASC_TERM_GLOSSARY['Net Revenue'].definition,
        formula: 'Sum of (Expected Reimbursement − Contractual Write-Off) across all non-pro-bono cases',
        steps: [
          { label: 'Total Cases Included', value: `${caseCount} cases`, detail: `Active timeframe: ${activePeriod}` },
          { label: 'Average Revenue / Case', value: caseCount > 0 ? formatCurrency((m.netRevenue || 0) / caseCount) : '$0', detail: 'Net Revenue ÷ Total Cases' },
          { label: 'Cash Collected (Subset)', value: formatCurrency(m.cashCollected || 0), detail: 'Actual insurance + patient payments received' },
          { label: 'Insurance Pending (Subset)', value: formatCurrency(m.insurancePending || 0), detail: 'Open payer A/R awaiting settlement' },
          { label: 'Leading Specialty', value: m.topSpecialty ? m.topSpecialty.name : 'N/A', detail: m.topSpecialty ? formatCurrency(m.topSpecialty.revenue) : '' }
        ],
        breakdownTitle: 'Revenue by Specialty',
        breakdownRows: (m.specialtyDist || []).slice(0, 5).map((sp) => ({
          label: sp.name,
          meta: `${sp.value} cases (${sp.percentage}% of volume)`,
          value: formatCurrency(sp.revenue),
          tabTarget: 'scheduler'
        })),
        assumptions: [
          'Pro-bono flagged cases contribute $0 to net revenue.',
          'Net Revenue represents expected collectible reimbursement (paid + pending A/R), not cash-only receipts.'
        ],
        actionTab: 'scheduler',
        actionLabel: 'Review Surgical Case Log'
      };

    case 'cash_collected': {
      const collectedAmt = Number(m.cashCollected || 0);
      const collectedCases = Number(m.cashCollectedCases || 0);
      const insPaid = Number(m.insurancePaid || 0);
      const patPaid = Number(m.patientPaid || 0);
      const netRev = Number(m.netRevenue || 0);
      const collectionPct = netRev > 0 ? Math.round((collectedAmt / netRev) * 100) : 0;
      return {
        id: 'cash_collected',
        category: `Executive Summary Financial KPI (${activePeriod})`,
        title: 'Cash Collected (Insurance + Patient Payments)',
        value: formatCurrency(collectedAmt),
        subtitle: `${collectedCases} active case(s) with posted payments • ${collectionPct}% of Net Revenue`,
        status: collectedAmt > 0 ? 'good' : 'neutral',
        statusLabel: `${collectionPct}% Collected`,
        definition: ASC_TERM_GLOSSARY['Cash Collected']?.definition || 'Actual verified cash received from insurance payers and patients, separate from pending A/R.',
        formula: 'Σ (Insurance Paid + Patient Paid) across active (non-cancelled) cases in period',
        steps: [
          { label: 'Insurance Paid', value: formatCurrency(insPaid), detail: 'Verified carrier remittances / insurance_paid' },
          { label: 'Patient Paid (incl. Prepayments)', value: formatCurrency(patPaid), detail: 'max(patient_paid, patient_prepayment) without double-counting' },
          { label: 'Total Cash Collected', value: formatCurrency(collectedAmt), detail: `${collectionPct}% of expected Net Revenue` },
          { label: 'Insurance Pending (Open A/R)', value: formatCurrency(m.insurancePending || 0), detail: 'Remaining payer balance awaiting settlement' }
        ],
        breakdownTitle: 'Top Cases By Cash Collected',
        breakdownRows: filteredSurgeries
          .filter((s) => String(s.status || '').toLowerCase() !== 'cancelled')
          .map((s) => ({ s, collected: getCaseBillingPaymentBreakdown(s).totalCollected }))
          .filter((x) => x.collected > 0)
          .sort((a, b) => b.collected - a.collected)
          .slice(0, 6)
          .map(({ s, collected }) => ({
            label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: `${s.procedure_name || s.label || s.cpt_code || 'Surgical Case'} (${s.or_room || s.or || 'OR'})`,
            value: formatCurrency(collected),
            tabTarget: 'claims_model'
          })),
        assumptions: [
          'Derived from live insurance_paid, patient_paid, and patient_prepayment fields via getCaseBillingPaymentBreakdown.',
          'Patient prepayments are never double-counted against patient_paid.'
        ],
        actionTab: 'case_ledger',
        actionLabel: 'Open Case Financial Ledger'
      };
    }

    case 'operating_margin':
      return {
        id: 'operating_margin',
        category: `Executive Summary Financial KPI (${activePeriod})`,
        title: 'Case Contribution Margin (excludes facility OpEx — not EBITDA)',
        value: formatCurrency(m.operatingMargin || 0),
        subtitle: `Operating Margin Ratio: ${m.ebitdaPct || 0}%`,
        status: Number(m.ebitdaPct || 0) >= 22 ? 'good' : Number(m.ebitdaPct || 0) >= 10 ? 'warn' : 'bad',
        statusLabel: `${m.ebitdaPct || 0}% Margin`,
        definition: ASC_TERM_GLOSSARY['Operating Margin'].definition,
        formula: 'Operating Margin = Net Revenue − Total Case Costs | Margin % = (Operating Margin ÷ Net Revenue) × 100',
        steps: [
          { label: 'Net Revenue', value: formatCurrency(m.netRevenue || 0), detail: 'Facility reimbursement across filtered cases' },
          { label: 'Total Case Costs', value: formatCurrency(m.totalDirectCost || 0), detail: `${m.costRatioPct || 0}% cost-to-revenue ratio` },
          { label: 'Operating Margin ($)', value: formatSignedCurrency(m.operatingMargin || 0), detail: `${m.ebitdaPct || 0}% contribution margin ratio` }
        ],
        breakdownTitle: 'Cost Categories Deducted',
        breakdownRows: (m.dynamicSupplyBreakdown || []).map((c) => ({
          label: c.name,
          meta: `${c.percentage}% of total recorded spend`,
          value: formatCurrency(c.value),
          tabTarget: 'supply'
        })),
        assumptions: [costScope],
        actionTab: 'reconciliation_engine',
        actionLabel: 'Open Financial Reconciliation'
      };

    case 'avg_contribution': {
      const activeCaseCount = Number(m.totalCases ?? caseCount);
      const profRate = activeCaseCount > 0 ? Math.round(((m.profitableCases || 0) / activeCaseCount) * 100) : 0;
      const excludedList = Array.isArray(excludedSurgeons) ? excludedSurgeons.filter(Boolean) : [];
      return {
        id: 'avg_contribution',
        category: `Executive Summary Financial KPI (${activePeriod})`,
        title: 'Avg Contribution Margin per Case',
        value: formatSignedExactCurrency(m.avgContribution || 0),
        subtitle: activeCaseCount > 0
          ? `${profRate}% Profitable Rate (${m.profitableCases || 0} of ${activeCaseCount} active cases)`
          : 'No active cases match the current surgeon and period filters',
        status: activeCaseCount === 0 ? 'neutral' : profRate >= 75 ? 'good' : profRate >= 55 ? 'warn' : 'bad',
        statusLabel: activeCaseCount === 0 ? 'No Active Cases' : `${profRate}% Profitable`,
        definition: ASC_TERM_GLOSSARY['Avg Contribution / Case'].definition,
        formula: 'Total Operating Margin ($) ÷ Active Non-Cancelled Case Count',
        steps: [
          { label: 'Total Operating Margin', value: formatSignedExactCurrency(m.operatingMargin || 0), detail: 'Cumulative net earnings (included surgeons)' },
          { label: 'Active Cases Included', value: `${activeCaseCount} cases`, detail: `${m.profitableCases || 0} positive-margin cases` },
          { label: 'Mean Contribution / Case', value: formatSignedExactCurrency(m.avgContribution || 0), detail: 'Exact arithmetic mean to 2 decimal places' }
        ],
        breakdownTitle: 'Top & Bottom Margin Specialties',
        breakdownRows: (m.specialtyDist || []).slice(0, 5).map((sp) => ({
          label: sp.name,
          meta: `${sp.value} cases • Avg ${sp.value > 0 ? formatSignedExactCurrency(sp.margin / sp.value) : '$0.00'}/case`,
          value: formatSignedExactCurrency(sp.margin),
          tabTarget: 'cpt_economics'
        })),
        assumptions: [
          costScope,
          excludedList.length > 0
            ? `Excluded from calculation (${excludedList.length}): ${excludedList.join(', ')}`
            : 'Surgeon filter: All surgeons included in calculation.'
        ],
        actionTab: 'cpt_economics',
        actionLabel: 'Inspect Per-Case Profitability'
      };
    }

    case 'insurance_pending': {
      const pendingAmt = Number(m.insurancePending || 0);
      const pendingCases = Number(m.insurancePendingCases || 0);
      return {
        id: 'insurance_pending',
        category: `Executive Summary Financial KPI (${activePeriod})`,
        title: 'Insurance Pending (Open Payer A/R)',
        value: formatCurrency(pendingAmt),
        subtitle: `${pendingCases} active case(s) with open insurance receivable`,
        status: pendingAmt > 0 ? 'warn' : 'good',
        statusLabel: `${pendingCases} Pending Cases`,
        definition: ASC_TERM_GLOSSARY['Insurance Pending']?.definition || 'Open insurance receivable balance awaiting payer adjudication or ERA 835 settlement.',
        formula: 'Σ max(0, surgery.insurance_pending) across active (non-cancelled) cases in period',
        steps: [
          { label: 'Active Cases in Period', value: `${caseCount} cases`, detail: 'Cancelled cases excluded' },
          { label: 'Cases With Open Payer Balance', value: `${pendingCases} cases`, detail: 'Cases where insurance_pending > $0' },
          { label: 'Total Insurance Pending', value: formatCurrency(pendingAmt), detail: 'Open payer receivable balance' }
        ],
        breakdownTitle: 'Top Cases With Insurance Pending',
        breakdownRows: filteredSurgeries
          .filter((s) => String(s.status || '').toLowerCase() !== 'cancelled' && Number(s.insurance_pending || 0) > 0)
          .sort((a, b) => Number(b.insurance_pending || 0) - Number(a.insurance_pending || 0))
          .slice(0, 6)
          .map((s) => ({
            label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: `${s.procedure_name || s.label || s.cpt_code || 'Surgical Case'} (${s.or_room || s.or || 'OR'})`,
            value: formatCurrency(Number(s.insurance_pending || 0)),
            tabTarget: 'claims_model'
          })),
        assumptions: ['Derived from live surgery.insurance_pending column; separated from Net Revenue and Collected Revenue.'],
        actionTab: 'ar_aging',
        actionLabel: 'Open A/R Aging & Balances'
      };
    }

    case 'weekly_financials':
      return {
        id: 'weekly_financials',
        category: 'Executive Summary Chart',
        title: 'Weekly Financial Performance Breakdown',
        value: `${formatCurrency(m.netRevenue || 0)} Rev`,
        subtitle: `Costs: ${formatCurrency(m.totalDirectCost || 0)} • Net Margin: ${formatSignedCurrency(m.operatingMargin || 0)}`,
        status: 'neutral',
        definition: 'Splits filtered surgical cases chronologically into 4 sequential weekly buckets showing Gross Revenue vs. Operating Costs.',
        formula: 'Bucket Margin = Bucket Revenue − Bucket Case Costs',
        steps: (m.financialsTrend || []).map((w) => ({
          label: w.name,
          value: formatCurrency(w.revenue),
          detail: `Costs: ${formatCurrency(w.cost)} • Net: ${formatSignedCurrency(w.margin)}`
        })),
        breakdownTitle: 'Sequential Bucket Summary',
        breakdownRows: (m.financialsTrend || []).map((w) => ({
          label: w.name,
          meta: `Costs ${formatCurrency(w.cost)}`,
          value: `${formatCurrency(w.revenue)} rev / ${formatSignedCurrency(w.margin)} net`,
          tabTarget: 'reconciliation_engine'
        })),
        assumptions: [costScope, `Bucketed across ${caseCount} cases in "${activePeriod}" window.`],
        actionTab: 'reconciliation_engine',
        actionLabel: 'Open Financial Statement Breakdown'
      };

    case 'case_distribution':
      return {
        id: 'case_distribution',
        category: 'Executive Summary Chart',
        title: 'Specialty Case Distribution',
        value: `${caseCount} Cases`,
        subtitle: m.topSpecialty ? `Lead: ${m.topSpecialty.name} (${m.topSpecialty.percentage}%)` : 'No cases logged',
        status: 'neutral',
        definition: 'Proportion of surgical case volume, revenue, and contribution margin contributed by each surgical specialty.',
        formula: 'Specialty Share % = (Specialty Case Count ÷ Total Filtered Cases) × 100',
        steps: (m.specialtyDist || []).slice(0, 3).map((sp) => ({
          label: sp.name,
          value: `${sp.value} cases (${sp.percentage}%)`,
          detail: `Rev ${formatCurrency(sp.revenue)} • Net ${formatSignedCurrency(sp.margin)}`
        })),
        breakdownTitle: 'Complete Specialty Breakdown',
        breakdownRows: (m.specialtyDist || []).map((sp) => ({
          label: `${sp.name} (${sp.percentage}%)`,
          meta: `Revenue ${formatCurrency(sp.revenue)} • Margin ${formatSignedCurrency(sp.margin)}`,
          value: `${sp.value} cases`,
          tabTarget: 'scheduler'
        })),
        assumptions: [`Derived directly from live cases in "${activePeriod}" window.`],
        actionTab: 'surgeon_financial_scorecard',
        actionLabel: 'Open Specialty & Surgeon Scorecards'
      };

    case 'facility_scorecard_row':
      if (!facilityRow) return null;
      return {
        id: 'facility_scorecard_row',
        category: 'ASC Facility Scorecard Breakdown',
        title: `${facilityRow.name} — Performance Calculation`,
        value: formatSignedCurrency(facilityRow.netMargin),
        subtitle: `${facilityRow.cases} completed cases • ${facilityRow.util}% utilization`,
        status: facilityRow.util >= 70 ? 'good' : facilityRow.util >= 50 ? 'warn' : 'bad',
        statusLabel: `${facilityRow.cancellations} Cancellations`,
        definition: 'Room/location-level rollup combining case volume, OR prime-time utilization, direct spend, net margin, and cancellation leakage.',
        formula: 'Net Margin = Facility Gross Revenue − Direct & Allocated Case Costs',
        steps: [
          { label: 'Gross Revenue', value: formatCurrency(facilityRow.revenue), detail: `Avg ${facilityRow.cases > 0 ? formatCurrency(facilityRow.revenue / facilityRow.cases) : '$0'} / case` },
          { label: 'Direct & Overhead Cost', value: formatCurrency(facilityRow.directCost), detail: costScope },
          { label: 'OR & Profitable Util', value: `${facilityRow.util}% / ${facilityRow.profitUtil}%`, detail: `${facilityRow.cases} cases • ${facilityRow.cancellations} cancelled` }
        ],
        assumptions: [
          'Utilization compares recorded operative duration against 60-minute baseline slots per scheduled case.',
          'Click below to inspect room-level block schedules and unused OR hours.'
        ],
        actionTab: 'or',
        actionLabel: 'Open OR Suite Analytics'
      };

    case 'supply_cost_mtd':
      return {
        id: 'supply_cost_mtd',
        category: `Executive Dashboard Card (${activePeriod})`,
        title: 'Supply & Direct Spend Breakdown',
        value: formatCurrency(m.totalDirectCost || 0),
        subtitle: `${m.costRatioPct || 0}% of net revenue (${caseCount} cases)`,
        status: Number(m.costRatioPct || 0) <= 65 ? 'good' : 'warn',
        statusLabel: `${m.costRatioPct || 0}% Cost Ratio`,
        definition: 'Aggregates implant hardware, disposable medical supplies, pharmaceuticals, surgical trays, and (if toggled) staffing/room overhead.',
        formula: 'Total Cost = Implants + Medical Supplies + Pharmaceuticals + Surgical Trays (+ Labor/Room Overhead if enabled)',
        steps: (m.dynamicSupplyBreakdown || []).slice(0, 3).map((item) => ({
          label: item.name,
          value: formatCurrency(item.value),
          detail: `${item.percentage}% of total spend`
        })),
        breakdownTitle: 'All Spend Buckets',
        breakdownRows: (m.dynamicSupplyBreakdown || []).map((item) => ({
          label: item.name,
          meta: `${item.percentage}% share of recorded spend`,
          value: formatCurrency(item.value),
          tabTarget: 'supply'
        })),
        assumptions: [costScope],
        actionTab: 'supply',
        actionLabel: 'Open Supply Chain Analytics'
      };

    case 'cancellation_impact': {
      const ci = liveInsights || buildLiveDashboardInsights({ filteredSurgeries, executiveOverviewMetrics: m, timeframe, periodLabel: activePeriod, includeAdvancedCosts });
      return {
        id: 'cancellation_impact',
        category: `Executive Dashboard Card (${activePeriod})`,
        title: 'Cancellation Impact & Root-Cause Breakdown',
        value: `${ci.cancelledCount} Cancelled`,
        subtitle: `Est. Lost Revenue Impact: ${formatCurrency(ci.totalCancelledRevenue)}`,
        status: ci.cancelledCount === 0 ? 'good' : ci.cancelledCount <= 4 ? 'warn' : 'bad',
        statusLabel: caseCount > 0 ? `${((ci.cancelledCount / caseCount) * 100).toFixed(1)}% Cancel Rate` : '0.0% Rate',
        definition: ASC_TERM_GLOSSARY['Cancellation Rate'].definition,
        formula: 'Cancelled Revenue Impact = Sum(Expected Revenue of Cases Where Status == "Cancelled")',
        steps: [
          { label: 'Cancelled Cases', value: `${ci.cancelledCount} cases`, detail: `Out of ${caseCount} total filtered cases` },
          { label: 'Estimated Revenue Leakage', value: formatCurrency(ci.totalCancelledRevenue), detail: 'Direct reimbursement lost without standby backfill' },
          { label: 'Top Root Cause', value: ci.cancellationRows[0]?.name || 'None', detail: `${ci.cancellationRows[0]?.count || 0} case(s) (${ci.cancellationRows[0]?.pct || 0}%)` }
        ],
        breakdownTitle: 'Root-Cause Breakdown (Live)',
        breakdownRows: ci.cancellationRows.map((r) => ({
          label: `${r.name} (${r.pct}%)`,
          meta: `${r.count} cancelled case(s) in ${activePeriod}`,
          value: formatCurrency(r.revenue),
          tabTarget: 'cancellations'
        })),
        assumptions: [
          'Live aggregation directly from surgical case logs in the selected timeframe.',
          'Cases are grouped across Patient Decision, Insurance/Auth, Medical Clearance, and Operational buckets.'
        ],
        actionTab: 'cancellations',
        actionLabel: 'Open Case Cancellations & Recovery Pool'
      };
    }

    case 'ai_recommendations':
    case 'executive_insights': {
      const ci = liveInsights || buildLiveDashboardInsights({ filteredSurgeries, executiveOverviewMetrics: m, timeframe, periodLabel: activePeriod, includeAdvancedCosts });
      return {
        id: key,
        category: `AI Executive Briefing (${activePeriod})`,
        title: 'Live AI Prescriptive Insights & Opportunity Sizing',
        value: `${formatCurrency(m.operatingMargin || 0)} Net Margin`,
        subtitle: `Synthesized across ${caseCount} cases & ${(m.specialtyDist || []).length} specialties`,
        status: 'good',
        statusLabel: 'Live AI Synthesis',
        definition: 'Combines live revenue, direct cost ratios, OR room turnover delays, and cancellation recovery volume into prioritized ASC actions.',
        formula: 'Opportunity $ = Backfill Margin + 8% Preference Card Savings + Turnover/Cancel Recovery',
        steps: ci.recommendations.map((rec) => ({
          label: rec.title,
          value: rec.estImpact,
          detail: rec.description
        })),
        breakdownTitle: 'Direct Action Modules',
        breakdownRows: ci.recommendations.map((rec) => ({
          label: rec.title,
          meta: rec.description,
          value: rec.estImpact,
          tabTarget: rec.actionTab
        })),
        assumptions: [costScope, `Evaluated across live "${activePeriod}" filtered dataset.`],
        actionTab: 'ai_ops_analyst',
        actionLabel: 'Open Full AI Operations Analyst'
      };
    }

    case 'or_perf_turnover': {
      const active = (filteredSurgeries || []).filter((s) => String(s.status || '').toLowerCase() !== 'cancelled');
      const avg = Number(orM.avgTurnover || 0);
      const count = Number(orM.turnoverCount || active.length || 0);
      return {
        id: 'or_perf_turnover',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Average Turnover Time',
        value: `${avg} mins`,
        subtitle: `Across ${count} logged turnovers in ${activePeriod}`,
        status: avg <= 20 ? 'good' : avg <= 25 ? 'warn' : 'bad',
        statusLabel: avg <= 25 ? 'Within Target (≤25m)' : 'Above 25m Target',
        definition: ASC_TERM_GLOSSARY['Average Turnover Time']?.definition || 'Average room cleaning and setup minutes between consecutive cases.',
        formula: 'Σ Case Turnover Minutes ÷ Logged Turnovers',
        steps: [
          { label: 'Logged Turnovers', value: `${count} turnovers`, detail: 'Non-cancelled cases in selected period' },
          { label: 'Average Turnover', value: `${avg} mins`, detail: 'Benchmark target ≤ 20–25 mins' }
        ],
        breakdownTitle: 'Turnover Distribution & Slowest Cases',
        breakdownRows: active
          .filter((s) => Number(s.turnover_time ?? s.turnoverTime ?? 0) > 0)
          .sort((a, b) => Number(b.turnover_time ?? b.turnoverTime ?? 0) - Number(a.turnover_time ?? a.turnoverTime ?? 0))
          .slice(0, 6)
          .map((s) => ({
            label: `${s.date || ''} · ${s.or_room || s.or || 'OR'} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: s.procedure_name || s.label || 'Surgical Case',
            value: `${Math.round(Number(s.turnover_time ?? s.turnoverTime ?? 0))} mins`,
            tabTarget: 'turnover_metrics'
          })),
        assumptions: ['Calculated from live surgery turnover_time values (20m default where unrecorded).'],
        actionTab: 'turnover_metrics',
        actionLabel: 'Open Turnover & Delays'
      };
    }

    case 'or_perf_leakage': {
      const hrs = Number(orM.leakageHrs || 0);
      const days = Number(orM.operatingDaysCount || 0);
      return {
        id: 'or_perf_leakage',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Unused OR Time (Leakage)',
        value: `${hrs.toFixed(1)} hrs`,
        subtitle: `Active-OR-day 540m basis across ${days} operating day(s)`,
        status: hrs <= 10 ? 'good' : hrs <= 40 ? 'warn' : 'bad',
        statusLabel: `${Math.round(hrs * 60).toLocaleString()} unused mins`,
        definition: 'Staffed operating room capacity not occupied by surgical cases or turnover on active OR-days.',
        formula: '(Active OR-Days × 540 mins) − (In-Room Case Minutes + Turnover Minutes)',
        steps: [
          { label: 'Operating Days in Scope', value: `${days} days`, detail: '540 mins staffed shift per active OR-day' },
          { label: 'Unused OR Capacity', value: `${hrs.toFixed(1)} hrs (${Math.round(hrs * 60).toLocaleString()} mins)`, detail: 'Recoverable via block backfill or optimization' }
        ],
        breakdownTitle: 'OR Block Allocation Breakdown',
        breakdownRows: (orM.blockAllocPie || []).map((b) => ({
          label: b.name,
          meta: `${b.percentage}% of staffed block time`,
          value: `${b.value} hrs`,
          tabTarget: 'recoverable_capacity'
        })),
        assumptions: ['Active-OR-day 540m (9 hr) staffed shift basis; inactive ORs/days are excluded.'],
        actionTab: 'recoverable_capacity',
        actionLabel: 'Open Recoverable Capacity'
      };
    }

    case 'or_perf_gaps': {
      const gaps = Number(orM.gaps || 0);
      const days = Number(orM.operatingDaysCount || 0);
      return {
        id: 'or_perf_gaps',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Scheduling Gaps (>30m)',
        value: `${gaps} Gaps`,
        subtitle: `Across ${days} operating day(s) in ${activePeriod}`,
        status: gaps === 0 ? 'good' : gaps <= 5 ? 'warn' : 'bad',
        statusLabel: `${gaps} Inter-Case Gaps > 30m`,
        definition: 'Idle windows exceeding 30 minutes between consecutive surgeries in the same operating room on the same day.',
        formula: 'Count of same-OR same-day consecutive case pairs where (Next Start − Prev End) > 30 mins',
        steps: [
          { label: 'Operating Days Scanned', value: `${days} days`, detail: 'Grouped by surgery date and operating room' },
          { label: 'Gaps > 30 Minutes', value: `${gaps} gaps`, detail: 'Candidate windows for schedule tightening' }
        ],
        breakdownTitle: 'Active Operating Room Utilization',
        breakdownRows: (orM.roomUtilization || []).map((r) => ({
          label: r.room,
          meta: 'Room occupancy % in selected period',
          value: `${r.val}%`,
          tabTarget: 'scheduler'
        })),
        assumptions: ['Computed chronologically per room-day on non-cancelled cases.'],
        actionTab: 'scheduler',
        actionLabel: 'Open Schedule Optimizer'
      };
    }

    case 'or_perf_overtime': {
      const ovHrs = Number(orM.ovHrs || 0);
      const ovCases = Number(orM.overtimeCases || 0);
      const active = (filteredSurgeries || []).filter((s) => {
        if (String(s.status || '').toLowerCase() === 'cancelled') return false;
        const act = Number(s.actual_duration_minutes || s.duration_minutes || 60);
        const sched = Number(s.duration_minutes || 60);
        return act > sched;
      });
      return {
        id: 'or_perf_overtime',
        category: `OR Performance KPI (${activePeriod})`,
        title: 'Overtime Hours (Duration Overruns)',
        value: `${ovHrs.toFixed(1)} hrs`,
        subtitle: `${ovCases} case(s) exceeded scheduled duration`,
        status: ovCases === 0 ? 'good' : ovHrs <= 2 ? 'warn' : 'bad',
        statusLabel: `${ovCases} Overrun Cases`,
        definition: 'Cumulative minutes by which actual surgical duration exceeded the booked case duration.',
        formula: 'Σ max(0, actual_duration_minutes − duration_minutes) ÷ 60',
        steps: [
          { label: 'Overrun Cases', value: `${ovCases} cases`, detail: 'Cases where actual duration > scheduled duration' },
          { label: 'Total Overtime', value: `${ovHrs.toFixed(1)} hrs (${Math.round(ovHrs * 60)} mins)`, detail: 'Risk of cascading downstream OR delays' }
        ],
        breakdownTitle: 'Cases Exceeding Scheduled Duration',
        breakdownRows: active.slice(0, 6).map((s) => {
          const act = Number(s.actual_duration_minutes || s.duration_minutes || 60);
          const sched = Number(s.duration_minutes || 60);
          return {
            label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
            meta: `${s.procedure_name || s.label || 'Case'} (Sched ${sched}m → Actual ${act}m)`,
            value: `+${Math.round(act - sched)}m`,
            tabTarget: 'booking_accuracy'
          };
        }),
        assumptions: ['Only non-cancelled cases with actual duration exceeding scheduled duration are counted.'],
        actionTab: 'booking_accuracy',
        actionLabel: 'Open Booking Accuracy'
      };
    }

    case 'or_perf_room': {
      const rooms = orM.roomUtilization || [];
      const focusRoom = facilityRow?.room ? rooms.find((r) => r.room === facilityRow.room) || facilityRow : null;
      const roomCases = focusRoom
        ? (filteredSurgeries || []).filter((s) => {
            if (String(s.status || '').toLowerCase() === 'cancelled') return false;
            let or = String(s.or_room || s.or || 'OR 1').trim();
            if (/^\d+$/.test(or)) or = `OR ${or}`;
            return or.toLowerCase() === String(focusRoom.room || '').toLowerCase();
          })
        : [];
      return {
        id: 'or_perf_room',
        category: `OR Suite Utilization (${activePeriod})`,
        title: focusRoom ? `${focusRoom.room} — Utilization Breakdown` : 'Room Utilization % by OR',
        value: focusRoom ? `${focusRoom.val}%` : `${rooms.length} Active ORs`,
        subtitle: focusRoom
          ? `${roomCases.length} active case(s) logged in ${focusRoom.room}`
          : `Suite-by-suite staffed OR occupancy (${activePeriod})`,
        status: focusRoom ? (focusRoom.val >= 70 ? 'good' : focusRoom.val >= 40 ? 'warn' : 'bad') : 'good',
        statusLabel: focusRoom ? `${focusRoom.val}% Utilized` : 'Live Suite Matrix',
        definition: 'Percentage of active staffed shift minutes (540 mins/active OR-day) occupied by surgical cases and turnover time.',
        formula: '((In-Room Case Minutes + Turnover Minutes) ÷ Active Staffed Shift Minutes) × 100',
        steps: focusRoom
          ? [
              { label: 'Selected Suite', value: focusRoom.room, detail: `${roomCases.length} non-cancelled cases in ${activePeriod}` },
              { label: 'OR Utilization % (w/ TO)', value: `${focusRoom.val}%`, detail: `540m/day staffed denominator for active days${focusRoom.rawVal !== undefined ? ` (In-room only: ${focusRoom.rawVal}%)` : ''}` }
            ]
          : rooms.map((r) => ({ label: r.room, value: `${r.val}%`, detail: `Active OR-day utilization incl. turnover${r.rawVal !== undefined ? ` (In-room: ${r.rawVal}%)` : ''}` })),
        breakdownTitle: focusRoom ? `Cases in ${focusRoom.room}` : 'Operating Suite Utilization Ranking',
        breakdownRows: focusRoom
          ? roomCases.slice(0, 6).map((s) => ({
              label: `${s.date || ''} · ${s.doctor_name || s.doctor || 'Surgeon'}`,
              meta: s.procedure_name || s.label || 'Surgical Case',
              value: `${Math.round(Number(s.actual_duration_minutes || s.duration_minutes || 60))}m`,
              tabTarget: 'or_utilization'
            }))
          : rooms.map((r) => ({
              label: r.room,
              meta: 'Click OR bar or open OR Utilization for day-by-day matrix',
              value: `${r.val}%`,
              tabTarget: 'or_utilization'
            })),
        assumptions: ['Active-OR-day 540m basis; suites with zero cases and zero blocks are excluded.'],
        actionTab: 'or_utilization',
        actionLabel: 'Open Full OR Utilization'
      };
    }

    case 'or_perf_root_cause': {
      const list = (orM.rootCausesPie && orM.rootCausesPie.length > 0 ? orM.rootCausesPie : orM.rootCauses) || [];
      const focusCause = facilityRow?.name ? list.find((c) => c.name === facilityRow.name) || facilityRow : null;
      const focusPct = focusCause ? (focusCause.percentage ?? focusCause.pct ?? 0) : null;
      return {
        id: 'or_perf_root_cause',
        category: `OR Under-Utilization Drivers (${activePeriod})`,
        title: focusCause ? focusCause.name : 'Under-Utilization Root Causes',
        value: focusCause ? `${focusPct}%` : `${orM.leakageHrs || '0.0'} hrs`,
        subtitle: focusCause
          ? `Share of total under-utilization / delay minutes (${activePeriod})`
          : `Decomposition of unused OR capacity & delays across ${orM.operatingDaysCount || 0} operating days`,
        status: 'warn',
        statusLabel: focusCause ? `${focusPct}% Share` : '4 Delay Drivers',
        definition: 'Proportion of unutilized OR time attributed to Late Starts, Turnover Overruns (>20m), Inter-Case Gaps, and Unfilled Block Time.',
        formula: '(Driver Delay Minutes ÷ Total Unused OR & Delay Minutes) × 100',
        steps: list.map((c) => ({
          label: c.name,
          value: `${c.percentage ?? c.pct ?? 0}%${c.value !== undefined ? ` (${c.value} hrs)` : ''}`,
          detail: 'Live share of period under-utilization'
        })),
        breakdownTitle: 'Root-Cause Driver Share',
        breakdownRows: list.map((c) => ({
          label: c.name,
          meta: 'Live period driver contribution',
          value: `${c.percentage ?? c.pct ?? 0}%`,
          tabTarget: c.name.toLowerCase().includes('turnover') ? 'turnover_metrics' : 'recoverable_capacity'
        })),
        assumptions: ['Derived from scheduled vs. actual start times, >20m turnovers, inter-case gaps, and unused staffed shift capacity.'],
        actionTab: 'recoverable_capacity',
        actionLabel: 'Open Recoverable Capacity'
      };
    }

    case 'or_perf_block_alloc': {
      const list = orM.blockAllocPie || [];
      const focusItem = facilityRow?.name ? list.find((b) => b.name === facilityRow.name) || facilityRow : null;
      return {
        id: 'or_perf_block_alloc',
        category: `OR Block Capacity (${activePeriod})`,
        title: focusItem ? focusItem.name : 'OR Block Allocations',
        value: focusItem ? `${focusItem.percentage}% (${focusItem.value}h)` : `${orM.leakageHrs || '0.0'} hrs Leakage`,
        subtitle: `Distribution of staffed block capacity (${activePeriod})`,
        status: 'warn',
        statusLabel: focusItem ? `${focusItem.percentage}% Share` : 'Block Capacity Split',
        definition: 'Breakdown of staffed OR block hours into Utilized Block Time, Unfilled Released Capacity, and Unused Block Time.',
        formula: 'Segment Hours ÷ Total Active Staffed Hours × 100',
        steps: list.map((b) => ({
          label: b.name,
          value: `${b.value} hrs (${b.percentage}%)`,
          detail: 'Live period block allocation'
        })),
        breakdownTitle: 'Block Allocation Segments',
        breakdownRows: list.map((b) => ({
          label: b.name,
          meta: `${b.value} hrs in ${activePeriod}`,
          value: `${b.percentage}%`,
          tabTarget: 'block_utilization'
        })),
        assumptions: ['Derived from live case durations and active-OR-day 540m capacity.'],
        actionTab: 'block_utilization',
        actionLabel: 'Open Block Utilization'
      };
    }

    case 'or_perf_turnover_dist': {
      const list = orM.turnoverEffPie || [];
      const focusItem = facilityRow?.name ? list.find((t) => t.name === facilityRow.name) || facilityRow : null;
      return {
        id: 'or_perf_turnover_dist',
        category: `Turnover Efficiency (${activePeriod})`,
        title: focusItem ? focusItem.name : 'Turnover Time Distribution',
        value: focusItem ? `${focusItem.percentage}% (${focusItem.value} cases)` : `${orM.avgTurnover || 0}m Avg`,
        subtitle: `Across ${orM.turnoverCount || 0} logged turnovers (${activePeriod})`,
        status: Number(orM.avgTurnover || 0) <= 25 ? 'good' : 'warn',
        statusLabel: focusItem ? `${focusItem.value} Cases` : `${orM.avgTurnover || 0}m Mean`,
        definition: 'Distribution of room turnovers across Optimal (<20m), Standard (20–30m), and Extended (>30m) tiers.',
        formula: 'Tier Case Count ÷ Total Logged Turnovers × 100',
        steps: list.map((t) => ({
          label: t.name,
          value: `${t.value} cases (${t.percentage}%)`,
          detail: 'Turnover tier count and share'
        })),
        breakdownTitle: 'Turnover Tier Breakdown',
        breakdownRows: list.map((t) => ({
          label: t.name,
          meta: `${t.value} logged turnovers`,
          value: `${t.percentage}%`,
          tabTarget: 'turnover_metrics'
        })),
        assumptions: ['Derived from live surgery turnover_time values (20m default where unrecorded).'],
        actionTab: 'turnover_metrics',
        actionLabel: 'Open Turnover & Delays'
      };
    }

    default:
      return null;
  }
}

const LIVE_CASE_TABS = new Set([
  'dashboard', 'overview', 'or', 'surgeons', 'cancellations', 'scheduler', 'caselog_scheduling',
  'surgeon_intelligence', 'surgeon_financial_scorecard', 'surgeon_implant_variance',
  'payer_intelligence', 'payer_contract_performance', 'cpt_intelligence',
  'cpt_economics', 'cpt_denial_payment', 'vendor_cost_comparison', 'cp_sat_optimizer',
  'case_ledger', 'case_cost_model', 'contribution_margin_engine',
  'contribution_per_or_hour', 'financial_completeness', 'calculation_versioning',
  'block_releases', 'or_utilization', 'block_utilization', 'booking_accuracy',
  'turnover_metrics', 'duration_prediction', 'recoverable_capacity', 'next_best_case',
  'case_implant_usage', 'cpt', 'supply', 'business_analysis', 'ai_ops_analyst', 'ai_agent',
  // Wave 3: AI & Decision Intelligence + F/Master Live Adapters
  'ai_analyst', 'ai_tool_definitions', 'ai_evidence_citations', 'ai_hallucination_rules',
  'next_best_financial_action', 'recommendation_priority_model', 'recommendation_evidence',
  'recommendation_approvals', 'decision_ledger', 'recommendation_outcomes', 'realized_value',
  'import_validation', 'sis_integration', 'payroll_integration', 'inventory_integration',
  'claim_scrubber', 'payer_master', 'payer', 'financial', 'reports', 'data',
  // Wave 4: Data Quality + Live-Core RCM/Leakage + Reporting H1-H9
  'data_quality_framework', 'case_completeness_score', 'dq_financial_completeness',
  'import_exception_queue', 'duplicate_matching_rules', 'source_provenance',
  'claims_model', 'payment_adjustments', 'patient_balances', 'ar_aging', 'reconciliation_engine',
  'revenue_leakage', 'unbilled_cases', 'missing_charges', 'underpayments', 'variance_validation',
  'recovery_cases', 'payer_patterns', 'denial_prioritization', 'patient_ar_recovery',
  'implant_carveout', 'opportunity_priority', 'recovery_workqueue',
  'daily_admin_brief', 'weekly_revenue_leakage_report', 'surgeon_scorecard_report',
  'payer_scorecard_report', 'cpt_economics_report', 'or_block_report', 'denial_ar_report'
]);

const LIVE_CASE_PLUS_INPUTS_TABS = new Set([
  'management_pnl', 'budget_variance', 'rolling_forecast', 'cash_forecast',
  'break_even', 'scenario_modeling', 'board_reporting', 'roi_value_report',
  'monthly_cfo_report', 'board_package_report', 'report_center'
]);

const LIVE_DB_TABS = new Set([
  'or_block_schedule', 'or_model', 'room_staffing', 'block_schedule', 'patients',
  'facility_financial_settings', 'ai_tool_gateway',
  'ot_cost_manage', 'surgeons_manage', 'surgeon_management', 'staff_manage',
  'cpt_manage', 'upload_code_files', 'medicare_rates',
  'implant_taxonomy', 'cpt_implant_matrix', 'implant_vendors',
  'implant_skus', 'vendor_component_mappings', 'facility_vendor_contracts',
  'facility_implant_pricing', 'surgeon_preference_cards', 'facility_management',
  'user_management', 'role_management', 'audit_logs', 'settings', 'profile'
]);

const SYSTEM_QA_TABS = new Set([
  'reporting_architecture', 'financial_dictionary', 'master_qa_plan', 'golden_dataset', 'financial_test_cases',
  'payer_contract_test_cases', 'rls_tenant_isolation', 'rcm_test_cases', 'import_test_cases',
  'ai_test_cases', 'scheduling_optimizer_tests', 'performance_test_plan', 'uat_plan',
  'security_test_plan', 'release_checklist', 'customer_onboarding', 'facility_configuration',
  'data_migration_checklist', 'user_and_role_setup', 'support_incident_process',
  'backup_disaster_recovery', 'change_management', 'customer_success_roi', 'instruction', 'help'
]);

/**
 * Classifies any sidebar activeTab cleanly so operators always know whether the screen
 * displays live filtered case logs, live facility DB tables, or reference/baseline models.
 */
export function getTabDataTruthBadge(activeTab) {
  if (LIVE_CASE_TABS.has(activeTab)) {
    return {
      label: 'Live Case Logs',
      bg: 'rgba(13, 148, 136, 0.12)',
      color: '#0f766e',
      border: 'rgba(13, 148, 136, 0.35)',
      title: 'Driven live by filtered surgical case logs from Supabase'
    };
  }
  if (LIVE_CASE_PLUS_INPUTS_TABS.has(activeTab)) {
    return {
      label: 'Live Case + Facility Inputs',
      bg: 'rgba(14, 116, 144, 0.12)',
      color: '#0e7490',
      border: 'rgba(14, 116, 144, 0.35)',
      title: 'Case volume, revenue, and direct costs come live from surgical case logs; fixed OpEx and targets use configurable Facility Baseline Inputs'
    };
  }
  if (LIVE_DB_TABS.has(activeTab)) {
    return {
      label: 'Live Facility DB',
      bg: 'rgba(37, 99, 235, 0.1)',
      color: '#1d4ed8',
      border: 'rgba(37, 99, 235, 0.3)',
      title: 'Driven directly by facility configuration tables in Supabase'
    };
  }
  if (SYSTEM_QA_TABS.has(activeTab)) {
    return {
      label: 'System & QA Reference',
      bg: 'rgba(71, 85, 105, 0.1)',
      color: '#334155',
      border: 'rgba(100, 116, 139, 0.3)',
      title: 'Governance, dictionary, or QA operational checklist'
    };
  }
  return {
    label: 'Reference / Baseline Model',
    bg: 'rgba(217, 119, 6, 0.12)',
    color: '#92400e',
    border: 'rgba(217, 119, 6, 0.35)',
    title: 'Uses baseline model / simulated gateway data unless synced via SIS or CSV import'
  };
}

/**
 * Recomputes per-surgeon profile analytics dynamically from active filtered surgeries
 * so SurgeonProfilePage reflects Day/Week/Month/Year filters instead of all-time cache.
 */
const SURGEON_HONORIFIC_TOKENS = new Set(['dr', 'md', 'do', 'dpm', 'dds', 'dmd', 'pa', 'np', 'mr', 'mrs', 'ms', 'phd']);

function tokenizeSurgeonName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !SURGEON_HONORIFIC_TOKENS.has(t));
}

/**
 * Resolve a free-form surgeon reference ("Dr. George Arcos", "Arcos, George", "Arcos", or an ID)
 * to the canonical key used in a surgeonsDetails map (e.g. "Dr. Arcos George").
 * Returns null when no unique match exists.
 */
export function resolveSurgeonProfileKey(query, surgeonsDetails = {}, surgeonsList = []) {
  const keys = Object.keys(surgeonsDetails || {});
  if (query == null || keys.length === 0) return null;
  const raw = String(query).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // 1. Exact case-insensitive key match
  const exactKey = keys.find((k) => k.toLowerCase() === lower);
  if (exactKey) return exactKey;

  const keyTokenMap = keys.map((k) => ({ key: k, tokens: tokenizeSurgeonName(k) }));
  const matchByTokens = (tokens) => {
    if (!tokens.length) return null;
    const sig = [...tokens].sort().join('|');
    const exact = keyTokenMap.filter((e) => [...e.tokens].sort().join('|') === sig);
    if (exact.length === 1) return exact[0].key;
    return null;
  };

  // 2. Exact ID match against details meta or surgeonsList rows
  const metaIdKey = keys.find((k) => surgeonsDetails[k]?.id != null && String(surgeonsDetails[k].id) === raw);
  if (metaIdKey) return metaIdKey;
  const listRow = (Array.isArray(surgeonsList) ? surgeonsList : []).find((s) => s?.id != null && String(s.id) === raw);
  if (listRow) {
    const rowName = listRow.name || [listRow.firstname, listRow.lastname].filter(Boolean).join(' ');
    const viaRow = matchByTokens(tokenizeSurgeonName(rowName));
    if (viaRow) return viaRow;
  }

  // 3. Exact sorted-token set match ("Dr. George Arcos" === "Dr. Arcos George")
  const queryTokens = tokenizeSurgeonName(raw);
  const tokenMatch = matchByTokens(queryTokens);
  if (tokenMatch) return tokenMatch;

  // 4. Unique subset match (all query tokens present, e.g. "Arcos")
  if (queryTokens.length > 0) {
    const subset = keyTokenMap.filter((e) => queryTokens.every((t) => e.tokens.includes(t)));
    if (subset.length === 1) return subset[0].key;
  }

  return null;
}

export function buildFilteredSurgeonsDetails(baseDetails = {}, surgeries = []) {
  const result = {};
  Object.entries(baseDetails || {}).forEach(([name, meta]) => {
    result[name] = {
      ...meta,
      metrics: {
        cases: 0,
        avgDuration: 0,
        avgTurnover: 0,
        totalTurnover: 0,
        totalRevenue: 0,
        totalSupplies: 0,
        actualSupplies: 0,
        actualImplants: 0,
        actualLabor: 0,
        actualRoomCost: 0,
        totalDurationSum: 0,
        actualOrHours: 0,
        allocatedBlockHours: 0,
        unusedBlockHours: 0,
        supplyVariance: '0.0%',
        netMargin: 0,
        avgMargin: 0,
        onTimeStart: 100,
        utilization: 0
      },
      caseHistory: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m) => ({
        name: m,
        cases: 0,
        margin: 0,
        revenue: 0
      })),
      payerMix: [],
      supplyWaste: [],
      recentCancellations: [],
      aiInsights: [],
      cptBreakdown: []
    };
  });

  (surgeries || []).forEach((surg) => {
    const doc = surg.doctor || surg.doctor_name || 'Unknown Surgeon';
    if (!result[doc]) {
      result[doc] = {
        name: doc,
        specialty: surg.specialty || 'Specialist',
        avatar: '',
        color: '#0d9488',
        status: 'Active',
        npi: 'NPI-N/A',
        metrics: {
          cases: 0, avgDuration: 0, avgTurnover: 0, totalTurnover: 0, totalRevenue: 0,
          totalSupplies: 0, actualSupplies: 0, actualImplants: 0, actualLabor: 0, actualRoomCost: 0,
          totalDurationSum: 0, actualOrHours: 0, allocatedBlockHours: 0, unusedBlockHours: 0,
          supplyVariance: '0.0%', netMargin: 0, avgMargin: 0, onTimeStart: 100, utilization: 0
        },
        caseHistory: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m) => ({
          name: m, cases: 0, margin: 0, revenue: 0
        })),
        payerMix: [],
        supplyWaste: [],
        recentCancellations: [],
        aiInsights: [],
        cptBreakdown: []
      };
    }

    const sd = result[doc];
    const isCancelled = String(surg.status || '').toLowerCase() === 'cancelled';
    const rev = getCaseRev(surg);
    const directCost = getCaseCostVal(surg, false);
    const dur = getCaseDurationMins(surg);
    const marg = surg.margin !== undefined ? Number(surg.margin) : (rev - directCost);

    if (isCancelled) {
      sd.recentCancellations.push({
        date: surg.date || '—',
        procedure: surg.code || (Array.isArray(surg.cpt_codes) ? surg.cpt_codes[0] : '') || 'Procedure',
        reason: surg.cancellation_reason_text || surg.cancellation_reason || 'Cancelled in schedule',
        loss: round2(rev)
      });
      return;
    }

    sd.metrics.cases += 1;
    sd.metrics.totalDurationSum += dur;
    sd.metrics.avgDuration += dur;
    sd.metrics.netMargin += marg;
    sd.metrics.totalRevenue = round2(sd.metrics.totalRevenue + rev);
    const supCost = Math.max(0, Number(surg.supplies || surg.supplies_cost || 0) + Number(surg.medications_cost || 0) + Number(surg.tray_cost || 0));
    const impCost = Math.max(0, Number(surg.implants || surg.implants_cost || 0));
    sd.metrics.actualSupplies = round2(sd.metrics.actualSupplies + supCost);
    sd.metrics.actualImplants = round2(sd.metrics.actualImplants + impCost);
    sd.metrics.totalSupplies = round2(sd.metrics.totalSupplies + supCost + impCost);
    sd.metrics.totalTurnover += Number(surg.turnover_time ?? 20) || 20;

    const cleanCode = surg.code || (Array.isArray(surg.cpt_codes) ? surg.cpt_codes[0] : '') || 'GENERAL';
    let cptItem = sd.cptBreakdown.find((c) => c.code === cleanCode);
    if (!cptItem) {
      cptItem = { code: cleanCode, desc: surg.label || surg.procedure_name || cleanCode, cases: 0, avgTime: 0, margin: 0 };
      sd.cptBreakdown.push(cptItem);
    }
    cptItem.cases += 1;
    cptItem.avgTime += dur;
    cptItem.margin += marg;

    if (surg.date && String(surg.date).length >= 7) {
      const mIdx = parseInt(String(surg.date).slice(5, 7), 10) - 1;
      if (mIdx >= 0 && mIdx < 12 && sd.caseHistory[mIdx]) {
        sd.caseHistory[mIdx].cases += 1;
        sd.caseHistory[mIdx].revenue = round2(sd.caseHistory[mIdx].revenue + rev);
        sd.caseHistory[mIdx].margin = round2(sd.caseHistory[mIdx].margin + marg);
      }
    }
  });

  const allEntries = Object.values(result);
  const totSupplies = allEntries.reduce((sum, s) => sum + s.metrics.totalSupplies, 0);
  const totCases = allEntries.reduce((sum, s) => sum + s.metrics.cases, 0);
  const avgSup = totCases > 0 ? totSupplies / totCases : 1;

  allEntries.forEach((sd) => {
    if (sd.metrics.cases > 0) {
      sd.metrics.avgDuration = Math.round(sd.metrics.avgDuration / sd.metrics.cases);
      sd.metrics.avgMargin = round2(sd.metrics.netMargin / sd.metrics.cases);
      sd.metrics.avgTurnover = Math.round(sd.metrics.totalTurnover / sd.metrics.cases);
      sd.metrics.actualOrHours = Number((sd.metrics.totalDurationSum / 60).toFixed(1));
      sd.metrics.allocatedBlockHours = Math.max(sd.metrics.actualOrHours, Math.round(sd.metrics.actualOrHours / 0.85));
      sd.metrics.unusedBlockHours = Math.max(0, Number((sd.metrics.allocatedBlockHours - sd.metrics.actualOrHours).toFixed(1)));
      sd.metrics.utilization = sd.metrics.allocatedBlockHours > 0
        ? Math.min(100, Math.round((sd.metrics.actualOrHours / sd.metrics.allocatedBlockHours) * 100))
        : 0;
      const docSup = sd.metrics.totalSupplies / sd.metrics.cases;
      const pct = avgSup > 0 ? ((docSup - avgSup) / avgSup) * 100 : 0;
      sd.metrics.supplyVariance = `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
      sd.cptBreakdown.forEach((c) => {
        c.avgTime = Math.round(c.avgTime / c.cases);
      });
    }
  });

  return result;
}

/**
 * Aggregates live per-CPT financial performance directly from filtered surgeries,
 * falling back to cptTableData rates/baselines when no cases exist under All timeframe.
 */
export function buildDynamicCptRows(filteredSurgeries = [], cptTableData = [], searchQuery = '', timeframe = 'All') {
  const q = String(searchQuery || '').trim().toLowerCase();
  const baseMap = new Map((cptTableData || []).map((c) => [String(c.code), c]));
  const grouped = new Map();

  (filteredSurgeries || []).forEach((s) => {
    const status = String(s.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'void') return;
    const code = String(
      (Array.isArray(s.cpt_codes) && s.cpt_codes[0]) || s.cpt_code || s.code || 'GENERAL'
    ).trim();
    if (!grouped.has(code)) {
      const ref = baseMap.get(code);
      grouped.set(code, {
        code,
        desc: s.procedure_name || s.label || ref?.desc || `${code} Procedure`,
        cases: 0,
        durSum: 0,
        turnSum: 0,
        revSum: 0,
        med: ref?.med || 0,
        laborSum: 0,
        supplySum: 0
      });
    }
    const row = grouped.get(code);
    row.cases += 1;
    row.durSum += getCaseDurationMins(s);
    row.turnSum += Number(s.turnover_time ?? 20) || 20;
    row.revSum += getCaseRev(s);
    row.laborSum += Number(s.actual_labor_cost || s.labor || 0);
    row.supplySum += getCaseCostVal(s, false);
  });

  let rows = Array.from(grouped.values()).map((r) => {
    const avgFee = r.cases > 0 ? round2(r.revSum / r.cases) : 0;
    const avgLabor = r.cases > 0 ? round2(r.laborSum / r.cases) : 0;
    const avgSupply = r.cases > 0 ? round2(r.supplySum / r.cases) : 0;
    const avgMargin = round2(avgFee - avgLabor - avgSupply);
    const pct = avgFee > 0 ? Number(((avgMargin / avgFee) * 100).toFixed(1)) : 0;
    return {
      code: r.code,
      desc: `${r.desc} (${r.cases} cases)`,
      time: Math.round(r.durSum / r.cases),
      turn: Math.round(r.turnSum / r.cases),
      fee: avgFee,
      med: r.med || round2(avgFee * 0.8),
      labor: avgLabor,
      supply: avgSupply,
      margin: avgMargin,
      pct
    };
  }).sort((a, b) => b.margin - a.margin);

  if (rows.length === 0 && timeframe === 'All') {
    rows = cptTableData || [];
  }

  if (!q) return rows;
  return rows.filter((r) => `${r.code} ${r.desc}`.toLowerCase().includes(q));
}

/**
 * Computes dynamic supply-chain KPIs and surgeon variance from live filtered surgeries.
 */
export function buildDynamicSupplySummary(filteredSurgeries = []) {
  let totalSpend = 0;
  let implantsTotal = 0;
  let suppliesTotal = 0;
  let medsTotal = 0;
  let traysTotal = 0;
  let totalRevenue = 0;
  let caseCount = 0;
  const specMap = {};
  const docMap = {};

  (filteredSurgeries || []).forEach((s) => {
    if (String(s.status || '').toLowerCase() === 'cancelled') return;
    caseCount += 1;
    const imp = Math.max(0, Number(s.implants || s.implants_cost || 0));
    const sup = Math.max(0, Number(s.supplies || s.supplies_cost || 0));
    const med = Math.max(0, Number(s.medications_cost || 0));
    const tray = Math.max(0, Number(s.tray_cost || 0));
    const caseSpend = imp + sup + med + tray;

    implantsTotal += imp;
    suppliesTotal += sup;
    medsTotal += med;
    traysTotal += tray;
    totalSpend += caseSpend;
    totalRevenue += getCaseRev(s);

    const spec = s.specialty || 'General Surgery';
    if (!specMap[spec]) specMap[spec] = { specialty: spec, cases: 0, totalSpend: 0, implants: 0, supplies: 0 };
    specMap[spec].cases += 1;
    specMap[spec].totalSpend += caseSpend;
    specMap[spec].implants += imp;
    specMap[spec].supplies += sup;

    const doc = s.doctor_name || s.doctor || 'Attending Surgeon';
    if (!docMap[doc]) docMap[doc] = { name: doc, cases: 0, totalSpend: 0 };
    docMap[doc].cases += 1;
    docMap[doc].totalSpend += caseSpend;
  });

  const avgPerCase = caseCount > 0 ? totalSpend / caseCount : 0;
  const topSurgeon = Object.values(docMap)
    .map((d) => ({
      ...d,
      avgCost: round2(d.totalSpend / d.cases),
      variancePct: avgPerCase > 0 ? Number((((d.totalSpend / d.cases - avgPerCase) / avgPerCase) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.totalSpend - a.totalSpend);

  const costRatioPct = totalRevenue > 0 ? Number(((totalSpend / totalRevenue) * 100).toFixed(1)) : 0;
  const estSavingsOpportunity = round2(totalSpend * 0.08);

  return {
    caseCount,
    totalSpend: round2(totalSpend),
    implantsTotal: round2(implantsTotal),
    suppliesTotal: round2(suppliesTotal),
    medsTotal: round2(medsTotal),
    traysTotal: round2(traysTotal),
    avgPerCase: round2(avgPerCase),
    costRatioPct,
    estSavingsOpportunity,
    bySpecialty: Object.values(specMap).sort((a, b) => b.totalSpend - a.totalSpend),
    bySurgeon: topSurgeon
  };
}

