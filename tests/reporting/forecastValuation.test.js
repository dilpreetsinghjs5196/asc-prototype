// Phase 3 §6: PR-24 / PR-25 scenarios, annual values, FCFF consistency and guards (synthetic data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/reporting/generateReport.js';
import { scenarioAssumptions } from '../../src/reporting/forecast/proForma.js';
import { computeValuation, annualValueSchedule } from '../../src/reporting/forecast/valuation.js';
import { toCents } from './_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const CASES = reportCases();
const YEAR = { type: 'ANNUAL', anchorDate: AS_OF };
const CFG = { ...CONFIG, ...FORECAST_CONFIG };
const gen = (id, config = CFG) => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: YEAR, config });
const sec = (d, id) => d.sections.find((s) => s.id === id);
const kv = (d, id) => d.kpis.find((x) => x.id === id).value;

test('scenarios: each uses its own approved adjustment; ordering conservative < base < optimistic', () => {
  const rows = sec(gen('PR-24'), 'scenarios').rows;
  assert.deepEqual(rows.map((r) => [r.scenario, r.growth_adjustment_pts]), [['CONSERVATIVE', -2], ['BASE', 0], ['OPTIMISTIC', 1.5]]);
  assert.ok(rows[0].year5_revenue < rows[1].year5_revenue && rows[1].year5_revenue < rows[2].year5_revenue);
  assert.deepEqual(scenarioAssumptions({ revenueGrowthPct: [6, 5, 5, 4, 4] }, 'CONSERVATIVE', { CONSERVATIVE: -2 }).revenueGrowthPct, [4, 3, 3, 2, 2]);
});

test('scenario without an approved adjustment is not projected (never guessed)', () => {
  const cfg = { ...CFG, valuation: { ...CFG.valuation, scenarioAdjustmentsPct: { CONSERVATIVE: -2 } } };
  const d = gen('PR-24', cfg);
  const opt = sec(d, 'scenarios').rows.find((r) => r.scenario === 'OPTIMISTIC');
  assert.deepEqual([opt.status, opt.year5_revenue], ['NOT PROVIDED', null]);
  assert.ok(d.missingData.some((m) => m.metric.startsWith('OPTIMISTIC')));
  assert.ok(!sec(gen('PR-25', cfg), 'scenarioValues').rows.some((r) => r.scenario === 'OPTIMISTIC'));
});

test('annual value schedule: year 0 equals DCF enterprise value; equity only at valuation date; debt deducted once', () => {
  const v = gen('PR-25');
  const rows = sec(v, 'annualValue').rows;
  assert.equal(rows.length, 6);
  assert.equal(toCents(rows[0].enterprise_value), toCents(kv(v, 'enterpriseValue_10')));
  assert.equal(toCents(rows[0].equity_value), toCents(kv(v, 'enterpriseValue_10')) - toCents(1800000) + toCents(750000));
  assert.ok(rows.slice(1).every((r) => r.equity_value === null));
  const base = sec(v, 'scenarioValues').rows.filter((r) => r.scenario === 'BASE');
  assert.deepEqual(base.map((r) => r.enterprise_value), [kv(v, 'enterpriseValue_10'), kv(v, 'enterpriseValue_15')]);
});

test('roll-forward identity: V_t = (V_{t-1}) * (1+r) - FCF_t', () => {
  const years = [{ year: 'base', basis: 'ACTUAL', ebitda: 100 }, ...[10, 12, 14, 16, 18].map((f, i) => ({ year: String(2027 + i), basis: 'PROJECTED', fcf: f, ebitda: 50 }))];
  const s = annualValueSchedule({ years, ratePct: 10, terminal: { method: 'GORDON', growthPct: 2 }, debt: 0, cash: 0 });
  for (let t = 1; t < s.length; t += 1) assert.ok(Math.abs(s[t].enterprise_value - (s[t - 1].enterprise_value * 1.1 - s[t].fcf)) < 0.05, `t=${t}`);
  assert.equal(s[0].enterprise_value, computeValuation({ years, discountRatesPct: [10], terminal: { method: 'GORDON', growthPct: 2 }, debt: 0, cash: 0 }).scenarios[0].enterpriseValue);
});

test('negative EBITDA: no EV/EBITDA values, warning shown, no positive value created', () => {
  const cfg = { ...CFG, monthlyOperatingExpenses: 1e9 };
  const v = gen('PR-25', cfg);
  assert.deepEqual(sec(v, 'snapshots').rows, []);
  assert.ok(sec(v, 'dcf').rows.every((r) => r.implied_ev_ebitda === null));
  assert.ok(v.dataQuality.some((q) => q.code === 'EV_EBITDA_NOT_MEANINGFUL'));
  assert.ok(sec(v, 'dcf').rows.every((r) => r.enterprise_value === null || r.enterprise_value <= 0));
});

test('missing inputs: valuation unavailable, nothing positive invented', () => {
  const v = gen('PR-25', {});
  assert.equal(v.completeness, 'UNAVAILABLE');
  assert.ok(v.kpis.every((x) => x.value === null));
  assert.deepEqual(sec(v, 'annualValue').rows, []);
  assert.deepEqual(sec(v, 'snapshots').rows, []);
});

test('surgeon forecast: base revenue reconciles to the pro forma base year; payer shares sum to 100', () => {
  const d = gen('PR-24');
  const base = sec(d, 'annual').rows[0].revenue;
  const surg = sec(d, 'surgeonForecast').rows;
  assert.equal(surg.reduce((a, r) => a + toCents(r.base_revenue), 0), toCents(base));
  const pay = sec(d, 'payerMix').rows;
  assert.equal(pay.reduce((a, r) => a + toCents(r.base_revenue), 0), toCents(base));
  assert.ok(Math.abs(pay.reduce((a, r) => a + r.base_share_pct, 0) - 100) < 0.05);
  assert.ok(pay.every((r) => r.planned_share_pct === null), 'no payer mix approved -> blank, not assumed');
});

test('scope and method are disclosed: surgery center, not the software business; FCFF before interest', () => {
  const v = gen('PR-25');
  assert.ok(v.assumptions.some((a) => a.value === 'SURGERY_CENTER' && /not a valuation of ASCANALYST/.test(a.display)));
  assert.ok(/FCFF/.test(sec(v, 'dcf').note) && /deducted once/.test(sec(v, 'dcf').note));
  const fin = sec(gen('PR-24'), 'financing').rows;
  assert.equal(fin.find((r) => /Annual interest/.test(r.item)).basis, 'UNAVAILABLE');
});

test('approved payer mix, surgeon volume and interest inputs map to the pro forma', async () => {
  const { toReportConfig } = await import('../../src/reporting/inputs/toReportConfig.js');
  const r = (input_key, value_numeric, x = {}) => ({ input_key, value_numeric, status: 'APPROVED', effective_date: '2026-10-01', version: 1, label: '', ...x });
  const { config } = toReportConfig([
    r('VOLUME_PAYER_MIX_PCT', 40, { label: 'Synthetic Payer A' }), r('VOLUME_PAYER_MIX_PCT', 60, { label: 'Synthetic Payer B' }),
    r('VOLUME_SURGEON_CASES', 30, { label: 'Dr. Synthetic', period_start: '2026-10-01' }), r('VOLUME_SURGEON_CASES', 35, { label: 'Dr. Synthetic', period_start: '2026-11-01', effective_date: '2026-11-01' }),
    r('DEBT_INTEREST_EXPENSE', 9000, { period_start: '2026-11-01', effective_date: '2026-11-01' }),
  ], { asOf: '2026-11-30' });
  assert.deepEqual(config.proForma.payerMixPct, { 'Synthetic Payer A': 40, 'Synthetic Payer B': 60 });
  assert.deepEqual(config.proForma.surgeonMonthlyCases, { 'Dr. Synthetic': 35 });
  assert.equal(config.proForma.annualInterestExpense, 108000);
});
