// Phase 1C workflow tests at database + engine level (no browser): runs the 10 outstanding
// workflows against the synthetic seed in real PostgreSQL (PGlite) under Supabase roles.
// Browser-level execution of the same flows needs the test backend (STAGING_ENVIRONMENT_SETUP.md).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { computeCaseFinancials, todayIso } from '../../src/utils/financialMetricEngine.js';
import { deriveLiveReconciliationStatus } from '../../src/lib/reconciliationService.js';

let db;
let caseId;
const A = SEED.USERS;
const as = (key, sql, params = []) => asUser(db, { userId: A[key].id }, (tx) => tx.query(sql, params));
const persist = async (key, sql, params = []) => {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role','authenticated',true), set_config('request.jwt.claims',$2,true)`,
      [A[key].id, JSON.stringify({ sub: A[key].id, role: 'authenticated' })]);
    await db.exec('SET LOCAL ROLE authenticated');
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return r;
  } catch (e) { await db.exec('ROLLBACK'); throw e; }
};
const caseRow = async (id) => {
  const r = (await db.query('SELECT * FROM public.surgeries WHERE id=$1', [id])).rows[0];
  return { ...r, date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10) };
};

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0);
  // Volume is covered by synthetic_seed.test.js; a smaller seed keeps parallel runs within memory.
  await db.exec(renderSeedSql(600));
  caseId = (await db.query(`SELECT id FROM public.surgeries WHERE facility_id=$1 AND status='Completed' AND cancelled_at IS NULL
     AND payment_status='UNPAID' AND expected_reimbursement > 0 AND billed_amount > 0 ORDER BY id LIMIT 1`, [SEED.FAC_A])).rows[0].id;
});

test('W2 case editing: biller edits an open (Scheduled) case; facility B admin cannot', async () => {
  const open = (await db.query(`SELECT id FROM public.surgeries WHERE facility_id=$1 AND status='Scheduled' ORDER BY id LIMIT 1`, [SEED.FAC_A])).rows[0].id;
  const ok = await as('billerA', `UPDATE public.surgeries SET notes='synthetic edit' WHERE id=$1 RETURNING id`, [open]);
  assert.ok(ok.ok, ok.error);
  assert.equal(ok.value.rows.length, 1);
  const cross = await as('adminB', `UPDATE public.surgeries SET notes='cross' WHERE id=$1 RETURNING id`, [open]);
  assert.ok(!cross.ok || cross.value.rows.length === 0);
});

// FINDING WF-1C-01 (pre-existing, migration 009 policy "Tenant Scoped Surgeries Update"): non-admin
// roles, including billers, cannot UPDATE Completed/Billed/Void cases. Payment posting through
// db.updateSurgeryBillingAndPayment -> surgeries UPDATE is therefore filtered to 0 rows for billers.
// Before Phase 1C the client returned null (silent "saved"); it now throws RLS_UPDATE_FILTERED.
// Product decision required: billing-column RPC for billing roles, or admin-only posting.
test('WF-1C-01: biller payment UPDATE on a Completed case is filtered by RLS (documented defect)', async () => {
  const r = await as('billerA', `UPDATE public.surgeries SET insurance_paid=1 WHERE id=$1 RETURNING id`, [caseId]);
  assert.ok(r.ok, r.error);
  assert.equal(r.value.rows.length, 0);
});

test('W3/W4 payment recording and partial payment (facility admin) change collections, never recognized revenue', async () => {
  const before = computeCaseFinancials(await caseRow(caseId), { asOfDate: '2026-12-31' });
  const exp = Number(before.expectedReimbursement.value);
  const half = Math.round(exp * 0.5 * 100) / 100;
  const p1 = await persist('adminA', `UPDATE public.surgeries SET insurance_paid=$2, payment_status='PARTIAL', claim_status='PARTIALLY_PAID' WHERE id=$1 RETURNING id`, [caseId, half]);
  assert.equal(p1.rows.length, 1);
  const partial = computeCaseFinancials(await caseRow(caseId), { asOfDate: '2026-12-31' });
  assert.equal(partial.recognizedRevenue.value, before.recognizedRevenue.value);
  assert.equal(partial.insurancePayments.value, half);
  const p2 = await persist('adminA', `UPDATE public.surgeries SET insurance_paid=$2, payment_status='PAID', claim_status='PAID', insurance_pending=0, patient_balance=0 WHERE id=$1 RETURNING id`, [caseId, exp]);
  assert.equal(p2.rows.length, 1);
  const paid = computeCaseFinancials(await caseRow(caseId), { asOfDate: '2026-12-31' });
  assert.equal(paid.recognizedRevenue.value, before.recognizedRevenue.value);
  assert.equal(paid.insurancePayments.value, exp);
});

test('W5 claim denial is flagged and keeps the balance outstanding', async () => {
  const id = (await db.query(`SELECT id FROM public.surgeries WHERE facility_id=$1 AND claim_status='DENIED' AND expected_reimbursement>0 AND cancelled_at IS NULL LIMIT 1`, [SEED.FAC_A])).rows[0].id;
  const f = computeCaseFinancials(await caseRow(id), { asOfDate: '2026-12-31' });
  assert.equal(f.flags.denied, true);
  assert.ok((f.insuranceOutstanding.value ?? 0) > 0);
});

test('W6 patient prepayment counts once as patient cash', async () => {
  const id = (await db.query(`SELECT id FROM public.surgeries WHERE facility_id=$1 AND patient_prepayment>0 LIMIT 1`, [SEED.FAC_A])).rows[0].id;
  const row = await caseRow(id);
  const f = computeCaseFinancials(row, { asOfDate: '2026-12-31' });
  assert.equal(f.patientPayments.value, Math.max(Number(row.patient_paid), Number(row.patient_prepayment)));
});

test('W7 reconciliation status needs evidence (no default balanced)', () => {
  assert.equal(deriveLiveReconciliationStatus({ has835Feed: false, expectedAmount: 1000, totalPaidAmount: 1000 }).status, 'AWAITING_835_ERA');
  assert.equal(deriveLiveReconciliationStatus({ has835Feed: true, expectedAmount: 0, totalPaidAmount: 0 }).status, 'PARTIALLY_RECONCILED');
  assert.equal(deriveLiveReconciliationStatus({ has835Feed: true, expectedAmount: 1000, totalPaidAmount: 600, insurancePaidAmount: 600, patientPaidAmount: 0 }).status, 'UNDERPAYMENT_DISCREPANCY');
});

test('W8 surgeon scorecard view is facility-scoped for the member', async () => {
  const r = await as('adminA', `SELECT DISTINCT facility_id FROM public.v_surgeon_performance_summary`);
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.value.rows.map((x) => x.facility_id), [SEED.FAC_A]);
});

test('W9 payer/payment performance totals under RLS equal superuser totals for the facility', async () => {
  const r = await as('adminA', `SELECT sum(insurance_paid)::float ins, count(*)::int n FROM public.surgeries WHERE status='Completed' AND cancelled_at IS NULL`);
  assert.ok(r.ok, r.error);
  const s = (await db.query(`SELECT sum(insurance_paid)::float ins, count(*)::int n FROM public.surgeries WHERE facility_id=$1 AND status='Completed' AND cancelled_at IS NULL`, [SEED.FAC_A])).rows[0];
  assert.equal(r.value.rows[0].n, s.n);
  assert.ok(Math.abs(r.value.rows[0].ins - s.ins) < 0.01);
});

test('W10 exports: biller PHI allowed; viewer PHI refused; outsider refused; anon denied', async () => {
  const biller = await as('billerA', `SELECT public.fn_authorize_export($1,'csv',true) d`, [SEED.FAC_A]);
  assert.equal(biller.value.rows[0].d.phi_allowed, true);
  const viewer = await as('viewerA', `SELECT public.fn_authorize_export($1,'csv',true) d`, [SEED.FAC_A]);
  assert.equal(viewer.value.rows[0].d.phi_allowed, false);
  const outsider = await as('outsider', `SELECT public.fn_authorize_export($1,'csv',false) d`, [SEED.FAC_A]);
  assert.equal(outsider.value.rows[0].d.allowed, false);
  const anon = await asUser(db, { role: 'anon' }, (tx) => tx.query(`SELECT public.fn_authorize_export($1,'csv',false)`, [SEED.FAC_A]));
  assert.equal(anon.ok, false);
});

test('date boundaries + DST: facility-local as-of; future cases excluded until their date', async () => {
  assert.equal(todayIso('America/New_York', new Date('2026-11-01T05:30:00Z')), '2026-11-01');
  assert.equal(todayIso('America/Phoenix', new Date('2026-03-08T08:30:00Z')), '2026-03-08');
  const row = await caseRow((await db.query(`SELECT id FROM public.surgeries WHERE facility_id=$1 AND date='2027-01-01' LIMIT 1`, [SEED.FAC_A])).rows[0].id);
  assert.equal(computeCaseFinancials(row, { asOfDate: '2026-12-31' }).lifecycle.include, false);
  assert.equal(computeCaseFinancials({ ...row, status: 'Completed', cancelled_at: null }, { asOfDate: '2027-01-01' }).lifecycle.include, true);
});

test('missing financial data: expected reimbursement stays null (not invented)', async () => {
  const id = (await db.query(`SELECT id FROM public.surgeries WHERE expected_reimbursement IS NULL AND status='Completed' AND cancelled_at IS NULL LIMIT 1`)).rows[0].id;
  const f = computeCaseFinancials(await caseRow(id), { asOfDate: '2026-12-31' });
  assert.equal(f.expectedReimbursement.value, null);
});

test('refunds, recoupments and duplicate transaction imports: revenue unchanged, cash reduced, duplicate dropped', () => {
  const f = computeCaseFinancials({ id: 1, date: '2026-10-01', status: 'Completed', billed_amount: 2000, expected_reimbursement: 1000 }, {
    asOfDate: '2026-12-31',
    transactions: [
      { id: 't1', type: 'INSURANCE_PAYMENT', amount: 900, date: '2026-10-20' },
      { id: 't2', type: 'RECOUPMENT', amount: 100, date: '2026-11-15' },
      { id: 't3', type: 'PATIENT_PAYMENT', amount: 100, date: '2026-10-25' },
      { id: 't4', type: 'PATIENT_REFUND', amount: 50, date: '2026-11-20' },
      { id: 't1', type: 'INSURANCE_PAYMENT', amount: 900, date: '2026-10-20' },
    ],
  });
  assert.equal(f.recognizedRevenue.value, 1000);
  assert.equal(f.insurancePayments.value, 900);
  assert.equal(f.refunds.value, 50);
  assert.equal(f.recoupments.value, 100);
});
