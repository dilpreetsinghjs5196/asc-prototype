// Phase 3: operational settings come from the facility database (migration 184), never the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toOperationalConfig, loadOperationalConfig, setOperationalClient } from '../../src/reporting/inputs/operationalService.js';
import { toReportConfig } from '../../src/reporting/inputs/toReportConfig.js';
import { reviewLocalSettings } from '../../src/reporting/inputs/localSettingsReview.js';

const sched = {
  ok: true, start: '2026-11-02', end: '2026-11-03', generated_at: 'x', rooms: [{ room: '1' }],
  room_days: [{ date: '2026-11-02', room: '1', available_minutes: 600 }, { date: '2026-11-03', room: '1', available_minutes: null }],
  blocks: [
    { date: '2026-11-02', room: '1', surgeon: 'Dr. Synthetic', minutes: 480, released_minutes: 120, closed: false },
    { date: '2026-11-03', room: '1', surgeon: 'Dr. Synthetic', minutes: 480, released_minutes: 0, closed: true },
  ],
};

test('schedule maps to room availability (null kept) and net block minutes (closed days dropped)', () => {
  const c = toOperationalConfig(sched);
  assert.deepEqual(c.roomAvailability, { 1: { '2026-11-02': 600, '2026-11-03': null } });
  assert.deepEqual(c.blockSchedule.map((b) => [b.date, b.minutes]), [['2026-11-02', 360]]);
  assert.equal(c.operationalSource.kind, 'FACILITY_SCHEDULE');
  assert.deepEqual(toOperationalConfig({ ok: false, reason: 'NOT_AUTHORIZED' }), {});
});

test('loader reports unavailability instead of inventing a schedule', async () => {
  setOperationalClient({ rpc: async () => ({ data: { ok: false, reason: 'NOT_AUTHORIZED' }, error: null }) });
  assert.deepEqual(await loadOperationalConfig('f', { start: '2026-11-01', end: '2026-11-30' }), { ok: false, reason: 'NOT_AUTHORIZED', config: {} });
  setOperationalClient({ rpc: async () => { throw new Error('offline'); } });
  assert.equal((await loadOperationalConfig('f', { start: '2026-11-01', end: '2026-11-30' })).reason, 'RPC_ERROR');
  setOperationalClient({ rpc: async (fn, args) => ({ data: { ...sched, fn, args }, error: null }) });
  assert.equal((await loadOperationalConfig('f', { start: '2026-11-01', end: '2026-11-30' })).ok, true);
  setOperationalClient(null);
});

test('approved OPERATIONAL inputs map to opsAssumptions; drafts are ignored', () => {
  const row = (k, v, extra = {}) => ({ input_key: k, value_numeric: v, status: 'APPROVED', approved_at: '2026-11-01T00:00:00Z', effective_date: '2026-11-01', version: 1, label: '', classification: 'ASSUMPTION', ...extra });
  const { config } = toReportConfig([row('OPS_PLANNED_ROOM_HOURS_PER_DAY', 9), row('OPS_PRIME_TIME_START_HOUR', 7, { status: 'DRAFT', approved_at: null })], { asOf: '2026-11-15' });
  assert.equal(config.opsAssumptions?.plannedRoomHoursPerDay, 9);
  assert.equal(config.opsAssumptions?.primeTimeStartHour, undefined);
});

test('retired browser operational store becomes review candidates only', () => {
  const store = { 'ascanalyst.reportCenter.operationalInputs.fac': JSON.stringify({ roomHoursPerDay: 10, blockSchedule: [{ date: '2026-11-02' }] }) };
  const c = reviewLocalSettings({ getItem: (k) => store[k] ?? null }, 'fac', { today: '2026-11-15' });
  const hours = c.find((x) => x.field === 'roomHoursPerDay');
  assert.equal(hours.input.input_key, 'OPS_PLANNED_ROOM_HOURS_PER_DAY');
  assert.equal(hours.input.classification, 'ASSUMPTION');
  assert.equal(hours.input.source, 'BROWSER_LOCAL_REVIEWED');
  assert.equal(c.find((x) => x.field === 'blockSchedule').needsCategory, true, 'blocks are not importable as inputs');
});
