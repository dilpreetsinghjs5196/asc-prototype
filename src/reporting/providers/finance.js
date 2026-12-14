// PR-19 Management P&L, PR-20 Budget vs Actual, PR-21 Break-Even, PR-22 Board Package,
// PR-23 13-Week Cash Flow, PR-24 Five-Year Pro Forma, PR-25 Company Valuation.
import { computeFacilityPnl, computeBreakEvenModel, computeCashFlow } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart } from '../dataset/reportDocument.js';
import { previousPeriod, inPeriod, addDays, monthKey } from '../dataset/period.js';
import { formatValue } from '../export/format.js';
import { sumMetric, val } from './context.js';
import { cols, opexForPeriod, budgetByMonthForPeriod, configIssue, centsOf, subMoney, r2, trailingMonths, monthlySeries } from './common.js';
import { monthlyCfo } from './executiveAndCases.js';
import { arAging } from './arAndClaims.js';
import { orUtilization } from './performance.js';
import { computeProForma } from '../forecast/proForma.js';
import { computeValuation, sensitivityGrid } from '../forecast/valuation.js';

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
  const sumV = (l) => rows.filter((r) => r.line === l && r.variance !== null).reduce((a, r) => a + centsOf(r.variance), 0) / 100;
  const revRow = (mk, k) => rows.find((r) => r.month === mk && r.line === 'Recognized revenue')[k];
  return {
    kpis: [
      kpi('revenueVariance', 'Revenue variance', sumV('Recognized revenue'), 'currency', 'EXPECTED'),
      kpi('costVariance', 'Direct cost variance', sumV('Direct clinical cost'), 'currency', 'ACTUAL'),
      kpi('opexVariance', 'Operating expense variance', sumV('Operating expenses'), 'currency', 'ACTUAL'),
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
      kpi('breakEvenCases', 'Break-even cases', m.breakEvenCases, 'integer', m.breakEvenCases === null ? 'UNAVAILABLE' : 'EXPECTED', m.reason || null),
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
    executiveSummary: [m.breakEvenCases === null ? `Break-even is unavailable (${m.reason}).` : `${m.breakEvenCases} cases cover fixed costs for ${ctx.period.label}; ${n} were performed.`],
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
export function proFormaRun(ctx) {
  const ttm = { start: addDays(ctx.asOf, -364), end: ctx.asOf };
  const rows = performedIn(ctx, ttm);
  const monthly = ctx.config?.monthlyOperatingExpenses;
  const base = {
    revenue: rows.length ? sumMetric(rows, 'recognizedRevenue').value : null,
    directCost: rows.length ? sumMetric(rows, 'directClinicalCost').value : null,
    opex: given(monthly) ? r2(Number(monthly) * 12) : null,
    startYear: Number(ctx.asOf.slice(0, 4)) + 1,
  };
  return { base, ttm, pf: computeProForma(base, ctx.config?.proForma || {}) };
}

const PF_COLS = cols('year|Year', 'basis|Basis', 'revenue|Revenue|currency', 'directCost|Direct cost|currency', 'contribution|Contribution|currency', 'opex|OpEx|currency',
  'ebitda|EBITDA|currency', 'taxes|Cash taxes|currency', 'capex|CapEx|currency', 'deltaWc|Change in NWC|currency', 'fcf|Free cash flow|currency');
const projBasis = (v) => (v === null ? 'UNAVAILABLE' : 'PROJECTED');

export function proForma(ctx) {
  const { base, ttm, pf } = proFormaRun(ctx);
  const proj = pf.years.slice(1);
  const cumFcf = proj.every((y) => y.fcf !== null) ? r2(proj.reduce((a, y) => a + y.fcf, 0)) : null;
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
      Object.assign(table('annual', 'Five-year pro forma', PF_COLS, pf.years,
        { note: 'Base year is ACTUAL (trailing 12 months). Years 1-5 are PROJECTED from the assumptions listed; they are not statements of fact.' }), { sheet: 'Financial Breakdown' }),
      table('assumptions', 'Assumptions and sources', cols('assumption|Assumption', 'value|Value', 'source|Source', 'needed_for|Needed for'), pf.assumptionRows),
    ],
    assumptions: pf.assumptionRows.filter((a) => a.source !== '—').map((a) => ({ name: a.assumption, value: a.value, display: a.value, source: a.source })),
    executiveSummary: [pf.missing.length ? `Pro forma incomplete. Missing: ${pf.missing.join('; ')}.` : `Assumption-based five-year projection; year 5 EBITDA ${formatValue(proj[4].ebitda, 'currency')}.`],
    missingData: pf.missing.map((m) => ({ metric: m, reason: 'Not provided; dependent lines are UNAVAILABLE. No value has been assumed.' })),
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
  const snapshots = Array.isArray(v.ebitdaMultiples) && baseEbitda !== null
    ? v.ebitdaMultiples.map((m) => ({
      method: `Base-year EBITDA × ${m}`, enterprise_value: r2(baseEbitda * Number(m)),
      equity_value: given(v.debt) && given(v.cash) ? r2(baseEbitda * Number(m) - Number(v.debt) + Number(v.cash)) : null, source: src,
    }))
    : [];
  const first = res.scenarios[0];
  const pb = projBasis;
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
      { note: 'End-of-year discounting. Equity value = enterprise value − debt + cash. 10% and 15% are comparison scenarios, not a cost-of-capital opinion.' }),
      table('sensitivity', `Enterprise value sensitivity (${v.terminal?.method === 'EXIT_MULTIPLE' ? 'exit multiple' : 'terminal growth %'})`,
        cols('ratePct|Discount rate %|percent', ...steps.map((s) => `s_${s}|${v.terminal?.method === 'EXIT_MULTIPLE' ? `${s}x EBITDA` : `g = ${s}%`}|currency`)), grid),
      table('snapshots', 'EV / EBITDA multiple snapshots', cols('method|Method', 'enterprise_value|Enterprise value|currency', 'equity_value|Equity value|currency', 'source|Source'), snapshots),
    ],
    assumptions: [
      { name: 'Discount rates', value: rates, display: rates.map((r) => `${r}%`).join(', '), source: Array.isArray(v.discountRatesPct) ? src : 'Initial comparison scenarios (Phase 2 brief)' },
      { name: 'Terminal method', value: v.terminal?.method ?? null, display: v.terminal ? `${v.terminal.method} ${v.terminal.growthPct ?? v.terminal.multiple ?? ''}`.trim() : 'NOT PROVIDED', source: v.terminal ? src : '—' },
      { name: 'Debt', value: v.debt ?? null, display: given(v.debt) ? formatValue(Number(v.debt), 'currency') : 'NOT PROVIDED', source: given(v.debt) ? src : '—' },
      { name: 'Cash', value: v.cash ?? null, display: given(v.cash) ? formatValue(Number(v.cash), 'currency') : 'NOT PROVIDED', source: given(v.cash) ? src : '—' },
    ],
    executiveSummary: [ok
      ? `Assumption-based enterprise value: ${res.scenarios.map((s) => `${formatValue(s.enterpriseValue, 'currency')} @ ${s.ratePct}%`).join(', ')}. This is not an appraisal or fairness opinion.`
      : `Valuation unavailable. Missing: ${res.missing.join('; ')}.`],
    missingData: res.missing.map((m) => ({ metric: m, reason: 'Required input not provided; valuation is not computed. No value has been assumed.' })),
    dataQuality: ok && res.scenarios.some((s) => s.enterpriseValue !== null && s.enterpriseValue <= 0)
      ? [{ severity: 'WARNING', code: 'NON_POSITIVE_VALUE', message: 'Projected free cash flow is negative, so the DCF value is zero or negative; a DCF is not meaningful until projected cash flow turns positive.' }]
      : [],
    completeness: ok ? 'ASSUMPTION_BASED' : 'UNAVAILABLE',
  };
}
