// Validates the synthetic test-backend seed (scripts/test-backend/generate-synthetic-seed.mjs)
// against the full migration chain in local PostgreSQL (PGlite): volume, tenants, roles,
// isolation, and surgeon-view vs engine reconciliation at >2,500 cases.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations, asUser } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';

let db;
let loadMs;

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  const t0 = Date.now();
  await db.exec(renderSeedSql(2600));
  loadMs = Date.now() - t0;
});

test('seed loads >2,500 synthetic cases across two facilities with distinct timezones', async () => {
  const r = (await db.query(`SELECT f.timezone, count(s.id)::int n FROM public.facilities f JOIN public.surgeries s ON s.facility_id=f.id
     WHERE f.id IN ($1,$2) GROUP BY f.timezone ORDER BY 1`, [SEED.FAC_A, SEED.FAC_B])).rows;
  assert.equal(r.length, 2);
  assert.ok(r.reduce((a, x) => a + x.n, 0) >= 2500);
  assert.deepEqual(r.map((x) => x.timezone), ['America/New_York', 'America/Phoenix']);
  // Recorded, with a generous ceiling: parallel test runs share CPU (observed 20-65 s).
  assert.ok(loadMs < 300000, `seed load took ${loadMs} ms`);
});

test('seed covers required workflow states (payments, partial, denial, prepayment, missing data, cancellations, future, DST dates)', async () => {
  const c = (await db.query(`SELECT
      count(*) FILTER (WHERE payment_status='PAID')::int paid,
      count(*) FILTER (WHERE payment_status='PARTIAL')::int partial,
      count(*) FILTER (WHERE claim_status='DENIED')::int denied,
      count(*) FILTER (WHERE patient_prepayment > 0)::int prepaid,
      count(*) FILTER (WHERE expected_reimbursement IS NULL)::int missing,
      count(*) FILTER (WHERE status='Cancelled' OR cancelled_at IS NOT NULL)::int cancelled,
      count(*) FILTER (WHERE status='Scheduled')::int future,
      count(*) FILTER (WHERE date IN ('2026-03-08','2026-11-01'))::int dst
    FROM public.surgeries WHERE facility_id IN ($1,$2)`, [SEED.FAC_A, SEED.FAC_B])).rows[0];
  for (const [k, v] of Object.entries(c)) assert.ok(v > 0, `${k} must be represented`);
});

test('role matrix: members see only their facility; outsider sees nothing', async () => {
  const count = async (userId) => {
    const r = await asUser(db, { userId }, (tx) => tx.query('SELECT facility_id, count(*)::int n FROM public.surgeries GROUP BY facility_id'));
    assert.ok(r.ok, r.error);
    return r.value.rows;
  };
  for (const key of ['adminA', 'billerA', 'viewerA']) {
    const rows = await count(SEED.USERS[key].id);
    assert.deepEqual(rows.map((x) => x.facility_id), [SEED.FAC_A], key);
  }
  for (const key of ['adminB', 'billerB']) {
    const rows = await count(SEED.USERS[key].id);
    assert.deepEqual(rows.map((x) => x.facility_id), [SEED.FAC_B], key);
  }
  assert.deepEqual(await count(SEED.USERS.outsider.id), []);
});

test('surgeon view totals reconcile with financialMetricEngine at volume (each facility)', async () => {
  for (const fac of [SEED.FAC_A, SEED.FAC_B]) {
    const asOf = (await db.query(`SELECT (now() AT TIME ZONE timezone)::date::text d FROM public.facilities WHERE id=$1`, [fac])).rows[0].d;
    const rows = (await db.query(`SELECT * FROM public.surgeries WHERE facility_id=$1`, [fac])).rows
      .map((r) => ({ ...r, date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10) }));
    // Compared in integer cents: per-case engine values are cent-exact, and the view rounds only at
    // the surgeon aggregate. Single-surgeon attribution therefore must match exactly (no tolerance).
    let engCents = 0;
    let engCases = 0;
    for (const r of rows) {
      const f = computeCaseFinancials(r, { asOfDate: asOf });
      if (f.lifecycle.include) engCases += 1;
      engCents += Math.round((f.recognizedRevenue.value || 0) * 100);
    }
    const v = (await db.query(`SELECT sum(total_cases_done)::int n, (sum(total_attributed_revenue) * 100)::bigint::text cents
       FROM public.v_surgeon_performance_summary WHERE facility_id=$1`, [fac])).rows[0];
    assert.equal(v.n, engCases, `case count ${fac}`);
    assert.equal(Number(v.cents), engCents, `revenue cents ${fac}`);
  }
});
