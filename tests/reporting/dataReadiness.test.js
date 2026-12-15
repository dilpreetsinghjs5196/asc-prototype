import test from 'node:test';
import assert from 'node:assert/strict';
import {
  READINESS_GROUPS,
  buildDataReadinessSummary,
  computeEffectiveReportStatus,
} from '../../src/reporting/center/dataReadiness.js';
import { getReportById } from '../../src/reporting/registry/reportRegistry.js';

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

test('computeEffectiveReportStatus automatically promotes report availability when approved inputs satisfy CONFIG_REQUIRED', () => {
  const breakEven = getReportById('PR-21');
  assert.equal(breakEven.implementationStatus, 'REQUIRES_ADDITIONAL_DATA');
  assert.equal(computeEffectiveReportStatus(breakEven, { finConfig: {} }), 'REQUIRES_ADDITIONAL_DATA');

  const promoted = computeEffectiveReportStatus(breakEven, {
    finConfig: { opexByMonth: { '2026-11': { total: 100000 } } },
  });
  assert.equal(promoted, 'AVAILABLE');

  // Reports with NOT_CAPTURED external GL lines (PR-19) stay PARTIALLY_AVAILABLE even when OpEx is approved
  const pnl = getReportById('PR-19');
  assert.equal(computeEffectiveReportStatus(pnl, {
    finConfig: { opexByMonth: { '2026-11': { total: 100000 } } },
  }), 'PARTIALLY_AVAILABLE');
});
