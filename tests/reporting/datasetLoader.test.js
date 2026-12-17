// Step 1: Migration 187 datasetLoader tests (facility scope, pagination, fail-closed errors, mapping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchReportingView, loadFacilityReportingBundle, mapSqlBaseRowToEngineCase } from '../../src/reporting/dataset/datasetLoader.js';

function fakeClient(rows, { failError = null } = {}) {
  return {
    from(table) {
      const filters = [];
      let lo = 0; let hi = rows.length - 1;
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push((r) => r[col] === val); return chain; },
        gte(col, val) { filters.push((r) => r[col] >= val); return chain; },
        lte(col, val) { filters.push((r) => r[col] <= val); return chain; },
        order() { return chain; },
        range(a, b) { lo = a; hi = b; return chain; },
        async then(resolve) {
          if (failError) return resolve({ data: null, error: failError });
          const filtered = rows.filter((r) => filters.every((fn) => fn(r)));
          return resolve({ data: filtered.slice(lo, hi + 1), error: null });
        },
      };
      chain._table = table;
      return chain;
    },
  };
}

test('fetchReportingView enforces facility isolation, date range, and pagination', async () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    surgery_id: i + 1,
    facility_id: i < 20 ? 'fac-a' : 'fac-b',
    dos: `2026-11-${String((i % 20) + 1).padStart(2, '0')}`,
    gross_charges: 1000,
    expected_reimbursement: 500,
    insurance_paid: 400,
    patient_paid: 50,
    raw_json: { cpt_codes: ['29881'] },
  }));

  const client = fakeClient(rows);
  const res = await fetchReportingView(client, 'vw_case_financials_base', {
    facilityId: 'fac-a', startDate: '2026-11-05', endDate: '2026-11-15', pageSize: 4,
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 11);
  assert.ok(res.rows.every((r) => r.facility_id === 'fac-a' && r.date >= '2026-11-05' && r.date <= '2026-11-15'));
  assert.equal(res.rows[0].billed_amount, 1000);
  assert.deepEqual(res.rows[0].cpt_codes, ['29881']);
});

test('fetchReportingView fails closed on query errors or missing facilityId (never returns mock data)', async () => {
  const bad = await fetchReportingView(fakeClient([], { failError: { message: 'RLS denied' } }), 'vw_case_financials_base', { facilityId: 'fac-a' });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'QUERY_FAILED');
  assert.deepEqual(bad.rows, []);

  const noFac = await fetchReportingView(fakeClient([]), 'vw_case_financials_base', {});
  assert.equal(noFac.ok, false);
  assert.equal(noFac.reason, 'FACILITY_REQUIRED');

  const badView = await fetchReportingView(fakeClient([]), 'surgeries', { facilityId: 'fac-a' });
  assert.equal(badView.ok, false);
  assert.equal(badView.reason, 'INVALID_VIEW');
});

test('mapSqlBaseRowToEngineCase preserves SQL provenance and financial columns', () => {
  const mapped = mapSqlBaseRowToEngineCase({
    surgery_id: 42,
    facility_id: 'fac-a',
    dos: '2026-11-10',
    gross_charges: 2500,
    expected_reimbursement: 1200,
    insurance_paid: 900,
    patient_paid: 100,
    refunds: 50,
    recoupments: 0,
    facility_timezone: 'America/New_York',
    revenue_basis: 'EXPECTED',
  });
  assert.equal(mapped.id, 42);
  assert.equal(mapped.date, '2026-11-10');
  assert.equal(mapped.billed_amount, 2500);
  assert.equal(mapped._sqlProvenance.view, 'vw_case_financials_base');
});

test('each view is ordered only by columns it has, with a unique tie-break', async () => {
  const orders = {};
  const client = {
    from(view) {
      orders[view] = [];
      const chain = {
        select: () => chain, eq: () => chain, range: () => chain,
        order(col) { orders[view].push(col); return chain; },
        then(resolve) { return resolve({ data: [], error: null }); },
      };
      return chain;
    },
  };
  const res = await loadFacilityReportingBundle(client, { facilityId: 'fac-a' });
  assert.equal(res.ok, true);
  assert.deepEqual(orders.vw_surgeon_allocation_base, ['surgeon_id']);
  for (const v of ['vw_case_financials_base', 'vw_ar_aging_base', 'vw_or_utilization_base', 'vw_dq_integrity_checks']) {
    assert.deepEqual(orders[v], ['dos', 'surgery_id']);
  }
});

test('a failed bundle names the view that failed', async () => {
  const res = await loadFacilityReportingBundle(fakeClient([], { failError: { message: 'boom' } }), { facilityId: 'fac-a' });
  assert.equal(res.ok, false);
  assert.equal(res.view, 'vw_case_financials_base');
});
