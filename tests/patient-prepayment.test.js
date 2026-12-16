import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizePrepaymentMethod,
  formatPrepaymentMethodLabel,
  reconcilePrepaymentWithBilling
} from '../src/utils/patientPrepaymentUtils.js';
import {
  getCaseBillingPaymentBreakdown,
  buildLiveCaseLedgerAndMargins,
  buildLiveRcmViewPayloads
} from '../src/services/liveCaseLogAnalyticsService.js';
import { parseSisCompleteRawPayload, computeSisStagingDiff, commitApprovedSisSync } from '../src/services/sisChromeExtractorService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Patient Prepayment Support (Migration 175 & End-to-End Flow)', () => {
  it('Migration 175 up and down SQL add and cleanly drop prepayment columns, constraints, and index', () => {
    const upSql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/175_patient_prepayment_tracking.sql'),
      'utf8'
    );
    const downSql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/175_patient_prepayment_tracking_down.sql'),
      'utf8'
    );

    for (const col of ['patient_prepayment', 'prepayment_date', 'prepayment_method', 'prepayment_reference']) {
      assert.match(upSql, new RegExp(`ADD COLUMN IF NOT EXISTS\\s+${col}`), `Up migration missing ${col}`);
      assert.match(downSql, new RegExp(`DROP COLUMN IF EXISTS\\s+${col}`), `Down migration missing ${col}`);
    }
    assert.match(upSql, /chk_surgeries_patient_prepayment/);
    assert.match(upSql, /chk_surgeries_prepayment_method/);
    assert.match(upSql, /idx_surgeries_patient_prepayment/);
    assert.match(upSql, /NOTIFY pgrst,\s*'reload schema'/);
    assert.match(downSql, /DROP INDEX IF EXISTS public\.idx_surgeries_patient_prepayment/);
  });

  it('normalizes payment methods and reconciles prepayments without double-counting patient_paid', () => {
    assert.equal(normalizePrepaymentMethod('Visa Credit Card'), 'CARD');
    assert.equal(normalizePrepaymentMethod('HSA Debit'), 'HSA_FSA');
    assert.equal(normalizePrepaymentMethod('CareCredit'), 'FINANCING');
    assert.equal(normalizePrepaymentMethod('Patient Portal ACH'), 'ACH');
    assert.equal(formatPrepaymentMethodLabel('HSA_FSA'), 'HSA / FSA Card');

    // New Self-Pay surgery paid in full upfront
    const fullPrepay = reconcilePrepaymentWithBilling({
      previousPrepayment: 0,
      nextPrepayment: 2500,
      previousPatientPaid: 0,
      previousPatientBalance: null,
      expectedNet: 2500,
      isSelfPayOrCosmetic: true
    });
    assert.equal(fullPrepay.patient_prepayment, 2500);
    assert.equal(fullPrepay.patient_paid, 2500);
    assert.equal(fullPrepay.patient_balance, 0);
    assert.equal(fullPrepay.payment_status, 'PAID');

    // Partial $500 upfront deposit + existing $300 post-DOS patient payment preserved when editing prepay to $700
    const adjustedPrepay = reconcilePrepaymentWithBilling({
      previousPrepayment: 500,
      nextPrepayment: 700,
      previousPatientPaid: 800,
      previousPatientBalance: 1200,
      expectedNet: 2000,
      isSelfPayOrCosmetic: true
    });
    assert.equal(adjustedPrepay.patient_prepayment, 700);
    assert.equal(adjustedPrepay.patient_paid, 1000);
    assert.equal(adjustedPrepay.post_dos_patient_paid, 300);
    assert.equal(adjustedPrepay.patient_balance, 1000);
    assert.equal(adjustedPrepay.payment_status, 'PARTIAL');
  });

  it('getCaseBillingPaymentBreakdown and getLiveClaimsData track prepayments cleanly without double counting', () => {
    const surgeryWithPrepayOnly = {
      id: 901,
      facility_id: 'fac-1',
      date: '2026-12-10',
      status: 'Scheduled',
      payment_model: 'Self_Pay',
      cpt_codes: ['29881'],
      expected_reimbursement: 2400,
      patient_prepayment: 600,
      prepayment_date: '2026-12-08',
      prepayment_method: 'CARD',
      prepayment_reference: 'POS-991'
    };

    const breakdown = getCaseBillingPaymentBreakdown(surgeryWithPrepayOnly);
    assert.equal(breakdown.patientPrepayment, 600);
    assert.equal(breakdown.patientPaid, 600);
    assert.equal(breakdown.postDosPatientPaid, 0);
    assert.equal(breakdown.patientBalance, 1800);
    assert.equal(breakdown.totalCollected, 600);
    assert.equal(breakdown.hasPrepayment, true);
    assert.equal(breakdown.paymentStatus, 'PARTIAL');

    const surgeryPrepayPlusIns = {
      id: 902,
      facility_id: 'fac-1',
      date: '2026-12-05',
      status: 'Completed',
      payment_model: 'Insurance',
      cpt_codes: ['29881'],
      expected_reimbursement: 3000,
      insurance_paid: 2100,
      insurance_pending: 0,
      patient_prepayment: 500,
      patient_paid: 900,
      patient_balance: 0,
      payment_status: 'PAID'
    };

    const breakdown2 = getCaseBillingPaymentBreakdown(surgeryPrepayPlusIns);
    assert.equal(breakdown2.patientPrepayment, 500);
    assert.equal(breakdown2.patientPaid, 900);
    assert.equal(breakdown2.postDosPatientPaid, 400);
    assert.equal(breakdown2.totalCollected, 3000);

    const ledger = buildLiveCaseLedgerAndMargins([surgeryWithPrepayOnly, surgeryPrepayPlusIns]);
    assert.equal(ledger.summary.totalPatientPrepayments, 1100);
    assert.equal(ledger.summary.prepaidCaseCount, 2);
    assert.equal(ledger.summary.totalPatientPaid, 1500);

    const claimsPayload = buildLiveRcmViewPayloads([surgeryWithPrepayOnly, surgeryPrepayPlusIns]);
    assert.equal(claimsPayload.claimsModel.length, 2);
    assert.equal(claimsPayload.claimsModel[0].patientPrepaymentAmount, 600);
    assert.equal(claimsPayload.claimsModel[0].patientPaidAmount, 600);
    assert.equal(claimsPayload.claimsModel[0].totalPatientBalance, 1800);
    assert.equal(claimsPayload.patientBalances[0].patientPrepayment, 600);
  });

  it('SIS extractor parses, diffs, and commits patient prepayment fields cleanly', async () => {
    const parsed = parseSisCompleteRawPayload({
      cases: [
        {
          caseNumber: 'SIS-PRE-101',
          patientName: 'Doe, Jane',
          mrn: 'MRN-881',
          date: '2026-12-12',
          doctor_name: 'Dr. Arcos George',
          orRoom: 'OR 1',
          cptCodes: ['29881'],
          expectedReimbursement: 2800,
          patientPrepayment: '$450.00',
          prepaymentDate: '2026-12-09',
          prepaymentMethod: 'HSA Card',
          prepaymentReference: 'TXN-450'
        }
      ]
    });

    assert.equal(parsed.cases[0].patientPrepayment, 450);
    assert.equal(parsed.cases[0].patientPaid, 450);
    assert.equal(parsed.cases[0].prepaymentMethod, 'HSA_FSA');

    const diff = computeSisStagingDiff(parsed, { surgeries: [] });
    const stagedCase = diff.cases[0];
    assert.ok(stagedCase?.stagingId);

    const inserted = [];
    const mockDb = {
      async addSurgery(payload) {
        inserted.push(payload);
        return { id: 777, ...payload };
      }
    };
    const commitRes = await commitApprovedSisSync({
      stagedDiff: diff,
      selectedIds: new Set([stagedCase.stagingId]),
      db: mockDb,
      facilityId: 'fac-1'
    });
    assert.equal(commitRes.errors.length, 0);
    assert.equal(commitRes.inserted, 1);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].patient_prepayment, 450);
    assert.equal(inserted[0].patient_paid, 450);
    assert.equal(inserted[0].prepayment_date, '2026-12-09');
    assert.equal(inserted[0].prepayment_method, 'HSA_FSA');
    assert.equal(inserted[0].prepayment_reference, 'TXN-450');
  });

  it('all new & modified prepayment files maintain Maestro Zero-Purple compliance', () => {
    const filesToCheck = [
      'src/utils/patientPrepaymentUtils.js',
      'src/lib/supabase.js',
      'src/services/sisChromeExtractorService.js',
      'src/services/liveCaseLogAnalyticsService.js',
      'src/services/aiAnalystService.js',
      'src/components/ClaimsModelView.jsx',
      'src/components/PatientBalancesView.jsx',
      'src/components/Edi835RemittanceView.jsx',
      'src/components/PaymentAdjustmentView.jsx',
      'src/services/notificationCenterService.js',
      'src/agents/billing/BillingAgent.js',
      'src/data/ascGlossary.js'
    ];
    const purpleRegex = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\b(?:purple|violet|indigo|magenta|fuchsia)\b/i;
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(purpleRegex.test(content), false, `Disallowed purple token detected in ${rel}`);
    }
  });

  it('App hydration, 835 remit posting, PaymentAdjustment, NotificationCenter, and BillingAgent wire prepayments end-to-end', async () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    assert.match(appSrc, /patient_prepayment:\s*surg\.patient_prepayment/);
    assert.match(appSrc, /prepayment_method:\s*surg\.prepayment_method/);

    const ediSrc = fs.readFileSync(path.join(ROOT, 'src/components/Edi835RemittanceView.jsx'), 'utf8');
    assert.match(ediSrc, /Math\.max\(0,\s*round2\(cpPtResp\s*-\s*curPtPaid\)\)/);

    const payAdjSrc = fs.readFileSync(path.join(ROOT, 'src/components/PaymentAdjustmentView.jsx'), 'utf8');
    // Phase 1D: case cash posts through fn_post_case_payment; prepayment de-duplication
    // (max(patient_paid, patient_prepayment)) is enforced server-side (migration 180).
    assert.match(payAdjSrc, /db\.postCasePayment\(/);

    const notifSrc = fs.readFileSync(path.join(ROOT, 'src/services/notificationCenterService.js'), 'utf8');
    assert.match(notifSrc, /s\.patient_prepayment/);

    const { executeBillingTask } = await import('../src/agents/billing/BillingAgent.js');
    const res = await executeBillingTask(
      {
        surgeryId: 501,
        cptCodes: ['29881']
      },
      {
        surgeries: [
          {
            id: 501,
            date: '2026-12-10',
            cpt_codes: ['29881'],
            expected_reimbursement: 2000,
            patient_prepayment: 250,
            payer_type: 'Medicare'
          }
        ],
        payers: [{ id: 1, name: 'Medicare Part B', payer_category: 'Medicare' }],
        cptCodes: [{ code: '29881', reimbursement: 2000, gross_charge: 5000 }]
      }
    );
    assert.equal(res.status, 'completed');
    assert.equal(res.result.estimatedPatientResponsibility, 400);
    assert.equal(res.result.patientPrepayment, 250);
    assert.equal(res.result.remainingEstimatedPatientResponsibility, 150);
  });
});
