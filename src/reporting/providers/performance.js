// PR-12 Surgeon Productivity, PR-13 Surgeon Scorecard, PR-14 Payer Scorecard, PR-15 CPT Economics,
// PR-16 Implant Profitability, PR-17 OR Utilization, PR-18 OR Block Utilization.
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart, dq } from '../dataset/reportDocument.js';
import { daysBetween } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, missingFor, basisOf } from './context.js';
import { cols, centsOf, sumBy, r2 } from './common.js';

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
export function orUtilization(ctx) {
  // Denominator, in order of authority (never defaulted):
  //   1. ACTUAL  facility schedule (fn_ops_schedule): staffed minutes per room and date, net of closures
  //   2. ASSUMPTION approved planning input OPS_PLANNED_ROOM_HOURS_PER_DAY x operating days with cases
  //   3. otherwise available minutes are UNAVAILABLE and so is utilization.
  const P = performed(ctx);
  const avail = ctx.config?.roomAvailability || null;
  const plannedRaw = ctx.config?.opsAssumptions?.plannedRoomHoursPerDay ?? ctx.config?.roomHoursPerDay;
  const planned = Number.isFinite(Number(plannedRaw)) && Number(plannedRaw) > 0 ? Number(plannedRaw) : null;
  const basis = avail ? 'ACTUAL' : (planned ? 'ASSUMPTION' : 'UNAVAILABLE');
  const datesIn = (m) => Object.entries(m || {}).filter(([d]) => d >= ctx.period.start && d <= ctx.period.end);
  const missing = [];
  const byRoom = new Map(groupBy(P, (r) => (F.operatingRoom(r.s) ? String(F.operatingRoom(r.s)) : null)));
  if (avail) Object.keys(avail).forEach((room) => { if (!byRoom.has(room)) byRoom.set(room, []); });
  const rows = [...byRoom.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([room, rr]) => {
    const caseDays = new Set(rr.map((r) => r.dos));
    const occupied = (sumBy(rr, caseMinutes) ?? 0) + (sumBy(rr, (r) => F.turnoverMinutes(r.s)) ?? 0);
    let available = null;
    if (avail) {
      const m = avail[room];
      const uncovered = [...caseDays].filter((d) => !m || m[d] === null || m[d] === undefined);
      if (!m) missing.push({ metric: `Available minutes, OR ${room}`, reason: 'Room is not in the facility operating room list.' });
      else if (uncovered.length) missing.push({ metric: `Available minutes, OR ${room}`, reason: `${uncovered.length} day(s) with cases have no staffing window (e.g. ${uncovered[0]}).` });
      else available = datesIn(m).reduce((a, [, v]) => a + (v || 0), 0);
    } else if (planned) available = caseDays.size * planned * 60;
    return { room: `OR ${room}`, cases: rr.length, operating_days: avail ? datesIn(avail[room]).filter(([, v]) => v > 0).length : caseDays.size,
      case_minutes: sumBy(rr, caseMinutes) ?? 0, turnover_minutes: sumBy(rr, (r) => F.turnoverMinutes(r.s)) ?? 0, occupied_minutes: occupied,
      available_minutes: available, utilization_pct: available === null ? null : pct(occupied, available) };
  });
  const t = table('byRoom', 'Utilization by room', cols('room|Room', 'cases|Cases|integer|sum', 'operating_days|Operating days|integer', 'case_minutes|Case minutes|minutes|sum',
    'turnover_minutes|Turnover minutes|minutes|sum', 'occupied_minutes|Occupied minutes|minutes|sum', 'available_minutes|Available minutes|minutes|sum', 'utilization_pct|Utilization %|percent'), rows);
  const complete = rows.every((r) => r.available_minutes !== null);
  const totalAvail = complete && rows.length ? rows.reduce((a, r) => a + r.available_minutes, 0) : null;
  const util = totalAvail === null ? null : pct(t.totals.occupied_minutes, totalAvail);
  if (basis === 'UNAVAILABLE') missing.push({ metric: 'Available OR minutes', reason: 'No staffing windows in the facility schedule and no approved planned room hours; utilization is not estimated.' });
  const assumptions = basis === 'ASSUMPTION' ? [{ name: 'Planned room hours per operating day', value: planned, display: `${planned} hours`, source: ctx.config?.opsAssumptions ? 'APPROVED_INPUT (planning assumption)' : 'MANUAL' }] : [];
  return {
    kpis: [
      kpi('rooms', 'Rooms', rows.length, 'integer', 'ACTUAL'),
      kpi('occupiedMinutes', 'Occupied minutes', t.totals.occupied_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('availableMinutes', 'Available minutes', totalAvail, 'minutes', totalAvail === null ? 'UNAVAILABLE' : basis, totalAvail === null ? 'Room schedule incomplete' : undefined),
      kpi('utilizationPct', 'Utilization %', util, 'percent', util === null ? 'UNAVAILABLE' : basis),
    ],
    sections: [chart('byRoomChart', 'Utilization % by room', 'bar', rows.map((x) => x.room), [{ name: 'Utilization %', values: rows.map((x) => x.utilization_pct) }], { format: 'percent' }), t],
    assumptions,
    executiveSummary: [util === null
      ? `Utilization unavailable for ${rows.length} rooms: ${basis === 'UNAVAILABLE' ? 'no room schedule or planned hours are configured' : 'the room schedule does not cover every day with cases'}.`
      : `Utilization ${util}% across ${rows.length} rooms (${basis === 'ACTUAL' ? 'staffed minutes from the facility room schedule' : `planning assumption of ${planned} hours per operating day`}).`],
    missingData: missing,
    completeness: util === null ? 'PARTIAL' : (basis === 'ACTUAL' ? 'COMPLETE' : 'ASSUMPTION_BASED'),
  };
}

// ---------------------------------------------------------------------------- PR-18
export function blockUtilization(ctx) {
  const blocks = Array.isArray(ctx.config?.blockSchedule) ? ctx.config.blockSchedule.filter((b) => b.date >= ctx.period.start && b.date <= ctx.period.end) : null;
  if (!blocks) {
    return {
      kpis: ['blocks', 'allocatedMinutes', 'usedMinutes', 'utilizationPct'].map((k) => kpi(k, { blocks: 'Blocks', allocatedMinutes: 'Allocated minutes', usedMinutes: 'Used minutes', utilizationPct: 'Block utilization %' }[k], null, k === 'utilizationPct' ? 'percent' : 'integer', 'UNAVAILABLE', 'OR block schedule not configured')),
      sections: [table('bySurgeon', 'Block utilization by surgeon', cols('surgeon|Surgeon'), [])],
      executiveSummary: ['Block utilization cannot be calculated: no OR block schedule is configured for this facility.'],
      missingData: [{ metric: 'OR block schedule', reason: 'Required input; configure block allocations (date, room, surgeon, minutes).' }],
      completeness: 'UNAVAILABLE',
    };
  }
  const P = performed(ctx);
  const rows = groupBy(blocks.map((b) => ({ b })), (x) => x.b.surgeon).map(([surgeon, list]) => {
    let alloc = 0; let used = 0;
    list.forEach(({ b }) => {
      alloc += Number(b.minutes) || 0;
      const m = P.filter((r) => r.dos === b.date && String(F.operatingRoom(r.s)) === String(b.room) && F.surgeonName(r.s) === surgeon).reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
      used += Math.min(m, Number(b.minutes) || 0);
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

