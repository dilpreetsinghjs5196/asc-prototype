// Phase 3: financial input adapter, import validation, local-settings review and service (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toReportConfig } from '../../src/reporting/inputs/toReportConfig.js';
import { validateImport, parseCsv, suggestMapping } from '../../src/reporting/inputs/importParser.js';
import { reviewLocalSettings } from '../../src/reporting/inputs/localSettingsReview.js';
import { setFinancialInputClient, loadReportConfig, saveInput } from '../../src/reporting/inputs/financialInputService.js';
import { opexForPeriod, byMonthForPeriod } from '../../src/reporting/providers/common.js';
import { computeProForma } from '../../src/reporting/forecast/proForma.js';

let seq = 0;
const row = (input_key, value_numeric, extra = {}) => ({
  id: `id${seq += 1}`, input_key, value_numeric, status: 'APPROVED', version: 1, effective_date: '2026-10-01', classification: 'ACTUAL', source: 'GENERAL_LEDGER', ...extra,
});
const month = (m) => ({ period_start: `2026-${m}-01`, period_end: `2026-${m}-${m === '11' ? '30' : '31'}`, effective_date: `2026-${m}-01` });

test('opex: approved categories sum by month; a month without inputs stays unavailable', () => {
  const { config, lineage } = toReportConfig([
    row('OPEX_RENT', 40000, month('10')), row('OPEX_PAYROLL', 100000, month('10')), row('OPEX_RENT', 40000, month('11')),
    row('OPEX_VARIABLE_PCT_OF_REVENUE', 3, { classification: 'ASSUMPTION' }), // not a USD opex line
    row('OPEX_UTILITIES', 999, { ...month('10'), status: 'PENDING_APPROVAL' }), // not approved -> ignored
  ], { asOf: '2026-12-14' });
  assert.deepEqual(config.opexByMonth, { '2026-10': 140000, '2026-11': 40000 });
  assert.equal(opexForPeriod(config, { start: '2026-10-01', end: '2026-10-31' }), 140000);
  assert.equal(opexForPeriod(config, { start: '2026-11-16', end: '2026-12-15' }), null, 'December has no approved opex');
  assert.equal(lineage.length, 4);
  assert.ok(lineage.every((l) => l.source && l.classification));
});

test('as-of: inputs effective after the report date are not used', () => {
  const { config } = toReportConfig([row('CASH_OPENING_BALANCE', 500000, { effective_date: '2026-12-20' })], { asOf: '2026-12-14' });
  assert.equal(config.cashFlow13, undefined);
});

test('cash, debt, valuation and forecast map to provider shapes; nothing defaulted', () => {
  const a = { classification: 'ASSUMPTION' };
  const { config } = toReportConfig([
    row('CASH_BANK_BALANCE', 300000, { label: 'Operating' }), row('CASH_BANK_BALANCE', 50000, { label: 'Payroll' }),
    row('DEBT_OUTSTANDING', 1200000, { label: 'Bank A' }), row('DEBT_OUTSTANDING', 300000, { label: 'Equipment lender' }),
    row('VALUATION_DISCOUNT_RATE_PCT', 15, a), row('VALUATION_DISCOUNT_RATE_PCT', 10, { ...a, label: 'low' }), row('VALUATION_EXIT_MULTIPLE', 7, a),
    ...[1, 2, 3].map((y) => row('FORECAST_REVENUE_GROWTH_PCT', 4, { ...a, forecast_year: y })),
  ], { asOf: '2026-12-14' });
  assert.equal(config.cashFlow13.openingCash, 350000);
  assert.equal(config.valuation.debt, 1500000);
  assert.equal(config.valuation.cash, 350000);
  assert.deepEqual(config.valuation.discountRatesPct, [10, 15]);
  assert.deepEqual(config.valuation.terminal, { method: 'EXIT_MULTIPLE', multiple: 7 });
  assert.deepEqual(config.proForma.revenueGrowthPct, [4, 4, 4, null, null], 'years 4-5 missing stay missing');
  assert.equal(config.proForma.taxRatePct, undefined);
  const pf = computeProForma({ revenue: 1e6, directCost: 3e5, opex: 4e5, startYear: 2027 }, config.proForma);
  assert.ok(pf.missing.some((m) => /Revenue growth/.test(m)), 'incomplete growth series is reported missing, not filled');
});

test('budget by month feeds period budgets exactly', () => {
  const { config } = toReportConfig([row('BUDGET_RECOGNIZED_REVENUE', 310000, month('10'))], { asOf: '2026-12-14' });
  assert.equal(byMonthForPeriod({ '2026-10': 310000 }, { start: '2026-10-01', end: '2026-10-10' }), 100000);
  assert.deepEqual(config.budgetByMonth, { '2026-10': { recognizedRevenue: 310000 } });
});

test('import validation: mapping, money parsing, ACTUAL forecast refused, in-file duplicates', () => {
  const { headers, records } = parseCsv('﻿Key,Description,Amount,Effective Date,Period Start,Basis,Year\r\n'
    + 'OPEX_RENT,Main,"$42,000.00",11/01/2026,2026-11-01,ACTUAL,\r\n'
    + 'OPEX_RENT,Main,41000,2026-11-01,2026-11-01,ACTUAL,\r\n'
    + 'FORECAST_REVENUE_GROWTH_PCT,,5,2026-12-01,,ACTUAL,1\r\n'
    + 'OPEX_UTILITIES,,(1500),2026-11-01,2026-11-02,ACTUAL,\r\n'
    + 'NOPE,,1,2026-11-01,,ACTUAL,\r\n');
  const mapping = suggestMapping(headers);
  assert.equal(mapping.Amount, 'value_numeric');
  assert.equal(mapping.Basis, 'classification');
  const v = validateImport(records, mapping);
  assert.equal(v.rows.length, 1);
  assert.deepEqual([v.rows[0].value_numeric, v.rows[0].effective_date, v.rows[0].period_end], [42000, '2026-11-01', '2026-11-30']);
  assert.deepEqual(v.duplicates, [2]);
  assert.deepEqual(v.errors.map((e) => e.row), [2, 3, 4, 5]);
  assert.match(v.errors.find((e) => e.row === 3).message, /must be ASSUMPTION/);
  assert.match(v.errors.find((e) => e.row === 4).message, /must start on the 1st|last day/);
});

test('local settings review proposes candidates only, skips zero values, flags uncategorised totals', () => {
  const store = new Map([
    ['asc_facility_opex_config_F1', JSON.stringify({ monthlyRent: 30000, monthlyFixedOpex: 90000, budgetCases: 0, openingCashBalance: 0 })],
    ['ascanalyst.reportCenter.inputs.F1', JSON.stringify({ proForma: { revenueGrowthPct: [5, 4] }, valuation: { debt: 0 } })],
  ]);
  const c = reviewLocalSettings({ getItem: (k) => store.get(k) ?? null }, 'F1', { today: '2026-12-14' });
  assert.deepEqual(c.map((x) => x.field), ['monthlyRent', 'monthlyFixedOpex', 'proForma.revenueGrowthPct[1]', 'proForma.revenueGrowthPct[2]']);
  assert.equal(c[1].needsCategory, true);
  assert.ok(c.every((x) => x.input.source === 'BROWSER_LOCAL_REVIEWED'));
  assert.deepEqual([c[0].input.period_start, c[0].input.period_end], ['2026-12-01', '2026-12-31']);
  assert.ok(c.filter((x) => x.input.forecast_year).every((x) => x.input.classification === 'ASSUMPTION'));
});

test('service: unreachable store yields an empty config (UNAVAILABLE), never stale browser values', async () => {
  setFinancialInputClient({ rpc: async () => ({ data: null, error: { message: 'relation does not exist' } }) });
  const r = await loadReportConfig('F1', { asOf: '2026-12-14' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.config, {});
  setFinancialInputClient({ rpc: async (name) => ({ data: name === 'fn_fin_input_save' ? { ok: false, reason: 'FINANCE_EDITOR_ROLE_REQUIRED' } : [row('OPEX_RENT', 1, month('10'))], error: null }) });
  assert.equal((await saveInput('F1', {})).reason, 'FINANCE_EDITOR_ROLE_REQUIRED');
  assert.deepEqual((await loadReportConfig('F1', { asOf: '2026-12-14' })).config.opexByMonth, { '2026-10': 1 });
  setFinancialInputClient(null);
});
