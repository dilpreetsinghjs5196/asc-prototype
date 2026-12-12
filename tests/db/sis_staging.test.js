// Validates the existing SIS staging RPC shipped with the Chrome extension
// (chrome-extension/.../backend/staging.sql, called by Edge Function backend/ingest-sis-staging).
// Real PostgreSQL (PGlite) with Supabase role shim; synthetic connector/facility/user ids only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const STAGING_SQL = path.join(here, '..', '..', 'chrome-extension', 'ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix', 'backend', 'staging.sql');

const ORG = 'dddddddd-0000-0000-0000-000000000001';
const FAC = 'dddddddd-0000-0000-0000-0000000000f1';
const FAC_OTHER = 'dddddddd-0000-0000-0000-0000000000f2';
const USER = 'dddddddd-0000-0000-0000-00000000a001';
const OTHER_USER = 'dddddddd-0000-0000-0000-00000000a002';
const CONNECTOR = 'dddddddd-0000-0000-0000-0000000c0001';
const BATCH = 'dddddddd-0000-0000-0000-0000000b0001';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

let db;
const payload = (over = {}) => ({
  schema_version: '6.0-batch',
  status: 'PARTIAL_UNCERTIFIED',
  connector_id: CONNECTOR,
  facility_id: FAC,
  facility_display_name: 'Synthetic SIS Facility',
  batch_id: BATCH,
  sha256: HASH_A,
  records: [],
  ...over,
});
const ingest = async (p, userId = USER) => {
  try {
    const r = await db.query('SELECT public.ingest_sis_staging($1::jsonb, $2::uuid) AS out', [JSON.stringify(p), userId]);
    return { ok: true, out: r.rows[0].out };
  } catch (e) { return { ok: false, error: e.message }; }
};

before(async () => {
  db = await createDb();
  await applyAllMigrations(db);
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic SIS Org') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES ('${FAC}', '${ORG}', 'Synthetic SIS Facility', 'UTC'),
      ('${FAC_OTHER}', '${ORG}', 'Synthetic Other Facility', 'UTC') ON CONFLICT DO NOTHING;
    INSERT INTO auth.users (id, email) VALUES ('${USER}', 'sis-user@example.test'), ('${OTHER_USER}', 'other@example.test') ON CONFLICT DO NOTHING;
  `);
  await db.exec(fs.readFileSync(STAGING_SQL, 'utf8'));
  await db.exec(`INSERT INTO sis_staging.connectors (connector_id, facility_id, facility_display_name, user_id, enabled)
                 VALUES ('${CONNECTOR}', '${FAC}', 'Synthetic SIS Facility', '${USER}', true)`);
});

test('staging.sql applies on top of the full migration chain', async () => {
  const r = await db.query(`SELECT to_regprocedure('public.ingest_sis_staging(jsonb,uuid)') IS NOT NULL ok`);
  assert.equal(r.rows[0].ok, true);
});

test('authorized connector user can stage a batch', async () => {
  const r = await ingest(payload());
  assert.equal(r.ok, true, r.error);
  assert.equal(r.out.status, 'PARTIAL_UNCERTIFIED');
  assert.equal(r.out.facility_id, FAC);
});

test('idempotent replay returns the same result without duplicating rows', async () => {
  const r = await ingest(payload());
  assert.equal(r.ok, true, r.error);
  const n = await db.query(`SELECT count(*)::int n FROM sis_staging.batches WHERE batch_id = $1`, [BATCH]);
  assert.equal(n.rows[0].n, 1);
});

test('same batch id with different content is rejected (idempotency conflict)', async () => {
  const r = await ingest(payload({ sha256: HASH_B }));
  assert.equal(r.ok, false);
  assert.match(r.error, /idempotency conflict/);
});

test('facility authorization: wrong user, wrong facility, wrong display name, disabled connector are rejected', async () => {
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0002' }), OTHER_USER)).error, /not authorized/);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0003', facility_id: FAC_OTHER }))).error, /not authorized/);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0004', facility_display_name: 'Spoofed' }))).error, /not authorized/);
  await db.exec(`UPDATE sis_staging.connectors SET enabled = false WHERE connector_id = '${CONNECTOR}'`);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0005' }))).error, /not authorized/);
  await db.exec(`UPDATE sis_staging.connectors SET enabled = true WHERE connector_id = '${CONNECTOR}'`);
  assert.match((await ingest(payload(), null)).error, /not authorized/);
});

test('validation: wrong schema/status and malformed hash are rejected', async () => {
  assert.match((await ingest(payload({ schema_version: '5.0' }))).error, /invalid batch/);
  assert.match((await ingest(payload({ status: 'CERTIFIED' }))).error, /invalid batch/);
  const bad = await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0006', sha256: 'not-a-hash' }));
  assert.equal(bad.ok, false);
});

test('only service_role may execute the RPC; anon and authenticated cannot; staging schema is closed', async () => {
  const anon = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT public.ingest_sis_staging('{}'::jsonb, '${USER}'::uuid)`));
  assert.equal(anon.ok, false);
  assert.match(anon.error, /permission denied/i);
  const authd = await asUser(db, { userId: USER, email: 'sis-user@example.test' }, (tx) => tx.query(`SELECT public.ingest_sis_staging('{}'::jsonb, '${USER}'::uuid)`));
  assert.equal(authd.ok, false);
  assert.match(authd.error, /permission denied/i);
  const read = await asUser(db, { userId: USER, email: 'sis-user@example.test' }, (tx) => tx.query(`SELECT * FROM sis_staging.batches`));
  assert.equal(read.ok, false);
});

test('staging never writes canonical case tables', async () => {
  const before = (await db.query(`SELECT count(*)::int n FROM public.surgeries WHERE facility_id = $1`, [FAC])).rows[0].n;
  await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0007' }));
  const after = (await db.query(`SELECT count(*)::int n FROM public.surgeries WHERE facility_id = $1`, [FAC])).rows[0].n;
  assert.equal(after, before);
});
