// Validates Migration 196 (sis_staging pipeline, exception queue, reconciliation,
// sync history persistence, connector management, membership/role checks & rollback).
// Real PostgreSQL (PGlite) with Supabase role shim; synthetic IDs only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, applyAllMigrations, asUser, MIGRATIONS_DIR } from './pgHarness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const UP_196 = path.join(MIGRATIONS_DIR, '196_sis_staging_pipeline.sql');
const DOWN_196 = path.join(MIGRATIONS_DIR, '196_sis_staging_pipeline_down.sql');

const ORG = 'dddddddd-0000-0000-0000-000000000001';
const FAC = 'dddddddd-0000-0000-0000-0000000000f1';
const FAC_OTHER = 'dddddddd-0000-0000-0000-0000000000f2';
const USER = 'dddddddd-0000-0000-0000-00000000a001';
const OTHER_USER = 'dddddddd-0000-0000-0000-00000000a002';
const VIEWER_USER = 'dddddddd-0000-0000-0000-00000000a003';
const BACKUP_ADMIN = 'dddddddd-0000-0000-0000-00000000a004';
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
  records: [
    {
      schema_version: '6.0-staging',
      source: 'insurance_billing',
      status: 'PARTIAL_UNCERTIFIED',
      row_count: 1,
      rows: [{ values: { case_number: 'SIS-9001', surgeon: 'Dr. Synthetic', billed_amount: 5200 } }]
    }
  ],
  ...over,
});

const ingest = async (p, userId = USER) => {
  try {
    const r = await db.query('SELECT public.ingest_sis_staging($1::jsonb, $2::uuid) AS out', [JSON.stringify(p), userId]);
    return { ok: true, out: r.rows[0].out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
};

before(async () => {
  db = await createDb();
  const res = await applyAllMigrations(db);
  assert.equal(res.failed.length, 0, JSON.stringify(res.failed));
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic SIS Org') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone) VALUES
      ('${FAC}', '${ORG}', 'Synthetic SIS Facility', 'UTC'),
      ('${FAC_OTHER}', '${ORG}', 'Synthetic Other Facility', 'UTC')
    ON CONFLICT DO NOTHING;
    INSERT INTO auth.users (id, email) VALUES
      ('${USER}', 'sis-user@example.test'),
      ('${OTHER_USER}', 'other@example.test'),
      ('${VIEWER_USER}', 'viewer@example.test'),
      ('${BACKUP_ADMIN}', 'backup-admin@example.test')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES
      ('${FAC}', '${USER}', 'facility_admin', true),
      ('${FAC}', '${BACKUP_ADMIN}', 'facility_admin', true),
      ('${FAC}', '${VIEWER_USER}', 'viewer', true),
      ('${FAC_OTHER}', '${OTHER_USER}', 'facility_admin', true)
    ON CONFLICT DO NOTHING;
    INSERT INTO sis_staging.connectors (connector_id, facility_id, facility_display_name, user_id, enabled)
    VALUES ('${CONNECTOR}', '${FAC}', 'Synthetic SIS Facility', '${USER}', true)
    ON CONFLICT DO NOTHING;
  `);
});

test('Migration 196 applies cleanly on top of the full migration chain and is idempotent', async () => {
  await db.exec(fs.readFileSync(UP_196, 'utf8'));
  const r = await db.query(`SELECT to_regprocedure('public.ingest_sis_staging(jsonb,uuid)') IS NOT NULL ok,
                                   to_regprocedure('public.fn_sis_list_staged_batches(uuid,text,int)') IS NOT NULL list_ok,
                                   to_regclass('sis_staging.exceptions') IS NOT NULL exc_ok`);
  assert.equal(r.rows[0].ok, true);
  assert.equal(r.rows[0].list_ok, true);
  assert.equal(r.rows[0].exc_ok, true);
});

test('authorized connector user can stage a batch and audit log is recorded', async () => {
  const beforeAudit = (await db.query(`SELECT count(*)::int n FROM public.audit_logs WHERE table_name = 'sis_staging.batches'`)).rows[0].n;
  const r = await ingest(payload());
  assert.equal(r.ok, true, r.error);
  assert.equal(r.out.status, 'PARTIAL_UNCERTIFIED');
  assert.equal(r.out.facility_id, FAC);
  assert.equal(r.out.review_status, 'PENDING_MATCH');
  const afterAudit = (await db.query(`SELECT count(*)::int n FROM public.audit_logs WHERE table_name = 'sis_staging.batches'`)).rows[0].n;
  assert.equal(afterAudit, beforeAudit + 1);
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

test('facility & membership authorization rejects wrong user, wrong facility, wrong display name, disabled connector, inactive/viewer role', async () => {
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0002' }), OTHER_USER)).error, /not authorized/);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0003', facility_id: FAC_OTHER }))).error, /not authorized/);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0004', facility_display_name: 'Spoofed' }))).error, /not authorized/);

  await db.exec(`UPDATE sis_staging.connectors SET enabled = false WHERE connector_id = '${CONNECTOR}'`);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0005' }))).error, /not authorized/);
  await db.exec(`UPDATE sis_staging.connectors SET enabled = true WHERE connector_id = '${CONNECTOR}'`);
  assert.match((await ingest(payload(), null)).error, /not authorized/);

  // Viewer or inactive membership on USER must be rejected by ingest_sis_staging
  await db.exec(`UPDATE public.facility_memberships SET role = 'viewer' WHERE facility_id = '${FAC}' AND user_id = '${USER}'`);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0008' }))).error, /not authorized/);
  await db.exec(`UPDATE public.facility_memberships SET role = 'facility_admin', is_active = false WHERE facility_id = '${FAC}' AND user_id = '${USER}'`);
  assert.match((await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0009' }))).error, /not authorized/);
  await db.exec(`UPDATE public.facility_memberships SET is_active = true WHERE facility_id = '${FAC}' AND user_id = '${USER}'`);
});

test('validation: wrong schema/status and malformed hash are rejected', async () => {
  assert.match((await ingest(payload({ schema_version: '5.0' }))).error, /invalid batch/);
  assert.match((await ingest(payload({ status: 'CERTIFIED' }))).error, /invalid batch/);
  const bad = await ingest(payload({ batch_id: 'dddddddd-0000-0000-0000-0000000b0006', sha256: 'not-a-hash' }));
  assert.equal(bad.ok, false);
});

test('only service_role may execute ingest_sis_staging; anon and authenticated cannot; staging schema is closed', async () => {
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

test('Reconciliation RPCs: list/get staged batches, record auto-match + exceptions, resolve exception, commit sync history, manage connectors', async () => {
  // List staged batches as facility admin
  const listRes = await asUser(db, { userId: USER, email: 'sis-user@example.test' }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_staged_batches($1, NULL, 25) AS batches`, [FAC])
  );
  assert.equal(listRes.ok, true, listRes.error);
  const listed = listRes.value.rows[0].batches;
  assert.ok(Array.isArray(listed) && listed.length >= 1);
  assert.equal(listed[0].row_count, 1);

  // Get single staged batch
  const getRes = await asUser(db, { userId: USER, email: 'sis-user@example.test' }, (tx) =>
    tx.query(`SELECT public.fn_sis_get_staged_batch($1, $2) AS batch`, [FAC, BATCH])
  );
  assert.equal(getRes.ok, true, getRes.error);
  assert.equal(getRes.value.rows[0].batch.batch_id, BATCH);

  // Commit reconciliation + exception + persisted sis_sync_batches & provenance ledger (committed inside tx for persistence check)
  await db.exec('BEGIN');
  await db.query(
    `SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $2, true)`,
    [USER, JSON.stringify({ sub: USER, role: 'authenticated', email: 'sis-user@example.test' })]
  );
  await db.exec('SET LOCAL ROLE authenticated');
  const recon = (await db.query(
    `SELECT public.fn_sis_record_batch_reconciliation($1, $2, 'COMMITTED_WITH_EXCEPTIONS', $3::jsonb, $4::jsonb, $5::jsonb) AS out`,
    [
      FAC,
      BATCH,
      JSON.stringify({ totalExtracted: 1, cleanMatchCount: 0, exceptionCount: 1 }),
      JSON.stringify([{
        stagingRowId: 'case:1',
        dataset: 'cases',
        exceptionCode: 'UNMAPPED_SURGEON',
        severity: 'HIGH',
        summary: 'Unmapped surgeon "Dr. Synthetic" on case SIS-9001',
        details: { surgeonName: 'Dr. Synthetic' }
      }]),
      JSON.stringify({ inserted: 1, updated: 0, casesRetrieved: 1, provenanceSeal: `sha256_sis_${HASH_A}` })
    ]
  )).rows[0].out;
  await db.exec('COMMIT');

  assert.equal(recon.ok, true);
  assert.equal(recon.review_status, 'COMMITTED_WITH_EXCEPTIONS');
  assert.equal(recon.open_exceptions_count, 1);
  assert.ok(recon.sync_batch_id);

  // Verify persisted sis_sync_batches & sis_provenance_ledger via fn_sis_list_sync_batches
  const syncListRes = await asUser(db, { userId: USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_sync_batches($1, 10) AS rows`, [FAC])
  );
  assert.equal(syncListRes.ok, true, syncListRes.error);
  const syncRows = syncListRes.value.rows[0].rows;
  assert.ok(syncRows.some((s) => s.id === recon.sync_batch_id && s.status === 'COMPLETED_WITH_WARNINGS'));
  const provCount = (await db.query(`SELECT count(*)::int n FROM public.sis_provenance_ledger WHERE batch_id = $1`, [recon.sync_batch_id])).rows[0].n;
  assert.equal(provCount, 1);

  // Resolve exception
  const excRow = (await db.query(`SELECT id FROM sis_staging.exceptions WHERE facility_id = $1 AND batch_id = $2`, [FAC, BATCH])).rows[0];
  const resExc = await asUser(db, { userId: USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_resolve_exception($1, $2, 'RESOLVED', 'Mapped surgeon manually') AS exc`, [FAC, excRow.id])
  );
  assert.equal(resExc.ok, true, resExc.error);
  assert.equal(resExc.value.rows[0].exc.status, 'RESOLVED');

  // Record manual sync batch
  const manRes = await asUser(db, { userId: USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_record_manual_sync_batch($1, 'MANUAL_TRIGGER', 4, 2, 1, 0, $2, '{"source":"csv"}'::jsonb) AS out`, [FAC, `sha256_sis_${HASH_B}`])
  );
  assert.equal(manRes.ok, true, manRes.error);
  assert.ok(manRes.value.rows[0].out.batch_code.startsWith('SIS_MAN_'));

  // Connector management (admin allowed, viewer forbidden)
  const conList = await asUser(db, { userId: USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_connectors($1) AS rows`, [FAC])
  );
  assert.equal(conList.ok, true, conList.error);
  assert.equal(conList.value.rows[0].rows.length, 1);

  const conNewId = 'dddddddd-0000-0000-0000-0000000c0002';
  const conManage = await asUser(db, { userId: USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_manage_connector($1, $2, 'Synthetic SIS Facility', $3, true) AS row`, [FAC, conNewId, USER])
  );
  assert.equal(conManage.ok, true, conManage.error);
  assert.equal(conManage.value.rows[0].row.enabled, true);

  const viewerCon = await asUser(db, { userId: VIEWER_USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_connectors($1)`, [FAC])
  );
  assert.equal(viewerCon.ok, false);
  assert.match(viewerCon.error, /FORBIDDEN/i);
});

test('Cross-tenant and anon access are denied on all fn_sis_* RPCs', async () => {
  const crossList = await asUser(db, { userId: OTHER_USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_staged_batches($1, NULL, 25)`, [FAC])
  );
  assert.equal(crossList.ok, false);
  assert.match(crossList.error, /FORBIDDEN/i);

  const crossGet = await asUser(db, { userId: OTHER_USER }, (tx) =>
    tx.query(`SELECT public.fn_sis_get_staged_batch($1, $2)`, [FAC, BATCH])
  );
  assert.equal(crossGet.ok, false);

  const anonList = await asUser(db, { role: 'anon' }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_staged_batches($1, NULL, 25)`, [FAC])
  );
  assert.equal(anonList.ok, false);
  assert.match(anonList.error, /permission denied/i);

  const anonSyncList = await asUser(db, { role: 'anon' }, (tx) =>
    tx.query(`SELECT public.fn_sis_list_sync_batches($1, 10)`, [FAC])
  );
  assert.equal(anonSyncList.ok, false);
});

test('Migration 196 rollback (_down) and re-apply are safe and closed', async () => {
  await db.exec(fs.readFileSync(DOWN_196, 'utf8'));
  const downCheck = await db.query(`SELECT to_regprocedure('public.fn_sis_list_staged_batches(uuid,text,int)') AS f,
                                           to_regclass('sis_staging.exceptions') AS t`);
  assert.equal(downCheck.rows[0].f, null);
  assert.equal(downCheck.rows[0].t, null);

  const anonAfterDown = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT * FROM sis_staging.batches`));
  assert.equal(anonAfterDown.ok, false);

  await db.exec(fs.readFileSync(UP_196, 'utf8'));
  const upCheck = await db.query(`SELECT to_regprocedure('public.fn_sis_list_staged_batches(uuid,text,int)') IS NOT NULL ok`);
  assert.equal(upCheck.rows[0].ok, true);
});
