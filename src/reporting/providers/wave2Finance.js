// Wave 2 Financial & Executive Providers (PR-37..PR-50, PR-71..PR-73).
// Reuses canonical financialMetricEngine, buildContext, monthlyCfo, managementPnl, budgetVsActual, arAging, orUtilization, proFormaRun.
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart } from '../dataset/reportDocument.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, basisOf, missingFor } from './context.js';
import { cols, centsOf, r2, trailingMonths, monthlySeries, usdText, subMoney } from './common.js';
import { monthlyCfo } from './executiveAndCases.js';
import { arAging, deniedClaims } from './arAndClaims.js';
import { orUtilization } from './performance.js';
import { managementPnl, budgetVsActual, proForma } from './finance.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const fmt$ = usdText;

function revenueSummaryRows(rows, groupFn) {
  return groupBy(rows, groupFn).map(([g, rr]) => {
    const gross = sumMetric(rr, 'grossCharges').value;
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const rec = sumMetric(rr, 'recognizedRevenue').value;
    const col = sumMetric(rr, 'netCollections').value;
    return {
      group: g, cases: rr.length, gross_charges: gross, expected_reimbursement: exp,
      recognized_revenue: rec, net_collections: col, realization_pct: pct(col, exp),
    };
  }).sort((a, b) => (b.recognized_revenue ?? 0) - (a.recognized_revenue ?? 0));
}

// ---------------------------------------------------------------------------- PR-37 (A1)
export function dailyRevenue(ctx) {
  const P = performed(ctx);
  const byDay = groupBy(P, (r) => r.dos ?? F.UNKNOWN).map(([dos, rr]) => ({
    date: dos, cases: rr.length,
    gross_charges: sumMetric(rr, 'grossCharges').value,
    expected_reimbursement: sumMetric(rr, 'expectedReimbursement').value,
    recognized_revenue: sumMetric(rr, 'recognizedRevenue').value,
    net_collections: sumMetric(rr, 'netCollections').value,
  })).sort((a, b) => a.date.localeCompare(b.date));
  const t = table('byDay', 'Daily revenue summary', cols('date|Date', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum'), byDay);
  return {
    kpis: [
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('grossCharges', 'Gross charges', t.totals.gross_charges, 'currency', basisOf(P, 'grossCharges')),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [chart('byDayChart', 'Recognized revenue by day', 'bar', byDay.map((x) => x.date), [{ name: 'Recognized revenue', values: byDay.map((x) => x.recognized_revenue) }]), t],
    executiveSummary: [`${P.length} performed cases generated ${fmt$(t.totals.recognized_revenue)} recognized revenue and ${fmt$(t.totals.net_collections)} net collections in ${ctx.period.label}.`],
    missingData: missingFor(P, ['grossCharges', 'expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-38 (A3)
export function monthlyRevenue(ctx) {
  const months = trailingMonths(ctx.period.end, 12);
  const trend = monthlySeries(ctx, months, ['grossCharges', 'expectedReimbursement', 'recognizedRevenue', 'netCollections']);
  const P = performed(ctx);
  const t = table('byMonth', 'Monthly revenue (trailing 12 months)', cols('month|Month', 'cases|Cases|integer|sum', 'grossCharges|Gross charges|currency|sum',
    'expectedReimbursement|Expected|currency|sum', 'recognizedRevenue|Recognized revenue|currency|sum', 'netCollections|Net collections|currency|sum'), trend);
  return {
    kpis: [
      kpi('grossCharges', 'Gross charges (period)', sumMetric(P, 'grossCharges').value, 'currency', basisOf(P, 'grossCharges')),
      kpi('expectedReimbursement', 'Expected reimbursement (period)', sumMetric(P, 'expectedReimbursement').value, 'currency', basisOf(P, 'expectedReimbursement')),
      kpi('recognizedRevenue', 'Recognized revenue (period)', sumMetric(P, 'recognizedRevenue').value, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections (period)', sumMetric(P, 'netCollections').value, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [chart('byMonthChart', 'Monthly recognized revenue vs net collections', 'bar', trend.map((x) => x.month), [
      { name: 'Recognized revenue', values: trend.map((x) => x.recognizedRevenue) },
      { name: 'Net collections', values: trend.map((x) => x.netCollections) },
    ]), t],
    executiveSummary: [`Trailing 12-month recognized revenue ${fmt$(t.totals.recognizedRevenue)}; current period ${ctx.period.label} recognized ${fmt$(sumMetric(P, 'recognizedRevenue').value)}.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-39 (A7)
export function revenueBySurgeon(ctx) {
  const P = performed(ctx);
  const acc = new Map();
  P.forEach((r) => {
    const list = F.attributedSurgeons(r.s);
    ['grossCharges', 'expectedReimbursement', 'recognizedRevenue', 'netCollections'].forEach((k) => {
      const v = val(r.f[k]);
      if (v === null) return;
      allocateCaseToSurgeons(v, list).forEach((part, i) => {
        const name = list[i].name;
        const cur = acc.get(name) || { surgeon: name, cases: new Set(), grossCharges: 0, expectedReimbursement: 0, recognizedRevenue: 0, netCollections: 0 };
        cur[k] += centsOf(part.amount);
        cur.cases.add(r);
        acc.set(name, cur);
      });
    });
  });
  const rows = [...acc.values()].map((a) => ({
    surgeon: a.surgeon, cases: a.cases.size,
    gross_charges: a.grossCharges / 100, expected_reimbursement: a.expectedReimbursement / 100,
    recognized_revenue: a.recognizedRevenue / 100, net_collections: a.netCollections / 100,
    realization_pct: pct(a.netCollections / 100, a.expectedReimbursement / 100),
  })).sort((a, b) => b.recognized_revenue - a.recognized_revenue);
  const t = table('bySurgeon', 'Revenue by surgeon (cent-exact allocation)', cols('surgeon|Surgeon', 'cases|Cases|integer', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum', 'realization_pct|Realization %|percent'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('surgeons', 'Surgeons', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [chart('bySurgeonChart', 'Recognized revenue by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Recognized revenue', values: rows.map((x) => x.recognized_revenue) }]), t],
    executiveSummary: [`${rows.length} surgeons; allocated recognized revenue ${fmt$(t.totals.recognized_revenue)} reconciles to facility total.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-40 (A8)
export function revenueBySpecialty(ctx) {
  const P = performed(ctx);
  const rows = revenueSummaryRows(P, (r) => F.specialty(r.s) ?? F.UNKNOWN, 'Specialty').map((r) => ({ specialty: r.group, ...r }));
  const t = table('bySpecialty', 'Revenue by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum', 'realization_pct|Realization %|percent'), rows);
  return {
    kpis: [
      kpi('specialties', 'Specialties', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [chart('bySpecialtyChart', 'Recognized revenue by specialty', 'bar', rows.map((x) => x.specialty), [{ name: 'Recognized revenue', values: rows.map((x) => x.recognized_revenue) }]), t],
    executiveSummary: [`${rows.length} specialties across ${P.length} performed cases in ${ctx.period.label}.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-41 (A11)
export function revenueByFacility(ctx) {
  const P = performed(ctx);
  const rows = revenueSummaryRows(P, (r) => ctx.facilityId || F.facilityId(r.s) || 'Active Facility', 'Facility')
    .map((r) => ({ facility: r.group, ...r }));
  const t = table('byFacility', 'Revenue by authorized facility', cols('facility|Facility', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum', 'realization_pct|Realization %|percent'), rows,
  { note: 'Scoped to the active RLS-authorized facility only; cross-facility consolidated rollups require enterprise multi-facility authorization.' });
  return {
    kpis: [
      kpi('facilities', 'Authorized facilities in scope', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [t],
    executiveSummary: [`Facility revenue for ${ctx.period.label}: ${fmt$(t.totals.recognized_revenue)} recognized, ${fmt$(t.totals.net_collections)} collected.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-42 (A12)
export function actualVsProjectedRevenue(ctx) {
  const bva = budgetVsActual(ctx);
  const P = performed(ctx);
  const actualRev = sumMetric(P, 'recognizedRevenue').value;
  const collected = sumMetric(P, 'netCollections').value;
  const revRows = (bva.sections.find((s) => s.id === 'lines')?.rows || []).filter((r) => r.line === 'Recognized revenue');
  const projectedBudget = revRows.length ? revRows.reduce((a, r) => a + centsOf(r.budget ?? 0), 0) / 100 : null;
  const variance = projectedBudget !== null && actualRev !== null ? subMoney(actualRev, projectedBudget) : null;
  const summaryRows = [
    { metric: 'Recognized revenue (Actual/Expected)', amount: actualRev, basis: basisOf(P, 'recognizedRevenue') },
    { metric: 'Net cash collections (Actual)', amount: collected, basis: basisOf(P, 'netCollections') },
    { metric: 'Budgeted / projected revenue', amount: projectedBudget, basis: projectedBudget === null ? 'UNAVAILABLE' : 'ASSUMPTION' },
    { metric: 'Variance (Recognized - Projected)', amount: variance, basis: variance === null ? 'UNAVAILABLE' : 'EXPECTED' },
  ];
  return {
    kpis: [
      kpi('recognizedRevenue', 'Recognized revenue', actualRev, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('projectedRevenue', 'Projected / budgeted revenue', projectedBudget, 'currency', projectedBudget === null ? 'UNAVAILABLE' : 'ASSUMPTION'),
      kpi('variance', 'Revenue variance', variance, 'currency', variance === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('netCollections', 'Net collections', collected, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [
      table('comparison', 'Actual vs projected revenue', cols('metric|Metric', 'amount|Amount|currency', 'basis|Basis'), summaryRows),
      ...(revRows.length ? [table('byMonth', 'Monthly budget vs actual revenue', cols('month|Month', 'budget|Projected / Budget|currency|sum', 'actual|Recognized|currency|sum', 'variance|Variance|currency|sum', 'variance_pct|Variance %|percent'), revRows)] : []),
    ],
    executiveSummary: [projectedBudget === null ? 'Projected/budgeted revenue is unavailable because facility budget inputs are not configured.' : `Recognized revenue ${fmt$(actualRev)} vs projected ${fmt$(projectedBudget)} (${fmt$(variance)} variance).`],
    missingData: projectedBudget === null ? [{ metric: 'Budgeted revenue', reason: 'Configure BUDGET_RECOGNIZED_REVENUE in Financial Inputs Center.' }] : [],
    completeness: projectedBudget === null ? 'PARTIAL' : 'COMPLETE',
  };
}

// ---------------------------------------------------------------------------- PR-43 (A13)
export function grossChargesVsNetCollections(ctx) {
  const P = performed(ctx);
  const months = trailingMonths(ctx.period.end, 12);
  const trend = monthlySeries(ctx, months, ['grossCharges', 'contractualAdjustment', 'netCollections']).map((m) => ({
    ...m, gross_collection_rate_pct: pct(m.netCollections, m.grossCharges),
  }));
  const gross = sumMetric(P, 'grossCharges').value;
  const col = sumMetric(P, 'netCollections').value;
  const adj = sumMetric(P, 'contractualAdjustment').value;
  const t = table('byMonth', 'Gross charges vs net collections (trailing 12 months)', cols('month|Month', 'cases|Cases|integer|sum',
    'grossCharges|Gross charges|currency|sum', 'contractualAdjustment|Contractual adj|currency|sum', 'netCollections|Net collections|currency|sum', 'gross_collection_rate_pct|Gross coll rate %|percent'), trend);
  return {
    kpis: [
      kpi('grossCharges', 'Gross charges', gross, 'currency', basisOf(P, 'grossCharges')),
      kpi('contractualAdjustment', 'Contractual adjustments', adj, 'currency', basisOf(P, 'contractualAdjustment')),
      kpi('netCollections', 'Net collections', col, 'currency', basisOf(P, 'netCollections')),
      kpi('grossCollectionRate', 'Gross collection rate %', pct(col, gross), 'percent', gross ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('byMonthChart', 'Gross charges vs net collections', 'bar', trend.map((m) => m.month), [
      { name: 'Gross charges', values: trend.map((m) => m.grossCharges) },
      { name: 'Net collections', values: trend.map((m) => m.netCollections) },
    ]), t],
    executiveSummary: [`Gross charges ${fmt$(gross)} vs net collections ${fmt$(col)} (${pct(col, gross) ?? 'unavailable'}% gross collection rate).`],
    missingData: missingFor(P, ['grossCharges']),
  };
}

// ---------------------------------------------------------------------------- PR-44 (A16)
export function expectedReimbursementReport(ctx) {
  const P = performed(ctx);
  const byPayer = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => ({
    payer, cases: rr.length,
    gross_charges: sumMetric(rr, 'grossCharges').value,
    expected_reimbursement: sumMetric(rr, 'expectedReimbursement').value,
    contractual_adj: sumMetric(rr, 'contractualAdjustment').value,
    avg_expected_per_case: rr.length && sumMetric(rr, 'expectedReimbursement').value !== null ? r2(sumMetric(rr, 'expectedReimbursement').value / rr.length) : null,
  })).sort((a, b) => (b.expected_reimbursement ?? 0) - (a.expected_reimbursement ?? 0));
  const exp = sumMetric(P, 'expectedReimbursement').value;
  const t = table('byPayer', 'Expected reimbursement by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected reimbursement|currency|sum', 'contractual_adj|Contractual adj|currency|sum', 'avg_expected_per_case|Avg expected / case|currency'), byPayer);
  return {
    kpis: [
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('expectedReimbursement', 'Expected reimbursement', exp, 'currency', basisOf(P, 'expectedReimbursement')),
      kpi('avgExpected', 'Avg expected / case', P.length && exp !== null ? r2(exp / P.length) : null, 'currency', exp !== null ? 'EXPECTED' : 'UNAVAILABLE'),
    ],
    sections: [chart('byPayerChart', 'Expected reimbursement by payer', 'bar', byPayer.map((x) => x.payer), [{ name: 'Expected', values: byPayer.map((x) => x.expected_reimbursement) }]), t],
    executiveSummary: [`Total expected reimbursement ${fmt$(exp)} across ${P.length} performed cases in ${ctx.period.label}.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-45 (A22)
export function ebitdaReport(ctx) {
  const pnl = managementPnl(ctx);
  const recRev = pnl.kpis.find((k) => k.id === 'recognizedRevenue')?.value ?? null;
  const ebitda = pnl.kpis.find((k) => k.id === 'ebitda')?.value ?? null;
  return {
    ...pnl,
    kpis: [
      ...pnl.kpis,
      kpi('ebitdaMarginPct', 'EBITDA margin %', ebitda !== null ? pct(ebitda, recRev) : null, 'percent', ebitda === null ? 'UNAVAILABLE' : 'EXPECTED'),
    ],
  };
}

// ---------------------------------------------------------------------------- PR-46 (A25)
export function contributionMarginPerCase(ctx) {
  const P = performed(ctx);
  const byCpt = groupBy(P, (r) => F.cptCodes(r.s)[0] ?? 'No CPT recorded').map(([cpt, rr]) => {
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const cost = sumMetric(rr, 'directClinicalCost').value;
    const cm = sumMetric(rr, 'contributionMargin').value;
    return { cpt, cases: rr.length, recognized_revenue: rev, direct_cost: cost, contribution_margin: cm, margin_per_case: cm !== null ? r2(cm / rr.length) : null, margin_pct: pct(cm, rev) };
  }).sort((a, b) => (b.margin_per_case ?? 0) - (a.margin_per_case ?? 0));
  const cmTot = sumMetric(P, 'contributionMargin').value;
  const revTot = sumMetric(P, 'recognizedRevenue').value;
  const t = table('byCpt', 'Contribution margin per case by primary CPT', cols('cpt|Primary CPT', 'cases|Cases|integer|sum', 'recognized_revenue|Recognized revenue|currency|sum',
    'direct_cost|Direct cost|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'margin_per_case|Margin / case|currency', 'margin_pct|Margin %|percent'), byCpt);
  return {
    kpis: [
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('contributionMargin', 'Total contribution margin', cmTot, 'currency', basisOf(P, 'contributionMargin')),
      kpi('marginPerCase', 'Avg contribution margin / case', P.length && cmTot !== null ? r2(cmTot / P.length) : null, 'currency', cmTot !== null ? 'EXPECTED' : 'UNAVAILABLE'),
      kpi('marginPct', 'Contribution margin %', pct(cmTot, revTot), 'percent', cmTot !== null ? 'EXPECTED' : 'UNAVAILABLE'),
    ],
    sections: [chart('byCptChart', 'Contribution margin per case (top CPTs)', 'bar', byCpt.slice(0, 12).map((x) => x.cpt), [{ name: 'Margin / case', values: byCpt.slice(0, 12).map((x) => x.margin_per_case) }]), t],
    executiveSummary: [`Average contribution margin per case is ${P.length && cmTot !== null ? fmt$(r2(cmTot / P.length)) : 'unavailable'} across ${P.length} cases.`],
    missingData: missingFor(P, ['directClinicalCost', 'recognizedRevenue']),
  };
}

// ---------------------------------------------------------------------------- PR-47 (A26)
export function costPerSurgicalCase(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.specialty(r.s) ?? F.UNKNOWN).map(([specialty, rr]) => {
    const sup = sumMetric(rr, 'suppliesCost').value ?? 0;
    const imp = sumMetric(rr, 'implantsCost').value ?? 0;
    const lab = sumMetric(rr, 'laborCost').value ?? 0;
    const room = sumMetric(rr, 'roomCost').value ?? 0;
    const tot = sumMetric(rr, 'directClinicalCost').value ?? 0;
    return { specialty, cases: rr.length, supplies_cost: sup, implants_cost: imp, labor_cost: lab, room_cost: room, total_direct_cost: tot, avg_cost_per_case: rr.length ? r2(tot / rr.length) : null };
  }).sort((a, b) => b.total_direct_cost - a.total_direct_cost);
  const totCost = sumMetric(P, 'directClinicalCost').value;
  const t = table('bySpecialty', 'Direct surgical cost per case by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'supplies_cost|Supplies|currency|sum',
    'implants_cost|Implants|currency|sum', 'labor_cost|Labor|currency|sum', 'room_cost|Room|currency|sum', 'total_direct_cost|Total direct cost|currency|sum', 'avg_cost_per_case|Avg cost / case|currency'), rows);
  return {
    kpis: [
      kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('totalDirectCost', 'Total direct clinical cost', totCost, 'currency', basisOf(P, 'directClinicalCost')),
      kpi('avgCostPerCase', 'Avg direct cost / case', P.length && totCost !== null ? r2(totCost / P.length) : null, 'currency', totCost !== null ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('bySpecialtyChart', 'Avg direct cost per case by specialty', 'bar', rows.map((x) => x.specialty), [{ name: 'Avg cost / case', values: rows.map((x) => x.avg_cost_per_case) }]), t],
    executiveSummary: [`Average direct clinical cost per surgical case is ${P.length && totCost !== null ? fmt$(r2(totCost / P.length)) : 'unavailable'}.`],
    missingData: missingFor(P, ['directClinicalCost']),
  };
}

// ---------------------------------------------------------------------------- PR-48 (A28)
export function financialVarianceReport(ctx) {
  return budgetVsActual(ctx);
}

// ---------------------------------------------------------------------------- PR-49 (H12)
export function revenueForecasting(ctx) {
  const pf = proForma(ctx);
  const annual = pf.sections.find((s) => s.id === 'annual')?.rows || [];
  const t = table('annualRevenue', '5-Year revenue forecast (PROJECTED)', cols('year|Year', 'basis|Basis', 'revenue|Recognized revenue|currency'), annual.map((r) => ({ year: r.year, basis: r.basis, revenue: r.revenue })));
  return {
    kpis: [pf.kpis.find((k) => k.id === 'year5Revenue') || kpi('year5Revenue', 'Year 5 projected revenue', null, 'currency', 'UNAVAILABLE')],
    sections: [chart('revChart', '5-Year projected revenue', 'bar', t.rows.map((r) => String(r.year)), [{ name: 'Recognized revenue', values: t.rows.map((r) => r.revenue) }]), t],
    assumptions: pf.assumptions || [],
    executiveSummary: pf.executiveSummary,
    missingData: pf.missingData || [],
    completeness: pf.completeness,
  };
}

// ---------------------------------------------------------------------------- PR-50 (H13)
export function ebitdaForecasting(ctx) {
  const pf = proForma(ctx);
  const annual = pf.sections.find((s) => s.id === 'annual')?.rows || [];
  const t = table('annualEbitda', '5-Year EBITDA forecast (PROJECTED)', cols('year|Year', 'basis|Basis', 'revenue|Recognized revenue|currency', 'opex|Operating expenses|currency', 'ebitda|Projected EBITDA|currency', 'ebitda_margin_pct|EBITDA margin %|percent'), annual.map((r) => ({ year: r.year, basis: r.basis, revenue: r.revenue, opex: r.opex, ebitda: r.ebitda, ebitda_margin_pct: pct(r.ebitda, r.revenue) })));
  return {
    kpis: [pf.kpis.find((k) => k.id === 'year5Ebitda') || kpi('year5Ebitda', 'Year 5 projected EBITDA', null, 'currency', 'UNAVAILABLE')],
    sections: [chart('ebitdaChart', '5-Year projected EBITDA', 'bar', t.rows.map((r) => String(r.year)), [{ name: 'EBITDA', values: t.rows.map((r) => r.ebitda) }]), t],
    assumptions: pf.assumptions || [],
    executiveSummary: pf.executiveSummary,
    missingData: pf.missingData || [],
    completeness: pf.completeness,
  };
}

// ---------------------------------------------------------------------------- PR-71 (H1)
export function ceoExecutiveDashboard(ctx) {
  const cfo = monthlyCfo(ctx);
  const ar = arAging(ctx);
  const or = orUtilization(ctx);
  const pnl = managementPnl(ctx);
  const k = (doc, id) => doc.kpis.find((x) => x.id === id);
  return {
    kpis: [k(cfo, 'netCollections'), k(pnl, 'recognizedRevenue'), k(pnl, 'contributionMargin'), k(pnl, 'ebitda'), k(ar, 'dso'), k(or, 'utilizationPct')].filter(Boolean),
    sections: [
      cfo.sections.find((s) => s.id === 'monthlyNetCollections'),
      table('summary', 'Executive domain summary', cols('domain|Domain', 'metric|Metric', 'value|Value', 'basis|Basis'), [
        { domain: 'Revenue', metric: 'Recognized revenue', value: fmt$(k(pnl, 'recognizedRevenue')?.value), basis: k(pnl, 'recognizedRevenue')?.basis },
        { domain: 'Cash', metric: 'Net collections', value: fmt$(k(cfo, 'netCollections')?.value), basis: k(cfo, 'netCollections')?.basis },
        { domain: 'Profitability', metric: 'Contribution margin', value: fmt$(k(pnl, 'contributionMargin')?.value), basis: k(pnl, 'contributionMargin')?.basis },
        { domain: 'Profitability', metric: 'EBITDA (mgmt basis)', value: fmt$(k(pnl, 'ebitda')?.value), basis: k(pnl, 'ebitda')?.basis },
        { domain: 'AR / Liquidity', metric: 'Days sales outstanding', value: `${k(ar, 'dso')?.value ?? 'Unavailable'} days`, basis: k(ar, 'dso')?.basis },
        { domain: 'OR Operations', metric: 'OR utilization %', value: `${k(or, 'utilizationPct')?.value ?? 'Unavailable'}%`, basis: k(or, 'utilizationPct')?.basis },
      ]),
    ],
    assumptions: or.assumptions || [],
    executiveSummary: [...cfo.executiveSummary, ...ar.executiveSummary, ...or.executiveSummary],
    missingData: [...(pnl.missingData || []), ...(or.missingData || [])],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-72 (H9)
export function kpiScorecard(ctx) {
  const ceo = ceoExecutiveDashboard(ctx);
  const den = deniedClaims(ctx);
  const rows = [
    ...ceo.sections.find((s) => s.id === 'summary').rows,
    { domain: 'RCM', metric: 'Denied/rejected/appealed at risk', value: fmt$(den.kpis.find((x) => x.id === 'amountAtRisk')?.value), basis: 'EXPECTED' },
  ];
  return {
    kpis: ceo.kpis,
    sections: [table('scorecard', 'Key performance indicator scorecard', cols('domain|Domain', 'metric|KPI', 'value|Value', 'basis|Basis'), rows)],
    assumptions: ceo.assumptions,
    executiveSummary: ceo.executiveSummary,
    missingData: ceo.missingData,
    completeness: ceo.completeness,
  };
}

// ---------------------------------------------------------------------------- PR-73 (J19)
export function timezoneConsistency(ctx) {
  const tz = ctx.period?.timezone || ctx.facilityTimezone || 'America/New_York';
  const rows = ctx.all.map((r) => {
    const raw = String(r.s?.date || '');
    const dos = r.dos || '';
    const hasUtcSuffix = /T.*Z$|[+-]\d{2}:\d{2}$/.test(raw);
    const mismatch = Boolean(dos && raw.slice(0, 10) !== dos);
    return { case_id: F.caseId(r.s), raw_date: raw, normalized_dos: dos, has_tz_offset: hasUtcSuffix ? 'Yes' : 'No', date_shifted: mismatch ? 'Yes' : 'No' };
  });
  const shifted = rows.filter((x) => x.date_shifted === 'Yes').length;
  const tzOffsetCount = rows.filter((x) => x.has_tz_offset === 'Yes').length;
  const summary = [
    { check: 'Configured facility timezone', count: 1, detail: tz },
    { check: 'Cases evaluated', count: rows.length, detail: 'All facility cases in scope' },
    { check: 'Cases with explicit timestamp offset', count: tzOffsetCount, detail: 'ISO timestamp with Z or offset' },
    { check: 'Cases with date-boundary shift risk', count: shifted, detail: 'raw_date.slice(0,10) != normalized_dos' },
  ];
  return {
    kpis: [
      kpi('casesChecked', 'Cases checked', rows.length, 'integer', 'ACTUAL'),
      kpi('withOffset', 'With explicit timestamp offset', tzOffsetCount, 'integer', 'ACTUAL'),
      kpi('dateShifted', 'Date-boundary shifts detected', shifted, 'integer', 'ACTUAL'),
    ],
    sections: [table('tzChecks', `Timezone consistency audit (${tz})`, cols('check|Check', 'count|Count|integer', 'detail|Detail'), summary)],
    executiveSummary: [`Evaluated ${rows.length} cases against facility timezone ${tz}; ${shifted} date-boundary shifts detected.`],
    missingData: [],
  };
}
