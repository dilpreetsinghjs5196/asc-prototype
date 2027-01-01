import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  executeWriteWithColumnFallback,
  normalizeSurgeryBillingPatch
} from '../src/lib/supabase.js';
import { getCaseBillingPaymentBreakdown } from '../src/services/liveCaseLogAnalyticsService.js';

const readText = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Billing & Payment Modal Fixes + Monthly Case Logs Cards View', () => {
  it('normalizeSurgeryBillingPatch preserves 0, allows explicit null clearing, and coerces NOT NULL numerics from null to 0', () => {
    const patch = normalizeSurgeryBillingPatch({
      claim_status: 'BILLED',
      payment_status: 'PARTIAL',
      billed_amount: 0,
      insurance_paid: null,
      insurance_pending: null,
      patient_paid: null,
      patient_balance: null,
      patient_prepayment: null,
      discount_amount: null,
      prepayment_date: null,
      prepayment_method: null,
      prepayment_reference: null,
      remittance_date: null,
      statement_date: null,
      carc_codes: ''
    });

    assert.equal(patch.claim_status, 'BILLED');
    assert.equal(patch.payment_status, 'PARTIAL');
    assert.equal(patch.billed_amount, 0);
    assert.equal(patch.insurance_paid, 0);
    assert.equal(patch.insurance_pending, null);
    assert.equal(patch.patient_paid, 0);
    assert.equal(patch.patient_balance, 0);
    assert.equal(patch.patient_prepayment, 0);
    assert.equal(patch.discount_amount, 0);
    assert.equal(patch.prepayment_date, null);
    assert.equal(patch.prepayment_method, null);
    assert.equal(patch.prepayment_reference, null);
    assert.equal(patch.remittance_date, null);
    assert.equal(patch.statement_date, null);
    assert.equal(patch.carc_codes, null);
  });

  it('executeWriteWithColumnFallback throws SCHEMA_COLUMNS_MISSING when strictColumns is true instead of silently dropping billing columns', async () => {
    let calls = 0;
    const res = await executeWriteWithColumnFallback(
      'surgeries',
      { billed_amount: 1200, patient_prepayment: 250, carc_codes: 'CO-45' },
      async () => {
        calls += 1;
        return {
          data: null,
          error: {
            code: 'PGRST204',
            message: "Could not find the 'patient_prepayment' column of 'surgeries' in the schema cache"
          }
        };
      },
      ['billed_amount', 'patient_prepayment', 'carc_codes'],
      { strictColumns: true }
    );

    assert.equal(calls, 1);
    assert.ok(res.error);
    assert.equal(res.error.code, 'SCHEMA_COLUMNS_MISSING');
    assert.deepEqual(res.error.missingColumns, ['patient_prepayment']);
    assert.match(res.error.message, /migrations 174, 175, and 198/i);
  });

  it('executeWriteWithColumnFallback still strips missing columns gracefully in legacy non-strict mode and reports strippedColumns', async () => {
    let calls = 0;
    const res = await executeWriteWithColumnFallback(
      'surgeries',
      { billed_amount: 1200, patient_prepayment: 250 },
      async (payload) => {
        calls += 1;
        if ('patient_prepayment' in payload) {
          return {
            data: null,
            error: { code: '42703', message: 'column surgeries.patient_prepayment does not exist' }
          };
        }
        return { data: [{ id: '1', ...payload }], error: null };
      },
      ['billed_amount', 'patient_prepayment'],
      { strictColumns: false }
    );

    assert.equal(calls, 2);
    assert.equal(res.error, null);
    assert.deepEqual(res.strippedColumns, ['patient_prepayment']);
    assert.equal(res.data[0].billed_amount, 1200);
  });

  it('SurgeryScheduler.jsx enforces strict save, mousedown backdrop guard, single DB write, base-ref prepayment math, fixed toast, and Cards view toggle', () => {
    const src = readText('src/components/SurgeryScheduler.jsx');
    assert.match(src, /strictColumns:\s*true/);
    assert.match(src, /skipPersist:\s*true/);
    assert.match(src, /billingBackdropMouseDownRef/);
    assert.match(src, /onMouseDown=\{\(e\)\s*=>\s*\{/);
    assert.match(src, /billingBaseRef\.current/);
    assert.match(src, /position:\s*'fixed'/);
    assert.match(src, /asc_case_log_view_mode/);
    assert.match(src, /case-log-view-toggle/);
    assert.match(src, /case-cards-grid/);
    assert.match(src, /min\(720px,\s*95vw\)/);
  });

  it('App.jsx forwards discount_amount, supports skipPersist on onUpdate, and avoids full-tree unmount on same-facility refresh', () => {
    const src = readText('src/App.jsx');
    assert.match(src, /discount_amount:\s*surg\.discount_amount\s*\?\?\s*0/);
    assert.match(src, /options\?\.skipPersist/);
    assert.match(src, /loadedScopeKeyRef/);
    assert.match(src, /\[authUser\?\.id,\s*activeFacility\?\.id(?:,\s*dataRefreshTick)?\]/);
  });

  it('SurgeryScheduler.css defines responsive Zero-Purple card grid and view toggle styles', () => {
    const css = readText('src/components/SurgeryScheduler.css');
    assert.match(css, /\.case-log-view-toggle/);
    assert.match(css, /\.case-cards-grid/);
    assert.match(css, /\.case-log-card/);
    assert.match(css, /minmax\(min\(100%,\s*330px\),\s*1fr\)/);
    assert.match(css, /#0d9488/);
  });

  it('Self-Pay and Cosmetic cases never carry insurance claim statuses, allow explicit claim_status null clearing, and skip claims sync', () => {
    const cleared = normalizeSurgeryBillingPatch({
      claim_status: null,
      insurance_paid: 0,
      insurance_pending: 0,
      remittance_date: null,
      carc_codes: null,
      payment_status: 'PENDING_PATIENT'
    });
    assert.equal(cleared.claim_status, null);
    assert.equal(cleared.remittance_date, null);
    assert.equal(cleared.carc_codes, null);

    const selfPayBreakdown = getCaseBillingPaymentBreakdown({
      id: '397',
      payment_model: 'Self_Pay',
      expected_reimbursement: 2500,
      claim_status: 'SCHEDULED',
      payment_status: 'PENDING_INSURANCE'
    });
    assert.equal(selfPayBreakdown.isSelfPayOrCosmetic, true);
    assert.equal(selfPayBreakdown.claimStatus, 'SELF_PAY');
    assert.equal(selfPayBreakdown.paymentStatus, 'PENDING_PATIENT');

    const cosmeticLegacy = getCaseBillingPaymentBreakdown({
      id: '399',
      notes: 'Fixed Facility Fee Case — Cosmetic',
      expected_reimbursement: 3200
    });
    assert.equal(cosmeticLegacy.isSelfPayOrCosmetic, true);
    assert.equal(cosmeticLegacy.claimStatus, 'SELF_PAY');

    const schedSrc = readText('src/components/SurgeryScheduler.jsx');
    assert.match(schedSrc, /Self-Pay — No Insurance Claim/);
    assert.match(schedSrc, /Save Self-Pay Payment/);
    assert.match(schedSrc, /isSelfPay\s*\}\s*\)/);
    assert.match(schedSrc, /billingForm\.discount_amount/);
    assert.match(schedSrc, /Discount \(\$\)/);

    const supaSrc = readText('src/lib/supabase.js');
    assert.match(supaSrc, /isSelfPayFinal/);
    assert.match(supaSrc, /Skip insurance claim table sync for Self-Pay/);
  });
});
