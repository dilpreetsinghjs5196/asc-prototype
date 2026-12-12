// Canonical 13-week cash forecast engine (synthetic inputs only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildThirteenWeekCashForecast, deriveCollectionLagDays, CASH_BASIS } from '../src/services/cashForecastService.js';

const A = CASH_BASIS.ASSUMPTION;
const base = () => ({
  startDate: '2026-12-07', // Monday
  openingCash: { value: 100000, basis: A, source: 'Facility Baseline Inputs' },
  receivables: [
    { kind: 'INSURANCE', balance: 10000, serviceDate: '2026-11-30' }, // + 21d lag -> 2026-12-21 (week 3)
    { kind: 'PATIENT', balance: 2000, expectedDate: '2026-12-08' },    // week 1
  ],
  collectionTiming: {
    insuranceLagDays: { value: 21, basis: CASH_BASIS.ACTUAL },
    patientLagDays: { value: 30, basis: A },
    insuranceCollectionRatePct: { value: 90, basis: A },
    patientCollectionRatePct: { value: 50, basis: A },
  },
  scheduledCases: [{ date: '2026-12-09', expectedInsurance: 3000, expectedPatient: 0, variableCost: 1200 }],
  recurring: {
    payrollBiweekly: { amount: 20000, basis: A, firstDate: '2026-12-11' },
    rentMonthly: { amount: 8000, basis: A, dayOfMonth: 1 },
    fixedOpexMonthly: { amount: 12000, basis: A, dayOfMonth: 15 },
    vendorMonthly: { amount: 5000, basis: A, dayOfMonth: 20 },
    debtMonthly: { amount: 4000, basis: A, dayOfMonth: 10 },
    capex: [{ date: '2027-01-12', amount: 15000, basis: A }],
  },
  minimumCash: { value: 25000, basis: A },
});

test('13 weekly buckets roll opening -> closing cash', () => {
  const f = buildThirteenWeekCashForecast(base());
  assert.equal(f.weeks.length, 13);
  assert.equal(f.weeks[0].openingCash, 100000);
  for (let i = 1; i < 13; i += 1) assert.equal(f.weeks[i].openingCash, f.weeks[i - 1].closingCash);
  assert.equal(f.totals.closingCash, f.weeks[12].closingCash);
  assert.equal(Math.round((100000 + f.totals.netCashFlow) * 100) / 100, f.totals.closingCash);
  assert.equal(f.complete, true);
});

test('AR collections follow timing and collection-rate inputs', () => {
  const f = buildThirteenWeekCashForecast(base());
  assert.equal(f.weeks[0].inflows.patientAr, 1000);     // 2000 * 50%
  assert.equal(f.weeks[2].inflows.insuranceAr, 9000);   // 10000 * 90%, DOS + 21d
  assert.equal(f.weeks[3].inflows.insuranceScheduled, 2700); // case 12-09 + 21d = 12-30 -> day 23 -> W04
  assert.equal(f.weeks[0].outflows.variableClinical, 1200);
});

test('recurring outflows land on their dates; payroll is bi-weekly', () => {
  const f = buildThirteenWeekCashForecast(base());
  const payWeeks = f.weeks.filter((w) => w.outflows.payroll > 0).map((w) => w.weekNumber);
  assert.deepEqual(payWeeks, [1, 3, 5, 7, 9, 11, 13]);
  assert.equal(f.weeks.reduce((a, w) => a + w.outflows.rent, 0), 24000); // Jan 1, Feb 1, Mar 1 in horizon
  assert.equal(f.weeks.find((w) => w.outflows.capex > 0).weekCode, 'W06');
});

test('minimum balance and shortfall warnings', () => {
  const p = base();
  p.openingCash.value = 30000;
  const f = buildThirteenWeekCashForecast(p);
  const min = f.weeks.reduce((m, w) => (w.closingCash < m.closingCash ? w : m));
  assert.equal(f.minimumBalance.weekCode, min.weekCode);
  assert.equal(f.minimumHeadroom, Math.round((min.closingCash - 25000) * 100) / 100);
  assert.ok(f.shortfalls.length > 0);
  for (const s of f.shortfalls) assert.ok(['NEGATIVE_CASH', 'BELOW_MINIMUM_BALANCE'].includes(s.type));
});

test('missing inputs are reported, never invented', () => {
  const f = buildThirteenWeekCashForecast({ startDate: '2026-12-07', receivables: [{ kind: 'INSURANCE', balance: 5000, serviceDate: '2026-11-01' }] });
  assert.equal(f.complete, false);
  for (const code of ['OPENING_CASH', 'INSURANCE_COLLECTION_RATE', 'INSURANCE_COLLECTION_TIMING', 'PAYROLL', 'RENT', 'FIXED_OPEX', 'VENDOR_PAYMENTS', 'DEBT_SERVICE']) {
    assert.ok(f.missingInputs.includes(code), code);
  }
  assert.equal(f.totals.inflows, 0, 'AR without a collection rate is not converted to cash');
  assert.equal(f.totals.outflows, 0);
  assert.ok(f.warnings.some((w) => w.code === 'AR_NOT_SCHEDULED'));
  assert.equal(f.openingCash, null);
});

test('line basis distinguishes actual-derived, assumption and forecast lines', () => {
  const f = buildThirteenWeekCashForecast(base());
  assert.equal(f.lineBasis.openingCash, A);
  assert.equal(f.lineBasis.payroll, A);
  assert.equal(f.lineBasis.insuranceAr, CASH_BASIS.FORECAST);
  assert.equal(f.lineBasis.variableClinical, CASH_BASIS.FORECAST);
});

test('collection lag derives from recorded payments only', () => {
  assert.deepEqual(deriveCollectionLagDays([]), { value: null, basis: null, sampleSize: 0 });
  const lag = deriveCollectionLagDays([
    { serviceDate: '2026-10-01', paidDate: '2026-10-21' },
    { serviceDate: '2026-10-01', paidDate: '2026-10-31' },
    { serviceDate: '2026-10-01', paidDate: '2026-11-15' },
    { serviceDate: '2026-10-01', paidDate: null },
  ]);
  assert.equal(lag.value, 30);
  assert.equal(lag.sampleSize, 3);
  assert.equal(lag.basis, CASH_BASIS.ACTUAL);
});
