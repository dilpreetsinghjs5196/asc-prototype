// Review of financial settings previously kept only in this browser. Builds CANDIDATE rows for a
// finance user to inspect, correct, select and explicitly import. Nothing is uploaded automatically,
// zero values ("not set") are skipped, and amounts with no single catalogue category are flagged
// so the user must choose one. Every imported row is a DRAFT that still needs approval.
const LEGACY_OPEX_PREFIX = 'asc_facility_opex_config_';
const REPORT_CENTER_PREFIX = 'ascanalyst.reportCenter.inputs.';
const LEGACY_OPS_PREFIX = 'ascanalyst.reportCenter.operationalInputs.';

const given = (x) => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x)) && Number(x) !== 0;

/** Candidates from the two browser stores for one facility. storage = window.localStorage (injectable). */
export function reviewLocalSettings(storage, facilityId, { today }) {
  const read = (k) => { try { return JSON.parse(storage?.getItem(k) || 'null'); } catch { return null; } };
  const month = `${today.slice(0, 7)}-01`;
  const c = [];
  const add = (origin, field, value, input, note) => c.push({ origin, field, value, input, note, needsCategory: !input.input_key });

  const legacy = read(`${LEGACY_OPEX_PREFIX}${facilityId || 'default'}`) || {};
  const [yy, mm] = today.split('-').map(Number);
  const monthEnd = `${today.slice(0, 7)}-${String(new Date(Date.UTC(yy, mm, 0)).getUTCDate()).padStart(2, '0')}`;
  const m = { effective_date: month, period_start: month, period_end: monthEnd };
  if (given(legacy.monthlyRent)) add('Facility baseline inputs', 'monthlyRent', legacy.monthlyRent, { ...m, input_key: 'OPEX_RENT', value_numeric: Number(legacy.monthlyRent) });
  if (given(legacy.monthlyFixedOpex)) add('Facility baseline inputs', 'monthlyFixedOpex', legacy.monthlyFixedOpex, { ...m, input_key: null, value_numeric: Number(legacy.monthlyFixedOpex) }, 'Fixed opex total: choose the GL category (payroll, utilities, insurance, administrative, other) or split it.');
  if (given(legacy.monthlyDepAmort)) add('Facility baseline inputs', 'monthlyDepAmort', legacy.monthlyDepAmort, { ...m, input_key: null, value_numeric: Number(legacy.monthlyDepAmort) }, 'Depreciation is excluded from EBITDA; import only if it belongs in an equipment expense line.');
  if (given(legacy.openingCashBalance)) add('Facility baseline inputs', 'openingCashBalance', legacy.openingCashBalance, { input_key: 'CASH_OPENING_BALANCE', effective_date: today, value_numeric: Number(legacy.openingCashBalance) }, 'Confirm the balance date; a stale balance misstates liquidity.');
  ['budgetNpr', 'budgetDirectCost'].forEach((f) => {
    if (given(legacy[f])) add('Facility baseline inputs', f, legacy[f], { ...m, input_key: f === 'budgetNpr' ? 'BUDGET_RECOGNIZED_REVENUE' : 'BUDGET_DIRECT_CLINICAL_COST', value_numeric: Number(legacy[f]) }, 'Confirm the budget month.');
  });

  const rc = read(`${REPORT_CENTER_PREFIX}${facilityId || 'none'}`) || {};
  if (given(rc.monthlyOperatingExpenses)) add('Report Center inputs', 'monthlyOperatingExpenses', rc.monthlyOperatingExpenses, { ...m, input_key: null, value_numeric: Number(rc.monthlyOperatingExpenses) }, 'Total opex: choose the GL category or split it.');
  const mb = rc.monthlyBudget || {};
  [['recognizedRevenue', 'BUDGET_RECOGNIZED_REVENUE'], ['directClinicalCost', 'BUDGET_DIRECT_CLINICAL_COST'], ['operatingExpenses', 'BUDGET_OPERATING_EXPENSES']]
    .forEach(([f, key]) => given(mb[f]) && add('Report Center inputs', `monthlyBudget.${f}`, mb[f], { ...m, input_key: key, value_numeric: Number(mb[f]) }));
  const cf = rc.cashFlow13 || {};
  if (given(cf.openingCash)) add('Report Center inputs', 'cashFlow13.openingCash', cf.openingCash, { input_key: 'CASH_OPENING_BALANCE', effective_date: today, value_numeric: Number(cf.openingCash) });
  if (given(cf.weeklyOutflows)) add('Report Center inputs', 'cashFlow13.weeklyOutflows', cf.weeklyOutflows, { input_key: 'CASH_WEEKLY_DISBURSEMENTS', effective_date: today, value_numeric: Number(cf.weeklyOutflows), classification: 'ASSUMPTION' });
  if (given(cf.scheduledCaseLagWeeks)) add('Report Center inputs', 'cashFlow13.scheduledCaseLagWeeks', cf.scheduledCaseLagWeeks, { input_key: 'COLLECTION_SCHEDULED_CASE_LAG_WEEKS', effective_date: today, value_numeric: Number(cf.scheduledCaseLagWeeks), classification: 'ASSUMPTION' });
  const pf = rc.proForma || {};
  [['revenueGrowthPct', 'FORECAST_REVENUE_GROWTH_PCT'], ['opexGrowthPct', 'FORECAST_OPEX_GROWTH_PCT'], ['capex', 'CAPEX_PLANNED']].forEach(([f, key]) => {
    const arr = Array.isArray(pf[f]) ? pf[f] : (pf[f] !== undefined ? Array(5).fill(pf[f]) : []);
    arr.slice(0, 5).forEach((x, i) => x !== null && x !== '' && Number.isFinite(Number(x)) && add('Report Center inputs', `proForma.${f}[${i + 1}]`, x, { input_key: key, effective_date: today, forecast_year: i + 1, value_numeric: Number(x), classification: 'ASSUMPTION' }));
  });
  [['workingCapitalPctOfRevenue', 'FORECAST_WORKING_CAPITAL_PCT'], ['taxRatePct', 'TAX_RATE_PCT']].forEach(([f, key]) => given(pf[f]) && add('Report Center inputs', `proForma.${f}`, pf[f], { input_key: key, effective_date: today, value_numeric: Number(pf[f]), classification: 'ASSUMPTION' }));
  const v = rc.valuation || {};
  (v.discountRatesPct || []).forEach((x) => add('Report Center inputs', 'valuation.discountRatesPct', x, { input_key: 'VALUATION_DISCOUNT_RATE_PCT', label: `${x}%`, effective_date: today, value_numeric: Number(x), classification: 'ASSUMPTION' }));
  (v.ebitdaMultiples || []).forEach((x) => add('Report Center inputs', 'valuation.ebitdaMultiples', x, { input_key: 'VALUATION_EXIT_MULTIPLE', label: `${x}x`, effective_date: today, value_numeric: Number(x), classification: 'ASSUMPTION' }));
  if (v.terminal?.method === 'GORDON' && given(v.terminal.growthPct)) add('Report Center inputs', 'valuation.terminal.growthPct', v.terminal.growthPct, { input_key: 'VALUATION_TERMINAL_GROWTH_PCT', effective_date: today, value_numeric: Number(v.terminal.growthPct), classification: 'ASSUMPTION' });
  if (given(v.debt)) add('Report Center inputs', 'valuation.debt', v.debt, { input_key: 'DEBT_OUTSTANDING', effective_date: today, value_numeric: Number(v.debt) }, 'Confirm against the loan statement and its date.');

  // Retired browser-only operational store (pre-184). Planned room hours become a planning ASSUMPTION
  // candidate; a browser block schedule is not imported: actual blocks belong in the facility's
  // OR block schedule (or_block_definitions), entered by an operations user.
  const ops = read(`${LEGACY_OPS_PREFIX}${facilityId || 'none'}`) || {};
  if (given(ops.roomHoursPerDay)) add('Report Center operational inputs (retired)', 'roomHoursPerDay', ops.roomHoursPerDay, { input_key: 'OPS_PLANNED_ROOM_HOURS_PER_DAY', effective_date: today, value_numeric: Number(ops.roomHoursPerDay), classification: 'ASSUMPTION' }, 'Planning assumption only; actual staffed hours come from the room staffing schedule.');
  if (Array.isArray(ops.blockSchedule) && ops.blockSchedule.length) add('Report Center operational inputs (retired)', 'blockSchedule', `${ops.blockSchedule.length} block row(s)`, { input_key: null, effective_date: today }, 'Not importable here: enter blocks in the facility OR block schedule.');

  return c.map((x, i) => ({ ...x, id: i + 1, input: { ...x.input, source: 'BROWSER_LOCAL_REVIEWED', source_reference: `Browser setting ${x.field}` } }));
}
