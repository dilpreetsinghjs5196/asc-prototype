// Real PostgreSQL multi-tenant isolation tests (PGlite). Synthetic facilities/users only.
// Applies schema_setup.sql + all up migrations (001-176), then impersonates Supabase roles.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, asUser, MIGRATIONS_DIR } from './pgHarness.mjs';

const ORG = 'aaaaaaaa-0000-0000-0000-000000000001';
const FAC_A = 'aaaaaaaa-0000-0000-0000-0000000000a1';
const FAC_B = 'bbbbbbbb-0000-0000-0000-0000000000b1';
const U = {
  adminA: '11111111-0000-0000-0000-000000000001',
  viewerA: '11111111-0000-0000-0000-000000000002',
  billerA: '11111111-0000-0000-0000-000000000003',
  adminB: '22222222-0000-0000-0000-000000000001',
  outsider: '33333333-0000-0000-0000-000000000001',
};
// VF-DB-02/03 (033 duplicate policy, 123 column width) were reconciled in phase 1B: no known failures remain.
const KNOWN_MIGRATION_FAILURES = new Set([]);

let db;
let migrationResult;
let caseA;
let caseB;

before(async () => {
  db = await createDb();
  migrationResult = await applyAllMigrations(db);
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic Org') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone)
      VALUES ('${FAC_A}', '${ORG}', 'Synthetic Facility A', 'America/New_York'),
             ('${FAC_B}', '${ORG}', 'Synthetic Facility B', 'America/Chicago') ON CONFLICT DO NOTHING;
    INSERT INTO auth.users (id, email) VALUES
      ('${U.adminA}', 'admin-a@example.test'), ('${U.viewerA}', 'viewer-a@example.test'),
      ('${U.billerA}', 'biller-a@example.test'), ('${U.adminB}', 'admin-b@example.test'),
      ('${U.outsider}', 'outsider@example.test') ON CONFLICT DO NOTHING;
    DELETE FROM public.facility_memberships WHERE user_id IN ('${U.adminA}','${U.viewerA}','${U.billerA}','${U.adminB}','${U.outsider}');
    INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES
      ('${FAC_A}', '${U.adminA}', 'facility_admin', true),
      ('${FAC_A}', '${U.viewerA}', 'viewer', true),
      ('${FAC_A}', '${U.billerA}', 'biller', true),
      ('${FAC_B}', '${U.adminB}', 'facility_admin', true);
  `);
  caseA = (await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement)
            VALUES ($1, 'Synthetic Surgeon A', '2026-11-02', 'Scheduled', 1000) RETURNING id`, [FAC_A])).rows[0].id;
  caseB = (await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement)
            VALUES ($1, 'Synthetic Surgeon B', '2026-11-02', 'Scheduled', 2000) RETURNING id`, [FAC_B])).rows[0].id;
  await db.query(`INSERT INTO public.sis_sync_batches (facility_id, batch_code, sha256_sync_seal) VALUES
      ($1, 'SYN-A-1', 'seal-a'), ($2, 'SYN-B-1', 'seal-b')`, [FAC_A, FAC_B]);
});

test('migration chain executes on real PostgreSQL with zero failures', () => {
  const unexpected = migrationResult.failed.filter((f) => !KNOWN_MIGRATION_FAILURES.has(f.file));
  assert.deepEqual(unexpected, [], JSON.stringify(unexpected, null, 2));
  assert.ok(migrationResult.applied.includes('176_reporting_security_tenant_hardening.sql'));
});

test('no RLS policy depends on app.current_facility_id, anon-bypass or TRUE writes after 176', async () => {
  const r = await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public' AND (
      coalesce(qual,'') ILIKE '%current_facility_id%' OR coalesce(with_check,'') ILIKE '%current_facility_id%'
      OR coalesce(qual,'') ILIKE '%auth.uid() IS NULL%' OR coalesce(with_check,'') ILIKE '%auth.uid() IS NULL%'
      OR (cmd <> 'SELECT' AND (trim(coalesce(qual,''))='true' OR trim(coalesce(with_check,''))='true')))`);
  assert.equal(r.rows[0].n, 0);
});

test('all public views are security_invoker', async () => {
  const r = await db.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='v'
        AND NOT coalesce(c.reloptions::text ILIKE '%security_invoker=true%' OR c.reloptions::text ILIKE '%security_invoker=on%', false)`);
  assert.equal(r.rows[0].n, 0);
});

test('anon cannot read surgeries or sis_sync_batches (previously fail-open)', async () => {
  const s = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT id FROM public.surgeries'));
  assert.ok(!s.ok || s.value.rows.length === 0);
  const b = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT id FROM public.sis_sync_batches'));
  assert.ok(!b.ok || b.value.rows.length === 0, 'anon must not see SIS batches');
});

test('facility A admin reads only facility A surgeries and SIS batches', async () => {
  const s = await asUser(db, { userId: U.adminA }, (tx) => tx.query('SELECT facility_id FROM public.surgeries'));
  assert.ok(s.ok, s.error);
  assert.ok(s.value.rows.length >= 1);
  assert.ok(s.value.rows.every((r) => r.facility_id === FAC_A));
  const b = await asUser(db, { userId: U.adminA }, (tx) => tx.query('SELECT batch_code FROM public.sis_sync_batches'));
  assert.ok(b.ok, b.error);
  assert.deepEqual(b.value.rows.map((r) => r.batch_code), ['SYN-A-1']);
});

test('user with no membership sees no surgeries', async () => {
  const s = await asUser(db, { userId: U.outsider }, (tx) => tx.query('SELECT id FROM public.surgeries'));
  assert.ok(s.ok, s.error);
  assert.equal(s.value.rows.length, 0);
});

test('facility A admin cannot modify facility B surgical records', async () => {
  const r = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`UPDATE public.surgeries SET notes='tamper' WHERE id=$1 RETURNING id`, [caseB]));
  assert.ok(!r.ok || r.value.rows.length === 0, 'cross-tenant update must affect 0 rows');
});

test('facility A admin cannot insert into facility B tenant table', async () => {
  const r = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`INSERT INTO public.sis_sync_batches (facility_id, batch_code, sha256_sync_seal) VALUES ($1,'X','x')`, [FAC_B]));
  assert.equal(r.ok, false);
});

test('viewer cannot write tenant data in own facility', async () => {
  const r = await asUser(db, { userId: U.viewerA }, (tx) =>
    tx.query(`INSERT INTO public.sis_sync_batches (facility_id, batch_code, sha256_sync_seal) VALUES ($1,'V','v')`, [FAC_A]));
  assert.equal(r.ok, false);
});

test('biller can write tenant data in own facility', async () => {
  const r = await asUser(db, { userId: U.billerA }, (tx) =>
    tx.query(`INSERT INTO public.sis_sync_batches (facility_id, batch_code, sha256_sync_seal) VALUES ($1,'BW','bw') RETURNING id`, [FAC_A]));
  assert.ok(r.ok, r.error);
});

test('anon cannot execute destructive SECURITY DEFINER RPCs', async () => {
  const del = await asUser(db, { role: 'anon' }, (tx) =>
    tx.query(`SELECT public.fn_delete_or_archive_surgery($1, 'x')`, [caseA]));
  assert.equal(del.ok, false);
  assert.match(del.error, /permission denied/i);
  const adm = await asUser(db, { role: 'anon' }, (tx) =>
    tx.query(`SELECT public.fn_admin_create_facility('X', $1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, '{}'::jsonb)`, [ORG]));
  assert.equal(adm.ok, false);
});

test('facility A admin cannot delete/archive facility B case via RPC', async () => {
  const r = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`SELECT public.fn_delete_or_archive_surgery($1, 'x')`, [caseB]));
  assert.equal(r.ok, false);
});

test('non-super-admin cannot call restricted admin functions', async () => {
  const r = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`SELECT public.fn_admin_create_facility('X', $1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, '{}'::jsonb)`, [ORG]));
  assert.equal(r.ok, false);
});

test('cross-tenant reimbursement/claim RPCs are rejected', async () => {
  const r1 = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`SELECT * FROM public.fn_calculate_case_reimbursement($1)`, [caseB]));
  assert.equal(r1.ok, false);
  assert.match(r1.error, /FORBIDDEN/);
  const r2 = await asUser(db, { userId: U.adminA }, (tx) =>
    tx.query(`SELECT public.fn_generate_claim_from_encounter($1, $2)`, [caseB, U.adminA]));
  assert.equal(r2.ok, false);
  assert.match(r2.error, /FORBIDDEN/);
});

test('export audit RPC records an EXPORT row for members and rejects anon/outsiders', async () => {
  const ok = await asUser(db, { userId: U.billerA, email: 'biller-a@example.test' }, async (tx) => {
    const res = await tx.query(`SELECT public.fn_log_export_audit_event('csv','surgeries',12,$1,'{"period":"2026-11"}'::jsonb) r`, [FAC_A]);
    return res.rows[0].r;
  });
  assert.ok(ok.ok, ok.error);
  assert.equal(ok.value.success, true);
  assert.ok(ok.value.event_id);
  const anon = await asUser(db, { role: 'anon' }, (tx) =>
    tx.query(`SELECT public.fn_log_export_audit_event('csv','surgeries',1,$1,'{}'::jsonb)`, [FAC_A]));
  assert.equal(anon.ok, false);
  const outsider = await asUser(db, { userId: U.outsider }, (tx) =>
    tx.query(`SELECT public.fn_log_export_audit_event('csv','surgeries',1,$1,'{}'::jsonb)`, [FAC_A]));
  assert.equal(outsider.ok, false);
});

test('reporting views with facility_id do not leak other facilities', async () => {
  const views = (await db.query(`SELECT v.viewname FROM pg_views v WHERE v.schemaname='public'
      AND EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=v.viewname AND c.column_name='facility_id')`)).rows.map((r) => r.viewname);
  assert.ok(views.length > 20, `views with facility_id: ${views.length}`);
  const leaks = [];
  for (const v of views) {
    const r = await asUser(db, { userId: U.adminA }, (tx) => tx.query(`SELECT DISTINCT facility_id FROM public."${v}"`));
    if (r.ok && r.value.rows.some((row) => row.facility_id && row.facility_id !== FAC_A)) leaks.push(v);
  }
  assert.deepEqual(leaks, []);
});

test('176 down migration restores prior policies and up re-applies cleanly', async () => {
  const count = async (sql) => (await db.query(sql)).rows[0].n;
  const before176 = await count(`SELECT count(*)::int n FROM pg_policies WHERE policyname LIKE 'rls176%'`);
  assert.ok(before176 > 100);
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '176_reporting_security_tenant_hardening_down.sql'), 'utf8'));
  // Phase 1C: tables whose pre-176 policies were fail-open/anonymous keep hardened rls176 policies;
  // every other table gets its original policies back.
  const kept = await count(`SELECT count(DISTINCT tablename)::int n FROM pg_policies WHERE policyname LIKE 'rls176%'`);
  const unsafeTables = await count(`SELECT count(DISTINCT tablename)::int n FROM public.security_policy_backup_176 b
     WHERE coalesce(b.qual,'') || ' ' || coalesce(b.with_check,'') ~* '(current_setting\\([^)]*\\)[^)]*\\)?[[:space:]]+is[[:space:]]+null|auth\\.uid\\(\\)[[:space:]]+is[[:space:]]+null|auth\\.role\\(\\)[[:space:]]+is[[:space:]]+null)'
        OR (b.cmd <> 'SELECT' AND (lower(btrim(coalesce(b.qual,''))) = 'true' OR lower(btrim(coalesce(b.with_check,''))) = 'true'))
        OR ((b.roles && ARRAY['anon','public']::text[]) AND lower(btrim(coalesce(b.qual,'true'))) = 'true')`);
  assert.equal(kept, unsafeTables);
  const restored = await count(`SELECT count(*)::int n FROM pg_policies WHERE coalesce(qual,'') ILIKE '%current_facility_id%'`);
  assert.ok(restored > 100, `restored ${restored}`);
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '176_reporting_security_tenant_hardening.sql'), 'utf8'));
  // Phase 3: 182 narrows the rls176 policies on the report history/audit tables; it is re-applied
  // after any re-run of 176 (documented ordering), which must restore the exact prior state.
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '182_reporting_table_lockdown.sql'), 'utf8'));
  // 184 likewise replaces the rls176 write policies on the OR schedule tables (operational roles only).
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '184_operational_settings_authority.sql'), 'utf8'));
  assert.equal(await count(`SELECT count(*)::int n FROM pg_policies WHERE policyname LIKE 'rls176%'`), before176);
});

// ---------------------------------------------------------------------------------------------
// Phase 1B: server-side export authorization (migration 178)
// ---------------------------------------------------------------------------------------------
const authorizeAs = (user, facility, containsPhi) => asUser(db, { userId: U[user], email: `${user}@example.test` },
  async (tx) => (await tx.query(`SELECT public.fn_authorize_export($1, 'csv', $2) d`, [facility, containsPhi])).rows[0].d);

test('export authorization: members may export de-identified data; PHI needs a minimum-necessary role', async () => {
  const viewerPhi = await authorizeAs('viewerA', FAC_A, true);
  assert.equal(viewerPhi.ok, true, viewerPhi.error);
  assert.equal(viewerPhi.value.allowed, true);
  assert.equal(viewerPhi.value.phi_allowed, false);
  assert.equal(viewerPhi.value.reason, 'PHI_ROLE_REQUIRED');

  const billerPhi = await authorizeAs('billerA', FAC_A, true);
  assert.equal(billerPhi.value.allowed, true);
  assert.equal(billerPhi.value.phi_allowed, true);

  const adminNoPhi = await authorizeAs('adminA', FAC_A, false);
  assert.equal(adminNoPhi.value.allowed, true);
  assert.equal(adminNoPhi.value.phi_allowed, false, 'PHI flag is never granted when not requested');
});

test('export authorization: cross-tenant and non-member requests are denied; anon cannot call it', async () => {
  const cross = await authorizeAs('adminA', FAC_B, true);
  assert.equal(cross.value.allowed, false);
  assert.equal(cross.value.reason, 'NOT_A_FACILITY_MEMBER');

  const outsider = await authorizeAs('outsider', FAC_A, false);
  assert.equal(outsider.value.allowed, false);

  const anon = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT public.fn_authorize_export($1, 'csv', true)`, [FAC_A]));
  assert.equal(anon.ok, false);
  assert.match(anon.error, /permission denied/i);
});
