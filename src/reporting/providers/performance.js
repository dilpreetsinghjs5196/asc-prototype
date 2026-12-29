// PR-12 Surgeon Productivity, PR-13 Surgeon Scorecard, PR-14 Payer Scorecard, PR-15 CPT Economics,
// PR-16 Implant Profitability, PR-17 OR Utilization, PR-18 OR Block Utilization.
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart, dq } from '../dataset/reportDocument.js';
import { daysBetween, monthKey } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, missingFor, basisOf } from './context.js';
import { cols, centsOf, sumBy, r2, trailingMonths, subMoney, usdText } from './common.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const caseMinutes = (r) => F.actualMinutes(r.s) ?? F.scheduledMinutes(r.s);
const shares = (s) => {
  const list = F.attributedSurgeons(s);
  const raw = list.map((x) => (x.share === null || x.share === undefined ? 1 / list.length : Number(x.share)));
  const tot = raw.reduce((a, b) => a + b, 0) || 1;
  return list.map((x, i) => ({ ...x, share: raw[i] / tot }));
};

// ---------------------------------------------------------------------------- PR-12
export function surgeonProductivity(ctx) {
  const P = performed(ctx);
  const acc = new Map();
  P.forEach((r) => shares(r.s).forEach((sg) => {
    const a = acc.get(sg.name) || { surgeon: sg.name, specialty: F.specialty(r.s) ?? F.UNKNOWN, credits: 0, cases: 0, actual_min: 0, scheduled_basis_min: 0 };
    a.credits += sg.share; a.cases += 1;
    const mins = (caseMinutes(r) ?? 0) * sg.share;
    if (F.actualMinutes(r.s) !== null) a.actual_min += mins; else a.scheduled_basis_min += mins;
    acc.set(sg.name, a);
  }));
  const rows = [...acc.values()].map((a) => ({
    surgeon: a.surgeon, specialty: a.specialty, case_credits: r2(a.credits), cases_participated: a.cases,
    or_minutes: Math.round(a.actual_min + a.scheduled_basis_min), scheduled_basis_minutes: Math.round(a.scheduled_basis_min),
    avg_minutes: a.credits ? Math.round((a.actual_min + a.scheduled_basis_min) / a.credits) : null,
  })).sort((x, y) => y.case_credits - x.case_credits);
  const t = table('bySurgeon', 'Productivity by surgeon', cols('surgeon|Surgeon', 'specialty|Specialty', 'case_credits|Case credits|number|sum', 'cases_participated|Cases participated|integer|sum',
    'or_minutes|OR minutes|minutes|sum', 'scheduled_basis_minutes|of which scheduled-basis|minutes|sum', 'avg_minutes|Avg minutes / case|minutes'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('surgeons', 'Surgeons with cases', rows.length, 'integer', 'ACTUAL'),
      kpi('caseCredits', 'Case credits (= performed cases)', r2(rows.reduce((a, x) => a + x.case_credits, 0)), 'number', 'ACTUAL'),
      kpi('orMinutes', 'OR minutes', t.totals.or_minutes, 'minutes', 'ACTUAL'),
    ],
    sections: [chart('bySurgeonChart', 'Case credits by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Case credits', values: rows.map((x) => x.case_credits) }], { format: 'number' }), t],
    executiveSummary: [`${P.length} performed cases across ${rows.length} surgeons in ${ctx.period.label}.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-13
const SC_KEYS = ['recognizedRevenue', 'netCollections', 'directClinicalCost', 'contributionMargin'];
export function surgeonScorecard(ctx) {
  const P = performed(ctx);
  const acc = new Map();
  P.forEach((r) => {
    const list = F.attributedSurgeons(r.s);
    SC_KEYS.forEach((k) => {
      const v = val(r.f[k]);
      if (v === null) return;
      allocateCaseToSurgeons(v, list).forEach((part, i) => {
        const name = list[i].name;
        const a = acc.get(name) || { surgeon: name, cases: new Set(), ...Object.fromEntries(SC_KEYS.map((x) => [x, 0])) };
        a[k] += centsOf(part.amount); a.cases.add(r);
        acc.set(name, a);
      });
    });
  });
  const rows = [...acc.values()].map((a) => {
    const o = { surgeon: a.surgeon, cases: a.cases.size };
    SC_KEYS.forEach((k) => { o[k] = a[k] / 100; });
    o.margin_pct = pct(o.contributionMargin, o.recognizedRevenue);
    return o;
  }).sort((x, y) => y.contributionMargin - x.contributionMargin);
  const t = table('bySurgeon', 'Surgeon financial scorecard', cols('surgeon|Surgeon', 'cases|Cases|integer', 'recognizedRevenue|Recognized revenue|currency|sum',
    'netCollections|Net collections|currency|sum', 'directClinicalCost|Direct cost|currency|sum', 'contributionMargin|Contribution margin|currency|sum', 'margin_pct|Margin %|percent'), rows,
  { note: 'Multi-surgeon case amounts are allocated cent-exactly; surgeon rows sum to the facility total.' });
  t.detail = true;
  return {
    kpis: SC_KEYS.filter((k) => k !== 'directClinicalCost').map((k) => kpi(k, { recognizedRevenue: 'Recognized revenue', netCollections: 'Net collections', contributionMargin: 'Contribution margin' }[k], sumMetric(P, k).value, 'currency', basisOf(P, k))),
    sections: [chart('bySurgeonChart', 'Contribution margin by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Contribution margin', values: rows.map((x) => x.contributionMargin) }]), t],
    executiveSummary: [`${rows.length} surgeons; allocated totals reconcile to the facility totals for ${ctx.period.label}.`],
    missingData: missingFor(P, ['directClinicalCost']),
  };
}

// ---------------------------------------------------------------------------- PR-14
export function payerScorecard(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const net = sumMetric(rr, 'netCollections').value ?? 0;
    const withStatus = rr.filter((r) => F.claimStatus(r.s));
    const denied = withStatus.filter((r) => r.f.flags.denied).length;
    const days = rr.map((r) => (F.remittanceDate(r.s) ? daysBetween(r.dos, F.remittanceDate(r.s)) : null)).filter((d) => d !== null && d >= 0);
    return {
      payer, cases: rr.length, expected: exp, collected: net, realization_pct: pct(net, exp), denial_rate_pct: pct(denied, withStatus.length),
      avg_days_to_payment: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
      outstanding: sumMetric(rr, 'insuranceOutstanding').value ?? 0,
    };
  }).sort((a, b) => b.collected - a.collected);
  const t = table('byPayer', 'Payer scorecard', cols('payer|Payer', 'cases|Cases|integer|sum', 'expected|Expected|currency|sum', 'collected|Net collected|currency|sum',
    'realization_pct|Realization %|percent', 'denial_rate_pct|Denial rate %|percent', 'avg_days_to_payment|Avg days to payment|days', 'outstanding|Insurance outstanding|currency|sum'), rows,
  { note: 'Recent cases have immature collections; compare realization on cases older than 45 days (PR-05).' });
  t.detail = true;
  const allStatus = P.filter((r) => F.claimStatus(r.s));
  return {
    kpis: [
      kpi('payers', 'Payers', rows.length, 'integer', 'ACTUAL'),
      kpi('netCollections', 'Net collections', t.totals.collected, 'currency', 'ACTUAL'),
      kpi('realizationPct', 'Realization %', pct(t.totals.collected, t.totals.expected), 'percent', 'ACTUAL'),
      kpi('denialRatePct', 'Denial rate %', pct(allStatus.filter((r) => r.f.flags.denied).length, allStatus.length), 'percent', 'ACTUAL'),
    ],
    sections: [chart('byPayerChart', 'Net collections by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Collected', values: rows.map((x) => x.collected) }]), t],
    executiveSummary: [`${rows.length} payers in ${ctx.period.label}.`],
    missingData: [{ metric: 'Payer allowed amount', reason: 'Not captured (835).' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-15
export function cptEconomics(ctx) {
  const P = performed(ctx);
  const primary = (r) => F.cptCodes(r.s)[0] ?? 'No CPT recorded';
  const rows = groupBy(P, primary).map(([code, rr]) => {
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const cm = sumMetric(rr, 'contributionMargin').value;
    return {
      cpt: code, cases: rr.length, line_volume: rr.reduce((a, r) => a + Math.max(1, F.cptCodes(r.s).length), 0),
      expected: sumMetric(rr, 'expectedReimbursement').value, recognized_revenue: rev, direct_cost: sumMetric(rr, 'directClinicalCost').value,
      contribution_margin: cm, margin_per_case: cm === null ? null : r2(cm / rr.length), margin_pct: pct(cm, rev),
    };
  }).sort((a, b) => (b.contribution_margin ?? 0) - (a.contribution_margin ?? 0));
  const t = table('byCpt', 'Economics by primary CPT code', cols('cpt|Primary CPT', 'cases|Cases|integer|sum', 'line_volume|CPT lines|integer|sum', 'expected|Expected|currency|sum',
    'recognized_revenue|Recognized revenue|currency|sum', 'direct_cost|Direct cost|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'margin_per_case|Margin / case|currency', 'margin_pct|Margin %|percent'), rows,
  { note: 'Revenue is attributed to the primary CPT only, so multi-CPT cases are never counted twice.' });
  t.detail = true;
  const noCpt = P.filter((r) => !F.cptCodes(r.s).length).length;
  return {
    kpis: [
      kpi('cptCodes', 'Primary CPT codes', rows.length, 'integer', 'ACTUAL'),
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('contributionMargin', 'Contribution margin', t.totals.contribution_margin, 'currency', 'ACTUAL'),
    ],
    sections: [chart('byCptChart', 'Contribution margin by CPT', 'bar', rows.slice(0, 15).map((x) => x.cpt), [{ name: 'Margin', values: rows.slice(0, 15).map((x) => x.contribution_margin) }]), t],
    executiveSummary: [`${rows.length} primary CPT codes across ${P.length} cases.`],
    missingData: noCpt ? [{ metric: 'CPT codes', reason: `${noCpt} cases have no CPT code recorded.` }] : [],
    dataQuality: noCpt ? [dq('WARNING', 'NO_CPT', 'Cases without a CPT code', noCpt)] : [],
  };
}

// ---------------------------------------------------------------------------- PR-16
export function implantProfitability(ctx) {
  const P = performed(ctx).filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const rows = groupBy(P, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const cost = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    return { surgeon, implant_cases: rr.length, implant_cost: cost, avg_implant_cost: r2(cost / rr.length), recognized_revenue: rev, implant_pct_of_revenue: pct(cost, rev), contribution_margin: sumMetric(rr, 'contributionMargin').value };
  });
  const t = table('bySurgeon', 'Implant cases by surgeon', cols('surgeon|Surgeon', 'implant_cases|Implant cases|integer|sum', 'implant_cost|Implant cost|currency|sum', 'avg_implant_cost|Avg implant cost|currency',
    'recognized_revenue|Recognized revenue|currency|sum', 'implant_pct_of_revenue|Implant % of revenue|percent', 'contribution_margin|Contribution margin|currency|sum'), rows);
  return {
    kpis: [
      kpi('implantCases', 'Implant cases', P.length, 'integer', 'ACTUAL'),
      kpi('implantCost', 'Implant cost', t.totals.implant_cost, 'currency', 'ACTUAL'),
      kpi('implantCostPctOfRevenue', 'Implant cost % of revenue', pct(t.totals.implant_cost, t.totals.recognized_revenue), 'percent', 'ACTUAL'),
      kpi('contributionMargin', 'Contribution margin (implant cases)', t.totals.contribution_margin, 'currency', 'ACTUAL'),
    ],
    sections: [chart('bySurgeonChart', 'Implant cost by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Implant cost', values: rows.map((x) => x.implant_cost) }]), t],
    executiveSummary: [`${P.length} implant cases in ${ctx.period.label}.`],
    missingData: [{ metric: 'Implant carve-out reimbursement', reason: 'Not captured; margin uses whole-case revenue.' }, { metric: 'Implant item / vendor detail', reason: 'Not captured per case; only total implant cost.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-17
const STANDARD_OR_DAY_MINUTES = 540; // 9 hours
const normRoom = (raw) => {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().replace(/^(?:or|suite|room)\s*#?\s*/i, '').trim().toLowerCase();
};
const displayRoom = (roomKey, rawLabel = null) => {
  const label = String(rawLabel || roomKey || '').trim();
  if (!label) return 'Unassigned OR';
  return /^or\s/i.test(label) ? label : `OR ${label}`;
};
const normSurgeonKey = (name) => {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/\b(?:dr|md|do|facs|pa-c|np|rn)\b\.?/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ');
};
const matchesBlockSurgeon = (surgery, b) => {
  if (b?.surgeon_id && surgery?.surgeon_id && String(b.surgeon_id) === String(surgery.surgeon_id)) return true;
  if (b?.surgeonId && surgery?.surgeon_id && String(b.surgeonId) === String(surgery.surgeon_id)) return true;
  const target = normSurgeonKey(b?.surgeon);
  if (!target) return false;
  return F.attributedSurgeons(surgery).some((a) => normSurgeonKey(a.name) === target) || normSurgeonKey(F.surgeonName(surgery)) === target;
};

export function orUtilization(ctx) {
  // Active-OR-day 9-hour rule:
  //   - An (OR, date) pair is active iff it has >= 1 performed case OR >= 1 non-closed blockSchedule entry.
  //   - Unused OR-days (no blocktime AND no surgery) are excluded from available_minutes and unused_minutes.
  //   - For each active OR-day:
  //       1. Use explicit roomAvailability[room][date] when configured as a positive number (ACTUAL).
  //       2. If roomAvailability[room][date] === 0 (explicit closure), use 0 unless cases were performed (fallback).
  //       3. Otherwise use plannedRoomHoursPerDay * 60 when configured, or STANDARD_OR_DAY_MINUTES (540 min = 9 hrs).
  const P = performed(ctx);
  const filterRoomKey = ctx.filters?.operatingRoom ? normRoom(ctx.filters.operatingRoom) : null;
  const rawAvail = ctx.config?.roomAvailability || null;
  const avail = rawAvail
    ? Object.fromEntries(
        Object.entries(rawAvail)
          .filter(([k]) => !filterRoomKey || normRoom(k) === filterRoomKey)
          .map(([k, v]) => [normRoom(k), v])
      )
    : null;
  const blocks = Array.isArray(ctx.config?.blockSchedule)
    ? ctx.config.blockSchedule.filter((b) => !b?.closed
        && b?.room !== null && b?.room !== undefined
        && (!filterRoomKey || normRoom(b.room) === filterRoomKey)
        && String(b?.date || '').slice(0, 10) >= ctx.period.start
        && String(b?.date || '').slice(0, 10) <= ctx.period.end
        && (b?.minutes === undefined || b?.minutes === null || Number(b.minutes) > 0))
    : [];
  const plannedRaw = ctx.config?.opsAssumptions?.plannedRoomHoursPerDay ?? ctx.config?.roomHoursPerDay;
  const planned = Number.isFinite(Number(plannedRaw)) && Number(plannedRaw) > 0 ? Number(plannedRaw) : null;
  const fallbackDayMinutes = planned ? planned * 60 : STANDARD_OR_DAY_MINUTES;

  const roomLabels = new Map();
  const byRoom = new Map(groupBy(P, (r) => {
    const raw = F.operatingRoom(r.s);
    const key = normRoom(raw);
    if (key && !roomLabels.has(key)) roomLabels.set(key, raw);
    return key || null;
  }));
  const blockDaysByRoom = new Map();
  blocks.forEach((b) => {
    const raw = String(b.room);
    const room = normRoom(raw);
    if (!room) return;
    if (!roomLabels.has(room)) roomLabels.set(room, raw);
    if (!byRoom.has(room)) byRoom.set(room, []);
    if (!blockDaysByRoom.has(room)) blockDaysByRoom.set(room, new Set());
    blockDaysByRoom.get(room).add(String(b.date).slice(0, 10));
  });
  if (rawAvail) {
    Object.keys(rawAvail).forEach((raw) => {
      const room = normRoom(raw);
      if (!room || (filterRoomKey && room !== filterRoomKey)) return;
      if (!roomLabels.has(room)) roomLabels.set(room, raw);
      if (!byRoom.has(room)) byRoom.set(room, []);
    });
  }

  let usedActualWindow = false;
  let usedPlannedFallback = false;
  let usedStandard9hrFallback = false;

  const rows = [...byRoom.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([room, rr]) => {
      const caseDays = new Set(rr.map((r) => r.dos).filter(Boolean));
      const blockDays = blockDaysByRoom.get(room) || new Set();
      const activeDays = new Set([...caseDays, ...blockDays]);
      if (activeDays.size === 0) return null;

      const m = avail?.[room] || null;
      let available = 0;
      let operatingDays = 0;
      for (const d of activeDays) {
        const win = m ? m[d] : undefined;
        let dayAvail;
        if (typeof win === 'number' && Number.isFinite(win) && win > 0) {
          dayAvail = win;
          usedActualWindow = true;
        } else if (win === 0 && !caseDays.has(d)) {
          dayAvail = 0;
          usedActualWindow = true;
        } else {
          dayAvail = fallbackDayMinutes;
          if (planned) usedPlannedFallback = true;
          else usedStandard9hrFallback = true;
        }
        available += dayAvail;
        if (dayAvail > 0) operatingDays += 1;
      }

      const caseMin = sumBy(rr, caseMinutes) ?? 0;
      const turnMin = sumBy(rr, (r) => F.turnoverMinutes(r.s)) ?? 0;
      const occupied = caseMin + turnMin;
      const unused = Math.max(0, available - occupied);
      return {
        room: displayRoom(room, roomLabels.get(room)),
        cases: rr.length,
        operating_days: operatingDays,
        case_minutes: caseMin,
        turnover_minutes: turnMin,
        occupied_minutes: occupied,
        available_minutes: available,
        unused_minutes: unused,
        utilization_pct: available > 0 ? pct(occupied, available) : null,
      };
    })
    .filter(Boolean);

  const t = table('byRoom', 'Utilization by room', cols('room|Room', 'cases|Cases|integer|sum', 'operating_days|Operating days|integer', 'case_minutes|Case minutes|minutes|sum',
    'turnover_minutes|Turnover minutes|minutes|sum', 'occupied_minutes|Occupied minutes|minutes|sum', 'available_minutes|Available minutes|minutes|sum', 'unused_minutes|Unused minutes|minutes|sum', 'utilization_pct|Utilization %|percent'), rows);

  const hasFallback = usedPlannedFallback || usedStandard9hrFallback;
  const basis = !rows.length ? 'UNAVAILABLE' : (hasFallback ? 'ASSUMPTION' : 'ACTUAL');
  const totalAvail = rows.length ? rows.reduce((a, r) => a + r.available_minutes, 0) : null;
  const util = totalAvail !== null && totalAvail > 0 ? pct(t.totals.occupied_minutes, totalAvail) : null;
  const missing = !rows.length ? [{ metric: 'Available OR minutes', reason: 'No active OR-days (no performed cases or block schedule entries) in period.' }] : [];
  const assumptions = [];
  if (usedPlannedFallback) {
    assumptions.push({ name: 'Planned room hours per operating day', value: planned, display: `${planned} hours`, source: ctx.config?.opsAssumptions ? 'APPROVED_INPUT (planning assumption)' : 'MANUAL' });
  }
  if (usedStandard9hrFallback) {
    assumptions.push({ name: 'Standard OR operating day', value: 9, display: '9 hours (540 min)', source: 'STANDARD_9HR_RULE' });
  }
  const basisDesc = usedActualWindow && !hasFallback
    ? 'staffed minutes from the facility room schedule on active OR-days'
    : (usedPlannedFallback
      ? `planning assumption of ${planned} hours per active operating day`
      : 'standard 9-hour (540 min) active OR-day rule');

  return {
    kpis: [
      kpi('rooms', 'Rooms', rows.length, 'integer', 'ACTUAL'),
      kpi('occupiedMinutes', 'Occupied minutes', t.totals.occupied_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('availableMinutes', 'Available minutes', totalAvail, 'minutes', totalAvail === null ? 'UNAVAILABLE' : basis, totalAvail === null ? 'No active OR-days in period' : undefined),
      kpi('utilizationPct', 'Utilization %', util, 'percent', util === null ? 'UNAVAILABLE' : basis),
    ],
    sections: [chart('byRoomChart', 'Utilization % by room', 'bar', rows.map((x) => x.room), [{ name: 'Utilization %', values: rows.map((x) => x.utilization_pct) }], { format: 'percent' }), t],
    assumptions,
    executiveSummary: [util === null
      ? `Utilization unavailable: no active OR-days with capacity in ${ctx.period.label}.`
      : `Utilization ${util}% across ${rows.length} rooms (${basisDesc}).`],
    missingData: missing,
    completeness: util === null ? 'PARTIAL' : (basis === 'ACTUAL' ? 'COMPLETE' : 'ASSUMPTION_BASED'),
  };
}

// ---------------------------------------------------------------------------- PR-18
export function blockUtilization(ctx) {
  const filterSurg = ctx.filters?.surgeon ? normSurgeonKey(ctx.filters.surgeon) : null;
  const filterRoom = ctx.filters?.operatingRoom ? normRoom(ctx.filters.operatingRoom) : null;
  const blocks = Array.isArray(ctx.config?.blockSchedule)
    ? ctx.config.blockSchedule.filter((b) => !b?.closed
        && (b?.minutes === undefined || b?.minutes === null || Number(b.minutes) > 0)
        && String(b?.date || '').slice(0, 10) >= ctx.period.start
        && String(b?.date || '').slice(0, 10) <= ctx.period.end
        && (!filterSurg || normSurgeonKey(b.surgeon) === filterSurg)
        && (!filterRoom || normRoom(b.room) === filterRoom))
    : null;
  if (!blocks) {
    return {
      kpis: ['blocks', 'allocatedMinutes', 'usedMinutes', 'utilizationPct'].map((k) => kpi(k, { blocks: 'Blocks', allocatedMinutes: 'Allocated minutes', usedMinutes: 'Used minutes', utilizationPct: 'Block utilization %' }[k], null, k === 'utilizationPct' ? 'percent' : (k === 'blocks' ? 'integer' : 'minutes'), 'UNAVAILABLE', 'OR block schedule not configured')),
      sections: [table('bySurgeon', 'Block utilization by surgeon', cols('surgeon|Surgeon'), [])],
      executiveSummary: ['Block utilization cannot be calculated: no OR block schedule is configured for this facility.'],
      missingData: [{ metric: 'OR block schedule', reason: 'Required input; configure block allocations (date, room, surgeon, minutes).' }],
      completeness: 'UNAVAILABLE',
    };
  }
  const P = performed(ctx);
  const remainingMinutesByKey = new Map();
  P.forEach((r) => {
    const rm = normRoom(F.operatingRoom(r.s));
    const sg = normSurgeonKey(F.surgeonName(r.s));
    const key = `${r.dos}|${rm}|${sg}`;
    remainingMinutesByKey.set(key, (remainingMinutesByKey.get(key) || 0) + (caseMinutes(r) ?? 0));
  });
  const rows = groupBy(blocks.map((b) => ({ b })), (x) => x.b.surgeon).map(([surgeon, list]) => {
    let alloc = 0; let used = 0;
    list.forEach(({ b }) => {
      const cap = Number(b.minutes) || 0;
      alloc += cap;
      const bKey = `${String(b.date).slice(0, 10)}|${normRoom(b.room)}|${normSurgeonKey(surgeon)}`;
      let availMins = remainingMinutesByKey.get(bKey);
      if (availMins === undefined) {
        availMins = P.filter((r) => r.dos === String(b.date).slice(0, 10) && normRoom(F.operatingRoom(r.s)) === normRoom(b.room) && matchesBlockSurgeon(r.s, b))
          .reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
      }
      const take = Math.min(availMins, cap);
      used += take;
      remainingMinutesByKey.set(bKey, Math.max(0, availMins - take));
    });
    return { surgeon, blocks: list.length, allocated_minutes: alloc, used_minutes: used, released_or_idle_minutes: alloc - used, utilization_pct: pct(used, alloc) };
  });
  const t = table('bySurgeon', 'Block utilization by surgeon', cols('surgeon|Surgeon', 'blocks|Blocks|integer|sum', 'allocated_minutes|Allocated|minutes|sum', 'used_minutes|Used|minutes|sum', 'released_or_idle_minutes|Unused|minutes|sum', 'utilization_pct|Utilization %|percent'), rows);
  return {
    kpis: [
      kpi('blocks', 'Blocks', blocks.length, 'integer', 'ACTUAL'),
      kpi('allocatedMinutes', 'Allocated minutes', t.totals.allocated_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('usedMinutes', 'Used minutes', t.totals.used_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('utilizationPct', 'Block utilization %', pct(t.totals.used_minutes, t.totals.allocated_minutes), 'percent', 'ACTUAL'),
    ],
    sections: [chart('bySurgeonChart', 'Block utilization by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Utilization %', values: rows.map((x) => x.utilization_pct) }], { format: 'percent' }), t],
    executiveSummary: [`${blocks.length} blocks; utilization ${pct(t.totals.used_minutes, t.totals.allocated_minutes) ?? 'unavailable'}%.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-27 (D5)
export function blockUtilizationBySpecialty(ctx) {
  const filterSurg = ctx.filters?.surgeon ? normSurgeonKey(ctx.filters.surgeon) : null;
  const filterRoom = ctx.filters?.operatingRoom ? normRoom(ctx.filters.operatingRoom) : null;
  const filterSpec = ctx.filters?.specialty ? String(ctx.filters.specialty).trim().toLowerCase() : null;
  const rawBlocks = Array.isArray(ctx.config?.blockSchedule)
    ? ctx.config.blockSchedule.filter((b) => !b?.closed
        && (b?.minutes === undefined || b?.minutes === null || Number(b.minutes) > 0)
        && String(b?.date || '').slice(0, 10) >= ctx.period.start
        && String(b?.date || '').slice(0, 10) <= ctx.period.end
        && (!filterSurg || normSurgeonKey(b.surgeon) === filterSurg)
        && (!filterRoom || normRoom(b.room) === filterRoom))
    : null;
  if (!rawBlocks) {
    return {
      kpis: ['blocks', 'allocatedMinutes', 'usedMinutes', 'utilizationPct'].map((k) => kpi(k, { blocks: 'Blocks', allocatedMinutes: 'Allocated minutes', usedMinutes: 'Used minutes', utilizationPct: 'Block utilization %' }[k], null, k === 'utilizationPct' ? 'percent' : (k === 'blocks' ? 'integer' : 'minutes'), 'UNAVAILABLE', 'OR block schedule not configured')),
      sections: [table('bySpecialty', 'Block utilization by specialty', cols('specialty|Specialty'), [])],
      executiveSummary: ['Block utilization by specialty cannot be calculated: no OR block schedule is configured for this facility.'],
      missingData: [{ metric: 'OR block schedule', reason: 'Required input; configure block allocations (date, room, surgeon, minutes).' }],
      completeness: 'UNAVAILABLE',
    };
  }
  const P = performed(ctx);
  const surgeonSpecialty = new Map();
  ctx.all.forEach((r) => {
    const sp = F.specialty(r.s);
    const sg = normSurgeonKey(F.surgeonName(r.s));
    if (sg && sp && !surgeonSpecialty.has(sg)) surgeonSpecialty.set(sg, sp);
  });
  const specialtyOfBlock = (b) => (b.specialty && String(b.specialty).trim()) || surgeonSpecialty.get(normSurgeonKey(b.surgeon)) || F.UNKNOWN;
  const blocks = filterSpec
    ? rawBlocks.filter((b) => specialtyOfBlock(b).toLowerCase() === filterSpec)
    : rawBlocks;
  const remainingMinutesByKey = new Map();
  P.forEach((r) => {
    const rm = normRoom(F.operatingRoom(r.s));
    const sg = normSurgeonKey(F.surgeonName(r.s));
    const key = `${r.dos}|${rm}|${sg}`;
    remainingMinutesByKey.set(key, (remainingMinutesByKey.get(key) || 0) + (caseMinutes(r) ?? 0));
  });
  const rows = groupBy(blocks.map((b) => ({ b, sp: specialtyOfBlock(b) })), (x) => x.sp).map(([specialty, list]) => {
    let alloc = 0; let used = 0; let cases = 0;
    list.forEach(({ b }) => {
      const cap = Number(b.minutes) || 0;
      alloc += cap;
      const bDate = String(b.date).slice(0, 10);
      const matched = P.filter((r) => r.dos === bDate && normRoom(F.operatingRoom(r.s)) === normRoom(b.room) && matchesBlockSurgeon(r.s, b));
      cases += matched.length;
      const bKey = `${bDate}|${normRoom(b.room)}|${normSurgeonKey(b.surgeon)}`;
      const availMins = remainingMinutesByKey.get(bKey) ?? matched.reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
      const take = Math.min(availMins, cap);
      used += take;
      remainingMinutesByKey.set(bKey, Math.max(0, availMins - take));
    });
    return { specialty, blocks: list.length, cases, allocated_minutes: alloc, used_minutes: used, unused_minutes: alloc - used, utilization_pct: pct(used, alloc) };
  }).sort((a, b) => b.allocated_minutes - a.allocated_minutes);
  const t = table('bySpecialty', 'Block utilization by specialty', cols('specialty|Specialty', 'blocks|Blocks|integer|sum', 'cases|Cases|integer|sum', 'allocated_minutes|Allocated|minutes|sum', 'used_minutes|Used|minutes|sum', 'unused_minutes|Unused|minutes|sum', 'utilization_pct|Utilization %|percent'), rows);
  return {
    kpis: [
      kpi('specialties', 'Specialties with blocks', rows.length, 'integer', 'ACTUAL'),
      kpi('allocatedMinutes', 'Allocated minutes', t.totals.allocated_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('usedMinutes', 'Used minutes', t.totals.used_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('utilizationPct', 'Block utilization %', pct(t.totals.used_minutes, t.totals.allocated_minutes), 'percent', 'ACTUAL'),
    ],
    sections: [chart('bySpecialtyChart', 'Block utilization % by specialty', 'bar', rows.map((x) => x.specialty), [{ name: 'Utilization %', values: rows.map((x) => x.utilization_pct) }], { format: 'percent' }), t],
    executiveSummary: [`${blocks.length} blocks across ${rows.length} specialties; overall utilization ${pct(t.totals.used_minutes, t.totals.allocated_minutes) ?? 'unavailable'}%.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-28 (E3)
export function monthlySurgeonProduction(ctx) {
  const months = trailingMonths(ctx.period.end, 12);
  const monthSet = new Set(months);
  const rowsAll = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && monthSet.has(monthKey(r.dos)));
  const matrix = [];
  const byMonthAcc = new Map(months.map((mk) => [mk, { month: mk, surgeons: new Set(), credits: 0, or_minutes: 0, recognized_revenue: 0, net_collections: 0 }]));
  const bySurgeonMonth = new Map();
  rowsAll.forEach((r) => {
    const mk = monthKey(r.dos);
    const list = F.attributedSurgeons(r.s);
    const revList = val(r.f.recognizedRevenue) !== null ? allocateCaseToSurgeons(val(r.f.recognizedRevenue), list) : [];
    const colList = val(r.f.netCollections) !== null ? allocateCaseToSurgeons(val(r.f.netCollections), list) : [];
    shares(r.s).forEach((sg, idx) => {
      const key = `${mk}||${sg.name}`;
      const cur = bySurgeonMonth.get(key) || { month: mk, surgeon: sg.name, specialty: F.specialty(r.s) ?? F.UNKNOWN, case_credits: 0, or_minutes: 0, recognized_revenue: 0, net_collections: 0 };
      const mins = (caseMinutes(r) ?? 0) * sg.share;
      cur.case_credits += sg.share;
      cur.or_minutes += mins;
      cur.recognized_revenue += centsOf(revList[idx]?.amount ?? 0);
      cur.net_collections += centsOf(colList[idx]?.amount ?? 0);
      bySurgeonMonth.set(key, cur);

      const m = byMonthAcc.get(mk);
      m.surgeons.add(sg.name);
      m.credits += sg.share;
      m.or_minutes += mins;
      m.recognized_revenue += centsOf(revList[idx]?.amount ?? 0);
      m.net_collections += centsOf(colList[idx]?.amount ?? 0);
    });
  });
  for (const x of bySurgeonMonth.values()) {
    matrix.push({
      month: x.month,
      surgeon: x.surgeon,
      specialty: x.specialty,
      case_credits: r2(x.case_credits),
      or_minutes: Math.round(x.or_minutes),
      recognized_revenue: x.recognized_revenue / 100,
      net_collections: x.net_collections / 100,
    });
  }
  matrix.sort((a, b) => b.month.localeCompare(a.month) || b.recognized_revenue - a.recognized_revenue);
  const byMonth = [...byMonthAcc.values()].map((m) => ({
    month: m.month,
    active_surgeons: m.surgeons.size,
    case_credits: r2(m.credits),
    or_minutes: Math.round(m.or_minutes),
    recognized_revenue: m.recognized_revenue / 100,
    net_collections: m.net_collections / 100,
  }));
  const tMonth = table('byMonth', 'Monthly facility production summary (trailing 12 months)', cols('month|Month', 'active_surgeons|Active surgeons|integer', 'case_credits|Case credits|number|sum', 'or_minutes|OR minutes|minutes|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum'), byMonth);
  const tMatrix = Object.assign(table('surgeonMonthMatrix', 'Surgeon × month production detail', cols('month|Month', 'surgeon|Surgeon', 'specialty|Specialty', 'case_credits|Case credits|number|sum', 'or_minutes|OR minutes|minutes|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum'), matrix), { sheet: 'Surgeon x Month', detail: true });
  return {
    kpis: [
      kpi('activeMonths', 'Months with production', byMonth.filter((m) => m.case_credits > 0).length, 'integer', 'ACTUAL'),
      kpi('caseCredits', 'Total case credits (12m)', r2(tMonth.totals.case_credits ?? 0), 'number', 'ACTUAL'),
      kpi('orMinutes', 'Total OR minutes (12m)', tMonth.totals.or_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue (12m)', tMonth.totals.recognized_revenue ?? 0, 'currency', 'EXPECTED'),
    ],
    sections: [
      chart('byMonthChart', 'Monthly case credits (trailing 12 months)', 'bar', byMonth.map((m) => m.month), [{ name: 'Case credits', values: byMonth.map((m) => m.case_credits) }], { format: 'number' }),
      tMonth,
      tMatrix,
    ],
    executiveSummary: [`${r2(tMonth.totals.case_credits ?? 0)} case credits across trailing 12 months ending ${ctx.period.end.slice(0, 7)}.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-29 (F9)
export function payerTurnaround(ctx) {
  const P = performed(ctx);
  const daysFor = (r) => {
    const rem = F.remittanceDate(r.s);
    if (!rem || !r.dos) return null;
    const d = daysBetween(r.dos, rem);
    return d >= 0 ? d : null;
  };
  const median = (arr) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : r2((s[mid - 1] + s[mid]) / 2);
  };
  const allDays = P.map(daysFor).filter((d) => d !== null);
  const byPayer = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const ds = rr.map(daysFor).filter((d) => d !== null);
    const within30 = ds.filter((d) => d <= 30).length;
    return {
      payer,
      cases: rr.length,
      cases_with_remittance: ds.length,
      avg_days: ds.length ? r2(ds.reduce((a, b) => a + b, 0) / ds.length) : null,
      median_days: median(ds),
      min_days: ds.length ? Math.min(...ds) : null,
      max_days: ds.length ? Math.max(...ds) : null,
      pct_within_30d: ds.length ? pct(within30, ds.length) : null,
      net_collections: sumMetric(rr, 'netCollections').value ?? 0,
    };
  }).sort((a, b) => (b.avg_days ?? -1) - (a.avg_days ?? -1));
  const buckets = [
    ['0–15 days', (d) => d <= 15],
    ['16–30 days', (d) => d >= 16 && d <= 30],
    ['31–60 days', (d) => d >= 31 && d <= 60],
    ['61–90 days', (d) => d >= 61 && d <= 90],
    ['91+ days', (d) => d >= 91],
  ].map(([bucket, fn]) => {
    const rr = P.filter((r) => { const d = daysFor(r); return d !== null && fn(d); });
    return { bucket, cases: rr.length, pct_of_remitted: pct(rr.length, allDays.length), collected: sumMetric(rr, 'netCollections').value ?? 0 };
  });
  return {
    kpis: [
      kpi('avgDaysToPayment', 'Average days to payment', allDays.length ? r2(allDays.reduce((a, b) => a + b, 0) / allDays.length) : null, 'days', allDays.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('medianDaysToPayment', 'Median days to payment', median(allDays), 'days', allDays.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('pctWithin30Days', 'Paid within 30 days', allDays.length ? pct(allDays.filter((d) => d <= 30).length, allDays.length) : null, 'percent', allDays.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('remittedCases', 'Cases with remittance date', allDays.length, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byPayerChart', 'Average days to payment by payer', 'bar', byPayer.map((x) => x.payer), [{ name: 'Avg days', values: byPayer.map((x) => x.avg_days) }], { format: 'days' }),
      table('byBucket', 'Turnaround time distribution', cols('bucket|Turnaround bucket', 'cases|Cases|integer|sum', 'pct_of_remitted|% of remitted|percent', 'collected|Collected|currency|sum'), buckets),
      Object.assign(table('byPayer', 'Payment turnaround by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'cases_with_remittance|With remittance|integer|sum', 'avg_days|Avg days|days', 'median_days|Median days|days', 'min_days|Min|days', 'max_days|Max|days', 'pct_within_30d|<=30d %|percent', 'net_collections|Net collected|currency|sum'), byPayer), { sheet: 'Payer Turnaround', detail: true }),
    ],
    executiveSummary: [`${allDays.length} of ${P.length} performed cases in ${ctx.period.label} have a remittance date; overall average turnaround is ${allDays.length ? r2(allDays.reduce((a, b) => a + b, 0) / allDays.length) : 'unavailable'} days.`],
    missingData: allDays.length < P.length ? [{ metric: 'Remittance date', reason: `${P.length - allDays.length} cases have no remittance_date recorded and are excluded from turnaround averages.` }] : [],
    completeness: allDays.length ? 'COMPLETE' : 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-30 (F12)
export function payerProfitability(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const col = sumMetric(rr, 'netCollections').value;
    const cost = sumMetric(rr, 'directClinicalCost').value;
    const cm = sumMetric(rr, 'contributionMargin').value;
    return {
      payer,
      cases: rr.length,
      gross_charges: sumMetric(rr, 'grossCharges').value,
      recognized_revenue: rev,
      net_collections: col,
      direct_cost: cost,
      contribution_margin: cm,
      margin_per_case: cm === null ? null : r2(cm / rr.length),
      margin_pct: pct(cm, rev),
    };
  }).sort((a, b) => (b.contribution_margin ?? 0) - (a.contribution_margin ?? 0));
  const t = table('byPayer', 'Profitability by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum', 'direct_cost|Direct cost|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'margin_per_case|Margin / case|currency', 'margin_pct|Margin %|percent'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('payers', 'Payers', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('directClinicalCost', 'Direct clinical cost', t.totals.direct_cost, 'currency', basisOf(P, 'directClinicalCost')),
      kpi('contributionMargin', 'Contribution margin', t.totals.contribution_margin, 'currency', basisOf(P, 'contributionMargin')),
    ],
    sections: [
      chart('byPayerChart', 'Contribution margin by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Contribution margin', values: rows.map((x) => x.contribution_margin) }]),
      t,
    ],
    executiveSummary: [`${rows.length} payers; total contribution margin ${usdText(t.totals.contribution_margin)} across ${P.length} performed cases.`],
    missingData: missingFor(P, ['directClinicalCost', 'recognizedRevenue']),
  };
}

// ---------------------------------------------------------------------------- PR-32 (G2)
export function implantCostPerCase(ctx) {
  const P = performed(ctx);
  const implantCases = P.filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const totalCost = sumBy(implantCases, (r) => F.implantCost(r.s)) ?? 0;
  const byProcedure = groupBy(implantCases, (r) => F.cptCodes(r.s)[0] ?? F.procedureName(r.s) ?? 'No CPT recorded').map(([procedure, rr]) => {
    const cost = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    const vals = rr.map((r) => F.implantCost(r.s));
    return {
      procedure,
      implant_cases: rr.length,
      total_implant_cost: cost,
      avg_implant_cost: r2(cost / rr.length),
      min_implant_cost: Math.min(...vals),
      max_implant_cost: Math.max(...vals),
    };
  }).sort((a, b) => b.total_implant_cost - a.total_implant_cost);
  const bySurgeon = groupBy(implantCases, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const cost = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    return {
      surgeon,
      implant_cases: rr.length,
      total_implant_cost: cost,
      avg_implant_cost: r2(cost / rr.length),
      share_pct: pct(cost, totalCost),
    };
  }).sort((a, b) => b.total_implant_cost - a.total_implant_cost);
  const missingImplant = P.filter((r) => F.implantCost(r.s) === null).length;
  return {
    kpis: [
      kpi('implantCases', 'Cases with implant cost', implantCases.length, 'integer', 'ACTUAL'),
      kpi('totalImplantCost', 'Total implant cost', totalCost, 'currency', 'ACTUAL'),
      kpi('avgImplantCost', 'Avg implant cost / implant case', implantCases.length ? r2(totalCost / implantCases.length) : null, 'currency', implantCases.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('avgAllCases', 'Avg implant cost / all performed cases', P.length ? r2(totalCost / P.length) : null, 'currency', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [
      chart('byProcedureChart', 'Implant cost by procedure / CPT', 'bar', byProcedure.slice(0, 12).map((x) => x.procedure), [{ name: 'Implant cost', values: byProcedure.slice(0, 12).map((x) => x.total_implant_cost) }]),
      table('byProcedure', 'Implant cost per case by procedure / CPT', cols('procedure|CPT / Procedure', 'implant_cases|Implant cases|integer|sum', 'total_implant_cost|Total implant cost|currency|sum', 'avg_implant_cost|Avg / case|currency', 'min_implant_cost|Min|currency', 'max_implant_cost|Max|currency'), byProcedure),
      Object.assign(table('bySurgeon', 'Implant cost per case by surgeon', cols('surgeon|Surgeon', 'implant_cases|Implant cases|integer|sum', 'total_implant_cost|Total implant cost|currency|sum', 'avg_implant_cost|Avg / case|currency', 'share_pct|Share %|percent'), bySurgeon), { sheet: 'Surgeon Breakdown', detail: true }),
    ],
    executiveSummary: [`${implantCases.length} of ${P.length} performed cases recorded implant costs totaling ${usdText(totalCost)} (${implantCases.length ? usdText(r2(totalCost / implantCases.length)) : 'unavailable'} average per implant case).`],
    missingData: missingImplant ? [{ metric: 'Implant cost detail', reason: `${missingImplant} performed cases have null implants_cost; item-level vendor invoices are not captured.` }] : [],
  };
}

// ---------------------------------------------------------------------------- PR-33 (G8)
export function implantProfitMargin(ctx) {
  const P = performed(ctx).filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const rows = groupBy(P, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const imp = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const dc = sumMetric(rr, 'directClinicalCost').value;
    const cm = sumMetric(rr, 'contributionMargin').value;
    const otherDirect = dc !== null ? subMoney(dc, imp) : null;
    return {
      surgeon,
      implant_cases: rr.length,
      recognized_revenue: rev,
      implant_cost: imp,
      other_direct_cost: otherDirect,
      contribution_margin: cm,
      implant_pct_of_revenue: pct(imp, rev),
      margin_pct: pct(cm, rev),
    };
  }).sort((a, b) => (b.contribution_margin ?? 0) - (a.contribution_margin ?? 0));
  const t = table('bySurgeon', 'Implant profit margin by surgeon', cols('surgeon|Surgeon', 'implant_cases|Implant cases|integer|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'implant_cost|Implant cost|currency|sum', 'other_direct_cost|Other direct cost|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'implant_pct_of_revenue|Implant % of rev|percent', 'margin_pct|Margin %|percent'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('implantCases', 'Implant cases', P.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('implantCost', 'Implant cost', t.totals.implant_cost, 'currency', 'ACTUAL'),
      kpi('contributionMargin', 'Contribution margin', t.totals.contribution_margin, 'currency', basisOf(P, 'contributionMargin')),
      kpi('marginPct', 'Implant case margin %', pct(t.totals.contribution_margin, t.totals.recognized_revenue), 'percent', basisOf(P, 'contributionMargin')),
    ],
    sections: [
      chart('bySurgeonChart', 'Implant cost vs contribution margin by surgeon', 'bar', rows.map((x) => x.surgeon), [
        { name: 'Implant cost', values: rows.map((x) => x.implant_cost) },
        { name: 'Contribution margin', values: rows.map((x) => x.contribution_margin) },
      ]),
      t,
    ],
    executiveSummary: [`${P.length} implant cases generated ${usdText(t.totals.contribution_margin)} contribution margin (${pct(t.totals.contribution_margin, t.totals.recognized_revenue) ?? 'unavailable'}% margin) on ${usdText(t.totals.implant_cost)} implant spend.`],
    missingData: [{ metric: 'Implant carve-out reimbursement', reason: 'Payer implant carve-out revenue is not captured; margin uses whole-case recognized revenue.' }],
    completeness: 'PARTIAL',
  };
}

