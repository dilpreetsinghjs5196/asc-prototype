// Step 2: Comprehensive PR-11 (Insurance Underpayments) scenario validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/reporting/generateReport.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToCsv } from '../../src/reporting/export/csvExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { FACILITY, AS_OF } from './_fixtures.mjs';

const mkCase = (id, overrides) => ({
  id,
  facility_id: FACILITY.id,
  date: '2026-10-15',
  status: 'Completed',
  doctor_name: 'Dr. Synthetic',
  payer: 'Synthetic Commercial',
  payer_type: 'Commercial',
  billed_amount: 5000,
  expected_reimbursement: 2000, // contractual adjustment = 3000
  insurance_paid: 0,
  patient_paid: 0,
  patient_prepayment: 0,
  refund_amount: 0,
  recoupment_amount: 0,
  insurance_pending: 0,
  patient_balance: 0,
  supplies_cost: 300,
  implants_cost: 0,
  actual_labor_cost: 200,
  actual_room_cost: 150,
  ...overrides,
});

test('PR-11 differentiates underpayments from pending, denials, contractual adjustments, and refunds/recoupments', async () => {
  const cases = [
    // 1. Underpayment ($2000 expected vs $1600 collected = $400 underpayment)
    mkCase('u1', { payer: 'Aetna Commercial', claim_status: 'PAID', insurance_paid: 1600 }),
    // 2. Correctly paid claim ($2000 expected = $1800 ins + $200 pt) -> NOT underpaid
    mkCase('c1', { payer: 'Aetna Commercial', claim_status: 'PAID', insurance_paid: 1800, patient_paid: 200 }),
    // 3. Partial payment still pending adjudication -> NOT underpaid (not PAID)
    mkCase('p1', { payer: 'BCBS Commercial', claim_status: 'PARTIALLY_PAID', insurance_paid: 1000, insurance_pending: 1000 }),
    // 4. Zero-payment denied claim -> NOT underpaid (denied, not PAID)
    mkCase('d1', { payer: 'BCBS Commercial', claim_status: 'DENIED', insurance_paid: 0 }),
    // 5. PAID claim with recoupment ($2000 paid - $250 recouped = $1750 net -> $250 underpayment)
    mkCase('r1', { payer: 'Cigna Health', claim_status: 'PAID', insurance_paid: 2000, recoupment_amount: 250 }),
    // 6. PAID claim with refund ($1900 ins + $200 pt - $100 refund = $2000 net -> NOT underpaid)
    mkCase('r2', { payer: 'Cigna Health', claim_status: 'PAID', insurance_paid: 1900, patient_paid: 200, refund_amount: 100 }),
  ];

  const transactionsByCase = new Map([
    ['r1', [
      { type: 'INSURANCE_PAYMENT', amount: 2000 },
      { type: 'RECOUPMENT', amount: 250 },
    ]],
    ['r2', [
      { type: 'INSURANCE_PAYMENT', amount: 1900 },
      { type: 'PATIENT_PAYMENT', amount: 200 },
      { type: 'REFUND', amount: 100 },
    ]],
  ]);

  const doc = generateReport('PR-11', {
    cases, transactionsByCase, facility: FACILITY, asOf: AS_OF, period: { type: 'YTD', anchorDate: AS_OF }, synthetic: true,
  });

  const kpi = (id) => doc.kpis.find((x) => x.id === id)?.value;
  assert.equal(kpi('paidClaims'), 4, 'only 4 PAID claims reviewed (excludes PARTIALLY_PAID and DENIED)');
  assert.equal(kpi('underpaidClaims'), 2, 'u1 and r1 are underpaid; c1 and r2 are settled in full');
  assert.equal(kpi('underpaymentAmount'), 650, '400 (u1) + 250 (r1 recoupment) = 650');

  // Verify all 4 export formats render cleanly
  const html = documentToHtml(doc);
  assert.ok(html.includes('$650.00'));
  const pdf = documentToPdf(doc);
  assert.ok(Buffer.from(pdf.bytes).length > 500);
  const xlsx = await documentToXlsx(doc);
  assert.ok(xlsx.buffer.byteLength > 500);
  const csv = documentToCsv(doc);
  assert.ok(csv.csv.includes('Aetna Commercial') && csv.csv.includes('Cigna Health'));
});
