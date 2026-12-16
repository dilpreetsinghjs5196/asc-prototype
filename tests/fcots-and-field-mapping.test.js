// FCOTS calculation and live-mode field mapping regressions (synthetic data only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeFcots } from '../src/utils/financialMetricEngine.js';

const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('FCOTS uses the first scheduled case per room/day and recorded actual starts', () => {
  const r = computeFcots([
    { date: '2026-11-02', or_room: 'OR 1', start_time: '07:30', actual_start_time: '07:33' },
    { date: '2026-11-02', or_room: 'OR 1', start_time: '09:00', actual_start_time: '10:30' }, // not a first case
    { date: '2026-11-02', or_room: 'OR 2', start_time: '07:30', actual_start_time: '07:50' }, // late
    { date: '2026-11-03', or_room: 'OR 1', start_time: '07:30' }, // no actual -> excluded
    { date: '2026-11-03', or_room: 'OR 2', start_time: '07:00', actual_start_time: '06:55', status: 'Cancelled' },
  ]);
  assert.equal(r.firstCases, 3);
  assert.equal(r.eligibleFirstCases, 2);
  assert.equal(r.onTimeFirstCases, 1);
  assert.equal(r.pct, 50);
});

test('FCOTS is unavailable (null), not 100%, without actual timestamps', () => {
  const r = computeFcots([{ date: '2026-11-02', or_room: 'OR 1', start_time: '07:30' }]);
  assert.equal(r.pct, null);
  assert.equal(r.unavailableReason, 'NO_ACTUAL_START_TIMESTAMPS');
  const svc = read('services/liveCaseLogAnalyticsService.js');
  assert.ok(!/fcots_on_time(_rate)?_pct: 100,/.test(svc));
});

test('BookingAccuracy live mapper emits the camelCase fields its table and KPIs read', () => {
  const src = read('components/BookingAccuracyView.jsx');
  for (const k of ['durationVarianceMinutes:', 'accuracyStatus:', 'financialLaborImpact:', 'overallAccuracyRatePct:', 'historical20CaseMedianMinutes:', 'warningStatus:']) {
    assert.ok(src.includes(k), k);
  }
  assert.ok(!src.includes('s.actual_duration ?? scheduledMins'), 'missing actuals are not defaulted to scheduled');
});

test('CaseCompleteness live telemetry/gap keys match the JSX and staffing is evidence-based', () => {
  const src = read('components/CaseCompletenessView.jsx');
  for (const k of ['total_cases_scored:', 'avg_case_completeness_score:', 'billing_ready_pct:', 'cases_on_hold_count:', 'field_name: f', 'pillar_code:']) {
    assert.ok(src.includes(k), k);
  }
  assert.ok(!src.includes('staffing_score: 100,'));
});

test('BlockRelease live mapper emits table keys and does not invent reasons or lead times', () => {
  const src = read('components/BlockReleaseEventsView.jsx');
  for (const k of ['released_minutes:', 'lead_time_hours:', 'original_owner_name:', 'required_lead_hours:']) assert.ok(src.includes(k), k);
  assert.ok(!src.includes("release_reason_code: 'INSUFFICIENT_VOLUME'"));
  assert.ok(src.includes("'LEAD_TIME_UNKNOWN'"));
});

test('VendorCostComparison receives implant usage/pricing in live mode', () => {
  const src = read('components/VendorCostComparisonView.jsx');
  assert.ok(src.includes("from('case_devices')"));
  assert.ok(src.includes("from('facility_implant_sku_prices')"));
});
