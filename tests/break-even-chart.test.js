// Break-even model + chart geometry (synthetic inputs only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeBreakEvenModel } from '../src/utils/financialMetricEngine.js';
import { buildBreakEvenChart } from '../src/utils/breakEvenChart.js';

test('break-even volume/revenue derive from revenue, variable cost and fixed OpEx', () => {
  const m = computeBreakEvenModel({ revenuePerCase: 3000, variableCostPerCase: 1800, fixedOpex: 120000, actualCases: 150 });
  assert.equal(m.contributionPerCase, 1200);
  assert.equal(m.contributionMarginRatioPct, 40);
  assert.equal(m.breakEvenCases, 100);
  assert.equal(m.breakEvenRevenue, 300000);
  assert.equal(m.marginOfSafetyCases, 50);
  assert.equal(m.marginOfSafetyPct, 33.33);
  assert.equal(m.unavailableReason, null);
});

test('break-even rounds up to whole cases', () => {
  assert.equal(computeBreakEvenModel({ revenuePerCase: 1000, variableCostPerCase: 700, fixedOpex: 1000 }).breakEvenCases, 4);
});

test('break-even is unavailable rather than fabricated', () => {
  assert.equal(computeBreakEvenModel({ revenuePerCase: 0, variableCostPerCase: 0, fixedOpex: 1000 }).unavailableReason, 'NO_CASE_REVENUE');
  assert.equal(computeBreakEvenModel({ revenuePerCase: 1000, variableCostPerCase: 400, fixedOpex: 0 }).unavailableReason, 'FIXED_OPEX_NOT_CONFIGURED');
  const neg = computeBreakEvenModel({ revenuePerCase: 1000, variableCostPerCase: 1100, fixedOpex: 5000 });
  assert.equal(neg.unavailableReason, 'NON_POSITIVE_CONTRIBUTION');
  assert.equal(neg.breakEvenCases, null);
  assert.equal(buildBreakEvenChart(neg).available, false);
});

test('chart geometry: lines intersect at the break-even point', () => {
  const m = computeBreakEvenModel({ revenuePerCase: 3000, variableCostPerCase: 1800, fixedOpex: 120000, actualCases: 150 });
  const c = buildBreakEvenChart(m);
  assert.equal(c.available, true);
  const yAt = (line, x) => line[0].y + ((line[1].y - line[0].y) * (x - line[0].x)) / (line[1].x - line[0].x);
  const x = c.breakEvenPoint.x;
  assert.ok(Math.abs(yAt(c.revenueLine, x) - yAt(c.totalCostLine, x)) < 0.5);
  assert.ok(c.profitZone, 'actual volume above break-even shows profit zone');
  assert.ok(c.maxCases >= 150);
});

test('BreakEvenView no longer hardcodes the illustrative $240k / 120-case chart', () => {
  const src = fs.readFileSync(new URL('../src/components/BreakEvenView.jsx', import.meta.url), 'utf8');
  assert.ok(!src.includes('Break-Even: 120 Cases ($575k)'));
  assert.ok(!src.includes('Fixed Overhead: $240k'));
  assert.ok(!src.includes('$240,000.00'));
  assert.ok(src.includes('computeBreakEvenModel('));
  assert.ok(src.includes('buildBreakEvenChart('));
});
