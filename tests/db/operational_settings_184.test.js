// Phase 3: migration 184 authoritative operational settings (PGlite, synthetic data only).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';

const U = {
  ...SEED.USERS,
  schedA: { id: 'f1000000-0000-4000-8000-0000000000d1', role: 'scheduler' },
  dirA: { id: 'f1000000-0000-4000-8000-0000000000d2', role: 'clinical_director' },
  finA: { id: 'f1000000-0000-4000-8000-0000000000d3', role: 'finance' },
};
const { FAC_A, FAC_B } = SEED;
const ROOM = 'e0000000-0000-4000-8000-0000000000a1';
let db;

async function call(userKey, sql, params = [], role = 'authenticated') {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}
const sched = async (u, fac, s, e) => (await call(u, 'SELECT public.fn_ops_schedule($1, $2::date, $3::date) AS r', [fac, s, e])).rows?.[0]?.r;
const save = async (u, input) => (await call(u, 'SELECT public.fn_fin_input_save($1, $2::jsonb) AS r', [FAC_A, JSON.stringify(input)])).rows?.[0]?.r;

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(5));
  for (const k of ['schedA', 'dirA', 'finA']) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING', [U[k].id, `${k}@synthetic.test`]);
    await db.query('INSERT INTO public.facility_memberships (user_id, facility_id, role, is_active) VALUES ($1, $2, $3, true)', [U[k].id, FAC_A, U[k].role]);
  }
  // Synthetic schedule (setup as table owner): OR 1, Mondays 07:00-17:00 (600 min) from 2026-11-01.
  await db.query(`INSERT INTO public.operating_rooms (id, facility_id, name, room_number, effective_start_date) VALUES ($1, $2, 'OR 1', '1', '2026-01-01')`, [ROOM, FAC_A]);
  await db.query(`INSERT INTO public.room_staffing_windows (facility_id, operating_room_id, day_of_week, start_time, end_time, gross_staffed_minutes, effective_start_date)
    VALUES ($1, $2, 1, '07:00', '17:00', 600, '2026-11-01')`, [FAC_A, ROOM]);
  await db.query(`INSERT INTO public.room_closure_events (facility_id, operating_room_id, closure_date, closure_type, reason, deducted_denominator_minutes, is_all_day)
    VALUES ($1, $2, '2026-11-16', 'PLANNED_MAINTENANCE', 'HVAC service (synthetic)', 600, true)`, [FAC_A, ROOM]);
  await db.query(`INSERT INTO public.room_staffing_exceptions (facility_id, operating_room_id, exception_date, adjustment_minutes, reason)
    VALUES ($1, $2, '2026-11-23', 60, 'Overtime (synthetic)')`, [FAC_A, ROOM]);
  await db.query(`INSERT INTO public.or_block_definitions (facility_id, operating_room_id, block_name, owner_name, specialty_code, day_of_week, allocated_minutes, effective_start_date)
    VALUES ($1, $2, 'Ortho Monday', 'Dr. Synthetic Ortho', 'ORTHO', 1, 480, '2026-11-01')`, [FAC_A, ROOM]);
});

test('legacy any-member write policy removed; writes limited to operational roles; anon has nothing', async () => {
  const pol = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE tablename = 'operating_rooms' AND policyname = 'Tenant Scoped Operating Rooms Access'`)).rows[0].n;
  assert.equal(pol, 0);
  for (const u of ['viewerA', 'billerA', 'finA', 'adminB']) {
    const r = await call(u, `UPDATE public.operating_rooms SET room_name = 'x' WHERE id = '${ROOM}' RETURNING id`);
    assert.ok(!r.ok || r.rows.length === 0, `${u} must not edit rooms`);
    const i = await call(u, `INSERT INTO public.room_staffing_windows (facility_id, operating_room_id, day_of_week, gross_staffed_minutes) VALUES ('${FAC_A}', '${ROOM}', 2, 600)`);
    assert.equal(i.ok, false, `${u} must not add staffing windows`);
  }
  const ok = await call('schedA', `UPDATE public.operating_rooms SET room_name = 'Main OR 1' WHERE id = '${ROOM}' RETURNING id`);
  assert.equal(ok.rows?.length, 1, JSON.stringify(ok));
  const grants = (await db.query(`SELECT count(*)::int n FROM information_schema.role_table_grants WHERE grantee = 'anon'
    AND table_name IN ('operating_rooms','room_staffing_windows','room_staffing_exceptions','room_closure_events','or_block_definitions','or_block_release_events')`)).rows[0].n;
  assert.equal(grants, 0);
  const trunc = await call('adminA', 'TRUNCATE public.room_closure_events');
  assert.equal(trunc.ok, false);
});

test('schedule edits are audited with old and new rows', async () => {
  const a = (await db.query(`SELECT action, old_row ->> 'room_name' o, new_row ->> 'room_name' n, actor::text FROM public.ops_schedule_audit
    WHERE table_name = 'operating_rooms' AND action = 'UPDATE' ORDER BY id DESC LIMIT 1`)).rows[0];
  assert.notEqual(a.o, 'Main OR 1', 'old value captured');
  assert.deepEqual([a.n, a.actor], ['Main OR 1', U.schedA.id]);
  assert.equal((await call('viewerA', 'SELECT count(*)::int n FROM public.ops_schedule_audit')).rows[0].n, 0, 'audit is admin/director only');
  assert.equal((await call('schedA', 'DELETE FROM public.ops_schedule_audit')).ok, false);
});

test('fn_ops_schedule: staffing windows, closures, exceptions, unstaffed days and blocks', async () => {
  const s = await sched('viewerA', FAC_A, '2026-11-02', '2026-11-24');
  assert.equal(s.ok, true, JSON.stringify(s));
  const day = (d) => s.room_days.find((x) => x.date === d);
  assert.equal(day('2026-11-02').available_minutes, 600);
  assert.equal(day('2026-11-03').available_minutes, null, 'no staffing window -> unavailable, not defaulted');
  assert.equal(day('2026-11-03').source, 'NO_STAFFING_WINDOW');
  assert.deepEqual([day('2026-11-16').available_minutes, day('2026-11-16').closed], [0, true]);
  assert.equal(day('2026-11-23').available_minutes, 660);
  assert.deepEqual(s.blocks.map((b) => [b.date, b.minutes, b.closed]),
    [['2026-11-02', 480, false], ['2026-11-09', 480, false], ['2026-11-16', 480, true], ['2026-11-23', 480, false]]);
  const early = await sched('adminA', FAC_A, '2026-10-26', '2026-10-26');
  assert.equal(early.room_days[0].available_minutes, null, 'before the window is effective there is no capacity');
});

test('fn_ops_schedule refuses other facilities, outsiders and anon', async () => {
  assert.equal((await sched('adminB', FAC_A, '2026-11-02', '2026-11-03')).reason, 'NOT_AUTHORIZED');
  assert.equal((await sched('outsider', FAC_A, '2026-11-02', '2026-11-03')).reason, 'NOT_AUTHORIZED');
  const anon = await call(null, `SELECT public.fn_ops_schedule('${FAC_A}', '2026-11-02', '2026-11-03')`, [], 'anon');
  assert.equal(anon.ok, false);
  assert.equal((await sched('adminA', FAC_B, '2026-11-02', '2026-11-03')).reason, 'NOT_AUTHORIZED');
});

test('operational assumptions: scheduler enters, director approves, finance cannot; viewers read ops not finance', async () => {
  const prime = { input_key: 'OPS_PRIME_TIME_START_HOUR', value_numeric: 7, effective_date: '2026-11-01', source: 'MANUAL_ENTRY', classification: 'ASSUMPTION' };
  assert.equal((await save('finA', prime)).reason, 'OPERATIONS_EDITOR_ROLE_REQUIRED');
  assert.equal((await save('viewerA', prime)).reason, 'OPERATIONS_EDITOR_ROLE_REQUIRED');
  assert.equal((await save('schedA', { ...prime, value_numeric: 25 })).reason, 'HOURS_OUT_OF_RANGE');
  assert.equal((await save('schedA', { ...prime, classification: 'ACTUAL' })).reason, 'FORWARD_LOOKING_INPUT_MUST_BE_ASSUMPTION');
  const s = await save('schedA', prime);
  assert.equal(s.ok, true, JSON.stringify(s));
  const rent = { input_key: 'OPEX_RENT', value_numeric: 40000, effective_date: '2026-11-01', period_start: '2026-11-01', period_end: '2026-11-30', source: 'GENERAL_LEDGER', classification: 'ACTUAL' };
  assert.equal((await save('schedA', rent)).reason, 'FINANCE_EDITOR_ROLE_REQUIRED');
  await call('schedA', 'SELECT public.fn_fin_input_submit($1)', [s.id]);
  const review = async (u, id) => (await call(u, "SELECT public.fn_fin_input_review($1, 'APPROVE') AS r", [id])).rows[0].r;
  assert.equal((await review('schedA', s.id)).reason, 'OPERATIONS_APPROVER_ROLE_REQUIRED');
  assert.equal((await review('finA', s.id)).reason, 'OPERATIONS_APPROVER_ROLE_REQUIRED');
  assert.equal((await review('dirA', s.id)).ok, true);

  const fin = await save('finA', rent);
  await call('finA', 'SELECT public.fn_fin_input_submit($1)', [fin.id]);
  assert.equal((await review('dirA', fin.id)).reason, 'FINANCE_APPROVER_ROLE_REQUIRED');
  assert.equal((await review('adminA', fin.id)).ok, true);

  const keys = async (u) => (await call(u, 'SELECT input_key FROM public.fn_fin_inputs_effective($1)', [FAC_A])).rows.map((r) => r.input_key).sort();
  assert.deepEqual(await keys('viewerA'), ['OPS_PRIME_TIME_START_HOUR'], 'viewer: operational only');
  assert.deepEqual(await keys('schedA'), ['OPS_PRIME_TIME_START_HOUR']);
  assert.deepEqual(await keys('adminA'), ['OPEX_RENT', 'OPS_PRIME_TIME_START_HOUR']);
  assert.deepEqual(await keys('adminB'), []);
  const direct = (await call('viewerA', 'SELECT input_key FROM public.facility_financial_inputs')).rows.map((r) => r.input_key);
  assert.ok(!direct.includes('OPEX_RENT'));
});

test('184 rollback refuses to discard existing operational inputs', async () => {
  const sql = (await import('node:fs')).readFileSync(new URL('../../supabase/migrations/184_operational_settings_authority_down.sql', import.meta.url), 'utf8');
  await assert.rejects(db.exec(sql), /184 rollback blocked/);
  assert.equal((await db.query("SELECT count(*)::int n FROM pg_proc WHERE proname = 'fn_ops_schedule'")).rows[0].n, 1, 'nothing rolled back');
});

test('184 rollback never reopens anon access or the legacy any-member policy (regression)', async () => {
  const fresh = await createDb();
  const r = await applyAllMigrations(fresh);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  const fs = await import('node:fs');
  const down = fs.readFileSync(new URL('../../supabase/migrations/184_operational_settings_authority_down.sql', import.meta.url), 'utf8');
  await fresh.exec(down);
  const tables = ['operating_rooms', 'room_staffing_windows', 'room_staffing_exceptions', 'room_closure_events', 'or_block_definitions', 'or_block_release_events'];
  const anon = (await fresh.query(`SELECT count(*)::int n FROM information_schema.role_table_grants
    WHERE grantee = 'anon' AND table_schema = 'public' AND table_name = ANY($1)`, [tables])).rows[0].n;
  assert.equal(anon, 0, 'anon must hold no privileges after rollback');
  const risky = (await fresh.query(`SELECT count(*)::int n FROM information_schema.role_table_grants
    WHERE grantee = 'authenticated' AND table_schema = 'public' AND table_name = ANY($1)
      AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES')`, [tables])).rows[0].n;
  assert.equal(risky, 0, 'authenticated must not regain TRUNCATE/TRIGGER/REFERENCES');
  const legacy = (await fresh.query(`SELECT count(*)::int n FROM pg_policies WHERE tablename = 'operating_rooms'
    AND policyname = 'Tenant Scoped Operating Rooms Access'`)).rows[0].n;
  assert.equal(legacy, 0, 'legacy FOR ALL policy must not be recreated');
  const writes = (await fresh.query(`SELECT count(*)::int n FROM pg_policies WHERE tablename = 'operating_rooms'
    AND policyname IN ('rls176_insert', 'rls176_update', 'rls176_delete')`)).rows[0].n;
  assert.equal(writes, 3, 'facility-scoped 176 write policies restored');
});
