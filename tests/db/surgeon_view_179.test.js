// Migration 179: v_surgeon_performance_summary aligned with financialMetricEngine.js.
// Real PostgreSQL (PGlite), synthetic facilities/surgeons/cases only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';

const ORG = 'cccccccc-0000-0000-0000-000000000179';
const FAC = 'cccccccc-0000-0000-0000-0000000001a9';
const FAC_OTHER = 'cccccccc-0000-0000-0000-0000000001b9';
const MEMBER = '44444444-0000-0000-0000-000000000179';
const OTHER = '55555555-0000-0000-0000-000000000179';

let db;
let S1;
let S2;
const iso = (d) => d.toISOString().slice(0, 10);
const today = new Date();
const past = iso(new Date(today.getTime() - 10 * 86400000));
const future = iso(new Date(today.getTime() + 20 * 86400000));
const engineRows = [];

const addCase = async (fields) => {
  const cols = Object.keys(fields);
  const vals = Object.values(fields);
  const r = await db.query(
    `INSERT INTO public.surgeries (facility_id, doctor_name, ${cols.join(',')}) VALUES ($1, 'Synthetic Surgeon', ${cols.map((_, i) => `$${i + 2}`).join(',')}) RETURNING id`,
    [FAC, ...vals]
  );
  engineRows.push({ id: r.rows[0].id, ...fields });
  return r.rows[0].id;
};

before(async () => {
  db = await createDb();
  await applyAllMigrations(db);
  await db.exec(`
    INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Synthetic Org 179') ON CONFLICT DO NOTHING;
    INSERT INTO public.facilities (id, organization_id, name, timezone)
      VALUES ('${FAC}', '${ORG}', 'Synthetic Facility 179', 'UTC'),
             ('${FAC_OTHER}', '${ORG}', 'Synthetic Facility 179B', 'UTC') ON CONFLICT DO NOTHING;
    INSERT INTO auth.users (id, email) VALUES ('${MEMBER}', 'member179@example.test'), ('${OTHER}', 'other179@example.test') ON CONFLICT DO NOTHING;
    INSERT INTO public.facility_memberships (facility_id, user_id, role, is_active) VALUES
      ('${FAC}', '${MEMBER}', 'facility_admin', true), ('${FAC_OTHER}', '${OTHER}', 'facility_admin', true);
  `);
  S1 = (await db.query(`INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES ($1,'Synthetic','One','Ortho') RETURNING id`, [FAC])).rows[0].id;
  S2 = (await db.query(`INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES ($1,'Synthetic','Two','Ortho') RETURNING id`, [FAC])).rows[0].id;

  // c1: contractual write-off (billed 1500, expected 1000, write_off 500) -> revenue 1000, not 500.
  await addCase({ surgeon_id: S1, date: past, status: 'Completed', billed_amount: 1500, expected_reimbursement: 1000, write_off: 500, supplies_cost: 100 });
  // c2: two surgeons, both flagged primary, 60/40 -> split without duplication.
  const c2 = await addCase({ surgeon_id: S1, date: past, status: 'Completed', expected_reimbursement: 2000, actual_duration_minutes: 90 });
  await db.query(`INSERT INTO public.case_surgeons (facility_id, surgery_id, surgeon_id, role, attribution_percentage, is_primary) VALUES
    ($1,$2,$3,'Primary',60,true), ($1,$2,$4,'Co-Surgeon',40,true)`, [FAC, c2, S1, S2]);
  // c3: future scheduled -> projected only.
  await addCase({ surgeon_id: S1, date: future, status: 'Scheduled', expected_reimbursement: 5000 });
  // c4: cancelled_at set -> excluded; c5: Cancelled status -> excluded.
  await addCase({ surgeon_id: S1, date: past, status: 'Completed', expected_reimbursement: 700, cancelled_at: new Date().toISOString() });
  await addCase({ surgeon_id: S1, date: past, status: 'Cancelled', expected_reimbursement: 800 });
  // c6: collections recorded separately from expected revenue.
  await addCase({ surgeon_id: S1, date: past, status: 'Completed', expected_reimbursement: 3000, insurance_paid: 1000, patient_paid: 200 });
});

const viewRows = async () => (await db.query(
  `SELECT surgeon_id, total_cases_done::int n, total_attributed_revenue::float rev, total_attributed_collections::float col,
          projected_case_count::int pn, projected_expected_revenue::float prev, avg_duration_minutes::float dur
     FROM public.v_surgeon_performance_summary WHERE facility_id=$1`, [FAC])).rows;

test('actual revenue excludes future, cancelled and cancelled_at cases; projected is separate', async () => {
  const rows = await viewRows();
  const s1 = rows.find((r) => String(r.surgeon_id) === String(S1));
  assert.equal(s1.n, 3); // c1, c2 (shared), c6
  assert.equal(s1.rev, 1000 + 1200 + 3000);
  assert.equal(s1.pn, 1);
  assert.equal(s1.prev, 5000);
});

test('multi-surgeon attribution is normalised and does not duplicate facility revenue', async () => {
  const rows = await viewRows();
  const s2 = rows.find((r) => String(r.surgeon_id) === String(S2));
  assert.equal(s2.rev, 800);
  const viewTotal = rows.reduce((a, r) => a + (r.rev || 0), 0);
  const engineTotal = engineRows.reduce((a, c) => a + (computeCaseFinancials(c, { asOfDate: iso(today) }).recognizedRevenue.value || 0), 0);
  assert.equal(viewTotal, engineTotal);
  assert.equal(viewTotal, 6000);
});

test('collections are actual cash, never expected reimbursement', async () => {
  const s1 = (await viewRows()).find((r) => String(r.surgeon_id) === String(S1));
  assert.equal(s1.col, 1200);
});

test('no invented duration defaults: average uses recorded actuals only', async () => {
  const s1 = (await viewRows()).find((r) => String(r.surgeon_id) === String(S1));
  assert.equal(s1.dur, 90);
});

test('facility authorization: member sees own rows, other tenant sees none, anon denied', async () => {
  const mine = await asUser(db, { userId: MEMBER }, (tx) => tx.query('SELECT facility_id FROM public.v_surgeon_performance_summary'));
  assert.ok(mine.ok, mine.error);
  assert.ok(mine.value.rows.length > 0);
  assert.ok(mine.value.rows.every((r) => r.facility_id === FAC));
  const other = await asUser(db, { userId: OTHER }, (tx) => tx.query('SELECT 1 FROM public.v_surgeon_performance_summary WHERE facility_id=$1', [FAC]));
  assert.ok(other.ok, other.error);
  assert.equal(other.value.rows.length, 0);
  const anon = await asUser(db, { role: 'anon' }, (tx) => tx.query('SELECT 1 FROM public.v_surgeon_performance_summary'));
  assert.equal(anon.ok, false);
  assert.match(anon.error, /permission denied/);
});

test('rounding rule: allocation at full precision, rounded half-up to cents per surgeon row only', async () => {
  // 1,000.00 split three ways equally. Each surgeon's share is 333.333...; the view rounds each
  // surgeon total once (2 dp). Sum of rounded surgeon rows can differ from the case total by at most
  // 0.005 x number of surgeon rows. This is an allocation-presentation residual, not a calculation
  // defect: facility totals must be taken from case-level sums, never by adding surgeon rows.
  const S3 = (await db.query(`INSERT INTO public.surgeons (facility_id, firstname, lastname, specialty) VALUES ($1,'Synthetic','Three','Ortho') RETURNING id`, [FAC])).rows[0].id;
  const before = await viewRows();
  const c = await addCase({ surgeon_id: S1, date: past, status: 'Completed', expected_reimbursement: 1000 });
  await db.query(`INSERT INTO public.case_surgeons (facility_id, surgery_id, surgeon_id, role, attribution_percentage, is_primary) VALUES
    ($1,$2,$3,'Primary',1,true), ($1,$2,$4,'Co-Surgeon',1,false), ($1,$2,$5,'Assistant',1,false)`, [FAC, c, S1, S2, S3]);
  const after = await viewRows();
  const total = (rows) => rows.reduce((a, r) => a + Math.round(r.rev * 100), 0);
  const residualCents = Math.abs(total(after) - total(before) - 100000);
  assert.ok(residualCents <= Math.ceil(0.5 * after.length), `residual ${residualCents}c exceeds derived bound`);
  const s3 = after.find((r) => r.surgeon_id === S3);
  assert.equal(s3.rev, 333.33);
});
