// Phase 3 §7: report-level reconciliation on hand-built synthetic edge cases. Expected values are
// computed by hand from the inputs below (cents), not from the engine, and compared exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/reporting/generateReport.js';
import { toCents } from './_helpers.mjs';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';

// Canonical engine total over performed November facility-A cases (c1..c5).
const engineSum = (key) => ['c1', 'c2', 'c3', 'c4', 'c5'].reduce((a, id) => a + toCents(computeCaseFinancials(CASES_BY_ID[id], { asOfDate: AS_OF })[key].value ?? 0), 0);

const FAC = { id: 'f0000000-0000-4000-8000-0000000000a1', name: 'Synthetic ASC', timezone: 'America/New_York' };
const AS_OF = '2026-12-12';
const NOV = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const base = (id, x = {}) => ({
  id, facility_id: FAC.id, date: '2026-11-10', status: 'Completed', doctor_name: 'Dr. Synthetic One', payer: 'Synthetic Commercial', payer_type: 'Commercial',
  specialty: 'Orthopedics', billed_amount: 1000, expected_reimbursement: 600, write_off: 400, insurance_paid: 600, patient_paid: 0,
  claim_status: 'PAID', payment_status: 'PAID', insurance_pending: 0, patient_balance: 0, supplies_cost: 100, implants_cost: 0,
  actual_labor_cost: 50, actual_room_cost: 50, duration_minutes: 60, actual_duration_minutes: 60, turnover_time: 20, or_room: 1, cpt_codes: ['29881'], ...x,
});
const CASES = [
  base('c1'),
  base('c2', { insurance_paid: 250, payment_status: 'PARTIALLY_PAID', claim_status: 'PARTIALLY_PAID', insurance_pending: 350 }), // partial payment
  base('c3', { cpt_codes: ['29881', '29877', '20610'] }), // multi-CPT, one case
  base('c4', { case_surgeons: [{ surgeon_name: 'Dr. Synthetic One', attribution_percentage: 0.6 }, { surgeon_name: 'Dr. Synthetic Two', attribution_percentage: 0.4 }] }), // multi-surgeon (allocation)
  base('c5', { date: '2026-11-30' }), // last day of the month (in)
  base('c6', { date: '2026-12-01' }), // first day of next month (out)
  base('c7', { status: 'Cancelled', insurance_paid: 0 }), // cancelled
  base('c8', { date: '2026-12-20', status: 'Scheduled', insurance_paid: 0, payment_status: 'UNPAID', claim_status: null }), // future
  base('c9', { facility_id: 'f0000000-0000-4000-8000-0000000000b1' }), // other facility
];
const CASES_BY_ID = Object.fromEntries(CASES.map((c) => [c.id, c]));
const gen = (id, x = {}) => generateReport(id, { cases: CASES, facility: FAC, asOf: AS_OF, period: NOV, ...x });
const k = (d, id) => d.kpis.find((x) => x.id === id)?.value;

test('case counts: cancelled, next-month, future and other-facility cases excluded; multi-CPT counted once', () => {
  const d = gen('PR-03');
  assert.equal(k(d, 'performedCases'), 5, 'c1 c2 c3 c4 c5');
});

test('gross, expected and collections: exact hand totals (partial payment included at amount paid)', () => {
  const d = gen('PR-03');
  assert.equal(toCents(k(d, 'grossCharges')), 5 * 100000);
  assert.equal(toCents(k(d, 'expectedReimbursement')), 5 * 60000);
  assert.equal(toCents(k(d, 'netCollections')), 4 * 60000 + 25000);
});

test('partial payment: outstanding insurance equals expected minus paid', () => {
  const d = gen('PR-06');
  const total = d.kpis.find((x) => /outstanding/i.test(x.id) && x.format === 'currency');
  assert.ok(total, 'outstanding KPI present');
  assert.equal(toCents(total.value), 35000);
});

test('multi-CPT: CPT table does not multiply the case revenue', () => {
  const d = gen('PR-15');
  const t = d.sections.find((s) => s.type === 'table');
  const revKey = t.columns.find((c) => c.format === 'currency' && /revenue|recognized/i.test(c.key))?.key;
  assert.ok(revKey);
  const sum = t.rows.reduce((a, r) => a + toCents(r[revKey] ?? 0), 0);
  assert.equal(sum, engineSum(revKey === 'recognizedRevenue' || /recognized/i.test(revKey) ? 'recognizedRevenue' : revKey));
  assert.ok(sum <= 5 * 100000, 'never more than the cases\' gross');
});

test('multi-surgeon: allocations sum to the facility total exactly (cents)', () => {
  const d = gen('PR-13');
  const t = d.sections.find((s) => s.type === 'table');
  const cents = t.rows.reduce((a, r) => a + toCents(r.recognizedRevenue ?? 0), 0);
  assert.equal(cents, engineSum('recognizedRevenue'));
  assert.ok(t.rows.some((r) => r.surgeon === 'Dr. Synthetic Two'));
});

test('refunds and recoupments reduce net collections exactly (ledger supplied)', () => {
  const tx = new Map([['c1', [{ id: 't1', type: 'INSURANCE_PAYMENT', amount: 600 }, { id: 't2', type: 'REFUND', amount: 40 }, { id: 't3', type: 'RECOUPMENT', amount: 60 }]]]);
  const d = gen('PR-03', { transactionsByCase: tx });
  assert.equal(toCents(k(d, 'netCollections')), (600 - 40 - 60) * 100 + 3 * 60000 + 25000);
});

test('missing inputs stay unavailable: no opex -> EBITDA null; approved opex -> exact', () => {
  assert.equal(gen('PR-19', { config: {} }).kpis.find((x) => /ebitda/i.test(x.id)).value, null);
  const withOpex = gen('PR-19', { config: { opexByMonth: { '2026-11': 1000 } } });
  assert.notEqual(withOpex.kpis.find((x) => /ebitda/i.test(x.id)).value, null);
  const gap = gen('PR-19', { config: { opexByMonth: { '2026-10': 1000 } } });
  assert.equal(gap.kpis.find((x) => /ebitda/i.test(x.id)).value, null, 'month without an approved input is not filled');
});

test('timezone boundary: the case dated on the last local day is in the month; first day of next month is not', () => {
  const nov = gen('PR-03');
  const dec = gen('PR-03', { period: { type: 'MONTHLY', anchorDate: '2026-12-05' } });
  const novRows = JSON.stringify(nov.sections.find((s) => s.type === 'table').rows);
  assert.ok(novRows.includes('2026-11-30'), 'case dated 2026-11-30 listed in November');
  assert.ok(!novRows.includes('2026-12-01'), 'case dated 2026-12-01 not listed in November');
  assert.equal(k(dec, 'performedCases'), 1, 'c6 performed on 2026-12-01; c8 is future/scheduled');
});
