// PR-19 Management P&L, PR-20 Budget vs Actual, PR-21 Break-Even, PR-22 Board Package,
// PR-23 13-Week Cash Flow, PR-24 Five-Year Pro Forma, PR-25 Company Valuation.
import { computeFacilityPnl, computeBreakEvenModel, computeCashFlow } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart } from '../dataset/reportDocument.js';
import { previousPeriod, inPeriod, addDays, monthKey } from '../dataset/period.js';
import { formatValue } from '../export/format.js';
import { sumMetric, val, pct } from './context.js';
import { cols, opexForPeriod, budgetByMonthForPeriod, configIssue, centsOf, subMoney, r2, trailingMonths, monthlySeries, usdText } from './common.js';
import { monthlyCfo } from './executiveAndCases.js';
import { arAging, deniedClaims, revenueLeakage } from './arAndClaims.js';
import { orUtilization, payerScorecard } from './performance.js';
import { computeProForma, scenarioAssumptions, SCENARIOS } from '../forecast/proForma.js';
import { computeValuation, sensitivityGrid, annualValueSchedule } from '../forecast/valuation.js';
import { allocateCaseToSurgeons } from '../../utils/financialMetricEngine.js';
import * as F from '../dataset/caseFields.js';

const performedIn = (ctx, period) => ctx.all.filter((r) => r.f.lifecycle.include && r.dos && inPeriod(r.dos, period));
const given = (x) => x !== null && x !== undefined && x !== '';
const pnlFor = (ctx, period) => {
  const rows = performedIn(ctx, period);
  const s = (k) => sumMetric(rows, k).value;
  const opex = opexForPeriod(ctx.config, period);
  const pnl = computeFacilityPnl({ recognizedRevenue: s('recognizedRevenue'), directClinicalCost: s('directClinicalCost'), facilityOperatingCosts: opex });
  return { cases: rows.length, gross: s('grossCharges'), contractual: s('contractualAdjustment'), recognized: s('recognizedRevenue'), direct: s('directClinicalCost'), contribution: pnl.contributionMargin.value, opex, ebitda: pnl.ebitda.value };
};

// ---------------------------------------------------------------------------- PR-19
export function managementPnl(ctx) {
  const cur = pnlFor(ctx, ctx.period);
  const prevP = previousPeriod(ctx.period);
  const prev = pnlFor(ctx, prevP);
  const line = (label, k, basis) => ({ line: label, current: cur[k], prior: prev[k], change: subMoney(cur[k], prev[k]), basis });
  const lines = [
    line('Gross charges', 'gross', 'ACTUAL'), line('Contractual adjustments', 'contractual', 'EXPECTED'), line('Recognized revenue', 'recognized', 'EXPECTED'),
    line('Direct clinical costs', 'direct', 'ACTUAL'), line('Contribution margin', 'contribution', 'EXPECTED'),
    line('Operating expenses (configured)', 'opex', cur.opex === null ? 'UNAVAILABLE' : 'ACTUAL'),
    line('EBITDA (management basis)', 'ebitda', cur.ebitda === null ? 'UNAVAILABLE' : 'EXPECTED'),
    ...['Depreciation & amortization', 'Interest', 'Income taxes', 'Net income'].map((l) => ({ line: l, current: null, prior: null, change: null, basis: 'UNAVAILABLE' })),
  ];
  const months = trailingMonths(ctx.period.end, 12);
  const trend = monthlySeries(ctx, months, ['recognizedRevenue', 'directClinicalCost', 'contributionMargin']);
  return {
    comparison: { period: prevP },
    kpis: [
      kpi('recognizedRevenue', 'Recognized revenue', cur.recognized, 'currency', 'EXPECTED'),
      kpi('directClinicalCost', 'Direct clinical costs', cur.direct, 'currency', 'ACTUAL'),
      kpi('contributionMargin', 'Contribution margin', cur.contribution, 'currency', 'EXPECTED'),
      kpi('operatingExpenses', 'Operating expenses', cur.opex, 'currency', cur.opex === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('ebitda', 'EBITDA (management basis)', cur.ebitda, 'currency', cur.ebitda === null ? 'UNAVAILABLE' : 'EXPECTED'),
    ],
    sections: [
      chart('byMonthChart', 'Recognized revenue and contribution margin by month', 'bar', trend.map((t) => t.month), [
        { name: 'Recognized revenue', values: trend.map((t) => t.recognizedRevenue) }, { name: 'Contribution margin', values: trend.map((t) => t.contributionMargin) }]),
      Object.assign(table('pnl', `Management P&L: ${ctx.period.label} vs ${prevP.label}`, cols('line|Line', 'current|Current|currency', 'prior|Prior|currency', 'change|Change|currency', 'basis|Basis'), lines,
        { note: 'Not a GAAP statement. D&A, interest and taxes are not captured, so net income is unavailable.' }), { sheet: 'Financial Breakdown' }),
      Object.assign(table('byMonth', 'Monthly trend (trailing 12 months)', cols('month|Month', 'cases|Cases|integer|sum', 'recognizedRevenue|Recognized revenue|currency|sum',
        'directClinicalCost|Direct cost|currency|sum', 'contributionMargin|Contribution margin|currency|sum'), trend), { sheet: 'Monthly Trends' }),
    ],
    executiveSummary: [`Contribution margin ${formatValue(cur.contribution, 'currency')} (${ctx.period.label}) vs ${formatValue(prev.contribution, 'currency')} (${prevP.label}). EBITDA ${formatValue(cur.ebitda, 'currency')}.`],
    missingData: [{ metric: 'Depreciation, interest, taxes', reason: 'General ledger not integrated.' }],
    dataQuality: cur.opex === null ? [configIssue('Facility operating expenses', 'EBITDA is unavailable')] : [],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-20
export function budgetVsActual(ctx) {
  const budget = ctx.config?.monthlyBudget || (ctx.config?.budgetByMonth ? {} : null);
  if (!budget) {
    return {
      kpis: [['revenueVariance', 'Revenue variance'], ['costVariance', 'Direct cost variance'], ['opexVariance', 'Operating expense variance']]
        .map(([k, l]) => kpi(k, l, null, 'currency', 'UNAVAILABLE', 'Budget not configured')),
      sections: [table('lines', 'Budget vs actual', cols('month|Month'), [])],
      executiveSummary: ['No budget is configured for this facility; budget vs actual cannot be produced.'],
      missingData: [{ metric: 'Budget', reason: 'Configure a monthly budget (recognized revenue, direct cost, operating expenses).' }],
      completeness: 'UNAVAILABLE',
    };
  }
  const months = [];
  for (let d = ctx.period.start; d <= ctx.period.end; d = addDays(d, 1)) if (!months.includes(monthKey(d))) months.push(monthKey(d));
  const rows = [];
  months.forEach((mk) => {
    const start = `${mk}-01` < ctx.period.start ? ctx.period.start : `${mk}-01`;
    const [y, m] = mk.split('-').map(Number);
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const monthEnd = `${mk}-${String(dim).padStart(2, '0')}`;
    const end = monthEnd > ctx.period.end ? ctx.period.end : monthEnd;
    const frac = (Number(end.slice(8)) - Number(start.slice(8)) + 1) / dim;
    const act = pnlFor(ctx, { start, end });
    const add = (lineName, b, actual, better, key) => {
      const bud = ctx.config?.budgetByMonth ? budgetByMonthForPeriod(ctx.config, key, { start, end }) : (given(b) ? r2(Number(b) * frac) : null);
      const variance = bud === null || actual === null ? null : r2(actual - bud);
      rows.push({
        month: mk, line: lineName, budget: bud, actual, variance,
        variance_pct: variance === null || !bud ? null : Math.round((variance / bud) * 1000) / 10,
        assessment: variance === null ? 'Unavailable' : ((better === 'higher') === (variance >= 0) ? 'Favorable' : 'Unfavorable'),
      });
    };
    add('Recognized revenue', budget.recognizedRevenue, act.recognized, 'higher', 'recognizedRevenue');
    add('Direct clinical cost', budget.directClinicalCost, act.direct, 'lower', 'directClinicalCost');
    add('Operating expenses', budget.operatingExpenses, act.opex, 'lower', 'operatingExpenses');
  });
  const sumV = (l) => {
    const valid = rows.filter((r) => r.line === l && r.variance !== null);
    if (valid.length === 0) return null;
    return valid.reduce((a, r) => a + centsOf(r.variance), 0) / 100;
  };
  const revVar = sumV('Recognized revenue');
  const costVar = sumV('Direct clinical cost');
  const opexVar = sumV('Operating expenses');
  const revRow = (mk, k) => rows.find((r) => r.month === mk && r.line === 'Recognized revenue')[k];
  return {
    kpis: [
      kpi('revenueVariance', 'Revenue variance', revVar, 'currency', revVar === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('costVariance', 'Direct cost variance', costVar, 'currency', costVar === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('opexVariance', 'Operating expense variance', opexVar, 'currency', opexVar === null ? 'UNAVAILABLE' : 'ACTUAL'),
    ],
    sections: [
      chart('linesChart', 'Revenue: budget vs actual', 'bar', months, [
        { name: 'Budget', values: months.map((mk) => revRow(mk, 'budget')) }, { name: 'Actual', values: months.map((mk) => revRow(mk, 'actual')) }]),
      Object.assign(table('lines', 'Budget vs actual by month', cols('month|Month', 'line|Line', 'budget|Budget|currency', 'actual|Actual|currency', 'variance|Variance|currency',
        'variance_pct|Variance %|percent', 'assessment|Assessment'), rows, { note: 'Monthly budget prorated by calendar days for partial months. Variance = actual − budget.' }),
      { sheet: 'Financial Breakdown', detail: true }),
    ],
    executiveSummary: [`Revenue variance ${formatValue(sumV('Recognized revenue'), 'currency')} over ${months.length} month(s).`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-21
export function breakEven(ctx) {
  const rows = ctx.performed;
  const n = rows.length;
  const rev = sumMetric(rows, 'recognizedRevenue').value;
  const dc = sumMetric(rows, 'directClinicalCost').value;
  const opex = opexForPeriod(ctx.config, ctx.period);
  const m = computeBreakEvenModel({ revenuePerCase: n && rev !== null ? rev / n : null, variableCostPerCase: n && dc !== null ? dc / n : null, fixedOpex: opex, actualCases: n });
  const curve = m.breakEvenCases ? [0, 0.5, 1, 1.5, 2].map((f) => Math.round(m.breakEvenCases * f)) : [];
  const model = [
    ['Recognized revenue per case', m.revenuePerCase, 'currency'], ['Direct (variable) cost per case', m.variableCostPerCase, 'currency'],
    ['Contribution per case', m.contributionPerCase, 'currency'], ['Contribution margin ratio %', m.contributionMarginRatioPct, 'percent'],
    ['Fixed operating expenses (period)', m.fixedOpex, 'currency'], ['Break-even cases', m.breakEvenCases, 'integer'],
    ['Break-even revenue', m.breakEvenRevenue, 'currency'], ['Actual performed cases', n, 'integer'], ['Margin of safety %', m.marginOfSafetyPct, 'percent'],
  ].map(([item, v, f]) => ({ item, value: formatValue(v, f) }));
  return {
    kpis: [
      kpi('breakEvenCases', 'Break-even cases', m.breakEvenCases, 'integer', m.breakEvenCases === null ? 'UNAVAILABLE' : 'EXPECTED', m.unavailableReason || m.reason || null),
      kpi('breakEvenRevenue', 'Break-even revenue', m.breakEvenRevenue, 'currency', m.breakEvenRevenue === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('marginOfSafetyPct', 'Margin of safety %', m.marginOfSafetyPct, 'percent', m.marginOfSafetyPct === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('contributionPerCase', 'Contribution per case', m.contributionPerCase, 'currency', m.contributionPerCase === null ? 'UNAVAILABLE' : 'EXPECTED'),
    ],
    sections: [
      chart('curveChart', 'Revenue vs total cost by case volume', 'bar', curve.map(String), [
        { name: 'Revenue', values: curve.map((c) => r2(c * (m.revenuePerCase ?? 0))) },
        { name: 'Total cost', values: curve.map((c) => r2((m.fixedOpex ?? 0) + c * (m.variableCostPerCase ?? 0))) }]),
      table('model', 'Break-even model', cols('item|Item', 'value|Value'), model),
    ],
    executiveSummary: [m.breakEvenCases === null ? `Break-even is unavailable (${m.unavailableReason || m.reason || 'required inputs missing'}).` : `${m.breakEvenCases} cases cover fixed costs for ${ctx.period.label}; ${n} were performed.`],
    missingData: opex === null ? [{ metric: 'Facility operating expenses', reason: 'Required for break-even; configure monthly OpEx.' }] : [],
    completeness: m.breakEvenCases === null ? 'UNAVAILABLE' : 'COMPLETE',
  };
}

// ---------------------------------------------------------------------------- PR-22
export function boardPackage(ctx) {
  const cfo = monthlyCfo(ctx);
  const ar = arAging(ctx);
  const or = orUtilization(ctx);
  const pnl = managementPnl(ctx);
  const pick = (doc, id) => doc.kpis.find((k) => k.id === id);
  const items = [
    ['Financial', pick(cfo, 'netCollections')], ['Financial', pick(cfo, 'netCollectionsPrior')], ['Financial', pick(cfo, 'expectedReimbursement')],
    ['Financial', pick(pnl, 'contributionMargin')], ['Financial', pick(pnl, 'ebitda')],
    ['Revenue cycle', pick(ar, 'totalAr')], ['Revenue cycle', pick(ar, 'dso')], ['Revenue cycle', pick(ar, 'over90Pct')],
    ['Operations', pick(or, 'utilizationPct')],
  ];
  const highlights = items.map(([area, k]) => ({ area, metric: k.label, value: formatValue(k.value, k.format), basis: k.basis }));
  return {
    kpis: [pick(cfo, 'netCollections'), pick(pnl, 'contributionMargin'), pick(pnl, 'ebitda'), pick(ar, 'totalAr'), pick(or, 'utilizationPct')],
    sections: [
      cfo.sections.find((s) => s.id === 'monthlyNetCollections'),
      table('highlights', 'Board highlights', cols('area|Area', 'metric|Metric', 'value|Value', 'basis|Basis'), highlights,
        { note: 'Every figure is taken from the component reports generated in this run (PR-02, PR-08, PR-17, PR-19); nothing is recalculated.' }),
      table('risks', 'Financial risks', cols('risk|Risk', 'cases|Cases|integer', 'amount|Amount|currency'), cfo.sections.find((s) => s.id === 'financialRisks').rows),
    ],
    assumptions: or.assumptions || [],
    executiveSummary: [...cfo.executiveSummary, ...ar.executiveSummary, ...or.executiveSummary],
    missingData: [...cfo.missingData, { metric: 'Clinical quality, staffing and compliance sections', reason: 'Source data not captured in ASCANALYST.' }],
    dataQuality: [...(cfo.dataQuality || []), ...(pnl.dataQuality || [])],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-23
export function cashFlow13Week(ctx) {
  const cf = ctx.config?.cashFlow13 || {};
  const src = cf.source || 'MANUAL';
  const insCurve = Array.isArray(cf.insuranceCollectionCurve) ? cf.insuranceCollectionCurve.map(Number) : null;
  const patCurve = Array.isArray(cf.patientCollectionCurve) ? cf.patientCollectionCurve.map(Number) : null;
  const lag = given(cf.scheduledCaseLagWeeks) ? Number(cf.scheduledCaseLagWeeks) : null;
  let outflows = null;
  if (Array.isArray(cf.weeklyOutflows)) outflows = cf.weeklyOutflows.map(Number);
  else if (given(cf.weeklyOutflows)) outflows = Array(13).fill(Number(cf.weeklyOutflows));
  const opening = given(cf.openingCash) ? Number(cf.openingCash) : null;
  const missing = [];
  if (!insCurve || !patCurve) missing.push({ metric: 'Collection curves', reason: 'Weekly collection fractions for insurance and patient AR are required; no projection without them.' });
  if (lag === null) missing.push({ metric: 'Scheduled-case collection lag', reason: 'Weeks from service to payment for scheduled cases.' });
  if (!outflows) missing.push({ metric: 'Weekly cash outflows', reason: 'Payroll, rent, vendors, debt service.' });
  if (opening === null) missing.push({ metric: 'Opening cash balance', reason: 'Required for ending cash.' });
  const pop = ctx.all.filter((r) => r.f.lifecycle.include && r.dos <= ctx.asOf);
  const ins = sumMetric(pop, 'insuranceOutstanding').value ?? 0;
  const pat = sumMetric(pop, 'patientOutstanding').value ?? 0;
  const future = ctx.all.filter((r) => r.dos > ctx.asOf && r.dos <= addDays(ctx.asOf, 91) && !['CANCELLED', 'DELETED'].includes(r.f.lifecycle.reason));
  const canProject = Boolean(insCurve && patCurve && lag !== null);
  const weeks = [];
  let cash = opening;
  for (let w = 1; w <= 13; w += 1) {
    const wStart = addDays(ctx.asOf, (w - 1) * 7 + 1);
    const wEnd = addDays(wStart, 6);
    let receipts = null;
    if (canProject) {
      const sched = future.filter((r) => { const due = addDays(r.dos, lag * 7); return due >= wStart && due <= wEnd; })
        .reduce((a, r) => a + centsOf(val(r.f.expectedReimbursement) ?? 0), 0) / 100;
      receipts = r2(ins * (insCurve[w - 1] ?? 0) + pat * (patCurve[w - 1] ?? 0) + sched);
    }
    const out = outflows ? r2(outflows[w - 1] ?? 0) : null;
    let ending = null;
    if (receipts !== null && out !== null && cash !== null) {
      ending = computeCashFlow({ openingCash: cash, netCollections: receipts, cashOperatingOutflows: out }).endingCash.value;
    }
    weeks.push({ week: `W${w} (${wStart})`, receipts, outflows: out, net: receipts !== null && out !== null ? r2(receipts - out) : null, ending_cash: ending });
    cash = ending;
  }
  const t = table('weeks', '13-week cash projection (PROJECTED)', cols('week|Week', 'receipts|Projected receipts|currency|sum', 'outflows|Projected outflows|currency|sum',
    'net|Net cash flow|currency|sum', 'ending_cash|Ending cash|currency'), weeks, { note: 'Every value is PROJECTED from configured assumptions; none are actuals.' });
  const show = (v, fmt) => (v === null || v === undefined ? 'NOT PROVIDED' : (fmt ? formatValue(v, fmt) : String(v)));
  return {
    kpis: [
      kpi('projectedReceipts', 'Projected receipts (13 weeks)', t.totals.receipts, 'currency', t.totals.receipts === null ? 'UNAVAILABLE' : 'PROJECTED'),
      kpi('projectedOutflows', 'Projected outflows (13 weeks)', t.totals.outflows, 'currency', t.totals.outflows === null ? 'UNAVAILABLE' : 'PROJECTED'),
      kpi('endingCash', 'Projected ending cash (week 13)', weeks[12].ending_cash, 'currency', weeks[12].ending_cash === null ? 'UNAVAILABLE' : 'PROJECTED'),
    ],
    sections: [chart('weeksChart', 'Projected weekly net cash flow', 'bar', weeks.map((w) => w.week.split(' ')[0]), [{ name: 'Net', values: weeks.map((w) => w.net) }]), t],
    assumptions: [
      { name: 'Insurance collection curve', value: insCurve, display: show(insCurve && insCurve.join(', ')), source: insCurve ? src : '—' },
      { name: 'Patient collection curve', value: patCurve, display: show(patCurve && patCurve.join(', ')), source: patCurve ? src : '—' },
      { name: 'Scheduled-case lag (weeks)', value: lag, display: show(lag), source: lag !== null ? src : '—' },
      { name: 'Opening cash', value: opening, display: show(opening, 'currency'), source: opening !== null ? src : '—' },
    ],
    executiveSummary: [missing.length ? `Projection incomplete: ${missing.map((m) => m.metric).join(', ')} not provided.` : `Projected ending cash after 13 weeks: ${formatValue(weeks[12].ending_cash, 'currency')} (assumption-based).`],
    missingData: missing,
    completeness: missing.length ? (canProject ? 'PARTIAL' : 'UNAVAILABLE') : 'ASSUMPTION_BASED',
  };
}

// ---------------------------------------------------------------------------- PR-24 / PR-25
// Valuation basis: unlevered free cash flow to the firm (FCFF = EBITDA − cash taxes − capex − ΔNWC,
// before interest and debt service), discounted at rates the user approves as WACC-type rates.
// Net debt is subtracted ONCE, at the valuation date, to reach equity. Interest is therefore NOT
// deducted from FCFF (that would double-count debt). An FCFE model (after interest and debt flows,
// discounted at the cost of equity) is not produced.
const SURGERY_CENTER_NOTE = 'Values the surgery center (the facility operating business) only. It is not a valuation of ASCANALYST or any software business, and it is not an appraisal or fairness opinion.';

export function proFormaRun(ctx, scenario = 'BASE') {
  const ttm = { start: addDays(ctx.asOf, -364), end: ctx.asOf };
  const rows = performedIn(ctx, ttm);
  const monthly = ctx.config?.monthlyOperatingExpenses;
  const base = {
    revenue: rows.length ? sumMetric(rows, 'recognizedRevenue').value : null,
    directCost: rows.length ? sumMetric(rows, 'directClinicalCost').value : null,
    opex: ctx.config?.opexByMonth ? opexForPeriod(ctx.config, ttm) : (given(monthly) ? r2(Number(monthly) * 12) : null),
    startYear: Number(ctx.asOf.slice(0, 4)) + 1,
  };
  const a = scenarioAssumptions(ctx.config?.proForma || {}, scenario, ctx.config?.valuation?.scenarioAdjustmentsPct);
  return { base, ttm, rows, pf: a ? computeProForma(base, a) : null };
}

const PF_COLS = cols('year|Year', 'basis|Basis', 'revenue|Revenue|currency', 'directCost|Direct cost|currency', 'contribution|Contribution|currency', 'opex|OpEx|currency',
  'ebitda|EBITDA|currency', 'taxes|Cash taxes|currency', 'capex|CapEx|currency', 'deltaWc|Change in NWC|currency', 'fcf|Free cash flow|currency');
const projBasis = (v) => (v === null ? 'UNAVAILABLE' : 'PROJECTED');
const growthFactors = (pf) => {
  const b = pf.years[0].revenue;
  return pf.years.slice(1).map((y) => (b && y.revenue !== null ? y.revenue / b : null));
};

/** Three trailing 12-month windows of ACTUAL performance ending at the as-of date. */
function historical(ctx) {
  return [2, 1, 0].map((k) => {
    const end = addDays(ctx.asOf, -365 * k);
    const p = { start: addDays(end, -364), end };
    const rows = performedIn(ctx, p);
    const rev = rows.length ? sumMetric(rows, 'recognizedRevenue').value : null;
    const dc = rows.length ? sumMetric(rows, 'directClinicalCost').value : null;
    return { window: `${p.start} to ${p.end}`, basis: 'ACTUAL', cases: rows.length, revenue: rev, direct_cost: dc, contribution: rev !== null && dc !== null ? r2(rev - dc) : null };
  });
}

/** Base-year revenue by surgeon (multi-surgeon cases split by the engine allocation) and payer. */
function baseMix(rows) {
  const bySurgeon = new Map();
  const byPayer = new Map();
  rows.forEach((r) => {
    const v = val(r.f.recognizedRevenue);
    if (v === null) return;
    const list = F.attributedSurgeons(r.s);
    if (list.length) {
      allocateCaseToSurgeons(v, list).forEach((part, i) => {
        const a = bySurgeon.get(list[i].name) || { cents: 0, cases: new Set() };
        a.cents += centsOf(part.amount); a.cases.add(r); bySurgeon.set(list[i].name, a);
      });
    } else {
      const a = bySurgeon.get('Unattributed') || { cents: 0, cases: new Set() };
      a.cents += centsOf(v); a.cases.add(r); bySurgeon.set('Unattributed', a);
    }
    const payer = F.payerName(r.s) || 'Unknown payer';
    const b = byPayer.get(payer) || { cents: 0, cases: 0 };
    b.cents += centsOf(v); b.cases += 1; byPayer.set(payer, b);
  });
  return { bySurgeon, byPayer };
}

export function proForma(ctx) {
  const { base, ttm, rows, pf } = proFormaRun(ctx);
  const proj = pf.years.slice(1);
  const cumFcf = proj.every((y) => y.fcf !== null) ? r2(proj.reduce((a, y) => a + y.fcf, 0)) : null;
  const yrs = proj.map((y) => y.year);
  const gf = growthFactors(pf);

  // Scenarios: BASE always; others only when their adjustment input is approved.
  const scenarioRows = SCENARIOS.map((sc) => {
    const run = sc === 'BASE' ? { pf } : proFormaRun(ctx, sc);
    if (!run.pf) return { scenario: sc, growth_adjustment_pts: null, year5_revenue: null, year5_ebitda: null, cumulative_fcf: null, status: 'NOT PROVIDED' };
    const p = run.pf.years.slice(1);
    const c = p.every((y) => y.fcf !== null) ? r2(p.reduce((a, y) => a + y.fcf, 0)) : null;
    return { scenario: sc, growth_adjustment_pts: sc === 'BASE' ? 0 : Number(ctx.config.valuation.scenarioAdjustmentsPct[sc]), year5_revenue: p[4].revenue, year5_ebitda: p[4].ebitda, cumulative_fcf: c, status: run.pf.completeness };
  });

  const { bySurgeon, byPayer } = baseMix(rows);
  const totalCents = [...byPayer.values()].reduce((a, b) => a + b.cents, 0);
  const surgeonRows = [...bySurgeon.entries()].sort((a, b) => b[1].cents - a[1].cents).map(([name, a]) => {
    const o = { surgeon: name, base_cases: a.cases.size, base_revenue: a.cents / 100 };
    yrs.forEach((y, i) => { o[`y${i + 1}`] = gf[i] === null ? null : r2((a.cents / 100) * gf[i]); });
    return o;
  });
  const payerTarget = ctx.config?.proForma?.payerMixPct || null;
  const payerRows = [...byPayer.entries()].sort((a, b) => b[1].cents - a[1].cents).map(([payer, b]) => ({
    payer, base_cases: b.cases, base_revenue: b.cents / 100, base_share_pct: totalCents ? r2((b.cents / totalCents) * 100) : null,
    planned_share_pct: payerTarget && given(payerTarget[payer]) ? Number(payerTarget[payer]) : null,
  }));
  const hist = historical(ctx);
  const volumePlan = ctx.config?.proForma?.surgeonMonthlyCases || null;
  const plannedCases = volumePlan ? r2(Object.values(volumePlan).reduce((a, x) => a + Number(x), 0) * 12) : null;
  const interest = given(ctx.config?.proForma?.annualInterestExpense) ? Number(ctx.config.proForma.annualInterestExpense) : null;

  const missing = pf.missing.map((m) => ({ metric: m, reason: 'Not provided; dependent lines are UNAVAILABLE. No value has been assumed.' }));
  scenarioRows.filter((r) => r.status === 'NOT PROVIDED').forEach((r) => missing.push({ metric: `${r.scenario} scenario revenue-growth adjustment`, reason: 'Not approved; that scenario is not projected.' }));
  return {
    kpis: [
      kpi('baseRevenue', `Base-year recognized revenue (${ttm.start} to ${ttm.end})`, base.revenue, 'currency', base.revenue === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('year5Revenue', 'Year 5 revenue', proj[4].revenue, 'currency', projBasis(proj[4].revenue)),
      kpi('year5Ebitda', 'Year 5 EBITDA', proj[4].ebitda, 'currency', projBasis(proj[4].ebitda)),
      kpi('cumulativeFreeCashFlow', 'Cumulative free cash flow (5 years)', cumFcf, 'currency', projBasis(cumFcf)),
    ],
    sections: [
      chart('annualChart', 'Projected revenue and EBITDA', 'bar', pf.years.map((y) => y.year.split(' ')[0]), [
        { name: 'Revenue', values: pf.years.map((y) => y.revenue) }, { name: 'EBITDA', values: pf.years.map((y) => y.ebitda) }]),
      Object.assign(table('annual', 'Five-year pro forma (BASE scenario)', PF_COLS, pf.years,
        { note: 'Base year is ACTUAL (trailing 12 months). Years 1-5 are PROJECTED from the assumptions listed; they are not statements of fact. Free cash flow is unlevered (before interest).' }), { sheet: 'Financial Breakdown' }),
      table('historical', 'Historical performance (actual, trailing 12-month windows)', cols('window|Window', 'basis|Basis', 'cases|Cases|integer', 'revenue|Recognized revenue|currency', 'direct_cost|Direct cost|currency', 'contribution|Contribution|currency'), hist,
        { note: 'Operating expenses by historical window are shown only where approved monthly inputs exist (see PR-19).' }),
      table('scenarios', 'Scenarios', cols('scenario|Scenario', 'growth_adjustment_pts|Growth adjustment (points)|number', 'year5_revenue|Year 5 revenue|currency', 'year5_ebitda|Year 5 EBITDA|currency', 'cumulative_fcf|Cumulative FCF|currency', 'status|Status'), scenarioRows,
        { note: 'CONSERVATIVE and OPTIMISTIC shift every year\'s revenue growth by their own approved, separately versioned adjustment. A scenario without an approved adjustment is not projected.' }),
      table('surgeonForecast', 'Surgeon revenue forecast (BASE)', cols('surgeon|Surgeon', 'base_cases|Base cases|integer', 'base_revenue|Base revenue|currency', ...yrs.map((y, i) => `y${i + 1}|${y}|currency`)), surgeonRows,
        { note: 'Base year ACTUAL (multi-surgeon cases split by the engine allocation). Projected years apply the facility revenue growth to each surgeon pro rata: an assumption, not a surgeon-level plan.' }),
      table('payerMix', 'Payer mix', cols('payer|Payer', 'base_cases|Base cases|integer', 'base_revenue|Base revenue|currency', 'base_share_pct|Base share %|percent', 'planned_share_pct|Planned share %|percent'), payerRows,
        { note: 'Base share is ACTUAL. Planned share comes only from approved payer-mix inputs; blank means none approved (the projection holds the base mix implicitly).' }),
      table('volume', 'Annual case volume', cols('item|Item', 'cases|Cases|integer', 'basis|Basis'), [
        ...hist.map((h) => ({ item: h.window, cases: h.cases, basis: 'ACTUAL' })),
        { item: 'Planned (approved surgeon monthly volume x 12)', cases: plannedCases, basis: plannedCases === null ? 'UNAVAILABLE' : 'ASSUMPTION' },
      ]),
      table('financing', 'Financing (below free cash flow)', cols('item|Item', 'value|Amount|currency', 'basis|Basis'), [
        { item: 'Debt outstanding at valuation date', value: given(ctx.config?.valuation?.debt) ? Number(ctx.config.valuation.debt) : null, basis: given(ctx.config?.valuation?.debt) ? 'APPROVED_INPUT' : 'UNAVAILABLE' },
        { item: 'Annual interest expense (approved monthly interest x 12)', value: interest, basis: interest === null ? 'UNAVAILABLE' : 'ASSUMPTION' },
      ], { note: 'Interest and debt are financing flows. They are excluded from unlevered free cash flow; debt is deducted once, at the valuation date, in the valuation (PR-25).' }),
      table('assumptions', 'Assumptions and sources', cols('assumption|Assumption', 'value|Value', 'source|Source', 'needed_for|Needed for'), pf.assumptionRows),
    ],
    assumptions: pf.assumptionRows.filter((x) => x.source !== '—').map((x) => ({ name: x.assumption, value: x.value, display: x.value, source: x.source })),
    executiveSummary: [pf.missing.length ? `Pro forma incomplete. Missing: ${pf.missing.join('; ')}.` : `Assumption-based five-year projection; year 5 EBITDA ${formatValue(proj[4].ebitda, 'currency')}.`],
    missingData: missing,
    completeness: pf.completeness,
  };
}

export function valuation(ctx) {
  const { pf } = proFormaRun(ctx);
  const v = ctx.config?.valuation || {};
  const src = v.source || 'MANUAL';
  const rates = Array.isArray(v.discountRatesPct) && v.discountRatesPct.length ? v.discountRatesPct.map(Number) : [10, 15];
  const res = computeValuation({ years: pf.years, discountRatesPct: rates, terminal: v.terminal, debt: v.debt, cash: v.cash });
  const ok = !res.missing.length;
  const dcf = res.scenarios.map((s) => ({
    discount_rate_pct: s.ratePct, pv_fcf: s.pvFcf, terminal_value: s.terminalValue, pv_terminal: s.pvTerminal,
    enterprise_value: s.enterpriseValue, equity_value: s.equityValue, implied_ev_ebitda: s.impliedEvToEbitda,
  }));
  let steps = [];
  if (ok) steps = [-1, 0, 1].map((d) => Number(v.terminal.method === 'GORDON' ? v.terminal.growthPct : v.terminal.multiple) + d);
  const grid = ok ? sensitivityGrid({ years: pf.years, terminal: v.terminal, ratesPct: rates, steps }) : [];
  const baseEbitda = pf.years[0].ebitda;
  // Multiples of a non-positive or missing EBITDA are not meaningful: no snapshot is produced.
  const ebitdaUsable = baseEbitda !== null && baseEbitda > 0;
  const snapshots = Array.isArray(v.ebitdaMultiples) && ebitdaUsable
    ? v.ebitdaMultiples.map((m) => ({
      method: `Base-year EBITDA × ${m}`, enterprise_value: r2(baseEbitda * Number(m)),
      equity_value: given(v.debt) && given(v.cash) ? r2(baseEbitda * Number(m) - Number(v.debt) + Number(v.cash)) : null, source: src,
    }))
    : [];

  // Scenario x rate enterprise / equity values (each scenario from its own approved adjustment).
  const scenarioDcf = [];
  SCENARIOS.forEach((sc) => {
    const run = sc === 'BASE' ? { pf } : proFormaRun(ctx, sc);
    if (!run.pf) return;
    computeValuation({ years: run.pf.years, discountRatesPct: rates, terminal: v.terminal, debt: v.debt, cash: v.cash }).scenarios
      .forEach((s) => scenarioDcf.push({ scenario: sc, discount_rate_pct: s.ratePct, enterprise_value: s.enterpriseValue, equity_value: s.equityValue }));
  });
  const annual = ok ? annualValueSchedule({ years: pf.years, ratePct: rates[0], terminal: v.terminal, debt: v.debt, cash: v.cash }) : [];

  const first = res.scenarios[0];
  const pb = projBasis;
  const dq = [];
  if (ok && res.scenarios.some((s) => s.enterpriseValue !== null && s.enterpriseValue <= 0)) dq.push({ severity: 'WARNING', code: 'NON_POSITIVE_VALUE', message: 'Projected free cash flow is negative, so the DCF value is zero or negative; a DCF is not meaningful until projected cash flow turns positive.' });
  if (Array.isArray(v.ebitdaMultiples) && v.ebitdaMultiples.length && !ebitdaUsable) dq.push({ severity: 'WARNING', code: 'EV_EBITDA_NOT_MEANINGFUL', message: 'Base-year EBITDA is negative, zero or unavailable, so EV / EBITDA multiple values are not shown.' });
  return {
    kpis: [
      ...res.scenarios.map((s) => kpi(`enterpriseValue_${s.ratePct}`, `Enterprise value @ ${s.ratePct}%`, s.enterpriseValue, 'currency', pb(s.enterpriseValue))),
      ...res.scenarios.map((s) => kpi(`equityValue_${s.ratePct}`, `Equity value @ ${s.ratePct}%`, s.equityValue, 'currency', pb(s.equityValue))),
      kpi('enterpriseValue', `Enterprise value (${first.ratePct}% scenario)`, first.enterpriseValue, 'currency', pb(first.enterpriseValue)),
      kpi('equityValue', `Equity value (${first.ratePct}% scenario)`, first.equityValue, 'currency', pb(first.equityValue)),
    ],
    sections: [
      chart('sensitivityChart', 'Enterprise value by discount rate', 'bar', dcf.map((d) => `${d.discount_rate_pct}%`), [{ name: 'Enterprise value', values: dcf.map((d) => d.enterprise_value) }]),
      table('dcf', 'Discounted cash flow', cols('discount_rate_pct|Discount rate %|percent', 'pv_fcf|PV of FCF|currency', 'terminal_value|Terminal value|currency', 'pv_terminal|PV of terminal|currency',
        'enterprise_value|Enterprise value|currency', 'equity_value|Equity value|currency', 'implied_ev_ebitda|Implied EV / EBITDA|number'), dcf,
      { note: 'Unlevered free cash flow (FCFF, before interest), end-of-year discounting from the valuation date (as-of date). Rates are WACC-type comparison rates, not a cost-of-capital opinion. Equity value = enterprise value − debt + cash, net debt deducted once. Implied EV / EBITDA is blank when base EBITDA is not positive.' }),
      table('annualValue', `Annual enterprise and equity value (BASE, ${rates[0]}%)`, cols('year|Year-end', 'fcf|Free cash flow|currency', 'discount_factor|Discount factor|factor', 'pv_fcf|PV of FCF|currency', 'enterprise_value|Enterprise value at year-end|currency', 'equity_value|Equity value|currency'), annual,
        { note: 'Value at each year-end of the remaining cash flows and terminal value. Equity is shown at the valuation date only: year-end debt and cash balances are not inputs.' }),
      table('scenarioValues', 'Enterprise and equity value by scenario', cols('scenario|Scenario', 'discount_rate_pct|Discount rate %|percent', 'enterprise_value|Enterprise value|currency', 'equity_value|Equity value|currency'), scenarioDcf),
      table('sensitivity', `Enterprise value sensitivity (${v.terminal?.method === 'EXIT_MULTIPLE' ? 'exit multiple' : 'terminal growth %'})`,
        cols('ratePct|Discount rate %|percent', ...steps.map((s) => `s_${s}|${v.terminal?.method === 'EXIT_MULTIPLE' ? `${s}x EBITDA` : `g = ${s}%`}|currency`)), grid),
      table('snapshots', 'EV / EBITDA multiple snapshots', cols('method|Method', 'enterprise_value|Enterprise value|currency', 'equity_value|Equity value|currency', 'source|Source'), snapshots),
    ],
    assumptions: [
      { name: 'Valuation basis', value: 'FCFF', display: 'Unlevered FCF to the firm, discounted at WACC-type rates; net debt deducted once at the valuation date', source: 'Method' },
      { name: 'Scope', value: 'SURGERY_CENTER', display: SURGERY_CENTER_NOTE, source: 'Method' },
      { name: 'Discount rates', value: rates, display: rates.map((r) => `${r}%`).join(', '), source: Array.isArray(v.discountRatesPct) ? src : 'Initial comparison scenarios (Phase 2 brief)' },
      { name: 'Terminal method', value: v.terminal?.method ?? null, display: v.terminal ? `${v.terminal.method} ${v.terminal.growthPct ?? v.terminal.multiple ?? ''}`.trim() : 'NOT PROVIDED', source: v.terminal ? src : '—' },
      { name: 'Debt', value: v.debt ?? null, display: given(v.debt) ? formatValue(Number(v.debt), 'currency') : 'NOT PROVIDED', source: given(v.debt) ? src : '—' },
      { name: 'Cash', value: v.cash ?? null, display: given(v.cash) ? formatValue(Number(v.cash), 'currency') : 'NOT PROVIDED', source: given(v.cash) ? src : '—' },
    ],
    executiveSummary: [ok
      ? `Assumption-based enterprise value of the surgery center: ${res.scenarios.map((s) => `${formatValue(s.enterpriseValue, 'currency')} @ ${s.ratePct}%`).join(', ')}. ${SURGERY_CENTER_NOTE}`
      : `Valuation unavailable. Missing: ${res.missing.join('; ')}.`],
    missingData: res.missing.map((m) => ({ metric: m, reason: 'Required input not provided; valuation is not computed. No value has been assumed.' })),
    dataQuality: dq,
    completeness: ok ? 'ASSUMPTION_BASED' : 'UNAVAILABLE',
  };
}

// ---------------------------------------------------------------------------- PR-34 (H6)
export function facilityFinancialHealth(ctx) {
  const cfo = monthlyCfo(ctx);
  const pnl = managementPnl(ctx);
  const ar = arAging(ctx);
  const or = orUtilization(ctx);
  const k = (doc, id) => doc.kpis.find((x) => x.id === id);
  const recRev = k(pnl, 'recognizedRevenue')?.value ?? null;
  const cm = k(pnl, 'contributionMargin')?.value ?? null;
  const ebitda = k(pnl, 'ebitda')?.value ?? null;
  const netCol = k(cfo, 'netCollections')?.value ?? null;
  const expRev = k(cfo, 'expectedReimbursement')?.value ?? null;
  const realPct = pct(netCol, expRev);
  const cmPct = pct(cm, recRev);
  const ebitdaPct = ebitda !== null ? pct(ebitda, recRev) : null;
  const dso = k(ar, 'dso')?.value ?? null;
  const over90 = k(ar, 'over90Pct')?.value ?? null;
  const orUtil = k(or, 'utilizationPct')?.value ?? null;
  const pillars = [
    { pillar: 'Collections & Realization', indicator: 'Realization % (Collected / Expected)', value: formatValue(realPct, 'percent'), basis: realPct === null ? 'UNAVAILABLE' : 'ACTUAL', status: realPct === null ? 'Unavailable' : (realPct >= 85 ? 'Healthy' : 'Watch') },
    { pillar: 'Clinical Profitability', indicator: 'Contribution Margin %', value: formatValue(cmPct, 'percent'), basis: cmPct === null ? 'UNAVAILABLE' : 'EXPECTED', status: cmPct === null ? 'Unavailable' : (cmPct >= 45 ? 'Healthy' : 'Watch') },
    { pillar: 'Operating Profitability', indicator: 'EBITDA Margin % (Mgmt Basis)', value: formatValue(ebitdaPct, 'percent'), basis: ebitdaPct === null ? 'UNAVAILABLE' : 'EXPECTED', status: ebitdaPct === null ? 'Config Required' : (ebitdaPct >= 15 ? 'Healthy' : 'Watch') },
    { pillar: 'Working Capital / AR', indicator: 'Days Sales Outstanding (DSO)', value: formatValue(dso, 'days'), basis: dso === null ? 'UNAVAILABLE' : 'ESTIMATED', status: dso === null ? 'Unavailable' : (dso <= 45 ? 'Healthy' : 'Elevated') },
    { pillar: 'AR Aging Risk', indicator: 'AR > 90 Days %', value: formatValue(over90, 'percent'), basis: over90 === null ? 'UNAVAILABLE' : 'ESTIMATED', status: over90 === null ? 'Unavailable' : (over90 <= 15 ? 'Healthy' : 'Elevated') },
    { pillar: 'Asset / OR Efficiency', indicator: 'OR Utilization %', value: formatValue(orUtil, 'percent'), basis: k(or, 'utilizationPct')?.basis || 'UNAVAILABLE', status: orUtil === null ? 'Config Required' : (orUtil >= 70 ? 'Healthy' : 'Underutilized') },
  ];
  return {
    kpis: [
      kpi('realizationPct', 'Realization %', realPct, 'percent', realPct === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('contributionMarginPct', 'Contribution margin %', cmPct, 'percent', cmPct === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('ebitda', 'EBITDA (management basis)', ebitda, 'currency', ebitda === null ? 'UNAVAILABLE' : 'EXPECTED'),
      kpi('dso', 'Days sales outstanding', dso, 'days', dso === null ? 'UNAVAILABLE' : 'ESTIMATED'),
      kpi('utilizationPct', 'OR utilization %', orUtil, 'percent', k(or, 'utilizationPct')?.basis || 'UNAVAILABLE'),
    ],
    sections: [
      table('healthPillars', 'Facility financial health scorecard', cols('pillar|Pillar', 'indicator|Indicator', 'value|Value', 'basis|Basis', 'status|Assessment'), pillars,
        { note: 'Composite scorecard assembled from PR-02, PR-08, PR-17, and PR-19 without recalculating figures.' }),
    ],
    assumptions: or.assumptions || [],
    executiveSummary: [`Facility financial health for ${ctx.period.label}: realization ${formatValue(realPct, 'percent')}, contribution margin ${formatValue(cmPct, 'percent')}, DSO ${formatValue(dso, 'days')}.`],
    missingData: [...(pnl.missingData || []), ...(or.missingData || [])],
    dataQuality: [...(pnl.dataQuality || []), ...(or.dataQuality || [])],
    completeness: ebitda === null || orUtil === null ? 'PARTIAL' : 'COMPLETE',
  };
}

// ---------------------------------------------------------------------------- PR-35 (H8)
export function financialRisk(ctx) {
  const denied = deniedClaims(ctx);
  const leak = revenueLeakage(ctx);
  const ar = arAging(ctx);
  const payers = payerScorecard(ctx);
  const cf = cashFlow13Week(ctx);
  const k = (doc, id) => doc.kpis.find((x) => x.id === id);
  const deniedAtRisk = k(denied, 'amountAtRisk')?.value ?? 0;
  const leakageAmt = k(leak, 'leakageAmount')?.value ?? 0;
  const totalAr = k(ar, 'totalAr')?.value ?? 0;
  const over90Pct = k(ar, 'over90Pct')?.value ?? 0;
  const over90Amt = r2((totalAr * over90Pct) / 100);
  const payerRows = payers.sections.find((s) => s.id === 'byPayer')?.rows || [];
  const totalCol = payerRows.reduce((a, r) => a + centsOf(r.collected ?? 0), 0) / 100;
  const topPayer = payerRows[0];
  const topPayerShare = topPayer && totalCol > 0 ? pct(topPayer.collected, totalCol) : null;
  const weeks = cf.sections.find((s) => s.id === 'weeks')?.rows || [];
  const cashValues = weeks.map((w) => w.ending_cash).filter((x) => x !== null && x !== undefined);
  const troughCash = cashValues.length ? Math.min(...cashValues) : null;
  const minCov = given(ctx.config?.cashFlow13?.minimumCashCovenant) ? Number(ctx.config.cashFlow13.minimumCashCovenant) : null;
  const covenantHeadroom = troughCash !== null && minCov !== null ? r2(troughCash - minCov) : null;
  const risks = [
    { risk: 'Denied / rejected / appealed claims at risk', exposure: deniedAtRisk, indicator: `${(k(denied, 'denied')?.value ?? 0) + (k(denied, 'rejected')?.value ?? 0)} denied/rejected`, basis: 'EXPECTED', severity: deniedAtRisk > 0 ? 'HIGH' : 'LOW' },
    { risk: 'Quantifiable revenue leakage', exposure: leakageAmt, indicator: `${k(leak, 'leakageCases')?.value ?? 0} cases`, basis: 'EXPECTED', severity: leakageAmt > 0 ? 'HIGH' : 'LOW' },
    { risk: 'Aged AR > 90 days', exposure: over90Amt, indicator: `${formatValue(over90Pct, 'percent')} of total AR`, basis: 'ESTIMATED', severity: over90Pct > 20 ? 'HIGH' : (over90Pct > 10 ? 'MEDIUM' : 'LOW') },
    { risk: 'Top payer revenue concentration', exposure: topPayer?.collected ?? null, indicator: topPayer ? `${topPayer.payer} (${formatValue(topPayerShare, 'percent')})` : 'None', basis: 'ACTUAL', severity: (topPayerShare ?? 0) >= 45 ? 'MEDIUM' : 'LOW' },
    { risk: '13-week projected cash trough', exposure: troughCash, indicator: covenantHeadroom !== null ? `Headroom vs covenant: ${usdText(covenantHeadroom)}` : 'No cash covenant configured', basis: troughCash === null ? 'UNAVAILABLE' : 'PROJECTED', severity: troughCash === null ? 'UNAVAILABLE' : (troughCash < (minCov ?? 0) ? 'HIGH' : 'LOW') },
  ];
  return {
    kpis: [
      kpi('deniedAtRisk', 'Denied / appealed at risk', deniedAtRisk, 'currency', 'EXPECTED'),
      kpi('leakageAmount', 'Quantified leakage', leakageAmt, 'currency', 'EXPECTED'),
      kpi('agedArOver90', 'AR > 90 days exposure', over90Amt, 'currency', 'ESTIMATED'),
      kpi('topPayerSharePct', 'Top payer concentration', topPayerShare, 'percent', topPayerShare === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('cashTrough', '13-week cash trough', troughCash, 'currency', troughCash === null ? 'UNAVAILABLE' : 'PROJECTED'),
    ],
    sections: [
      chart('risksChart', 'Quantified financial risk exposures', 'bar', risks.slice(0, 3).map((r) => r.risk), [{ name: 'Exposure', values: risks.slice(0, 3).map((r) => r.exposure) }]),
      table('riskRegister', 'Facility financial risk register', cols('risk|Risk category', 'exposure|Exposure|currency', 'indicator|Indicator / Detail', 'basis|Basis', 'severity|Severity'), risks,
        { note: 'Cash trough evaluates the minimum ending cash across all 13 projected weeks rather than Week 13 alone.' }),
    ],
    executiveSummary: [`Financial risk summary for ${ctx.period.label}: ${usdText(deniedAtRisk)} denied/appealed at risk, ${usdText(leakageAmt)} leakage, ${usdText(over90Amt)} AR > 90 days.`],
    missingData: troughCash === null ? [{ metric: '13-week cash inputs', reason: 'Opening cash, collection curves, and weekly outflows are required to compute cash trough risk.' }] : [],
    completeness: troughCash === null ? 'PARTIAL' : 'COMPLETE',
  };
}

// ---------------------------------------------------------------------------- PR-36 (H19)
export function cashRunway(ctx) {
  const cf = cashFlow13Week(ctx);
  const weeks = cf.sections.find((s) => s.id === 'weeks')?.rows || [];
  const opening = given(ctx.config?.cashFlow13?.openingCash) ? Number(ctx.config.cashFlow13.openingCash) : null;
  const totalReceipts = cf.kpis.find((k) => k.id === 'projectedReceipts')?.value ?? null;
  const totalOutflows = cf.kpis.find((k) => k.id === 'projectedOutflows')?.value ?? null;
  const endingCash = cf.kpis.find((k) => k.id === 'endingCash')?.value ?? null;
  const cashValues = weeks.map((w) => w.ending_cash).filter((x) => x !== null && x !== undefined);
  const troughCash = cashValues.length ? Math.min(...cashValues) : null;
  const net13 = totalReceipts !== null && totalOutflows !== null ? r2(totalReceipts - totalOutflows) : null;
  const avgWeeklyNetBurn = net13 !== null && net13 < 0 ? r2(-net13 / 13) : (net13 !== null ? 0 : null);
  const avgMonthlyNetBurn = avgWeeklyNetBurn !== null ? r2((avgWeeklyNetBurn * 52) / 12) : null;
  const runwayWeeks = opening !== null && avgWeeklyNetBurn !== null && avgWeeklyNetBurn > 0 ? r2(opening / avgWeeklyNetBurn) : null;
  const runwayMonths = opening !== null && avgMonthlyNetBurn !== null && avgMonthlyNetBurn > 0 ? r2(opening / avgMonthlyNetBurn) : null;
  const rows = [
    { item: 'Opening cash balance', value: formatValue(opening, 'currency'), basis: opening === null ? 'UNAVAILABLE' : 'ACTUAL' },
    { item: 'Projected 13-week receipts', value: formatValue(totalReceipts, 'currency'), basis: totalReceipts === null ? 'UNAVAILABLE' : 'PROJECTED' },
    { item: 'Projected 13-week outflows', value: formatValue(totalOutflows, 'currency'), basis: totalOutflows === null ? 'UNAVAILABLE' : 'PROJECTED' },
    { item: 'Net 13-week cash flow', value: formatValue(net13, 'currency'), basis: net13 === null ? 'UNAVAILABLE' : 'PROJECTED' },
    { item: 'Projected 13-week cash trough', value: formatValue(troughCash, 'currency'), basis: troughCash === null ? 'UNAVAILABLE' : 'PROJECTED' },
    { item: 'Average monthly net burn', value: avgMonthlyNetBurn === null ? 'Unavailable' : (avgMonthlyNetBurn === 0 ? '$0.00 (Net cash positive)' : formatValue(avgMonthlyNetBurn, 'currency')), basis: avgMonthlyNetBurn === null ? 'UNAVAILABLE' : 'PROJECTED' },
    { item: 'Estimated cash runway (months)', value: net13 !== null && net13 >= 0 ? 'Self-funding (net cash positive)' : formatValue(runwayMonths, 'number'), basis: runwayMonths === null && !(net13 !== null && net13 >= 0) ? 'UNAVAILABLE' : 'PROJECTED' },
  ];
  return {
    kpis: [
      kpi('openingCash', 'Opening cash', opening, 'currency', opening === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('monthlyNetBurn', 'Avg monthly net burn', avgMonthlyNetBurn, 'currency', avgMonthlyNetBurn === null ? 'UNAVAILABLE' : 'PROJECTED'),
      kpi('runwayMonths', 'Cash runway (months)', runwayMonths, 'number', runwayMonths === null ? 'UNAVAILABLE' : 'PROJECTED', net13 !== null && net13 >= 0 ? 'Net cash positive over 13 weeks' : undefined),
      kpi('troughCash', '13-week cash trough', troughCash, 'currency', troughCash === null ? 'UNAVAILABLE' : 'PROJECTED'),
      kpi('endingCash', 'Projected ending cash (week 13)', endingCash, 'currency', endingCash === null ? 'UNAVAILABLE' : 'PROJECTED'),
    ],
    sections: [
      ...cf.sections,
      table('runwaySummary', 'Cash burn & runway summary', cols('item|Metric', 'value|Value', 'basis|Basis'), rows,
        { note: 'Runway is only computed when opening cash, collection curves, and weekly outflows are configured and net 13-week cash flow is negative.' }),
    ],
    assumptions: cf.assumptions || [],
    executiveSummary: [
      cf.missingData.length
        ? `Cash runway unavailable: ${cf.missingData.map((m) => m.metric).join(', ')} not configured.`
        : (net13 >= 0
          ? `Net cash flow over 13 weeks is positive (${usdText(net13)}); facility is self-funding over the projection window (trough ${usdText(troughCash)}).`
          : `Average monthly net burn ${usdText(avgMonthlyNetBurn)}; estimated runway ${runwayMonths} months (${runwayWeeks} weeks) from ${usdText(opening)} opening cash.`),
    ],
    missingData: cf.missingData || [],
    completeness: cf.completeness,
  };
}
