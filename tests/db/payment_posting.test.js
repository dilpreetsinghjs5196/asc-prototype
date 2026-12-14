// Phase 1D: payment posting RPCs (migration 180) against the full migration chain in real
// PostgreSQL (PGlite) with Supabase roles, RLS and the synthetic seed's users/facilities.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';
import { assertPaymentConfirmed, PaymentPostingError } from '../../src/utils/paymentPostingResult.js';

const U = SEED.USERS;
let db;
const C = {}; // case ids

// Committing call as a user (state persists between tests). Returns { ok, value | error }.
async function call(userKey, sql, params = [], role = 'authenticated') {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role, email: u?.email || null })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, value: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}
const post = (userKey, surgeryId, kind, amount, ref, key, extra = {}) => call(userKey,
  `SELECT public.fn_post_case_payment($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10::date,$11) AS r`,
  [surgeryId, kind, amount, extra.date || '2026-12-01', ref, key, extra.claimId || null, 'Synthetic Payer', 'EFT', extra.remittanceDate || null, null]);
const surg = async (id) => (await db.query('SELECT * FROM public.surgeries WHERE id=$1', [id])).rows[0];
const engine = (row) => computeCaseFinancials({ ...row, date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : String(row.date).slice(0, 10) }, { asOfDate: '2026-12-31' });

async function mkCase(fac, status, expected = 1000) {
  const r = await db.query(`INSERT INTO public.surgeries (facility_id, doctor_name, date, status, billed_amount, expected_reimbursement,
      insurance_paid, patient_paid, patient_prepayment, insurance_pending, patient_balance, claim_status, payment_status, notes)
    VALUES ($1,'Dr. Synthetic','2026-11-15',$2,2000,$3,0,0,0,$3,0,'BILLED','UNPAID','synthetic clinical note') RETURNING id`, [fac, status, expected]);
  return r.rows[0].id;
}

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(40));
  C.completed = await mkCase(SEED.FAC_A, 'Completed');
  C.completed2 = await mkCase(SEED.FAC_A, 'Completed');
  C.billed = await mkCase(SEED.FAC_A, 'Billed');
  C.multi = await mkCase(SEED.FAC_A, 'Completed', 1500);
  C.voided = await mkCase(SEED.FAC_A, 'Void');
  C.scheduled = await mkCase(SEED.FAC_A, 'Scheduled', 800);
  C.facB = await mkCase(SEED.FAC_B, 'Completed');
  C.dup = await mkCase(SEED.FAC_A, 'Completed');
  C.rev = await mkCase(SEED.FAC_A, 'Completed');
  C.report = await mkCase(SEED.FAC_A, 'Completed', 1200);
});

test('1. biller posts insurance payment against a completed case', async () => {
  const r = await post('billerA', C.completed, 'INSURANCE_PRIMARY', 400, 'EFT-1001', 'k-1');
  assert.ok(r.ok, r.error);
  const s = await surg(C.completed);
  assert.equal(Number(s.insurance_paid), 400);
  assert.equal(Number(s.insurance_pending), 600);
  assert.equal(s.payment_status, 'PARTIAL');
});

test('2. biller posts patient payment against a completed case', async () => {
  const r = await post('billerA', C.completed2, 'PATIENT', 50, 'CC-2001', 'k-2');
  assert.ok(r.ok, r.error);
  assert.equal(Number((await surg(C.completed2)).patient_paid), 50);
});

test('3. biller posts payment against a billed case', async () => {
  const r = await post('billerA', C.billed, 'INSURANCE_SECONDARY', 120, 'SEC-3001', 'k-3');
  assert.ok(r.ok, r.error);
  assert.equal(Number((await surg(C.billed)).insurance_paid), 120);
});

test('4. partial payment updates outstanding balance correctly', async () => {
  const f = engine(await surg(C.completed));
  assert.equal(f.insurancePayments.value, 400);
  assert.equal(f.insuranceOutstanding.value, 600);
  assert.equal(f.recognizedRevenue.value, 1000); // revenue unchanged by cash
});

test('5. multiple valid payments reconcile (insurance + secondary + patient = PAID)', async () => {
  assert.ok((await post('billerA', C.multi, 'REMITTANCE', 1000, 'ERA-5001', 'k-5a', { remittanceDate: '2026-12-01' })).ok);
  assert.ok((await post('billerA', C.multi, 'INSURANCE_SECONDARY', 300, 'SEC-5002', 'k-5b')).ok);
  const last = await post('billerA', C.multi, 'PATIENT', 200, 'CC-5003', 'k-5c');
  assert.ok(last.ok, last.error);
  const s = await surg(C.multi);
  assert.equal(Number(s.insurance_paid), 1300);
  assert.equal(Number(s.patient_paid), 200);
  assert.equal(s.payment_status, 'PAID');
  const ledger = (await db.query(`SELECT sum(amount)::float t, count(*)::int n FROM public.case_financial_ledger_entries WHERE surgery_id=$1`, [C.multi])).rows[0];
  assert.deepEqual(ledger, { t: 1500, n: 3 });
  const f = engine(s);
  assert.equal(f.insurancePayments.value + f.patientPayments.value, 1500);
});

test('6. duplicate submission is rejected (same key = no second posting; same reference under new key = error)', async () => {
  assert.ok((await post('billerA', C.dup, 'INSURANCE_PRIMARY', 250, 'CHK-6001', 'k-6')).ok);
  const again = await post('billerA', C.dup, 'INSURANCE_PRIMARY', 250, 'CHK-6001', 'k-6');
  assert.ok(again.ok, again.error);
  assert.equal(again.value[0].r.duplicate, true);
  const otherKey = await post('billerA', C.dup, 'INSURANCE_PRIMARY', 250, 'CHK-6001', 'k-6-retyped');
  assert.equal(otherKey.ok, false);
  assert.match(otherKey.error, /DUPLICATE_PAYMENT_REFERENCE/);
  const conflicting = await post('billerA', C.dup, 'INSURANCE_PRIMARY', 999, 'CHK-6999', 'k-6');
  assert.match(conflicting.error, /IDEMPOTENCY_KEY_REUSED/);
  assert.equal(Number((await surg(C.dup)).insurance_paid), 250);
});

test('7. concurrent duplicate cannot double count: DB unique index + row lock', async () => {
  // PGlite is single-connection, so two sessions cannot race here. The guarantees that make a race
  // safe are verified directly: (a) the unique index rejects a second entry with the same key even
  // when inserted bypassing the RPC; (b) the RPC locks the case row (FOR UPDATE) before checking.
  const e = (await db.query(`SELECT entry_type, facility_id FROM public.case_financial_ledger_entries WHERE surgery_id=$1`, [C.dup])).rows[0];
  await assert.rejects(db.query(`INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount, effective_date, description, source_module, source_reference_id, audit_hash)
     VALUES ($1,$2,$3,1,250,'2026-12-01','race','TEST','k-6','x')`, [e.facility_id, C.dup, e.entry_type]), /duplicate key|unique/i);
  const src = (await db.query(`SELECT prosrc FROM pg_proc WHERE proname='fn_post_case_payment'`)).rows[0].prosrc;
  assert.match(src, /FOR UPDATE/);
  assert.equal(Number((await surg(C.dup)).insurance_paid), 250);
});

test('8. viewer cannot post payments', async () => {
  const r = await post('viewerA', C.completed, 'PATIENT', 10, 'V-1', 'k-8');
  assert.equal(r.ok, false);
  assert.match(r.error, /NOT_PERMITTED_FOR_ROLE/);
});

test('9. anonymous user cannot post payments', async () => {
  const r = await call(null, `SELECT public.fn_post_case_payment($1,'PATIENT',10,'2026-12-01','A-1','k-9')`, [C.completed], 'anon');
  assert.equal(r.ok, false);
  assert.match(r.error, /permission denied/i);
});

test('10. biller cannot post against another facility', async () => {
  const r = await post('billerA', C.facB, 'INSURANCE_PRIMARY', 100, 'X-1', 'k-10');
  assert.equal(r.ok, false);
  assert.match(r.error, /CASE_NOT_FOUND_OR_NOT_AUTHORIZED/);
  assert.equal(Number((await surg(C.facB)).insurance_paid), 0);
});

test('11. biller cannot modify clinical or financial fields directly; ledger writable only via RPC', async () => {
  const upd = await call('billerA', `UPDATE public.surgeries SET notes='tampered', doctor_name='Dr. Other', date='2026-01-01' WHERE id=$1 RETURNING id`, [C.completed]);
  assert.ok(upd.ok, upd.error);
  assert.equal(upd.value.length, 0); // RLS (009) filters the update
  const direct = await call('billerA', `UPDATE public.surgeries SET insurance_paid=99999 WHERE id=$1 RETURNING id`, [C.completed]);
  assert.equal(direct.value.length, 0);
  const s = await surg(C.completed);
  assert.equal(s.notes, 'synthetic clinical note');
  assert.equal(s.doctor_name, 'Dr. Synthetic');
  assert.equal(Number(s.insurance_paid), 400);
  const ledgerWrite = await call('billerA', `INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount, effective_date, description, source_module, audit_hash) VALUES ($1,$2,'PAYER_PAYMENT',1,1,'2026-12-01','forged','X','x')`, [SEED.FAC_A, C.completed]);
  assert.equal(ledgerWrite.ok, false);
});

test('12. ordinary posting against a void case is rejected; non-prepayment before completion rejected', async () => {
  const v = await post('billerA', C.voided, 'INSURANCE_PRIMARY', 100, 'V-12', 'k-12');
  assert.match(v.error, /CASE_STATUS_NOT_POSTABLE/);
  const early = await post('billerA', C.scheduled, 'PATIENT', 100, 'E-12', 'k-12b');
  assert.match(early.error, /CASE_STATUS_NOT_POSTABLE/);
});

test('13. refund approval requires an authorized approver (not biller, not self)', async () => {
  const req = await call('billerA', `SELECT public.fn_request_payment_correction($1,'REFUND',20,'Patient overpaid copay','k-13',NULL,NULL,'PATIENT') AS r`, [C.completed2]);
  assert.ok(req.ok, req.error);
  const id = req.value[0].r.request_id;
  assert.match((await call('billerA', `SELECT public.fn_decide_payment_correction($1,true)`, [id])).error, /APPROVAL_NOT_PERMITTED_FOR_ROLE/);
  assert.match((await call('viewerA', `SELECT public.fn_decide_payment_correction($1,true)`, [id])).error, /NOT_PERMITTED/);
  assert.match((await call('adminB', `SELECT public.fn_decide_payment_correction($1,true)`, [id])).error, /NOT_FOUND_OR_NOT_AUTHORIZED/);
  assert.equal(Number((await surg(C.completed2)).patient_paid), 50); // nothing moved yet
  const ok = await call('adminA', `SELECT public.fn_decide_payment_correction($1,true,'approved') AS r`, [id]);
  assert.ok(ok.ok, ok.error);
  assert.equal(Number((await surg(C.completed2)).patient_paid), 30);
  const own = await call('adminA', `SELECT public.fn_request_payment_correction($1,'ADJUSTMENT',10,'Contractual per contract','k-13b',NULL,'CONTRACTUAL_ADJUSTMENT') AS r`, [C.completed2]);
  assert.ok(own.ok, own.error);
  assert.match((await call('adminA', `SELECT public.fn_decide_payment_correction($1,true)`, [own.value[0].r.request_id])).error, /SEGREGATION_OF_DUTIES/);
});

test('14. reversal keeps the original transaction and links a reversing entry', async () => {
  const p = await post('billerA', C.rev, 'INSURANCE_PRIMARY', 700, 'ERA-1401', 'k-14');
  assert.ok(p.ok, p.error);
  const entryId = p.value[0].r.entry_id;
  const req = await call('billerA', `SELECT public.fn_request_payment_correction($1,'REVERSAL',1,'Posted to wrong case','k-14r',$2) AS r`, [C.rev, entryId]);
  assert.ok(req.ok, req.error);
  assert.equal(Number(req.value[0].r.amount), 700); // full original amount forced
  const appr = await call('adminA', `SELECT public.fn_decide_payment_correction($1,true)`, [req.value[0].r.request_id]);
  assert.ok(appr.ok, appr.error);
  const rows = (await db.query(`SELECT id, entry_sign, amount::float, reversal_of_entry_id, status FROM public.case_financial_ledger_entries WHERE surgery_id=$1 ORDER BY entry_number`, [C.rev])).rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, entryId);
  assert.equal(rows[0].status, 'POSTED');
  assert.equal(rows[1].reversal_of_entry_id, entryId);
  assert.equal(rows[1].entry_sign, -1);
  assert.equal(Number((await surg(C.rev)).insurance_paid), 0);
  await assert.rejects(db.query(`DELETE FROM public.case_financial_ledger_entries WHERE id=$1`, [entryId]), /immutable/);
  const second = await call('billerA', `SELECT public.fn_request_payment_correction($1,'REVERSAL',1,'Second attempt','k-14r2',$2)`, [C.rev, entryId]);
  assert.match(second.error, /ALREADY_REVERSED|REVERSAL_TARGET_INVALID/);
  // Reversed original and reversal are both excluded, so the case has no effective collections row.
  const view = (await db.query(`SELECT total_net_collections::float n FROM public.vw_case_financial_summaries WHERE surgery_id=$1`, [C.rev])).rows[0];
  assert.equal(view?.n ?? 0, 0);
});

test('15. patient prepayment is not double counted', async () => {
  const pre = await post('billerA', C.scheduled, 'PATIENT_PREPAYMENT', 300, 'PRE-1501', 'k-15a');
  assert.ok(pre.ok, pre.error);
  await db.query(`UPDATE public.surgeries SET status='Completed' WHERE id=$1`, [C.scheduled]);
  const pay = await post('billerA', C.scheduled, 'PATIENT', 100, 'CC-1502', 'k-15b');
  assert.ok(pay.ok, pay.error);
  const s = await surg(C.scheduled);
  assert.equal(Number(s.patient_prepayment), 300);
  assert.equal(Number(s.patient_paid), 400);
  assert.equal(engine(s).patientPayments.value, 400); // not 700
});

test('16. failed or unconfirmed postings never report success (client contract)', () => {
  assert.throws(() => assertPaymentConfirmed(null, { message: 'CASE_STATUS_NOT_POSTABLE: Void' }), PaymentPostingError);
  assert.throws(() => assertPaymentConfirmed(null, null), /did not confirm/);
  assert.throws(() => assertPaymentConfirmed({ ok: false }, null), PaymentPostingError);
  assert.throws(() => assertPaymentConfirmed([], null), PaymentPostingError);
  assert.equal(assertPaymentConfirmed({ ok: true, entry_id: 'x' }, null).entry_id, 'x');
});

test('17. audit records carry the actual authenticated actor', async () => {
  const rows = (await db.query(`SELECT actor_id, actor_email FROM public.audit_logs WHERE correlation_id='k-1' AND change_reason='PAYMENT_POSTED'`)).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_id, U.billerA.id);
  assert.equal(rows[0].actor_email, U.billerA.email);
  const appr = (await db.query(`SELECT actor_id FROM public.audit_logs WHERE correlation_id='k-13' AND change_reason='PAYMENT_CORRECTION_APPROVED'`)).rows;
  assert.equal(appr[0].actor_id, U.adminA.id);
});

test('18. financial reports update consistently after posting (engine, ledger view, surgeon view)', async () => {
  const q = `SELECT coalesce(sum(total_attributed_collections),0)::float c FROM public.v_surgeon_performance_summary WHERE facility_id=$1`;
  await db.query(`UPDATE public.surgeries SET surgeon_id=(SELECT id FROM public.surgeons WHERE facility_id=$2 ORDER BY id LIMIT 1) WHERE id=$1`, [C.report, SEED.FAC_A]);
  const before = (await db.query(q, [SEED.FAC_A])).rows[0].c;
  const p = await post('billerA', C.report, 'INSURANCE_PRIMARY', 450.55, 'ERA-1801', 'k-18');
  assert.ok(p.ok, p.error);
  const after = (await db.query(q, [SEED.FAC_A])).rows[0].c;
  assert.equal(Math.round((after - before) * 100), 45055);
  assert.equal(engine(await surg(C.report)).insurancePayments.value, 450.55);
  const v = (await db.query(`SELECT total_net_collections::float n FROM public.vw_case_financial_summaries WHERE surgery_id=$1`, [C.report])).rows[0];
  assert.equal(v.n, 450.55);
  const seen = await asUser(db, { userId: U.billerA.id }, (tx) => tx.query(`SELECT insurance_paid::float i FROM public.surgeries WHERE id=$1`, [C.report]));
  assert.equal(seen.value.rows[0].i, 450.55);
});

test('19. 180 rollback keeps ledger data and server-only writes; re-apply restores the RPCs', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { MIGRATIONS_DIR } = await import('./pgHarness.mjs');
  const entries = (await db.query(`SELECT count(*)::int n FROM public.case_financial_ledger_entries`)).rows[0].n;
  await db.exec(readFileSync(join(MIGRATIONS_DIR, '180_case_payment_posting_down.sql'), 'utf8'));
  assert.equal((await db.query(`SELECT count(*)::int n FROM pg_proc WHERE proname='fn_post_case_payment'`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int n FROM public.case_financial_ledger_entries`)).rows[0].n, entries);
  assert.ok((await db.query(`SELECT to_regclass('public.payment_correction_requests') r`)).rows[0].r); // has rows -> kept
  assert.equal((await db.query(`SELECT count(*)::int n FROM pg_policies WHERE policyname='case_ledger_insert_policy'`)).rows[0].n, 0);
  const forged = await call('billerA', `INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount, effective_date, description, source_module, audit_hash) VALUES ($1,$2,'PAYER_PAYMENT',1,1,'2026-12-01','forged','X','x')`, [SEED.FAC_A, C.completed]);
  assert.equal(forged.ok, false);
  await db.exec(readFileSync(join(MIGRATIONS_DIR, '180_case_payment_posting.sql'), 'utf8'));
  const again = await post('billerA', C.completed, 'PATIENT', 5, 'RE-1901', 'k-19');
  assert.ok(again.ok, again.error);
});
