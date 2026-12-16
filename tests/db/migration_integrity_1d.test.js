// Phase 1D migration integrity: 176-180 on an existing (pre-176) schema, re-application,
// and the full secure rollback chain (180 -> 176) followed by re-apply. After every rollback
// step anonymous users must still read nothing and cross-tenant reads must stay closed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, asUser, MIGRATIONS_DIR } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';

const UP = ['176_reporting_security_tenant_hardening', '177_import_pipeline_status_width', '178_export_authorization',
  '179_surgeon_performance_engine_alignment', '180_case_payment_posting'];
const sql = (name) => fs.readFileSync(path.join(MIGRATIONS_DIR, `${name}.sql`), 'utf8');
let db;

async function anonReadsNothing() {
  const r = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT count(*)::int n FROM public.surgeries'));
  return !r.ok || r.value.rows[0].n === 0;
}
async function memberSeesOnlyOwnFacility() {
  const r = await asUser(db, { userId: SEED.USERS.adminA.id }, (tx) => tx.query('SELECT DISTINCT facility_id FROM public.surgeries'));
  assert.ok(r.ok, r.error);
  return r.value.rows.every((x) => x.facility_id === SEED.FAC_A);
}

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db, { only: (f) => f < '176' });
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(60)); // existing data present before the upgrade
});

test('existing-schema upgrade: 176 -> 180 apply in order over pre-176 data', async () => {
  for (const m of UP) await db.exec(sql(m));
  const fn = (await db.query(`SELECT count(*)::int n FROM pg_proc WHERE proname IN ('fn_post_case_payment','fn_authorize_export')`)).rows[0].n;
  assert.equal(fn, 2);
  assert.ok(await anonReadsNothing());
  assert.ok(await memberSeesOnlyOwnFacility());
});

test('re-application: 176 -> 180 can be re-run without error or policy drift', async () => {
  const before = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'`)).rows[0].n;
  for (const m of UP) await db.exec(sql(m));
  const after = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'`)).rows[0].n;
  assert.equal(after, before);
});

test('secure rollback chain 180 -> 176: no step reopens anonymous or cross-tenant access', async () => {
  for (const m of [...UP].reverse()) {
    await db.exec(sql(`${m}_down`));
    assert.ok(await anonReadsNothing(), `anon access reopened after ${m}_down`);
    assert.ok(await memberSeesOnlyOwnFacility(), `cross-tenant access after ${m}_down`);
    const anonFn = (await db.query(`SELECT count(*)::int n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='public' AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')
          AND p.proname IN ('fn_post_case_payment','fn_authorize_export','fn_delete_or_archive_surgery')`)).rows[0].n;
    assert.equal(anonFn, 0, `anon can execute a privileged function after ${m}_down`);
  }
  const ledgerInsert = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE policyname='case_ledger_insert_policy'`)).rows[0].n;
  assert.equal(ledgerInsert, 0);
});

test('re-apply after full rollback restores the hardened state', async () => {
  for (const m of UP) await db.exec(sql(m));
  assert.ok(await anonReadsNothing());
  assert.ok(await memberSeesOnlyOwnFacility());
  const views = (await db.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='v' AND NOT coalesce(c.reloptions::text,'') ILIKE '%security_invoker=true%'`)).rows[0].n;
  assert.equal(views, 0);
});
