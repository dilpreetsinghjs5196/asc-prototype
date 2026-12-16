import test from 'node:test';
import assert from 'node:assert/strict';
import {
  READINESS_GROUPS,
  buildDataReadinessSummary,
  computeEffectiveReportStatus,
} from '../../src/reporting/center/dataReadiness.js';
import { getReportById, getReportRegistry } from '../../src/reporting/registry/reportRegistry.js';

test('Data Readiness Center covers all 13 required input groups and maps dependent reports', () => {
  assert.equal(READINESS_GROUPS.length, 13);
  const res = buildDataReadinessSummary({ asOf: '2026-11-15' });
  assert.equal(res.groups.length, 13);
  assert.ok(res.groups.every((g) => g.items.length >= 1), 'Every readiness group has at least 1 tracked input');

  const opex = res.items.find((i) => i.key === 'opex');
  assert.equal(opex.completion, 'MISSING');
  assert.deepEqual(opex.missingPeriods, ['2026-11', '2026-10', '2026-09']);
  assert.ok(opex.dependentCount >= 5, 'OpEx tracks dependent reports like PR-19, PR-45, PR-71');
  assert.equal(opex.targetScreen, 'financial_inputs');
});

test('Completing all configurable synthetic inputs updates readiness and promotes eligible reports without altering validationStatus', () => {
  const fullFinConfig = {
    opexByMonth: { '2026-11': { total: 100000 }, '2026-10': { total: 98000 }, '2026-09': { total: 97000 } },
    budgetByMonth: { '2026-11': { revenue: 300000 }, '2026-10': { revenue: 295000 }, '2026-09': { revenue: 290000 } },
    cashFlow13: { openingCash: 450000 },
    debt: { principal: 1000000, balance: 850000 },
    capexByMonth: { '2026-11': 12000, '2026-10': 0, '2026-09': 5000 },
    proForma: { revenueGrowthPct: 5, waccPct: 10 },
  };
  const fullOpsConfig = {
    operationalSource: { rooms: 4 },
    blockSchedule: [{ room: 'OR-1', day: 'Mon', minutes: 480 }],
  };
  const lineage = [
    { input_key: 'OPEX_MONTHLY', status: 'APPROVED' },
    { input_key: 'BUDGET_MONTHLY', status: 'APPROVED' },
    { input_key: 'CASH_BANK_BALANCE', status: 'APPROVED' },
    { input_key: 'DEBT_SCHEDULE', status: 'APPROVED' },
    { input_key: 'CAPEX_ACTUAL', status: 'APPROVED' },
    { input_key: 'PROFORMA_ASSUMPTIONS', status: 'APPROVED' },
  ];

  const summary = buildDataReadinessSummary({
    finConfig: fullFinConfig,
    finLineage: lineage,
    opsConfig: fullOpsConfig,
    asOf: '2026-11-15',
  });
  assert.equal(summary.summary.completeConfigurableInputs, summary.summary.configurableInputs);
  assert.equal(summary.summary.externalInputs, 7);

  // Verify eligible CONFIG_REQUIRED reports promote, while external-blocked stay partial/unavailable,
  // and validationStatus never changes to STAGING_VALIDATED or PRODUCTION_VERIFIED.
  const promotedIds = [];
  for (const r of getReportRegistry()) {
    const nextStatus = computeEffectiveReportStatus(r, { finConfig: fullFinConfig, opsConfig: fullOpsConfig });
    if (nextStatus !== r.implementationStatus && nextStatus === 'AVAILABLE') {
      promotedIds.push(r.reportId);
    }
    assert.ok(!['STAGING_VALIDATED', 'PRODUCTION_VERIFIED'].includes(r.validationStatus));
  }
  assert.ok(promotedIds.includes('PR-21'));
  assert.ok(promotedIds.includes('PR-20'));
  assert.ok(promotedIds.includes('PR-18'));
  assert.ok(promotedIds.includes('PR-71'));

  const pnl = getReportById('PR-19');
  assert.equal(computeEffectiveReportStatus(pnl, { finConfig: fullFinConfig, opsConfig: fullOpsConfig }), 'PARTIALLY_AVAILABLE');
});
