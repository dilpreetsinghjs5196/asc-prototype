// Phase 1C security matrix for migrations 176-179 together (local PGlite, synthetic data only).
// Covers: anonymous access, cross-tenant access, destructive RPCs, legitimate member access,
// export authorization + audit, view security_invoker, and service_role functionality.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';

const ORG = 'dddddddd-0000-0000-0000-000000000001';
const FAC_A = 'dddddddd-0000-0000-0000-0000000000a1';
const FAC_B = 'dddddddd-0000-0000-0000-0000000000b1';
const U = {
  adminA: '66666666-0000-0000-0000-000000000001',
  billerA: '66666666-0000-0000-0000-000000000002',
  adminB: '77777777-0000-0000-0000-000000000001',
  outsider: '88888888-0000-0000-0000-000000000001',
};
const RLS_HELPERS = new Set([
  'get_auth_user_facilities', 'get_auth_user_organizations', 'get_auth_user_role', 'get_auth_user_permissions',
  'user_has_facility_role', 'has_permission', 'is_facility_accessible',
  'fn_rls_can_read_facility', 'fn_rls_can_write_facility', 'fn_rls_can_admin_facility', 'fn_rls_is_any_facility_admin',
]);

let db;
let caseA;
let caseA2;

before(async () => {
  db = await createDb();
  const mig = await applyAllMigrations(db);
  assert.equal(mig.failed.length, 0, JSON.stringify(mig.failed));
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic Security Org') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES
      ('${FAC_A}', '${ORG}', 'Synthetic Sec Facility A', 'America/New_York'),
      ('${FAC_B}', '${ORG}', 'Synthetic Sec Facility B', 'America/Denver') ON CONFLICT DO NOTHING;
    INSERT INTO auth.users (id, email) VALUES
      ('${U.adminA}', 'sec-admin-a@example.test'), ('${U.billerA}', 'sec-biller-a@example.test'),
      ('${U.adminB}', 'sec-admin-b@example.test'), ('${U.outsider}', 'sec-outsider@example.test') ON CONFLICT DO NOTHING;
    INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES
      ('${FAC_A}', '${U.adminA}', 'facility_admin', true),
      ('${FAC_A}', '${U.billerA}', 'biller', true),
      ('${FAC_B}', '${U.adminB}', 'facility_admin', true);
  `);
  caseA = (await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement)
    VALUES ($1,'Synthetic Surgeon A','2026-11-02','Completed',1000) RETURNING id`, [FAC_A])).rows[0].id;
  caseA2 = (await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement)
    VALUES ($1,'Synthetic Surgeon A','2026-11-03','Completed',1500) RETURNING id`, [FAC_A])).rows[0].id;
  await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement)
    VALUES ($1,'Synthetic Surgeon B','2026-11-02','Completed',2000)`, [FAC_B]);
});

const relations = async (kinds) => (await db.query(
  `SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind = ANY($1) ORDER BY c.relname`, [kinds])).rows;

// Global coding-reference tables with explicit public-read policies (021/024/123). They carry no
// facility_id and no patient fields. Finding SEC-1C-01 recommends revoking anon anyway.
const ANON_REFERENCE_ALLOWLIST = new Set(['cpt_billing_rules', 'cpt_modifier_conflicts', 'cpt_modifier_master', 'import_validation_rules', 'ncci_ptp_edits']);

test('anon cannot read patient or facility data (only an explicit reference-table allowlist)', async () => {
  const leaks = [];
  for (const r of await relations(['r', 'v', 'm', 'p'])) {
    const res = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT count(*)::int n FROM public."${r.relname}"`));
    if (res.ok && res.value.rows[0].n > 0 && !ANON_REFERENCE_ALLOWLIST.has(r.relname)) leaks.push(`${r.relname}=${res.value.rows[0].n}`);
  }
  assert.deepEqual(leaks, []);
  const scoped = (await db.query(`SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
     WHERE c.relname = ANY($1) AND a.attname IN ('facility_id','patient_id','mrn','patient_name') AND NOT a.attisdropped`, [[...ANON_REFERENCE_ALLOWLIST]])).rows;
  assert.deepEqual(scoped, [], 'allowlisted reference tables must not hold facility or patient columns');
});

test('anon cannot insert or delete surgeries', async () => {
  const ins = await asUser(db, { role: 'anon' }, (tx) => tx.query(
    `INSERT INTO public.surgeries (facility_id, doctor_name, date, status) VALUES ($1,'x','2026-11-05','Scheduled')`, [FAC_A]));
  assert.equal(ins.ok, false);
  const del = await asUser(db, { role: 'anon' }, (tx) => tx.query('DELETE FROM public.surgeries'));
  assert.ok(!del.ok || del.value.affectedRows === 0 || del.value.rowCount === 0);
});

test('anon cannot execute any non-helper SECURITY DEFINER function', async () => {
  const fns = (await db.query(`SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef AND p.prorettype <> 'trigger'::regtype`)).rows;
  const exposed = [];
  for (const f of fns) {
    if (RLS_HELPERS.has(f.proname)) continue;
    const ok = (await db.query(`SELECT has_function_privilege('anon', $1::oid, 'EXECUTE') ok`, [f.oid])).rows[0].ok;
    if (ok) exposed.push(f.proname);
  }
  assert.deepEqual(exposed, []);
});

test('cross-tenant: facility B admin sees no facility A rows in any facility-scoped table or view', async () => {
  const rels = (await db.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='facility_id' AND NOT a.attisdropped
     WHERE n.nspname='public' AND c.relkind IN ('r','v','m','p') ORDER BY 1`)).rows;
  const leaks = [];
  for (const r of rels) {
    const res = await asUser(db, { userId: U.adminB }, (tx) => tx.query(
      `SELECT count(*)::int n FROM public."${r.relname}" WHERE facility_id::text = $1`, [FAC_A]));
    if (res.ok && res.value.rows[0].n > 0) leaks.push(`${r.relname}=${res.value.rows[0].n}`);
  }
  assert.deepEqual(leaks, []);
});

test('destructive RPC: other-tenant admin and outsider cannot delete/archive a facility A case', async () => {
  for (const userId of [U.adminB, U.outsider]) {
    const r = await asUser(db, { userId }, (tx) => tx.query(`SELECT public.fn_delete_or_archive_surgery($1, 'synthetic test')`, [caseA]));
    assert.equal(r.ok, false, `user ${userId} must be refused`);
  }
  const still = (await db.query(`SELECT count(*)::int n FROM public.surgeries WHERE id=$1 AND deleted_at IS NULL`, [caseA])).rows[0].n;
  assert.equal(still, 1);
});

test('legitimate member access retained: facility A admin reads and updates own cases, deletes via RPC', async () => {
  const read = await asUser(db, { userId: U.adminA }, (tx) => tx.query('SELECT facility_id FROM public.surgeries'));
  assert.ok(read.ok, read.error);
  assert.equal(read.value.rows.length, 2);
  assert.ok(read.value.rows.every((r) => r.facility_id === FAC_A));
  const upd = await asUser(db, { userId: U.adminA }, (tx) => tx.query(`UPDATE public.surgeries SET notes='synthetic edit' WHERE id=$1 RETURNING id`, [caseA]));
  assert.ok(upd.ok, upd.error);
  assert.equal(upd.value.rows.length, 1);
  const del = await asUser(db, { userId: U.adminA }, (tx) => tx.query(`SELECT public.fn_delete_or_archive_surgery($1, 'synthetic test')`, [caseA2]));
  assert.ok(del.ok, del.error);
});

test('export authorization + audit: member authorized and audited; outsider refused', async () => {
  const auth = await asUser(db, { userId: U.billerA }, (tx) => tx.query(`SELECT public.fn_authorize_export($1,'csv',true) d`, [FAC_A]));
  assert.ok(auth.ok, auth.error);
  assert.equal(auth.value.rows[0].d.allowed, true);
  const before = (await db.query('SELECT count(*)::int n FROM public.audit_logs')).rows[0].n;
  const log = await asUser(db, { userId: U.billerA }, async (tx) => {
    await tx.query(`SELECT public.fn_log_export_audit_event('csv','surgeries',2,$1,'{"month":"2026-11"}'::jsonb)`, [FAC_A]);
    return (await tx.query('SELECT count(*)::int n FROM public.audit_logs')).rows[0].n;
  });
  assert.ok(log.ok, log.error);
  // Commit one audit write and confirm it persists (superuser count, bypassing RLS).
  await db.exec('BEGIN');
  await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role','authenticated',true), set_config('request.jwt.claims',$2,true)`,
    [U.billerA, JSON.stringify({ sub: U.billerA, role: 'authenticated' })]);
  await db.exec('SET LOCAL ROLE authenticated');
  await db.query(`SELECT public.fn_log_export_audit_event('csv','surgeries',2,$1,'{"month":"2026-11"}'::jsonb)`, [FAC_A]);
  await db.exec('COMMIT');
  const after = (await db.query('SELECT count(*)::int n FROM public.audit_logs')).rows[0].n;
  assert.equal(after, before + 1);
  const out = await asUser(db, { userId: U.outsider }, (tx) => tx.query(`SELECT public.fn_authorize_export($1,'csv',false) d`, [FAC_A]));
  assert.ok(out.ok, out.error);
  assert.equal(out.value.rows[0].d.allowed, false);
});

test('every public view is security_invoker (views respect underlying RLS)', async () => {
  const bad = (await db.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind='v'
       AND NOT COALESCE('security_invoker=true' = ANY(c.reloptions) OR 'security_invoker=on' = ANY(c.reloptions), false)`)).rows;
  assert.deepEqual(bad.map((r) => r.relname), []);
});

test('service_role (integrations) still reads all facilities', async () => {
  const r = await asUser(db, { role: 'service_role' }, (tx) => tx.query('SELECT DISTINCT facility_id FROM public.surgeries'));
  assert.ok(r.ok, r.error);
  assert.ok(r.value.rows.length >= 2);
});

// Runs last: mutates schema. Requirement (Phase 1C): rollback must not restore anonymous access.
test('176 rollback does not re-open anonymous or cross-tenant access', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { MIGRATIONS_DIR } = await import('./pgHarness.mjs');
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '176_reporting_security_tenant_hardening_down.sql'), 'utf8'));
  const anonPolicies = (await db.query(`SELECT tablename, policyname FROM pg_policies
     WHERE schemaname='public' AND (roles && ARRAY['anon','public']::name[]) AND tablename NOT IN (SELECT unnest($1::text[]))`,
     [[...ANON_REFERENCE_ALLOWLIST]])).rows;
  const leaks = [];
  for (const r of await relations(['r', 'v', 'm', 'p'])) {
    const res = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT count(*)::int n FROM public."${r.relname}"`));
    if (res.ok && res.value.rows[0].n > 0 && !ANON_REFERENCE_ALLOWLIST.has(r.relname)) leaks.push(`${r.relname}=${res.value.rows[0].n}`);
  }
  assert.deepEqual(leaks, []);
  const out = await asUser(db, { userId: U.outsider }, (tx) => tx.query('SELECT id FROM public.surgeries'));
  assert.ok(!out.ok || out.value.rows.length === 0);
  // Informational: policies still naming anon/public after rollback (should be only fail-closed ones).
  assert.ok(Array.isArray(anonPolicies));
});
