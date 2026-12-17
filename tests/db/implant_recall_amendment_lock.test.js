// Migration 195 against the full chain in real PostgreSQL (PGlite) with roles and RLS.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, MIGRATIONS_DIR } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';

const U = SEED.USERS;
let db, surgeryId, deviceId, patientName;

// Commits on success so state carries between steps.
async function as(userKey, sql, params = [], role = 'authenticated') {
  const id = userKey ? U[userKey].id : '';
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)`,
      [id, JSON.stringify({ sub: id || null, role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const { rows } = await db.query(sql, params);
    await db.exec('COMMIT');
    return rows;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}
const recall = (user, args = {}, role) => as(user,
  'SELECT * FROM public.fn_search_implant_recalls($1,NULL,$2,$3,$4)',
  [SEED.FAC_A, args.catalog ?? null, args.lot ?? null, args.serial ?? null], role);
const amend = (user, field, value) => as(user,
  `SELECT public.fn_amend_case_device($1,$2,$3,'INCORRECT_LOT_SERIAL','Checked against package label',$4) AS r`,
  [deviceId, field, value, U.adminB.id]);
const lock = (user, closed, reason = null) => as(user,
  'SELECT public.fn_set_case_implant_lock($1,$2,$3) AS r', [surgeryId, closed, reason]);
const device = async () => (await db.query('SELECT * FROM public.case_devices WHERE id=$1', [deviceId])).rows[0];

before(async () => {
  db = await createDb();
  assert.equal((await applyAllMigrations(db)).failed.length, 0);
  // Must be safe to run twice.
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '195_implant_recall_amendment_lock_fixes.sql'), 'utf8'));
  await db.exec(renderSeedSql(5));
  // The seed does not link cases to patients.
  patientName = 'Synthetic Recall Patient';
  const { rows: [patient] } = await db.query(
    'INSERT INTO public.patients (facility_id, name) VALUES ($1,$2) RETURNING id', [SEED.FAC_A, patientName]);
  const { rows: [surgery] } = await db.query(
    `UPDATE public.surgeries SET patient_id=$2
     WHERE id=(SELECT id FROM public.surgeries WHERE facility_id=$1 ORDER BY id LIMIT 1) RETURNING id`,
    [SEED.FAC_A, patient.id]);
  surgeryId = surgery.id;
  deviceId = (await as('adminA',
    `INSERT INTO public.case_devices (facility_id,surgery_id,device_name,lot_number,catalog_number,unit_cost,verified_acquisition_cost)
     VALUES ($1,$2,'Synthetic Tray','Lot-1','AB_12',100,100) RETURNING id`, [SEED.FAC_A, surgeryId]))[0].id;
});
after(() => db.close());

test('recall search finds the patient regardless of letter case or spaces', async () => {
  const [hit] = await recall('adminA', { lot: ' LOT-1 ' });
  assert.equal(hit.case_device_id, deviceId);
  assert.equal(hit.patient_name, patientName);
  assert.equal((await recall('adminA', { catalog: 'b_1' })).length, 1);
  assert.equal((await recall('adminA', { catalog: '%' })).length, 0);
  assert.equal((await recall('adminA', { lot: 'OTHER' })).length, 0);
  await assert.rejects(recall('adminA', { lot: '  ' }), /Enter a lot/);
});

test('recall search is limited to members of the facility', async () => {
  await assert.rejects(recall('adminB', { lot: 'LOT-1' }), /FORBIDDEN/);
  await assert.rejects(recall('outsider', { lot: 'LOT-1' }), /FORBIDDEN/);
  await assert.rejects(recall(null, { lot: 'LOT-1' }, 'anon'), /permission denied/);
});

test('lock blocks direct edits, inserts and deletes; unlock needs an admin and a reason', async () => {
  await assert.rejects(as('adminA', 'UPDATE public.case_devices SET is_closed=true WHERE id=$1', [deviceId]), /lock action/);
  await assert.rejects(lock('viewerA', true), /FORBIDDEN/);
  await assert.rejects(lock('adminB', true), /FORBIDDEN/);
  await lock('billerA', true);
  assert.equal((await device()).closed_by, U.billerA.id);

  await assert.rejects(as('adminA', `UPDATE public.case_devices SET lot_number='X' WHERE id=$1`, [deviceId]), /locked/);
  await assert.rejects(as('adminA', 'DELETE FROM public.case_devices WHERE id=$1', [deviceId]), /locked/);
  await assert.rejects(as('adminA',
    `INSERT INTO public.case_devices (facility_id,surgery_id,device_name) VALUES ($1,$2,'Late')`,
    [SEED.FAC_A, surgeryId]), /locked/);
  await assert.rejects(lock('billerA', false, 'A long enough reason'), /only an administrator/);
  await assert.rejects(lock('adminA', false, 'short'), /at least 10/);
});

test('corrections work on a locked case, keep quantities balanced and log the real user', async () => {
  await amend('billerA', 'lot_number', 'LOT-2');
  await amend('billerA', 'quantity_implanted', '2');
  const row = await device();
  assert.equal(row.lot_number, 'LOT-2');
  assert.equal(row.quantity_opened, 2);
  const { rows: cost } = await db.query('SELECT implants_cost FROM public.surgeries WHERE id=$1', [surgeryId]);
  assert.equal(Number(cost[0].implants_cost), 200);

  await amend('billerA', 'quantity_wasted', '2');
  assert.equal((await device()).usage_status, 'CONTAMINATED_WASTED');
  await amend('billerA', 'quantity_wasted', '0');
  assert.equal((await device()).waste_reason, null);

  const log = await as('adminA',
    'SELECT * FROM public.case_device_amendments WHERE case_device_id=$1 ORDER BY amendment_sequence', [deviceId]);
  assert.deepEqual(log.slice(0, 3).map((r) => r.field_name), ['lot_number', 'quantity_implanted', 'quantity_opened']);
  assert.equal(Number(log[1].cost_delta), 100);
  assert.ok(log.every((r) => r.amended_by === U.billerA.id && r.approval_status === 'PENDING'));

  await assert.rejects(amend('billerA', 'facility_id', SEED.FAC_B), /cannot be corrected/);
  await assert.rejects(amend('billerA', 'lot_number', ' '), /Keep a lot or serial/);
  await assert.rejects(amend('billerA', 'quantity_wasted', '9'), /cannot exceed/);
  await assert.rejects(amend('billerA', 'lot_number', 'LOT-2'), /same as/);
  await assert.rejects(amend('viewerA', 'lot_number', 'L3'), /FORBIDDEN/);
  await assert.rejects(amend('adminB', 'lot_number', 'L3'), /FORBIDDEN/);
  await assert.rejects(
    as('adminA', 'DELETE FROM public.case_device_amendments WHERE case_device_id=$1', [deviceId]), /permission denied/);
});

test('an admin unlock records the reason and reopens editing', async () => {
  await lock('adminA', false, 'Wrong tray was recorded');
  await as('adminA', `UPDATE public.case_devices SET lot_number='LOT-3' WHERE id=$1`, [deviceId]);
  assert.equal((await device()).lot_number, 'LOT-3');
  const { rows } = await db.query(`SELECT actor_id FROM public.audit_logs WHERE change_reason LIKE '%Wrong tray was recorded'`);
  assert.equal(rows[0].actor_id, U.adminA.id);
});
