// Canonical financial engine — 20 required scenarios. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASIS, computeCaseFinancials, computeExpectedContractualReimbursement, allocateCaseToSurgeons,
  aggregateFinancials, netCollectionRate, daysSalesOutstanding, arAgingBucket, computeFacilityPnl,
  computeCashFlow, legacyCaseRevenue, classifyCaseForReporting,
} from '../src/utils/financialMetricEngine.js';

const AS_OF = '2026-11-30';
const base = (o = {}) => ({ id: 1, date: '2026-11-02', status: 'Completed', ...o });
const f = (s, opts = {}) => computeCaseFinancials(s, { asOfDate: AS_OF, ...opts });

test('1. insured surgical case: gross, expected, contractual separated', () => {
  const r = f(base({ billed_amount: 10000, expected_reimbursement: 4000, write_off: 6000, supplies_cost: 800, actual_labor_cost: 700 }));
  assert.equal(r.grossCharges.value, 10000);
  assert.equal(r.expectedReimbursement.value, 4000);
  assert.equal(r.contractualAdjustment.value, 6000);
  assert.equal(r.flags.writeOffClassification, 'CONTRACTUAL');
  assert.equal(r.recognizedRevenue.value, 4000, 'contractual write-off not deducted twice');
  assert.equal(r.directClinicalCost.value, 1500);
  assert.equal(r.contributionMargin.value, 2500);
  assert.equal(r.netCollections.basis, BASIS.UNAVAILABLE, 'expected is never cash');
});

test('2. partially paid case', () => {
  const r = f(base({ expected_reimbursement: 4000, insurance_paid: 2500, patient_paid: 0 }));
  assert.equal(r.netCollections.value, 2500);
  assert.equal(r.insuranceOutstanding.value, 1500);
  assert.equal(r.insuranceOutstanding.basis, BASIS.ESTIMATED);
});

test('3. fully paid case', () => {
  const r = f(base({ expected_reimbursement: 4000, insurance_paid: 3700, patient_paid: 300, insurance_pending: 0, patient_balance: 0 }));
  assert.equal(r.netCollections.value, 4000);
  assert.equal(r.insuranceOutstanding.value, 0);
  assert.equal(r.patientOutstanding.value, 0);
});

test('4. unpaid case: collections are actual zero, balance outstanding', () => {
  const r = f(base({ expected_reimbursement: 4000, insurance_paid: 0, patient_paid: 0 }));
  assert.equal(r.netCollections.value, 0);
  assert.equal(r.netCollections.basis, BASIS.ACTUAL);
  assert.equal(r.insuranceOutstanding.value, 4000);
});

test('5. denied claim flagged; outstanding remains until adjudicated', () => {
  const r = f(base({ expected_reimbursement: 4000, insurance_paid: 0, claim_status: 'DENIED' }));
  assert.equal(r.flags.denied, true);
  assert.equal(r.insuranceOutstanding.value, 4000);
});

test('6. rejected claim flagged as denial-class without being converted to cash', () => {
  const r = f(base({ expected_reimbursement: 4000, claim_status: 'REJECTED_CLEARINGHOUSE' }));
  assert.equal(r.flags.denied, true);
  assert.equal(r.netCollections.basis, BASIS.UNAVAILABLE);
});

test('7. patient prepayment is not double counted with patient_paid', () => {
  const r = f(base({ expected_reimbursement: 5000, payment_model: 'self_pay', patient_prepayment: 2000, patient_paid: 2000 }));
  assert.equal(r.patientPayments.value, 2000);
  assert.equal(r.patientPrepayments.value, 2000);
  assert.equal(r.patientOutstanding.value, 3000);
  const r2 = f(base({ expected_reimbursement: 5000, payment_model: 'self_pay', patient_prepayment: 2000, patient_paid: 0 }));
  assert.equal(r2.patientPayments.value, 2000, 'prepayment counts as patient cash when patient_paid lags');
});

test('8. patient refund reduces net collections, not revenue', () => {
  const r = f(base({ expected_reimbursement: 1000 }), { transactions: [
    { id: 't1', type: 'PATIENT_PAYMENT', amount: 1200 }, { id: 't2', type: 'PATIENT_REFUND', amount: 200 }] });
  assert.equal(r.netCollections.value, 1000);
  assert.equal(r.refunds.value, 200);
  assert.equal(r.recognizedRevenue.value, 1000);
});

test('9. insurance recoupment reduces net collections', () => {
  const r = f(base({ expected_reimbursement: 4000 }), { transactions: [
    { id: 'a', type: 'INSURANCE_PAYMENT', amount: 4000 }, { id: 'b', type: 'RECOUPMENT', amount: 500 }] });
  assert.equal(r.netCollections.value, 3500);
  assert.equal(r.recoupments.value, 500);
  assert.equal(r.insuranceOutstanding.value, 500);
});

test('10. pro bono case: zero revenue, zero balances, costs still counted', () => {
  const r = f(base({ is_probono: true, expected_reimbursement: 4000, supplies_cost: 300 }));
  assert.equal(r.recognizedRevenue.value, 0);
  assert.equal(r.patientOutstanding.value, 0);
  assert.equal(r.directClinicalCost.value, 300);
  assert.equal(r.contributionMargin.value, -300);
});

test('11. cancelled case excluded from actual reporting', () => {
  const r = f(base({ status: 'Cancelled', expected_reimbursement: 4000 }));
  assert.equal(r.lifecycle.include, false);
  assert.equal(r.recognizedRevenue.value, null);
  const agg = aggregateFinancials([base({ status: 'Cancelled', expected_reimbursement: 4000 }), base({ id: 2, expected_reimbursement: 1000 })], { asOfDate: AS_OF });
  assert.equal(agg.caseCount, 1);
  assert.equal(agg.totals.expectedReimbursement.value, 1000);
  assert.equal(agg.excluded.CANCELLED, 1);
});

test('11b. future-dated case excluded from actual reporting', () => {
  assert.equal(classifyCaseForReporting(base({ date: '2026-12-15' }), { asOfDate: AS_OF }).reason, 'FUTURE');
});

test('12. self-pay cosmetic: balance is patient responsibility', () => {
  const r = f(base({ expected_reimbursement: 6000, case_classification: 'Cosmetic', patient_paid: 4000 }));
  assert.equal(r.flags.selfPay, true);
  assert.equal(r.insuranceOutstanding.value, 0);
  assert.equal(r.patientOutstanding.value, 2000);
});

test('13. multi-CPT case with payer-specific reduction ladders', () => {
  const lines = [{ cpt: '29881', rate: 3000 }, { cpt: '29877', rate: 1000 }, { cpt: '20610', rate: 200 }];
  assert.equal(computeExpectedContractualReimbursement(lines, { method: 'PERCENT_LADDER', ladder: [1, 0.5] }).total.value, 3600);
  assert.equal(computeExpectedContractualReimbursement(lines, { method: 'NONE' }).total.value, 4200);
  assert.equal(computeExpectedContractualReimbursement(lines, { method: 'PERCENT_LADDER', ladder: [1, 0.5, 0.25], exemptCpts: ['20610'] }).total.value, 3700);
  assert.equal(computeExpectedContractualReimbursement([], { method: 'NONE' }).total.basis, BASIS.UNAVAILABLE);
});

test('14. multiple insurance payment transactions are summed', () => {
  const r = f(base({ expected_reimbursement: 4000 }), { transactions: [
    { id: 'p1', type: 'INSURANCE_PAYMENT', amount: 1500 }, { id: 'p2', type: 'INSURANCE_PAYMENT', amount: 1500 }] });
  assert.equal(r.insurancePayments.value, 3000);
});

test('15. missing reimbursement information returns UNAVAILABLE, not zero', () => {
  const r = f(base({}));
  assert.equal(r.expectedReimbursement.basis, BASIS.UNAVAILABLE);
  assert.equal(r.expectedReimbursement.value, null);
  assert.equal(r.recognizedRevenue.value, null);
  assert.equal(r.directClinicalCost.value, null);
  const agg = aggregateFinancials([base({})], { asOfDate: AS_OF });
  assert.equal(agg.totals.recognizedRevenue.availability, 'UNAVAILABLE');
  assert.equal(agg.totals.recognizedRevenue.value, null);
});

test('16. duplicate payment records are counted once', () => {
  const r = f(base({ expected_reimbursement: 4000 }), { transactions: [
    { id: 'dup', type: 'INSURANCE_PAYMENT', amount: 4000 }, { id: 'dup', type: 'INSURANCE_PAYMENT', amount: 4000 },
    { type: 'PATIENT_PAYMENT', amount: 50, date: '2026-11-03', reference: 'chk1' },
    { type: 'PATIENT_PAYMENT', amount: 50, date: '2026-11-03', reference: 'chk1' }] });
  assert.equal(r.insurancePayments.value, 4000);
  assert.equal(r.patientPayments.value, 50);
});

test('17. reversed payment is removed with its reversal', () => {
  const r = f(base({ expected_reimbursement: 4000 }), { transactions: [
    { id: 'x1', type: 'INSURANCE_PAYMENT', amount: 4000 }, { id: 'x2', type: 'REVERSAL', amount: 4000, reversal_of: 'x1' },
    { id: 'x3', type: 'INSURANCE_PAYMENT', amount: 3800 }] });
  assert.equal(r.insurancePayments.value, 3800);
});

test('18. zero-revenue surgical case is an actual zero, distinct from missing', () => {
  const r = f(base({ expected_reimbursement: 0, insurance_paid: 0, supplies_cost: 100 }));
  assert.equal(r.recognizedRevenue.value, 0);
  assert.equal(r.recognizedRevenue.basis, BASIS.EXPECTED);
  assert.equal(r.contributionMargin.value, -100);
});

test('19. secondary insurance payment included in insurance payments', () => {
  const r = f(base({ expected_reimbursement: 4000 }), { transactions: [
    { id: 'pri', type: 'INSURANCE_PAYMENT', amount: 3200 }, { id: 'sec', type: 'SECONDARY_INSURANCE_PAYMENT', amount: 640 },
    { id: 'pt', type: 'PATIENT_PAYMENT', amount: 160 }] });
  assert.equal(r.insurancePayments.value, 3840);
  assert.equal(r.secondaryInsurancePayments.value, 640);
  assert.equal(r.netCollections.value, 4000);
  assert.equal(r.insuranceOutstanding.value, 0);
});

test('20. multiple surgeons: allocation preserves facility total to the cent', () => {
  const alloc = allocateCaseToSurgeons(1000, [{ surgeonId: 'a' }, { surgeonId: 'b' }, { surgeonId: 'c' }]);
  assert.equal(Math.round(alloc.reduce((a, x) => a + x.amount, 0) * 100), 100000);
  const weighted = allocateCaseToSurgeons(999.99, [{ surgeonId: 'a', share: 0.7 }, { surgeonId: 'b', share: 0.3 }]);
  assert.equal(Math.round(weighted.reduce((a, x) => a + x.amount, 0) * 100), 99999);
  assert.equal(weighted[0].amount, 699.99);
});

test('write-off without gross charge: no double deduction (audit 1.1 defect)', () => {
  assert.equal(legacyCaseRevenue({ date: '2026-11-02', expected_reimbursement: 4000, write_off: 6000 }), 4000);
  assert.equal(legacyCaseRevenue({ date: '2026-11-02', expected_reimbursement: 4000, write_off: 300 }), 3700);
  assert.equal(legacyCaseRevenue({ date: '2026-11-02', status: 'Cancelled', expected_reimbursement: 4000 }), 0);
  assert.equal(legacyCaseRevenue({ date: '2026-11-02', is_probono: true, expected_reimbursement: 4000 }), 0);
});

test('net collection rate uses expected allowed, not gross charges', () => {
  assert.equal(netCollectionRate({ netCollections: 3800, expectedAllowed: 4000 }), 95);
  assert.equal(netCollectionRate({ netCollections: 3800, expectedAllowed: 0 }), null);
});

test('DSO and AR aging use explicit as-of dates and 5 buckets', () => {
  assert.equal(daysSalesOutstanding({ arBalance: 300000, netRevenueInPeriod: 900000, daysInPeriod: 90 }), 30);
  assert.equal(daysSalesOutstanding({ arBalance: 1, netRevenueInPeriod: 0, daysInPeriod: 90 }), null);
  assert.equal(arAgingBucket('2026-11-01', '2026-11-30'), '0-30');
  assert.equal(arAgingBucket('2026-08-15', '2026-11-30'), '91-120');
  assert.equal(arAgingBucket('2026-07-01', '2026-11-30'), '120+');
  assert.equal(arAgingBucket('2026-12-01', '2026-11-30'), null);
});

test('EBITDA is unavailable without OpEx and distinct from contribution margin', () => {
  const p = computeFacilityPnl({ recognizedRevenue: 100000, directClinicalCost: 60000 });
  assert.equal(p.contributionMargin.value, 40000);
  assert.equal(p.ebitda.basis, BASIS.UNAVAILABLE);
  assert.equal(computeFacilityPnl({ recognizedRevenue: 100000, directClinicalCost: 60000, facilityOperatingCosts: 25000 }).ebitda.value, 15000);
});

test('cash flow is cash basis; ending cash unavailable without opening cash', () => {
  const c = computeCashFlow({ netCollections: 80000, cashOperatingOutflows: 50000 });
  assert.equal(c.netCashFlow.value, 30000);
  assert.equal(c.endingCash.basis, BASIS.UNAVAILABLE);
  assert.equal(computeCashFlow({ openingCash: 10000, netCollections: 80000, cashOperatingOutflows: 50000 }).endingCash.value, 40000);
});

test('aggregation over >1,000 synthetic cases reconciles to per-case sum', () => {
  const cases = Array.from({ length: 1500 }, (_, i) => ({
    id: i + 1, date: `2026-${String((i % 11) + 1).padStart(2, '0')}-15`, status: i % 50 === 0 ? 'Cancelled' : 'Completed',
    expected_reimbursement: 1000 + (i % 7) * 10, insurance_paid: 500, supplies_cost: 100,
  }));
  const agg = aggregateFinancials(cases, { asOfDate: AS_OF });
  const expected = cases.filter((c) => c.status !== 'Cancelled').reduce((a, c) => a + c.expected_reimbursement, 0);
  assert.equal(agg.caseCount, 1470);
  assert.equal(agg.totals.recognizedRevenue.value, expected);
  assert.equal(agg.totals.netCollections.value, 1470 * 500);
});
