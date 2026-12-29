// Wave 3 Batch B (PR-98..PR-124): Surgical Time, Surgeon Mix, OR Efficiency,
// Implants, Clinical Docs, and Data Integrity reports.
import { kpi, table, chart } from '../dataset/reportDocument.js';
import { monthKey, daysBetween } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, basisOf, missingFor } from './context.js';
import { cols, centsOf, sumBy, r2, usdText, subMoney, opexForPeriod, trailingMonths, monthlySeries } from './common.js';
import { orUtilization } from './performance.js';
import { arAging } from './arAndClaims.js';
import { proForma } from './finance.js';
import { caseDurationReport } from './wave3BatchA.js';
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const caseMinutes = (r) => F.actualMinutes(r.s) ?? F.scheduledMinutes(r.s);

export const avgSurgicalTime = (ctx) => caseDurationReport(ctx); // PR-98 (C16)

// PR-99 (C21)
export function casesRequiringReconciliation(ctx) {
  const P = performed(ctx);
  const flagged = P.filter((r) => r.f.grossCharges.value === null || r.f.expectedReimbursement.value === null || r.state === 'PAYMENT_INFO_UNAVAILABLE' || F.cptCodes(r.s).length === 0);
  const rows = flagged.slice(0, 500).map((r) => ({
    case_id: F.caseId(r.s), date: r.dos, surgeon: F.surgeonName(r.s), payer: F.payerName(r.s),
    missing_charges: r.f.grossCharges.value === null ? 'Yes' : 'No',
    missing_expected: r.f.expectedReimbursement.value === null ? 'Yes' : 'No',
    missing_cpt: F.cptCodes(r.s).length === 0 ? 'Yes' : 'No',
    payment_state: r.state,
  }));
  const t = table('cases', 'Performed cases requiring reconciliation', cols('case_id|Case ID', 'date|DOS', 'surgeon|Surgeon', 'payer|Payer', 'missing_charges|Missing charges', 'missing_expected|Missing expected', 'missing_cpt|Missing CPT', 'payment_state|Payment state'), rows);
  t.detail = true;
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('flaggedCases', 'Cases requiring reconciliation', flagged.length, 'integer', 'ACTUAL'), kpi('cleanPct', 'Fully reconcilable %', pct(P.length - flagged.length, P.length), 'percent', 'ACTUAL')],
    sections: [t],
    executiveSummary: [`${flagged.length} of ${P.length} performed cases have missing charges, expected reimbursement, CPTs, or payment info.`],
    missingData: [],
  };
}

// PR-100 (C22)
export function uniquePatientVsCaseCounts(ctx) {
  const P = performed(ctx);
  const withPid = P.filter((r) => r.s?.patient_id || r.s?.mrn);
  const uniquePids = new Set(withPid.map((r) => String(r.s.patient_id || r.s.mrn))).size;
  const rows = [
    { metric: 'Total performed cases', count: P.length, basis: 'ACTUAL' },
    { metric: 'Cases with patient_id / MRN', count: withPid.length, basis: 'ACTUAL' },
    { metric: 'Unique patients (distinct ID / MRN)', count: withPid.length ? uniquePids : null, basis: withPid.length ? 'ACTUAL' : 'UNAVAILABLE' },
  ];
  return {
    kpis: [
      kpi('totalCases', 'Total performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('uniquePatients', 'Unique patients', withPid.length ? uniquePids : null, 'integer', withPid.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('casesPerPatient', 'Avg cases / unique patient', uniquePids ? r2(withPid.length / uniquePids) : null, 'number', uniquePids ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('summary', 'Unique patient vs total case counts', cols('metric|Metric', 'count|Count|integer', 'basis|Basis'), rows)],
    executiveSummary: [withPid.length ? `${P.length} performed cases across ${uniquePids} unique patients.` : 'Unique patient count unavailable because patient_id / MRN is not present on case records.'],
    missingData: withPid.length === 0 ? [{ metric: 'patient_id / MRN', reason: 'De-identified case exports omit patient identifiers.' }] : [],
    completeness: withPid.length === 0 ? 'PARTIAL' : 'COMPLETE',
  };
}

// PR-101 (E7) & PR-102 (E8)
export function surgeonProcedureMix(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => `${F.surgeonName(r.s)}||${F.cptCodes(r.s)[0] ?? 'No CPT'}`).map(([k, rr]) => {
    const [surgeon, cpt] = k.split('||');
    return { surgeon, primary_cpt: cpt, cases: rr.length, recognized_revenue: sumMetric(rr, 'recognizedRevenue').value };
  }).sort((a, b) => b.cases - a.cases);
  const t = table('mix', 'Surgeon procedure mix', cols('surgeon|Surgeon', 'primary_cpt|Primary CPT', 'cases|Cases|integer|sum', 'recognized_revenue|Recognized revenue|currency|sum'), rows);
  return { kpis: [kpi('combinations', 'Surgeon × CPT pairs', rows.length, 'integer', 'ACTUAL'), kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL')], sections: [t], executiveSummary: [`${rows.length} surgeon-procedure combinations across ${P.length} cases.`], missingData: [] };
}

export function surgeonPayerMix(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => `${F.surgeonName(r.s)}||${F.payerName(r.s)}`).map(([k, rr]) => {
    const [surgeon, payer] = k.split('||');
    return { surgeon, payer, cases: rr.length, recognized_revenue: sumMetric(rr, 'recognizedRevenue').value, net_collections: sumMetric(rr, 'netCollections').value };
  }).sort((a, b) => b.cases - a.cases);
  const t = table('mix', 'Surgeon payer mix', cols('surgeon|Surgeon', 'payer|Payer', 'cases|Cases|integer|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum'), rows);
  return { kpis: [kpi('combinations', 'Surgeon × payer pairs', rows.length, 'integer', 'ACTUAL'), kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL')], sections: [t], executiveSummary: [`${rows.length} surgeon-payer combinations across ${P.length} cases.`], missingData: [] };
}

// PR-103 (E10)
export function surgeonCancellationRate(ctx) {
  const elig = ctx.inScope.filter((r) => r.f.lifecycle.include || r.f.lifecycle.reason === 'CANCELLED');
  const rows = groupBy(elig, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const canc = rr.filter((r) => r.f.lifecycle.reason === 'CANCELLED').length;
    return { surgeon, scheduled_total: rr.length, performed: rr.length - canc, cancelled: canc, cancellation_rate_pct: pct(canc, rr.length) };
  }).sort((a, b) => (b.cancellation_rate_pct ?? 0) - (a.cancellation_rate_pct ?? 0));
  const totCanc = elig.filter((r) => r.f.lifecycle.reason === 'CANCELLED').length;
  const t = table('bySurgeon', 'Cancellation rate by surgeon', cols('surgeon|Surgeon', 'scheduled_total|Total cases|integer|sum', 'performed|Performed|integer|sum', 'cancelled|Cancelled|integer|sum', 'cancellation_rate_pct|Cancellation rate %|percent'), rows);
  return {
    kpis: [kpi('totalCases', 'Total cases', elig.length, 'integer', 'ACTUAL'), kpi('cancelled', 'Cancelled', totCanc, 'integer', 'ACTUAL'), kpi('cancelRatePct', 'Cancellation rate %', pct(totCanc, elig.length), 'percent', elig.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [chart('bySurgeonChart', 'Cancellation rate % by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Cancel %', values: rows.map((x) => x.cancellation_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`Overall cancellation rate ${pct(totCanc, elig.length) ?? 0}% (${totCanc} of ${elig.length} cases).`],
    missingData: [],
  };
}

// PR-104 (E12) & PR-113 (H7)
function monthlyGrowthTrend(ctx, title) {
  const months = trailingMonths(ctx.period.end, 12);
  const series = monthlySeries(ctx, months, ['recognizedRevenue', 'netCollections', 'contributionMargin']);
  const rows = series.map((m, i) => {
    const prev = i > 0 ? series[i - 1].recognizedRevenue : null;
    const momPct = prev ? r2(((m.recognizedRevenue - prev) / prev) * 100) : null;
    return { ...m, mom_revenue_growth_pct: momPct };
  });
  const t = table('byMonth', title, cols('month|Month', 'cases|Cases|integer|sum', 'recognizedRevenue|Recognized revenue|currency|sum', 'netCollections|Net collections|currency|sum', 'contributionMargin|Contribution margin|currency|sum', 'mom_revenue_growth_pct|MoM growth %|percent'), rows);
  return {
    kpis: [kpi('cases12m', 'Cases (12m)', t.totals.cases, 'integer', 'ACTUAL'), kpi('rev12m', 'Recognized revenue (12m)', t.totals.recognizedRevenue, 'currency', 'EXPECTED')],
    sections: [chart('trendChart', title, 'bar', rows.map((x) => x.month), [{ name: 'Recognized revenue', values: rows.map((x) => x.recognizedRevenue) }]), t],
    executiveSummary: [`Trailing 12-month growth trend: ${t.totals.cases} cases and ${usdText(t.totals.recognizedRevenue)} recognized revenue.`],
    missingData: [],
  };
}
export const surgeonGrowthTrends = (ctx) => monthlyGrowthTrend(ctx, 'Surgeon & facility monthly growth trends');
export const growthTrendsReport = (ctx) => monthlyGrowthTrend(ctx, 'Facility growth trends (trailing 12 months)');

// PR-105 (D7) & PR-106 (D8) & PR-107 (D13) & PR-108 (D14)
export function casesPerOperatingDay(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => r.dos ?? 'Unknown').map(([dos, rr]) => ({
    date: dos, active_rooms: new Set(rr.map((r) => F.operatingRoom(r.s)).filter(Boolean)).size,
    cases: rr.length, occupied_minutes: rr.reduce((a, r) => a + (caseMinutes(r) ?? 0) + (F.turnoverMinutes(r.s) ?? 0), 0),
  })).sort((a, b) => a.date.localeCompare(b.date));
  const t = table('byDay', 'Cases per operating day', cols('date|Operating date', 'active_rooms|Active rooms|integer', 'cases|Cases|integer|sum', 'occupied_minutes|Occupied minutes|minutes|sum'), rows);
  return {
    kpis: [kpi('operatingDays', 'Operating days', rows.length, 'integer', 'ACTUAL'), kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('avgCasesPerDay', 'Avg cases / operating day', rows.length ? r2(P.length / rows.length) : null, 'number', rows.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [chart('byDayChart', 'Cases per operating day', 'bar', rows.map((x) => x.date), [{ name: 'Cases', values: rows.map((x) => x.cases) }], { format: 'integer' }), t],
    executiveSummary: [`${P.length} cases across ${rows.length} operating days (${rows.length ? r2(P.length / rows.length) : 0} avg/day).`],
    missingData: [],
  };
}

export function avgRoomTurnoverTime(ctx) {
  const P = performed(ctx);
  const withTurn = P.filter((r) => F.turnoverMinutes(r.s) !== null);
  const rows = groupBy(withTurn, (r) => (F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : 'Unknown')).map(([room, rr]) => {
    const vals = rr.map((r) => F.turnoverMinutes(r.s));
    return { room, cases: rr.length, total_turnover: vals.reduce((a, b) => a + b, 0), avg_turnover: r2(vals.reduce((a, b) => a + b, 0) / vals.length) };
  });
  const allVals = withTurn.map((r) => F.turnoverMinutes(r.s));
  const t = table('byRoom', 'Room turnover time by OR', cols('room|Room', 'cases|Cases with turnover|integer|sum', 'total_turnover|Total turnover|minutes|sum', 'avg_turnover|Avg turnover|minutes'), rows);
  return {
    kpis: [kpi('casesWithTurnover', 'Cases with turnover recorded', withTurn.length, 'integer', 'ACTUAL'), kpi('avgTurnover', 'Avg turnover time', allVals.length ? r2(allVals.reduce((a, b) => a + b, 0) / allVals.length) : null, 'minutes', allVals.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [t],
    executiveSummary: [allVals.length ? `Average room turnover time: ${r2(allVals.reduce((a, b) => a + b, 0) / allVals.length)} minutes across ${allVals.length} cases.` : 'Turnover time unavailable: turnover_time is not populated on cases.'],
    missingData: allVals.length === 0 ? [{ metric: 'Room turnover timestamps', reason: 'turnover_time is not recorded on cases in this period.' }] : [],
    completeness: allVals.length === 0 ? 'UNAVAILABLE' : 'COMPLETE',
  };
}

function orEfficiencyPerHour(ctx, metricKey, title, kpiLabel) {
  const or = orUtilization(ctx);
  const P = performed(ctx);
  const rows = groupBy(P, (r) => (F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : 'Unknown')).map(([room, rr]) => {
    const occMin = rr.reduce((a, r) => a + (caseMinutes(r) ?? 0) + (F.turnoverMinutes(r.s) ?? 0), 0);
    const hrs = occMin / 60;
    const amt = sumMetric(rr, metricKey).value;
    return { room, cases: rr.length, occupied_hours: r2(hrs), amount: amt, per_or_hour: hrs > 0 && amt !== null ? r2(amt / hrs) : null };
  }).sort((a, b) => (b.per_or_hour ?? 0) - (a.per_or_hour ?? 0));
  const totAmt = sumMetric(P, metricKey).value;
  const totHrs = rows.reduce((a, r) => a + r.occupied_hours, 0);
  const t = table('byRoom', title, cols('room|Room', 'cases|Cases|integer|sum', 'occupied_hours|Occupied hours|number|sum', `amount|${kpiLabel}|currency|sum`, 'per_or_hour|Per OR hour|currency'), rows);
  return {
    kpis: [kpi('totalAmount', kpiLabel, totAmt, 'currency', basisOf(P, metricKey)), kpi('occupiedHours', 'Occupied OR hours', r2(totHrs), 'number', 'ACTUAL'), kpi('perOrHour', `${kpiLabel} / OR hour`, totHrs > 0 && totAmt !== null ? r2(totAmt / totHrs) : null, 'currency', totHrs > 0 && totAmt !== null ? 'EXPECTED' : 'UNAVAILABLE')],
    sections: [chart('byRoomChart', `${kpiLabel} per OR hour`, 'bar', rows.map((x) => x.room), [{ name: 'Per OR hour', values: rows.map((x) => x.per_or_hour) }]), t],
    assumptions: or.assumptions || [],
    executiveSummary: [`${kpiLabel} per occupied OR hour: ${totHrs > 0 && totAmt !== null ? usdText(r2(totAmt / totHrs)) : 'unavailable'}.`],
    missingData: missingFor(P, [metricKey]),
  };
}
export const orRevenuePerHour = (ctx) => orEfficiencyPerHour(ctx, 'recognizedRevenue', 'Operating room revenue per hour', 'Recognized revenue');
export const orProfitPerHour = (ctx) => orEfficiencyPerHour(ctx, 'contributionMargin', 'Operating room profit per hour', 'Contribution margin');

// PR-109 (G1), PR-110 (G6), PR-111 (G9), PR-112 (G12)
export function implantUtilization(ctx) {
  const P = performed(ctx);
  const imp = P.filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const rows = groupBy(imp, (r) => F.specialty(r.s) ?? 'Unknown').map(([specialty, rr]) => ({
    specialty, implant_cases: rr.length, total_implant_cost: sumBy(rr, (r) => F.implantCost(r.s)) ?? 0,
    avg_implant_cost: r2((sumBy(rr, (r) => F.implantCost(r.s)) ?? 0) / rr.length),
  }));
  const t = table('bySpecialty', 'Implant utilization by specialty', cols('specialty|Specialty', 'implant_cases|Implant cases|integer|sum', 'total_implant_cost|Total implant cost|currency|sum', 'avg_implant_cost|Avg / case|currency'), rows);
  return { kpis: [kpi('implantCases', 'Implant cases', imp.length, 'integer', 'ACTUAL'), kpi('implantSharePct', 'Implant case share %', pct(imp.length, P.length), 'percent', 'ACTUAL'), kpi('totalImplantCost', 'Total implant cost', t.totals.total_implant_cost ?? 0, 'currency', 'ACTUAL')], sections: [t], executiveSummary: [`${imp.length} of ${P.length} cases utilized implants (${usdText(t.totals.total_implant_cost ?? 0)}).`], missingData: [] };
}

export function supplyCostPerCase(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.specialty(r.s) ?? 'Unknown').map(([specialty, rr]) => {
    const sup = sumMetric(rr, 'suppliesCost').value ?? 0;
    return { specialty, cases: rr.length, supplies_cost: sup, avg_supply_cost: rr.length ? r2(sup / rr.length) : null };
  }).sort((a, b) => b.supplies_cost - a.supplies_cost);
  const tot = sumMetric(P, 'suppliesCost').value;
  const t = table('bySpecialty', 'Supply cost per case by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'supplies_cost|Supplies cost|currency|sum', 'avg_supply_cost|Avg / case|currency'), rows);
  return { kpis: [kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('suppliesCost', 'Total supplies cost', tot, 'currency', basisOf(P, 'suppliesCost')), kpi('avgSupplyCost', 'Avg supplies / case', P.length && tot !== null ? r2(tot / P.length) : null, 'currency', tot !== null ? 'ACTUAL' : 'UNAVAILABLE')], sections: [t], executiveSummary: [`Average supply cost per case: ${P.length && tot !== null ? usdText(r2(tot / P.length)) : 'unavailable'}.`], missingData: missingFor(P, ['suppliesCost']) };
}

export function highCostProcedureCases(ctx) {
  const P = performed(ctx).filter((r) => val(r.f.directClinicalCost) !== null);
  const rows = [...P].sort((a, b) => val(b.f.directClinicalCost) - val(a.f.directClinicalCost)).slice(0, 50).map((r) => ({
    case_id: F.caseId(r.s), date: r.dos, primary_cpt: F.cptCodes(r.s)[0] ?? 'No CPT', surgeon: F.surgeonName(r.s),
    direct_cost: val(r.f.directClinicalCost), implants_cost: F.implantCost(r.s) ?? 0, recognized_revenue: val(r.f.recognizedRevenue),
  }));
  const t = table('topCases', 'Top high-cost surgical cases', cols('case_id|Case ID', 'date|DOS', 'primary_cpt|Primary CPT', 'surgeon|Surgeon', 'direct_cost|Direct cost|currency|sum', 'implants_cost|Implants|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum'), rows);
  t.detail = true;
  return { kpis: [kpi('topCaseCount', 'High-cost cases listed', rows.length, 'integer', 'ACTUAL'), kpi('topDirectCost', 'Top-cases direct cost', t.totals.direct_cost ?? 0, 'currency', 'ACTUAL')], sections: [t], executiveSummary: [`Top ${rows.length} highest-cost performed cases totaling ${usdText(t.totals.direct_cost ?? 0)} direct cost.`], missingData: [] };
}

export function missingImplantCostData(ctx) {
  const P = performed(ctx);
  const miss = P.filter((r) => F.implantCost(r.s) === null);
  const bySpec = groupBy(miss, (r) => F.specialty(r.s) ?? 'Unknown').map(([specialty, rr]) => ({ specialty, missing_implant_cases: rr.length }));
  return { kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('missingImplantCases', 'Cases with null implants_cost', miss.length, 'integer', 'ACTUAL')], sections: [table('bySpecialty', 'Missing implant cost by specialty', cols('specialty|Specialty', 'missing_implant_cases|Missing implant cost|integer|sum'), bySpec)], executiveSummary: [`${miss.length} of ${P.length} performed cases have null implants_cost.`], missingData: [] };
}

// PR-114 (I7) & PR-115 (I10)
export function clinicalIssueCancellations(ctx) {
  const C = ctx.inScope.filter((r) => r.f.lifecycle.reason === 'CANCELLED');
  const clin = C.filter((r) => /medic|clinic|anesthe|sick|fever|cardiac|lab|npo|clearance/i.test(`${r.s?.cancellation_reason || ''} ${r.s?.cancel_reason || ''}`));
  const rows = groupBy(clin, (r) => r.s?.cancellation_reason || r.s?.cancel_reason || 'Clinical issue').map(([reason, rr]) => ({ reason, cases: rr.length }));
  return {
    kpis: [kpi('totalCancellations', 'Total cancellations', C.length, 'integer', 'ACTUAL'), kpi('clinicalCancellations', 'Clinical-issue cancellations', clin.length, 'integer', 'ACTUAL')],
    sections: [table('byReason', 'Clinical-issue cancellations', cols('reason|Clinical reason', 'cases|Cases|integer|sum'), rows)],
    executiveSummary: [`${clin.length} of ${C.length} cancellations matched clinical-issue keywords.`],
    missingData: [{ metric: 'Standardized clinical cancellation taxonomy', reason: 'Classified via cancellation_reason text matching.' }],
    completeness: 'PARTIAL',
  };
}

export function clinicalDocumentationCompleteness(ctx) {
  const P = performed(ctx);
  const hp = P.filter((r) => r.s?.hp_cleared === true).length;
  const labs = P.filter((r) => r.s?.labs_cleared === true).length;
  const rows = [
    { item: 'History & Physical cleared (hp_cleared)', cleared: hp, total: P.length, pct_complete: pct(hp, P.length) },
    { item: 'Pre-op Labs cleared (labs_cleared)', cleared: labs, total: P.length, pct_complete: pct(labs, P.length) },
  ];
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('hpClearedPct', 'H&P cleared %', pct(hp, P.length), 'percent', 'ACTUAL'), kpi('labsClearedPct', 'Labs cleared %', pct(labs, P.length), 'percent', 'ACTUAL')],
    sections: [table('docs', 'Clinical documentation clearances', cols('item|Documentation item', 'cleared|Cleared|integer', 'total|Total cases|integer', 'pct_complete|Complete %|percent'), rows)],
    executiveSummary: [`H&P cleared on ${pct(hp, P.length) ?? 0}% and Labs cleared on ${pct(labs, P.length) ?? 0}% of ${P.length} cases.`],
    missingData: [{ metric: 'Operative note & anesthesia sign-off timestamps', reason: 'Only hp_cleared and labs_cleared flags are captured on surgeries.' }],
    completeness: 'PARTIAL',
  };
}

// PR-116 (J7)..PR-124 (J21) Data Integrity
function dqFilterReport(ctx, predicate, label, title) {
  const P = performed(ctx);
  const bad = P.filter(predicate);
  const byMonth = groupBy(bad, (r) => (r.dos ? monthKey(r.dos) : 'Unknown')).map(([month, rr]) => ({ month, flagged_cases: rr.length })).sort((a, b) => a.month.localeCompare(b.month));
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('flaggedCases', label, bad.length, 'integer', 'ACTUAL'), kpi('cleanPct', 'Complete %', pct(P.length - bad.length, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [table('byMonth', title, cols('month|Month', 'flagged_cases|Flagged cases|integer|sum'), byMonth)],
    executiveSummary: [`${bad.length} of ${P.length} performed cases flagged for ${label.toLowerCase()}.`],
    missingData: [],
  };
}
const isMissingVal = (v) => v === null || v === undefined || String(v).trim() === '' || v === F.UNKNOWN;
export const unmappedCptCodes = (ctx) => dqFilterReport(ctx, (r) => F.cptCodes(r.s).length === 0, 'Unmapped / missing CPT', 'Cases missing CPT codes by month');
export const unmappedInsurancePayers = (ctx) => dqFilterReport(ctx, (r) => isMissingVal(F.payerName(r.s)), 'Unmapped payer', 'Cases with unmapped payer by month');
export const unmappedSurgeons = (ctx) => dqFilterReport(ctx, (r) => isMissingVal(F.surgeonName(r.s)), 'Unmapped surgeon', 'Cases with unmapped surgeon by month');
export const missingProcedureInfo = (ctx) => dqFilterReport(ctx, (r) => !F.procedureName(r.s) && F.cptCodes(r.s).length === 0, 'Missing procedure info', 'Cases missing procedure info by month');
export const missingReimbursementInfo = (ctx) => dqFilterReport(ctx, (r) => r.f.expectedReimbursement.value === null, 'Missing expected reimbursement', 'Cases missing expected reimbursement by month');
export const missingPaymentRecords = (ctx) => dqFilterReport(ctx, (r) => r.state === 'PAYMENT_INFO_UNAVAILABLE', 'Missing payment info', 'Cases missing payment records by month');
export const missingImplantData = (ctx) => dqFilterReport(ctx, (r) => F.implantCost(r.s) === null, 'Missing implant cost', 'Cases with null implant cost by month');

export function historicalImportCoverage(ctx) {
  const byMonth = groupBy(ctx.all.filter((r) => r.dos), (r) => monthKey(r.dos)).map(([month, rr]) => ({
    month, cases: rr.length, with_charges: rr.filter((r) => r.f.grossCharges.value !== null).length,
    with_expected: rr.filter((r) => r.f.expectedReimbursement.value !== null).length,
    with_cpt: rr.filter((r) => F.cptCodes(r.s).length > 0).length,
  })).sort((a, b) => a.month.localeCompare(b.month));
  const t = table('byMonth', 'Historical case import coverage by month', cols('month|Month', 'cases|Total cases|integer|sum', 'with_charges|With charges|integer|sum', 'with_expected|With expected|integer|sum', 'with_cpt|With CPT|integer|sum'), byMonth);
  return { kpis: [kpi('monthsCovered', 'Months with data', byMonth.length, 'integer', 'ACTUAL'), kpi('totalCases', 'Total cases', ctx.all.length, 'integer', 'ACTUAL')], sections: [t], executiveSummary: [`Historical coverage spans ${byMonth.length} month(s) and ${ctx.all.length} total cases.`], missingData: [] };
}

export function dataQualityScore(ctx) {
  const P = performed(ctx);
  const check = (name, fn) => { const ok = P.filter(fn).length; return { check: name, complete: ok, total: P.length, score_pct: pct(ok, P.length) ?? 0 }; };
  const checks = [
    check('CPT codes present', (r) => F.cptCodes(r.s).length > 0),
    check('Insurance payer mapped', (r) => !isMissingVal(F.payerName(r.s))),
    check('Surgeon mapped', (r) => !isMissingVal(F.surgeonName(r.s))),
    check('Gross charges present', (r) => r.f.grossCharges.value !== null),
    check('Expected reimbursement present', (r) => r.f.expectedReimbursement.value !== null),
    check('Direct clinical cost present', (r) => r.f.directClinicalCost.value !== null),
  ];
  const avgScore = checks.length ? r2(checks.reduce((a, c) => a + c.score_pct, 0) / checks.length) : null;
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('overallDqScore', 'Overall data quality score %', avgScore, 'percent', avgScore !== null ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [table('checks', 'Data quality completeness checks', cols('check|Completeness check', 'complete|Complete cases|integer', 'total|Total cases|integer', 'score_pct|Completeness %|percent'), checks)],
    executiveSummary: [`Overall data quality completeness score is ${avgScore ?? 'unavailable'}% across 6 core dimensions (${P.length} cases).`],
    missingData: [],
  };
}

// PR-125 (E13): Surgeon contribution to facility EBITDA
export function surgeonEbitdaContribution(ctx) {
  const P = performed(ctx);
  const opex = opexForPeriod(ctx.config, ctx.period);
  const acc = new Map();
  let totRevCents = 0;
  P.forEach((r) => {
    const list = F.attributedSurgeons(r.s);
    const rev = val(r.f.recognizedRevenue);
    const cm = val(r.f.contributionMargin);
    if (rev !== null) {
      totRevCents += centsOf(rev);
      allocateCaseToSurgeons(rev, list).forEach((p, i) => {
        const cur = acc.get(list[i].name) || { surgeon: list[i].name, rev: 0, cm: 0, cases: new Set() };
        cur.rev += centsOf(p.amount);
        cur.cases.add(r);
        acc.set(list[i].name, cur);
      });
    }
    if (cm !== null) {
      allocateCaseToSurgeons(cm, list).forEach((p, i) => {
        const cur = acc.get(list[i].name) || { surgeon: list[i].name, rev: 0, cm: 0, cases: new Set() };
        cur.cm += centsOf(p.amount);
        cur.cases.add(r);
        acc.set(list[i].name, cur);
      });
    }
  });
  const rows = [...acc.values()].map((a) => {
    const rev = a.rev / 100;
    const cm = a.cm / 100;
    const share = totRevCents > 0 ? a.rev / totRevCents : 0;
    const allocOpex = opex !== null ? r2(opex * share) : null;
    const ebitda = allocOpex !== null ? r2(cm - allocOpex) : null;
    return { surgeon: a.surgeon, cases: a.cases.size, recognized_revenue: rev, contribution_margin: cm, allocated_opex: allocOpex, ebitda_contribution: ebitda };
  }).sort((a, b) => (b.ebitda_contribution ?? b.contribution_margin) - (a.ebitda_contribution ?? a.contribution_margin));
  const t = table('bySurgeon', 'Surgeon contribution to facility EBITDA', cols('surgeon|Surgeon', 'cases|Cases|integer', 'recognized_revenue|Recognized revenue|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'allocated_opex|Allocated OpEx|currency|sum', 'ebitda_contribution|EBITDA contribution|currency|sum'), rows);
  return {
    kpis: [kpi('surgeons', 'Surgeons', rows.length, 'integer', 'ACTUAL'), kpi('contributionMargin', 'Total contribution margin', t.totals.contribution_margin, 'currency', 'EXPECTED'), kpi('ebitda', 'Facility EBITDA (mgmt basis)', opex !== null ? r2((t.totals.contribution_margin ?? 0) - opex) : null, 'currency', opex !== null ? 'EXPECTED' : 'UNAVAILABLE')],
    sections: [t],
    executiveSummary: [opex === null ? 'Facility OpEx not configured; surgeon EBITDA contribution is unavailable.' : `Allocated ${usdText(opex)} facility OpEx across ${rows.length} surgeons by revenue share.`],
    missingData: opex === null ? [{ metric: 'Facility operating expenses', reason: 'Required to allocate overhead to surgeon EBITDA.' }] : [],
    completeness: opex === null ? 'PARTIAL' : 'COMPLETE',
  };
}

// PR-126 (F11): Payer underpayment trends
export function payerUnderpaymentTrends(ctx) {
  const months = trailingMonths(ctx.period.end, 12);
  const rows = months.map((mk) => {
    const paid = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && monthKey(r.dos) === mk && (F.claimStatus(r.s) || '') === 'PAID' && val(r.f.expectedReimbursement) !== null);
    const gap = (r) => subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections) ?? 0);
    const under = paid.filter((r) => gap(r) > 1);
    return { month: mk, paid_claims: paid.length, underpaid_claims: under.length, underpayment_amount: under.reduce((a, r) => a + centsOf(gap(r)), 0) / 100 };
  });
  const t = table('byMonth', 'Monthly underpayment trend (trailing 12 months)', cols('month|Month', 'paid_claims|Paid claims|integer|sum', 'underpaid_claims|Underpaid claims|integer|sum', 'underpayment_amount|Underpayment amount|currency|sum'), rows);
  return {
    kpis: [kpi('paidClaims', 'Paid claims (12m)', t.totals.paid_claims, 'integer', 'ACTUAL'), kpi('underpaidClaims', 'Underpaid claims (12m)', t.totals.underpaid_claims, 'integer', 'ACTUAL'), kpi('underpaymentAmount', 'Total underpayment (12m)', t.totals.underpayment_amount, 'currency', 'EXPECTED')],
    sections: [chart('byMonthChart', 'Monthly underpayments', 'bar', rows.map((x) => x.month), [{ name: 'Underpayment', values: rows.map((x) => x.underpayment_amount) }]), t],
    executiveSummary: [`${t.totals.underpaid_claims} underpaid claims totaling ${usdText(t.totals.underpayment_amount)} over trailing 12 months.`],
    missingData: [{ metric: 'Payer allowed amount (835)', reason: 'Measured against expected reimbursement.' }],
    completeness: 'PARTIAL',
  };
}

// PR-127 (H14): Five-year business forecast (reuses proForma)
export const fiveYearBusinessForecast = (ctx) => proForma(ctx);

// PR-128 (H18): Working capital analysis
export function workingCapitalAnalysis(ctx) {
  const ar = arAging(ctx);
  const totalAr = ar.kpis.find((k) => k.id === 'totalAr')?.value ?? 0;
  const dso = ar.kpis.find((k) => k.id === 'dso')?.value ?? null;
  const cash = ctx.config?.cashFlow13?.openingCash ?? null;
  const wcPct = ctx.config?.proForma?.workingCapitalPctOfRevenue ?? null;
  const rows = [
    { item: 'Open Accounts Receivable (Insurance + Patient)', value: usdText(totalAr), basis: 'ESTIMATED' },
    { item: 'Days Sales Outstanding (DSO)', value: dso !== null ? `${dso} days` : 'Unavailable', basis: dso !== null ? 'ESTIMATED' : 'UNAVAILABLE' },
    { item: 'Opening / Treasury Cash Balance', value: usdText(cash), basis: cash !== null ? 'ACTUAL' : 'UNAVAILABLE' },
    { item: 'Configured Working Capital % of Revenue', value: wcPct !== null ? `${wcPct}%` : 'Unavailable', basis: wcPct !== null ? 'ASSUMPTION' : 'UNAVAILABLE' },
  ];
  return {
    kpis: [kpi('totalAr', 'Open AR balance', totalAr, 'currency', 'ESTIMATED'), kpi('openingCash', 'Cash balance', cash, 'currency', cash !== null ? 'ACTUAL' : 'UNAVAILABLE'), kpi('dso', 'DSO', dso, 'days', dso !== null ? 'ESTIMATED' : 'UNAVAILABLE')],
    sections: [table('wc', 'Working capital components', cols('item|Component', 'value|Value', 'basis|Basis'), rows)],
    executiveSummary: [`Working capital analysis: ${usdText(totalAr)} open AR (DSO ${dso ?? 'unavailable'} days) and ${usdText(cash)} cash.`],
    missingData: cash === null ? [{ metric: 'Opening cash balance', reason: 'Configure CASH_BANK_BALANCE in Financial Inputs Center.' }] : [],
    completeness: cash === null ? 'PARTIAL' : 'COMPLETE',
  };
}

// PR-129 (J16) & PR-130 (J18): Last successful sync & Data freshness
export function lastSuccessfulSync(ctx) {
  const dates = ctx.all.map((r) => r.dos).filter(Boolean).sort();
  const latestDos = dates.length ? dates[dates.length - 1] : null;
  const ageDays = latestDos ? daysBetween(latestDos, ctx.asOf) : null;
  const rows = [
    { check: 'Total cases in facility scope', value: String(ctx.all.length), basis: 'ACTUAL' },
    { check: 'Earliest case date of service', value: dates[0] || 'Unavailable', basis: dates.length ? 'ACTUAL' : 'UNAVAILABLE' },
    { check: 'Latest case date of service', value: latestDos || 'Unavailable', basis: latestDos ? 'ACTUAL' : 'UNAVAILABLE' },
    { check: 'Days since latest case DOS (vs asOf)', value: ageDays !== null ? `${ageDays} days` : 'Unavailable', basis: ageDays !== null ? 'ACTUAL' : 'UNAVAILABLE' },
  ];
  return {
    kpis: [kpi('casesLoaded', 'Cases loaded', ctx.all.length, 'integer', 'ACTUAL'), kpi('freshnessDays', 'Days since latest DOS', ageDays, 'days', ageDays !== null ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [table('sync', 'Synchronization & data freshness status', cols('check|Indicator', 'value|Value', 'basis|Basis'), rows)],
    executiveSummary: [latestDos ? `Latest case DOS in dataset: ${latestDos} (${ageDays} days relative to ${ctx.asOf}).` : 'No cases loaded for synchronization check.'],
    missingData: [],
  };
}
export const dataFreshness = (ctx) => lastSuccessfulSync(ctx);

