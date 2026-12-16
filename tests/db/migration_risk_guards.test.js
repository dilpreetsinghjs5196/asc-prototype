// Safety guards on the risky migrations (171, 176, 179, 194) and the read-only preflight query.
// Real PostgreSQL (PGlite), synthetic data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const migration = (f) => read(`supabase/migrations/${f}`);
const ORG = 'dddddddd-0000-0000-0000-000000000194';
const FAC = 'dddddddd-0000-0000-0000-0000000001a4';
const ADMIN = '66666666-0000-0000-0000-000000000194';
const NOBODY = '77777777-0000-0000-0000-000000000194';

let db;

// Runs fn in a transaction that is always rolled back.
const scratch = async (fn) => {
  await db.exec('BEGIN');
  try { return await fn(); } finally { await db.exec('ROLLBACK'); }
};
// Migration body without its own transaction, so it can run inside scratch().
const body = (f) => migration(f).replace(/^(BEGIN|COMMIT);\s*$/gm, '');

const addSurgeon = async (first, last) => (await db.query(
  'INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES ($1,$2,$3,$4) RETURNING id', [FAC, first, last, 'Ortho']
)).rows[0].id;
const surgeonExists = async (id) => (await db.query('SELECT 1 FROM public.surgeons WHERE id=$1', [id])).rows.length === 1;

before(async () => {
  db = await createDb();
  const { failed } = await applyAllMigrations(db);
  assert.deepEqual(failed, []);
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic Org 194');
    INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES ('${FAC}', '${ORG}', 'Synthetic Facility 194', 'America/New_York');
    INSERT INTO auth.users (id, email) VALUES ('${ADMIN}', 'admin194@example.test'), ('${NOBODY}', 'nobody194@example.test');
    INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES ('${FAC}', '${ADMIN}', 'facility_admin', true);
    INSERT INTO public.organization_memberships (organization_id, user_id, org_role) VALUES ('${ORG}', '${ADMIN}', 'org_cfo');
  `);
});
after(() => db.close());

test('171 removes only unlinked exact-name placeholders and never changes a case', () => scratch(async () => {
  const unlinked = await addSurgeon('Ron', 'Lieberman');
  const linked = await addSurgeon('Paul', 'Gardner');
  const sameLastName = await addSurgeon('Synthetic', 'Gardner');
  const caseId = (await db.query(
    `INSERT INTO public.surgeries (facility_id, doctor_name, surgeon_id, date, status) VALUES ($1,'Synthetic',$2,CURRENT_DATE - 5,'Completed') RETURNING id`, [FAC, linked]
  )).rows[0].id;
  await db.exec(migration('171_remove_extra_surgeons.sql'));
  assert.equal(await surgeonExists(unlinked), false);
  assert.equal(await surgeonExists(linked), true);
  assert.equal(await surgeonExists(sameLastName), true);
  const c = (await db.query('SELECT status, surgeon_id FROM public.surgeries WHERE id=$1', [caseId])).rows[0];
  assert.equal(c.status, 'Completed');
  assert.equal(Number(c.surgeon_id), Number(linked));
}));

test('171 keeps a placeholder that has a linked record but no cases', () => scratch(async () => {
  const id = await addSurgeon('Katie', 'Backstrand');
  await db.query('INSERT INTO public.surgeon_time_off (facility_id, surgeon_id, start_time, end_time) VALUES ($1,$2,NOW(),NOW() + make_interval(days => 1))', [FAC, id]);
  await db.exec(migration('171_remove_extra_surgeons.sql'));
  assert.equal(await surgeonExists(id), true);
}));

test('176 stops when no active administrator exists, and runs when one does', async () => {
  await scratch(() => db.exec(body('176_reporting_security_tenant_hardening.sql')));
  await scratch(async () => {
    await db.exec(`ALTER TABLE public.facility_memberships DISABLE TRIGGER USER;
                   UPDATE public.facility_memberships SET role = 'viewer' WHERE user_id = '${ADMIN}'`);
    await assert.rejects(db.exec(body('176_reporting_security_tenant_hardening.sql')), /176 stopped: no active administrator/);
  });
});

test('179 stops on an invalid facility time zone', () => scratch(async () => {
  await db.exec('ALTER TABLE public.facilities DISABLE TRIGGER trg_validate_facility_timezone; ALTER TABLE public.facility_memberships DISABLE TRIGGER USER');
  await db.exec(`UPDATE public.facilities SET timezone = 'Eastern Standard' WHERE id = '${FAC}'`);
  await assert.rejects(db.exec(body('179_surgeon_performance_engine_alignment.sql')), /179 stopped: facility/);
}));

test('194 rejects invalid time zones on save and can be re-run', async () => {
  await db.exec(migration('194_enterprise_gate_and_timezone_guard.sql'));
  await assert.rejects(db.exec(`UPDATE public.facilities SET timezone = 'Eastern Standard' WHERE id = '${FAC}'`), /INVALID_TIMEZONE/);
  await scratch(() => db.exec(`UPDATE public.facilities SET timezone = 'America/Chicago' WHERE id = '${FAC}'`));
});

test('194 gates only H11 and requires a facility', async () => {
  const call = (report, facilities) => asUser(db, { userId: ADMIN }, (tx) =>
    tx.query('SELECT public.fn_authorize_enterprise_report($1, $2::uuid[], $3) AS r', [ORG, facilities, report]));
  const denialReasons = await call('PR-168', [FAC]);
  assert.ok(denialReasons.ok, denialReasons.error);
  assert.match((await call('H11', [FAC])).error, /FEATURE_DISABLED/);
  assert.match((await call('H10', [])).error, /FACILITY_REQUIRED/);
  assert.match((await call('H10', null)).error, /FACILITY_REQUIRED/);
});

test('preflight query flags each risk and is a single read-only statement', () => scratch(async () => {
  const sql = read('scripts/diagnostics/preflight_migration_risk.sql');
  const run = async () => Object.fromEntries((await db.query(sql)).rows.map((r) => [Number(r.sort), r]));
  let r = await run();
  assert.equal(r[6].result, 'OK');
  assert.equal(r[7].result, 'REVIEW');
  assert.equal(r[7].ids, NOBODY);
  assert.equal(r[8].result, 'OK');
  await db.exec('ALTER TABLE public.facilities DISABLE TRIGGER trg_validate_facility_timezone; ALTER TABLE public.facility_memberships DISABLE TRIGGER USER');
  await db.exec(`UPDATE public.facilities SET timezone = 'Eastern Standard' WHERE id = '${FAC}';
                 UPDATE public.facility_memberships SET is_active = false WHERE user_id = '${ADMIN}'`);
  await db.exec('SET TRANSACTION READ ONLY'); // the query must work without write access
  r = await run();
  assert.equal(r[6].result, 'STOP');
  assert.equal(r[8].result, 'STOP');
  assert.equal(r[8].ids, FAC);
}));
