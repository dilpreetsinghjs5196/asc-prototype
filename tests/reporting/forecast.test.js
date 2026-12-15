import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeProForma } from '../../src/reporting/forecast/proForma.js';
import { computeValuation, terminalValue } from '../../src/reporting/forecast/valuation.js';

const BASE = { revenue: 1000000, directCost: 300000, opex: 400000, startYear: 2027 };
const FULL = { revenueGrowthPct: 10, opexGrowthPct: 0, capex: 50000, workingCapitalPctOfRevenue: 10, taxRatePct: 20 };

test('pro forma: hand-checked year 1', () => {
  const { years, missing, completeness } = computeProForma(BASE, FULL);
  assert.deepEqual(missing, []);
  assert.equal(completeness, 'ASSUMPTION_BASED');
  const y1 = years[1];
  assert.equal(y1.revenue, 1100000);
  assert.equal(y1.directCost, 330000); // historical 30% ratio
  assert.equal(y1.opex, 400000);
  assert.equal(y1.ebitda, 370000);
  assert.equal(y1.taxes, 74000);
  assert.equal(y1.deltaWc, 10000); // 10% of (1.1M - 1.0M)
  assert.equal(y1.fcf, 370000 - 74000 - 50000 - 10000);
  assert.equal(years[0].basis, 'ACTUAL');
  assert.ok(years.slice(1).every((y) => y.basis === 'PROJECTED'));
});

test('pro forma: missing assumptions make dependent lines null, never defaults', () => {
  const r = computeProForma(BASE, { revenueGrowthPct: 5 });
  assert.ok(r.years[1].revenue > 0);
  assert.equal(r.years[1].ebitda, null);
  assert.equal(r.years[1].fcf, null);
  assert.equal(r.completeness, 'PARTIAL');
  assert.ok(r.missing.some((m) => m.includes('Operating expense growth')));
  assert.equal(computeProForma(BASE, {}).completeness, 'UNAVAILABLE');
  const row = computeProForma(BASE, {}).assumptionRows.find((a) => a.assumption.startsWith('Revenue growth'));
  assert.equal(row.value, 'NOT PROVIDED');
});

test('valuation: DCF math, EV vs equity, 10% and 15% scenarios', () => {
  const years = [{ basis: 'ACTUAL', ebitda: 300000 }, ...[1, 2, 3, 4, 5].map(() => ({ basis: 'PROJECTED', fcf: 100000, ebitda: 200000 }))];
  const { scenarios, missing } = computeValuation({ years, discountRatesPct: [10, 15], terminal: { method: 'GORDON', growthPct: 2 }, debt: 50000, cash: 20000 });
  assert.deepEqual(missing, []);
  const s10 = scenarios[0];
  const annuity = [1, 2, 3, 4, 5].reduce((a, t) => a + 100000 / 1.1 ** t, 0);
  const tv = (100000 * 1.02) / (0.10 - 0.02);
  assert.equal(s10.pvFcf, Math.round(annuity * 100) / 100);
  assert.equal(s10.terminalValue, Math.round(tv * 100) / 100);
  assert.equal(s10.enterpriseValue, Math.round((annuity + tv / 1.1 ** 5) * 100) / 100);
  assert.equal(s10.equityValue, Math.round((s10.enterpriseValue - 50000 + 20000) * 100) / 100);
  assert.ok(scenarios[1].enterpriseValue < s10.enterpriseValue, 'higher rate, lower value');
});

test('valuation: unavailable without inputs; Gordon undefined when r <= g', () => {
  const years = [{ basis: 'ACTUAL' }, ...[1, 2, 3, 4, 5].map(() => ({ basis: 'PROJECTED', fcf: null, ebitda: null }))];
  const r = computeValuation({ years, terminal: null });
  assert.ok(r.missing.length >= 3);
  assert.ok(r.scenarios.every((s) => s.enterpriseValue === null));
  assert.equal(terminalValue({ method: 'GORDON', growthPct: 12 }, { lastFcf: 1, ratePct: 10 }), null);
  assert.equal(terminalValue({ method: 'EXIT_MULTIPLE', multiple: 7 }, { lastEbitda: 100, ratePct: 10 }), 700);
});
