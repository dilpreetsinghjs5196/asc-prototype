// Large-dataset pagination + report reconciliation on real PostgreSQL (PGlite). Synthetic data only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { fetchAllPages } from '../../src/lib/supabase.js';
import { aggregateFinancials } from '../../src/utils/financialMetricEngine.js';

let db;
const N = 2500;

before(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE surgeries (id bigint primary key, facility_id text, date date, status text,
                  expected_reimbursement numeric, insurance_paid numeric, supplies_cost numeric);`);
  // Many rows share a date, so ordering must break ties on id to stay deterministic.
  await db.exec(`INSERT INTO surgeries
    SELECT g, CASE WHEN g % 5 = 0 THEN 'B' ELSE 'A' END,
           DATE '2026-01-01' + (g % 300), CASE WHEN g % 40 = 0 THEN 'Cancelled' ELSE 'Completed' END,
           1000 + (g % 9) * 25, 400, 120
    FROM generate_series(1, ${N}) g;`);
});

const pageFetcher = (facility, startDate, endDate) => async (from, to) => {
  const r = await db.query(
    `SELECT * FROM surgeries WHERE facility_id = $1 AND date >= $2 AND date <= $3
     ORDER BY date DESC, id DESC LIMIT $4 OFFSET $5`,
    [facility, startDate, endDate, to - from + 1, from]);
  return { data: r.rows.map((x) => ({ ...x, date: x.date.toISOString().slice(0, 10),
    expected_reimbursement: Number(x.expected_reimbursement), insurance_paid: Number(x.insurance_paid),
    supplies_cost: Number(x.supplies_cost) })), error: null };
};

test('fetchAllPages retrieves every row beyond the 1,000-row ceiling with no duplicates', async () => {
  const { data } = await fetchAllPages(pageFetcher('A', '2026-01-01', '2026-12-31'), 1000);
  const expected = (await db.query(`SELECT count(*)::int n FROM surgeries WHERE facility_id='A'`)).rows[0].n;
  assert.ok(expected > 1000);
  assert.equal(data.length, expected);
  assert.equal(new Set(data.map((r) => String(r.id))).size, data.length);
});

test('server-side date and facility filters return exactly the SQL population', async () => {
  const { data } = await fetchAllPages(pageFetcher('A', '2026-03-01', '2026-03-31'), 25);
  const sql = (await db.query(`SELECT count(*)::int n FROM surgeries WHERE facility_id='A' AND date BETWEEN '2026-03-01' AND '2026-03-31'`)).rows[0].n;
  assert.equal(data.length, sql);
  assert.ok(data.every((r) => r.date >= '2026-03-01' && r.date <= '2026-03-31'));
  const other = await fetchAllPages(pageFetcher('B', '2026-01-01', '2026-12-31'), 1000);
  assert.ok(other.data.every((r) => r.facility_id === 'B'));
});

test('dashboard KPI, detail table and export totals reconcile to SQL', async () => {
  const { data } = await fetchAllPages(pageFetcher('A', '2026-01-01', '2026-12-31'), 1000);
  const agg = aggregateFinancials(data, { asOfDate: '2026-12-31' });
  const sql = (await db.query(`SELECT count(*)::int n, sum(expected_reimbursement)::numeric rev, sum(insurance_paid)::numeric paid
      FROM surgeries WHERE facility_id='A' AND status <> 'Cancelled'`)).rows[0];
  assert.equal(agg.caseCount, sql.n);
  assert.equal(agg.totals.recognizedRevenue.value, Number(sql.rev));
  assert.equal(agg.totals.netCollections.value, Number(sql.paid));
  const detailRowsTotal = data.filter((r) => r.status !== 'Cancelled').reduce((a, r) => a + r.expected_reimbursement, 0);
  assert.equal(detailRowsTotal, agg.totals.recognizedRevenue.value);
});

test('fetchAllPages surfaces errors instead of silently returning partial data', async () => {
  let calls = 0;
  const r = await fetchAllPages(async () => {
    calls += 1;
    return calls === 1 ? { data: new Array(10).fill({}), error: null } : { data: null, error: new Error('boom') };
  }, 10);
  assert.ok(r.error);
});
