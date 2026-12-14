// Emergency anon containment (supabase/emergency/anon_access_containment.sql) applied to a
// production-like schema: migrations up to 175 only (176-179 NOT applied). Synthetic data only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, asUser, REPO_ROOT } from './pgHarness.mjs';

const FAC = 'eeeeeeee-0000-0000-0000-0000000000a1';
let db;
let authBefore;

// Query 1 of the read-only verification script (supabase/emergency/verify_anon_exposure.sql).
const exposureQuery = () => {
  const sql = fs.readFileSync(path.join(REPO_ROOT, 'supabase', 'emergency', 'verify_anon_exposure.sql'), 'utf8');
  return sql.slice(sql.indexOf('SELECT c.relname AS table_name'), sql.indexOf('-- 2.')).trim().replace(/;\s*$/, '');
};

const grantSnapshot = async (role) => (await db.query(`
  SELECT c.relname, has_table_privilege($1, c.oid, 'SELECT') s, has_table_privilege($1, c.oid, 'INSERT') i,
         has_table_privilege($1, c.oid, 'UPDATE') u, has_table_privilege($1, c.oid, 'DELETE') d
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind IN ('r','v','m','p') ORDER BY 1`, [role])).rows;

before(async () => {
  db = await createDb();
  await applyAllMigrations(db, { only: (f) => f < '176' });
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('eeeeeeee-0000-0000-0000-000000000001','Synthetic Containment Org') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES ('${FAC}','eeeeeeee-0000-0000-0000-000000000001','Synthetic Containment Facility','UTC') ON CONFLICT DO NOTHING;
    INSERT INTO public.surgeries (facility_id, doctor_name, date, status, expected_reimbursement) VALUES ('${FAC}','Synthetic Surgeon','2026-11-02','Completed',1000);
    INSERT INTO public.sis_sync_batches (facility_id, batch_code, sha256_sync_seal) VALUES ('${FAC}','SYN-CONTAIN-1', repeat('a',64));
  `);
});

test('pre-containment baseline reproduces the exposure (anon reads facility data)', async () => {
  const b = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT count(*)::int n FROM public.sis_sync_batches'));
  assert.ok(b.ok && b.value.rows[0].n > 0, 'expected the pre-176 fail-open exposure to be reproducible');
  const exposed = (await db.query(exposureQuery())).rows.map((r) => r.table_name);
  assert.ok(exposed.includes('sis_sync_batches'), 'read-only verification query detects the exposure');
  authBefore = await grantSnapshot('authenticated');
});

test('after containment: anon has no table, view or function privilege in public', async () => {
  await db.exec(fs.readFileSync(path.join(REPO_ROOT, 'supabase', 'emergency', 'anon_access_containment.sql'), 'utf8'));
  const tables = (await db.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind IN ('r','v','m','p') AND has_table_privilege('anon', c.oid, 'SELECT')`)).rows;
  assert.deepEqual(tables, []);
  const fns = (await db.query(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND has_function_privilege('anon', p.oid, 'EXECUTE')`)).rows;
  assert.deepEqual(fns, []);
  const b = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT count(*)::int n FROM public.sis_sync_batches'));
  assert.equal(b.ok, false);
  assert.match(b.error, /permission denied/);
  // Read-only verification query must be clean after containment.
  assert.deepEqual((await db.query(exposureQuery())).rows, []);
});

test('containment does not change authenticated table privileges', async () => {
  const after = await grantSnapshot('authenticated');
  const lost = authBefore.filter((b) => {
    const a = after.find((x) => x.relname === b.relname);
    return (b.s && !a.s) || (b.i && !a.i) || (b.u && !a.u) || (b.d && !a.d);
  }).map((x) => x.relname);
  assert.deepEqual(lost, []);
});

test('containment is idempotent', async () => {
  await db.exec(fs.readFileSync(path.join(REPO_ROOT, 'supabase', 'emergency', 'anon_access_containment.sql'), 'utf8'));
  const tables = (await db.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind IN ('r','v') AND has_table_privilege('anon', c.oid, 'SELECT')`)).rows[0].n;
  assert.equal(tables, 0);
});
