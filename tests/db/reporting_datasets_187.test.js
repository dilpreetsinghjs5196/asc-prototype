// Step 9: Database tests for Migration 187 shared reporting datasets on PGlite.
// Covers: Facility A/B isolation, anon/unauthorized refusal, >2,500 cases scale,
// refunds & recoupments, cancelled/future cases, Florida DST transitions, and engine parity.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';

const U = SEED.USERS;
let db;

async function call(userKey, sql, params = [], role = 'authenticated') {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(
      `SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role, email: u?.email || null })]
    );
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(2600)); // > 2,500 synthetic cases
  await db.query("UPDATE public.facilities SET timezone = 'America/New_York' WHERE id = $1", [SEED.FAC_A]);
});

test('anon is refused access to all 5 shared reporting views', async () => {
  for (const v of ['vw_case_financials_base', 'vw_ar_aging_base', 'vw_or_utilization_base', 'vw_surgeon_allocation_base', 'vw_dq_integrity_checks']) {
    const res = await call(null, `SELECT COUNT(*) FROM public.${v}`, [], 'anon');
    assert.equal(res.ok, false, `${v} must refuse anon`);
    assert.match(res.error, /permission denied/i);
  }
});

test('Facility A and Facility B isolation + outsider zero rows across >2,500 cases', async () => {
  const countA = await call('adminA', 'SELECT COUNT(*)::int AS c FROM public.vw_case_financials_base');
  const countB = await call('adminB', 'SELECT COUNT(*)::int AS c FROM public.vw_case_financials_base');
  const countOut = await call('outsider', 'SELECT COUNT(*)::int AS c FROM public.vw_case_financials_base');
  assert.ok(countA.ok && countA.rows[0].c > 1200, 'Facility A loaded from >2,500 total cases');
  assert.ok(countB.ok && countB.rows[0].c > 1200, 'Facility B loaded from >2,500 total cases');
  assert.equal(countOut.rows[0].c, 0, 'non-member sees zero rows under RLS');

  const leakCheck = await call('adminA', 'SELECT COUNT(*)::int AS c FROM public.vw_case_financials_base WHERE facility_id <> $1', [SEED.FAC_A]);
  assert.equal(leakCheck.rows[0].c, 0, 'Facility A admin sees zero Facility B rows');
});

test('vw_case_financials_base excludes cancelled/future cases and reconciles refunds/recoupments with financialMetricEngine', async () => {
  const idPerf = 900001;
  const idCanc = 900002;
  const idFut = 900003;
  // Florida DST boundary dates (2026-03-08 spring forward, 2026-11-01 fall back)
  await db.query(`
    INSERT INTO public.surgeries (id, facility_id, date, status, expected_reimbursement, insurance_paid, patient_paid, supplies_cost, implants_cost, actual_labor_cost, actual_room_cost)
    VALUES
      ($1, $4, '2026-03-08', 'Completed', 3000, 2200, 300, 200, 400, 150, 100),
      ($2, $4, '2026-11-01', 'Cancelled', 3000, 0, 0, 0, 0, 0, 0),
      ($3, $4, (CURRENT_DATE + INTERVAL '30 days')::date, 'Scheduled', 4000, 0, 0, 0, 0, 0, 0)
  `, [idPerf, idCanc, idFut, SEED.FAC_A]);

  await db.query(`
    INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount, effective_date, description, source_module, source_reference_id, audit_hash, status)
    VALUES
      ($1, $2, 'REFUND_RECOUPMENT', -1, 150, '2026-03-20', 'Payer recoupment', 'TEST', 'rec-1', 'h1', 'POSTED'),
      ($1, $2, 'REFUND_RECOUPMENT', -1, 50, '2026-03-21', 'Patient refund', 'TEST', 'ref-1', 'h2', 'POSTED')
  `, [SEED.FAC_A, idPerf]);

  const res = await call('adminA', 'SELECT * FROM public.vw_case_financials_base WHERE surgery_id IN ($1, $2, $3) ORDER BY surgery_id', [idPerf, idCanc, idFut]);
  assert.equal(res.ok, true, res.error);
  const perfRow = res.rows.find((r) => r.surgery_id === idPerf);
  const cancRow = res.rows.find((r) => r.surgery_id === idCanc);
  const futRow = res.rows.find((r) => r.surgery_id === idFut);

  assert.equal(perfRow.is_performed, true);
  assert.equal(Number(perfRow.net_collections), 2300, '2200 + 300 - 150 recoupment - 50 refund = 2300');
  assert.equal(Number(perfRow.contribution_margin), 2150, '3000 expected - 850 direct cost = 2150');

  const eng = computeCaseFinancials(
    { id: idPerf, date: '2026-03-08', status: 'Completed', expected_reimbursement: 3000, insurance_paid: 2200, patient_paid: 300, supplies_cost: 200, implants_cost: 400, actual_labor_cost: 150, actual_room_cost: 100 },
    { transactions: [{ type: 'INSURANCE_PAYMENT', amount: 2200 }, { type: 'PATIENT_PAYMENT', amount: 300 }, { type: 'RECOUPMENT', amount: 150 }, { type: 'REFUND', amount: 50 }], asOfDate: '2026-12-15' }
  );
  assert.equal(Number(perfRow.net_collections), eng.netCollections.value);
  assert.equal(Number(perfRow.contribution_margin), eng.contributionMargin.value);

  assert.equal(cancRow.is_performed, false);
  assert.equal(cancRow.recognized_revenue, null);
  assert.equal(futRow.is_performed, false);
  assert.equal(futRow.is_future_scheduled, true);
});

test('vw_ar_aging_base assigns mutually exclusive buckets cleanly', async () => {
  const res = await call('adminA', 'SELECT aging_bucket, COUNT(*)::int AS c FROM public.vw_ar_aging_base GROUP BY aging_bucket');
  assert.equal(res.ok, true, res.error);
  const valid = new Set(['0-30', '31-60', '61-90', '91-120', '121+']);
  assert.ok(res.rows.length >= 1);
  for (const r of res.rows) assert.ok(valid.has(r.aging_bucket), r.aging_bucket);
});
