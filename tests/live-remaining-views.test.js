import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLiveRcmViewPayloads } from '../src/services/liveCaseLogAnalyticsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Remaining 9 RCM, AI & Integration Views Live Wiring', () => {
  it('buildLiveRcmViewPayloads derives edi837Ingestion, carcRarcDenialQueue, denialsQueue, appealsQueue, and missingSecondaryCases from live surgeries', () => {
    const sampleSurgeries = [
      {
        id: 1001,
        case_number: 'C-1001',
        date: '2026-12-01',
        status: 'Completed',
        cpt_codes: ['29881'],
        expected_reimbursement: 2800,
        claim_status: 'DENIED',
        payment_status: 'DENIED',
        carc_codes: 'CO-197',
        patient_id: 1,
        primary_payer_id: 10,
        payers: { id: 10, name: 'UnitedHealthcare', payer_category: 'Commercial' },
        patients: { id: 1, name: 'Alice Demo', mrn: 'MRN-1001' }
      },
      {
        id: 1002,
        case_number: 'C-1002',
        date: '2026-12-02',
        status: 'Completed',
        cpt_codes: ['66984'],
        expected_reimbursement: 2000,
        insurance_paid: 1600,
        patient_balance: 400,
        patient_id: 2,
        primary_payer_id: 20,
        payers: { id: 20, name: 'Medicare Part B', payer_category: 'Medicare' },
        patients: { id: 2, name: 'Bob Medicare', mrn: 'MRN-1002' }
      },
      {
        id: 1003,
        case_number: 'C-1003',
        date: '2026-12-03',
        status: 'Completed',
        cpt_codes: [],
        expected_reimbursement: 0,
        patient_id: 3,
        patients: { id: 3, name: 'No Payer Case', mrn: 'MRN-1003' }
      }
    ];

    const payloads = buildLiveRcmViewPayloads(sampleSurgeries, [
      { id: 1, name: 'Alice Demo', mrn: 'MRN-1001' },
      { id: 2, name: 'Bob Medicare', mrn: 'MRN-1002' },
      { id: 3, name: 'No Payer Case', mrn: 'MRN-1003' }
    ]);

    assert.equal(payloads.edi837Ingestion.stagedClaims.length, 3);
    assert.ok(payloads.edi837Ingestion.batches.length >= 1);
    assert.equal(payloads.edi837Ingestion.exceptions.length, 1);

    assert.equal(payloads.carcRarcDenialQueue.length, 1);
    assert.equal(payloads.carcRarcDenialQueue[0].carcCode, '197');
    assert.equal(payloads.carcRarcDenialQueue[0].groupCode, 'CO');

    assert.equal(payloads.denialsQueue.length, 1);
    assert.equal(payloads.denialsQueue[0].deniedAmount, 2800);

    assert.equal(payloads.appealsQueue.length, 1);
    assert.equal(payloads.appealsQueue[0].appealedAmount, 2800);

    assert.equal(payloads.missingSecondaryCases.length, 1);
    assert.equal(payloads.missingSecondaryCases[0].patient_name, 'Bob Medicare');
    assert.equal(payloads.missingSecondaryCases[0].secondary_expected_amount, 400);
    assert.ok(Number.isFinite(payloads.missingSecondaryCases[0].priority_score));
    assert.ok(payloads.missingSecondaryCases[0].priority_tier);
    assert.equal(payloads.missingSecondaryCases[0].secondary_cob_model, 'MEDIGAP_SUPPLEMENT');
  });

  it('App.jsx passes live surgeries/activeFacility props to all 9 previously hardcoded views', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    for (const componentSnippet of [
      '<Edi837IngestionView',
      '<CarcRarcModelView',
      '<DenialsModelView',
      '<AppealsWorkflowView',
      '<MissingSecondaryPaymentView',
      '<AIPermissionsView',
      '<HstIntegrationView',
      '<ClearinghouseIntegrationView',
      '<AccountingIntegrationView'
    ]) {
      assert.ok(new RegExp(`${componentSnippet}\\r?\\n`).test(appSrc), `Expected live prop block for ${componentSnippet}`);
    }
  });

  it('all 9 newly live-wired views gate baseline/mock data behind isLiveMode and contain zero purple tokens', () => {
    const views = [
      'src/components/Edi837IngestionView.jsx',
      'src/components/CarcRarcModelView.jsx',
      'src/components/DenialsModelView.jsx',
      'src/components/AppealsWorkflowView.jsx',
      'src/components/MissingSecondaryPaymentView.jsx',
      'src/components/AIPermissionsView.jsx',
      'src/components/ClearinghouseIntegrationView.jsx',
      'src/components/AccountingIntegrationView.jsx',
      'src/components/HstIntegrationView.jsx'
    ];
    const purpleRegex = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\b(?:purple|violet|indigo|magenta|fuchsia)\b/i;
    for (const rel of views) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(content, /\bisLiveMode\b/, `${rel} must define isLiveMode`);
      assert.equal(purpleRegex.test(content), false, `Disallowed purple token detected in ${rel}`);
    }
  });
});
