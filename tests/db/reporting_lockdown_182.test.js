// Phase 3: migration 182 (reporting table lockdown) and the residual migration-138 question, in PGlite.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, MIGRATIONS_DIR } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';

const U = SEED.USERS;
const FAC_A = SEED.FAC_A;
let db;

async function call(userKey, sql, params = [], role = 'authenticated', guc = null) {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role })]);
    if (guc) await db.query(`SELECT set_config('app.current_facility_id',$1,true)`, [guc]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}
const SHA = 'b'.repeat(64);
const record = (user, fac) => call(user, `SELECT public.fn_record_report_run($1,'PR-03','1.0.0','fme-1d.1','PDF','2026-11-01','2026-11-30','2026-12-12','{}'::jsonb,1,'COMPLETE',false,true,null,$2,'f.pdf',10,5) AS r`, [fac, SHA]);

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(20));
});

test('no policy or function authorizes by the client-settable app.current_facility_id', async () => {
  const pol = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE coalesce(qual,'') || coalesce(with_check,'') ILIKE '%current_setting%app.%'`)).rows[0].n;
  const fns = (await db.query(`SELECT count(*)::int n FROM pg_proc WHERE prosrc ILIKE '%app.current_facility_id%'`)).rows[0].n;
  assert.equal(pol, 0);
  assert.equal(fns, 0);
});

test('setting app.current_facility_id to another facility grants nothing', async () => {
  const rec = await record('billerA', FAC_A);
  assert.equal(rec.rows?.[0]?.r?.recorded, true, JSON.stringify(rec));
  const r = await call('billerB', 'SELECT count(*)::int n FROM public.rpt_executions', [], 'authenticated', FAC_A);
  assert.ok(!r.ok || r.rows[0].n === 0, JSON.stringify(r));
  const h = await call('billerB', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [FAC_A], 'authenticated', FAC_A);
  assert.ok(!h.ok || h.rows.length === 0, JSON.stringify(h.rows));
});

test('members cannot forge, edit or delete report history or audit rows directly', async () => {
  for (const sql of [
    `INSERT INTO public.rpt_executions (facility_id, report_id, status) VALUES ('${FAC_A}', 'PR-03', 'COMPLETED')`,
    'UPDATE public.rpt_executions SET status = \'FAILED\'',
    'DELETE FROM public.rpt_access_audit',
    'UPDATE public.rpt_access_audit SET action = \'X\'',
    'DELETE FROM public.rpt_export_artifacts',
    'TRUNCATE public.rpt_access_audit',
  ]) {
    for (const u of ['billerA', 'adminA']) {
      const r = await call(u, sql);
      assert.equal(r.ok, false, `${u}: ${sql}`);
    }
  }
});

test('history still records through the definer function; admins read, others use fn_list_report_runs', async () => {
  assert.equal((await record('adminA', FAC_A)).rows[0].r.recorded, true);
  const admin = await call('adminA', 'SELECT count(*)::int n FROM public.rpt_executions WHERE facility_id = $1', [FAC_A]);
  assert.ok(admin.ok && admin.rows[0].n >= 1, JSON.stringify(admin));
  const biller = await call('billerA', 'SELECT count(*)::int n FROM public.rpt_executions');
  assert.ok(biller.ok && biller.rows[0].n === 0, 'non-admins see no raw history rows');
  const list = await call('billerA', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [FAC_A]);
  assert.ok(list.ok && JSON.stringify(list.rows).includes('PR-03'), JSON.stringify(list));
  const otherFac = await call('adminB', 'SELECT count(*)::int n FROM public.rpt_executions WHERE facility_id = $1', [FAC_A]);
  assert.equal(otherFac.rows[0].n, 0, 'cross-facility admin sees nothing');
});

test('anon has no privilege on any rpt_* table and cannot call report functions', async () => {
  const g = (await db.query(`SELECT count(*)::int n FROM information_schema.role_table_grants WHERE grantee='anon' AND table_name LIKE 'rpt_%'`)).rows[0].n;
  assert.equal(g, 0);
  const t = (await db.query(`SELECT count(*)::int n FROM information_schema.role_table_grants WHERE grantee='authenticated' AND table_name LIKE 'rpt_%' AND privilege_type IN ('TRUNCATE','TRIGGER','REFERENCES')`)).rows[0].n;
  assert.equal(t, 0);
  for (const sql of ['SELECT * FROM public.rpt_executions', `SELECT public.fn_list_report_runs('${FAC_A}', 5)`, `SELECT public.fn_authorize_report('${FAC_A}', 'PR-03', false)`]) {
    assert.equal((await call(null, sql, [], 'anon')).ok, false, sql);
  }
});

test('182 rollback restores the 176 policies', async () => {
  const fresh = await createDb();
  await applyAllMigrations(fresh);
  await fresh.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '182_reporting_table_lockdown_down.sql'), 'utf8'));
  const n = (await fresh.query(`SELECT count(*)::int n FROM pg_policies WHERE tablename='rpt_executions' AND policyname LIKE 'rls176_%'`)).rows[0].n;
  assert.equal(n, 4);
  await fresh.close?.();
});
