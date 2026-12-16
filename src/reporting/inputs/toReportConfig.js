// Approved facility financial inputs (migration 183, fn_fin_inputs_effective) -> the report config
// shape the providers already consume. Pure; no figure is invented: a key without an approved row
// is simply absent and the dependent report lines stay UNAVAILABLE.
import { INPUT_BY_KEY, OPEX_KEYS } from './catalog.js';

const num = (r) => (r.value_numeric === null || r.value_numeric === undefined ? null : Number(r.value_numeric));
const mk = (d) => String(d).slice(0, 7);

/** Latest approved row per (key, label, forecast year, period) effective on or before asOfDate. */
function latest(rows, asOfDate) {
  const best = new Map();
  rows.filter((r) => String(r.effective_date).slice(0, 10) <= asOfDate).forEach((r) => {
    const k = `${r.input_key}|${r.label || ''}|${r.forecast_year ?? ''}|${r.period_start ?? ''}`;
    const cur = best.get(k);
    if (!cur || String(r.effective_date) > String(cur.effective_date) || (String(r.effective_date) === String(cur.effective_date) && r.version > cur.version)) best.set(k, r);
  });
  return [...best.values()];
}

/**
 * @param {object[]} rows approved rows (status APPROVED) for one facility
 * @param {{asOf:string}} opts report as-of date (YYYY-MM-DD)
 * @returns {{config:object, lineage:object[]}}
 */
export function toReportConfig(rows, { asOf }) {
  const approved = latest((rows || []).filter((r) => r.status === 'APPROVED' && INPUT_BY_KEY[r.input_key]), asOf);
  const of = (key) => approved.filter((r) => r.input_key === key);
  const one = (key) => of(key).sort((a, b) => String(b.effective_date).localeCompare(String(a.effective_date)))[0] || null;
  const sum = (key) => { const rs = of(key); return rs.length ? Math.round(rs.reduce((a, r) => a + num(r), 0) * 100) / 100 : null; };
  const byYear = (key) => {
    const rs = of(key);
    const a = [1, 2, 3, 4, 5].map((y) => { const r = rs.find((x) => Number(x.forecast_year) === y); return r ? num(r) : null; });
    return a.some((x) => x !== null) ? a : undefined;
  };
  const config = {};

  const opex = {};
  approved.filter((r) => OPEX_KEYS.includes(r.input_key) && r.period_start).forEach((r) => {
    const m = mk(r.period_start);
    opex[m] = Math.round(((opex[m] || 0) + num(r)) * 100) / 100;
  });
  if (Object.keys(opex).length) config.opexByMonth = opex;

  const budget = {};
  [['BUDGET_RECOGNIZED_REVENUE', 'recognizedRevenue'], ['BUDGET_DIRECT_CLINICAL_COST', 'directClinicalCost'], ['BUDGET_OPERATING_EXPENSES', 'operatingExpenses']]
    .forEach(([key, line]) => of(key).forEach((r) => { (budget[mk(r.period_start)] ||= {})[line] = num(r); }));
  if (Object.keys(budget).length) config.budgetByMonth = budget;

  const opening = one('CASH_OPENING_BALANCE');
  const cash = opening ? num(opening) : sum('CASH_BANK_BALANCE');
  const cf = {};
  if (cash !== null) cf.openingCash = cash;
  if (one('CASH_WEEKLY_DISBURSEMENTS')) cf.weeklyOutflows = num(one('CASH_WEEKLY_DISBURSEMENTS'));
  if (one('COLLECTION_INSURANCE_CURVE')) cf.insuranceCollectionCurve = one('COLLECTION_INSURANCE_CURVE').value_json;
  if (one('COLLECTION_PATIENT_CURVE')) cf.patientCollectionCurve = one('COLLECTION_PATIENT_CURVE').value_json;
  if (one('COLLECTION_SCHEDULED_CASE_LAG_WEEKS')) cf.scheduledCaseLagWeeks = num(one('COLLECTION_SCHEDULED_CASE_LAG_WEEKS'));
  if (Object.keys(cf).length) config.cashFlow13 = { ...cf, source: 'APPROVED_INPUT' };

  const pf = {
    revenueGrowthPct: byYear('FORECAST_REVENUE_GROWTH_PCT'), opexGrowthPct: byYear('FORECAST_OPEX_GROWTH_PCT'),
    directCostPctOfRevenue: byYear('FORECAST_DIRECT_COST_PCT'), capex: byYear('CAPEX_PLANNED'),
    workingCapitalPctOfRevenue: one('FORECAST_WORKING_CAPITAL_PCT') ? num(one('FORECAST_WORKING_CAPITAL_PCT')) : undefined,
    taxRatePct: one('TAX_RATE_PCT') ? num(one('TAX_RATE_PCT')) : undefined,
  };
  if (of('VOLUME_PAYER_MIX_PCT').length) pf.payerMixPct = Object.fromEntries(of('VOLUME_PAYER_MIX_PCT').map((r) => [r.label, num(r)]));
  if (of('VOLUME_SURGEON_CASES').length) {
    // Latest approved month per surgeon (label) = planned monthly cases.
    const bySurgeon = {};
    of('VOLUME_SURGEON_CASES').forEach((r) => { const cur = bySurgeon[r.label]; if (!cur || String(r.period_start) > String(cur.period_start)) bySurgeon[r.label] = r; });
    pf.surgeonMonthlyCases = Object.fromEntries(Object.entries(bySurgeon).map(([k, r]) => [k, num(r)]));
  }
  const interestMonths = of('DEBT_INTEREST_EXPENSE').filter((r) => r.period_start).sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
  if (interestMonths.length) pf.annualInterestExpense = Math.round(num(interestMonths[0]) * 12 * 100) / 100;
  Object.keys(pf).forEach((k) => pf[k] === undefined && delete pf[k]);
  if (Object.keys(pf).length) config.proForma = { ...pf, source: 'APPROVED_INPUT' };

  const rates = of('VALUATION_DISCOUNT_RATE_PCT').map(num).sort((a, b) => a - b);
  const multiples = of('VALUATION_EXIT_MULTIPLE').map(num).sort((a, b) => a - b);
  const g = one('VALUATION_TERMINAL_GROWTH_PCT');
  const v = {};
  if (rates.length) v.discountRatesPct = rates;
  if (g) v.terminal = { method: 'GORDON', growthPct: num(g) };
  else if (multiples.length) v.terminal = { method: 'EXIT_MULTIPLE', multiple: multiples[Math.floor(multiples.length / 2)] };
  if (multiples.length) v.ebitdaMultiples = multiples;
  const debt = sum('DEBT_OUTSTANDING');
  if (debt !== null) v.debt = debt;
  if (cash !== null) v.cash = cash;
  const adj = Object.fromEntries(of('VALUATION_SCENARIO_ADJUSTMENT_PCT').map((r) => [String(r.label).toUpperCase(), num(r)]));
  if (Object.keys(adj).length) v.scenarioAdjustmentsPct = adj;
  if (Object.keys(v).length) config.valuation = { ...v, source: 'APPROVED_INPUT' };

  const loans = of('DEBT_SCHEDULE').map((r) => r.value_json).filter(Boolean);
  if (loans.length) {
    const principals = loans.map((l) => l.principal).filter((p) => p !== null && p !== undefined && Number.isFinite(Number(p)));
    config.debt = {
      principal: principals.length ? Math.round(principals.reduce((a, p) => a + Number(p), 0) * 100) / 100 : null,
      payments: loans.flatMap((l) => (Array.isArray(l.payments) ? l.payments : [])),
    };
  }
  const capex = {};
  of('CAPEX_ACTUAL').filter((r) => r.period_start).forEach((r) => {
    const m = mk(r.period_start);
    capex[m] = Math.round(((capex[m] || 0) + num(r)) * 100) / 100;
  });
  if (Object.keys(capex).length) config.capexByMonth = capex;

  const ops = {};
  [['OPS_PLANNED_ROOM_HOURS_PER_DAY', 'plannedRoomHoursPerDay'], ['OPS_PLANNED_OPERATING_DAYS_PER_WEEK', 'plannedOperatingDaysPerWeek'],
    ['OPS_PRIME_TIME_START_HOUR', 'primeTimeStartHour'], ['OPS_PRIME_TIME_END_HOUR', 'primeTimeEndHour'], ['OPS_MAX_CASES_PER_ROOM_DAY', 'maxCasesPerRoomDay']]
    .forEach(([key, f]) => { const r = of(key).find((x) => !x.label) || one(key); if (r) ops[f] = num(r); });
  if (of('OPS_TURNOVER_MINUTES').length) ops.turnoverMinutesByRoom = Object.fromEntries(of('OPS_TURNOVER_MINUTES').map((r) => [r.label || '*', num(r)]));
  if (of('OPS_STAFFED_FTE').length) ops.staffedFteByRole = Object.fromEntries(of('OPS_STAFFED_FTE').map((r) => [r.label || '*', num(r)]));
  if (Object.keys(ops).length) config.opsAssumptions = ops;

  const lineage = approved.map((r) => ({
    key: r.input_key, label: r.label || '',
    period: r.period_start ? `${r.period_start}..${r.period_end}` : (r.forecast_year ? `Year ${r.forecast_year}` : String(r.effective_date)),
    value: r.value_json ?? num(r), classification: r.classification, source: r.source, sourceReference: r.source_reference || null,
    version: r.version, approvedAt: r.approved_at, id: r.id,
  }));
  return { config, lineage };
}
