import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SIS_DATASETS,
  computeSisStagingDiff,
  commitApprovedSisSync,
  persistSurgeryPatch
} from '../src/services/sisChromeExtractorService.js';
import {
  stageSisCasesForScheduler,
  readStagedSisCasesForScheduler,
  clearStagedSisCasesForScheduler
} from '../src/services/sisLiveAgentBridge.js';
import { ASSISTANT_CONTROL_TOOL_DECLARATIONS } from '../src/services/assistantControlRegistry.js';

const readText = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Assistant SHA Surgery Sync Parity (Day/Month Fetch, Safe Match, 1-Click Load)', () => {
  it('all 3 AI tool runners give 180s timeout to check_sis_date_data, compare_sis_vs_asc_date, and verify_surgical_cases_against_sis', () => {
    for (const file of ['src/components/Chatbot.jsx', 'src/lib/gemini.js', 'src/lib/geminiLiveAudio.js']) {
      const src = readText(file);
      assert.match(src, /check_sis_date_data/, `${file} missing check_sis_date_data in timeout regex`);
      assert.match(src, /compare_sis_vs_asc_date/, `${file} missing compare_sis_vs_asc_date in timeout regex`);
      assert.match(src, /verify_surgical_cases_against_sis/, `${file} missing verify_surgical_cases_against_sis in timeout regex`);
      assert.match(src, /180000/, `${file} should use 180000ms SIS timeout`);
    }
  });

  it('all 3 surgery tools declare period/year/month convenience parameters', () => {
    for (const name of ['check_sis_date_data', 'compare_sis_vs_asc_date', 'verify_surgical_cases_against_sis']) {
      const decl = ASSISTANT_CONTROL_TOOL_DECLARATIONS.find((d) => d.name === name);
      assert.ok(decl, `Missing tool ${name}`);
      const props = decl.parameters?.properties || {};
      assert.ok(props.period, `${name} missing period param`);
      assert.ok(props.year, `${name} missing year param`);
      assert.ok(props.month, `${name} missing month param`);
    }
  });

  it('persistSurgeryPatch splits core schedule/clinical fields from billing fields so nothing is silently dropped', async () => {
    const coreCalls = [];
    const billingCalls = [];
    const fakeDb = {
      updateSurgery: async (id, patch) => { coreCalls.push({ id, patch }); return { id, ...patch }; },
      updateSurgeryBillingAndPayment: async (id, patch, opts) => { billingCalls.push({ id, patch, opts }); return { id, ...patch }; }
    };

    await persistSurgeryPatch(fakeDb, 'case-398', {
      or_room: 'OR 2',
      start_time: '09:30',
      duration_minutes: 90,
      payment_model: 'Self_Pay',
      discount_amount: 250,
      billed_amount: 3500
    }, { isSelfPay: true });

    assert.equal(coreCalls.length, 1);
    assert.equal(coreCalls[0].patch.or_room, 'OR 2');
    assert.equal(coreCalls[0].patch.start_time, '09:30');
    assert.equal(coreCalls[0].patch.duration_minutes, 90);
    assert.equal(coreCalls[0].patch.payment_model, 'Self_Pay');

    assert.equal(billingCalls.length, 1);
    assert.equal(billingCalls[0].patch.discount_amount, 250);
    assert.equal(billingCalls[0].patch.billed_amount, 3500);
    assert.equal(billingCalls[0].opts.isSelfPay, true);
  });

  it('computeSisStagingDiff matches legacy surname rows, skips non-op labels, and commitApprovedSisSync protects $0 & Self-Pay', async () => {
    const surgeons = [{ id: 's-burm', firstname: 'William', lastname: 'Burmeister' }];
    const existingSurgeries = [
      {
        id: '397',
        case_number: 'C-397',
        date: '2026-12-21',
        or_room: 'OR 1',
        start_time: '08:00',
        duration_minutes: 60,
        surgeon_id: null,
        doctor_name: 'Dr. William Burmeister',
        payment_model: 'Self_Pay',
        discount_amount: 500,
        expected_reimbursement: 3200
      }
    ];

    const diff = computeSisStagingDiff(
      {
        cases: [
          {
            date: '2026-12-21',
            orRoom: 'OR 1',
            startTime: '08:00',
            durationMinutes: 75,
            surgeonName: 'BURMEISTER',
            discountAmount: 0,
            expectedReimbursement: 0,
            payerName: 'Self Pay'
          },
          {
            date: '2026-12-22',
            orRoom: 'OR 2',
            startTime: '08:00',
            surgeonName: 'Prysi vacation',
            procedureName: 'VACATION'
          }
        ]
      },
      { surgeries: existingSurgeries, surgeons, operatingRooms: [{ id: 'r1', room_name: 'OR 1' }], patients: [], payers: [] }
    );

    assert.equal(diff.cases.length, 2);
    assert.equal(diff.cases[0].matchedExistingId, '397');
    assert.equal(diff.cases[1].status, 'SKIPPED_NON_CASE');
    assert.equal(diff.cases[1].selected, false);

    const coreUpdates = [];
    const billingUpdates = [];
    const receipt = await commitApprovedSisSync({
      stagedDiff: diff,
      selectedIds: new Set(diff.cases.map((c) => c.stagingId)),
      db: {
        updateSurgery: async (id, p) => { coreUpdates.push({ id, p }); return p; },
        updateSurgeryBillingAndPayment: async (id, p) => { billingUpdates.push({ id, p }); return p; },
        addSurgery: async () => { throw new Error('Should not insert matched or skipped case'); }
      },
      facilityId: 'fac-1'
    });

    assert.equal(receipt.updated, 1);
    assert.equal(receipt.skipped, 1);
    assert.equal(coreUpdates.length, 1);
    assert.equal(coreUpdates[0].p.duration_minutes, 75);
    assert.equal(billingUpdates.length, 0); // $0 discount & $0 expected_reimbursement must NOT wipe existing non-zero ASC values!
  });

  it('SurgeryScheduler.jsx wires 1-click SIS Surgery Sync & staging helpers exist', () => {
    assert.equal(typeof stageSisCasesForScheduler, 'function');
    assert.equal(typeof readStagedSisCasesForScheduler, 'function');
    assert.equal(typeof clearStagedSisCasesForScheduler, 'function');

    const sched = readText('src/components/SurgeryScheduler.jsx');
    assert.match(sched, /asc_sis_cases_staged/);
    assert.match(sched, /Pull SIS Surgeries/);
    assert.match(sched, /SIS Surgeries Ready/);
    assert.match(sched, /handleOneClickLoadSisCases/);

    const app = readText('src/App.jsx');
    assert.match(app, /stageSisCasesForScheduler/);
  });

  it('legacy chrome-extension/asc_bridge.js is wrapped in an IIFE and hotfix uses #crIconAddDay', () => {
    const legacy = readText('chrome-extension/asc_bridge.js');
    assert.match(legacy, /\(\(\) => \{/);
    assert.match(legacy, /__ASC_LEGACY_BRIDGE_LOADED__/);

    const worker = readText('chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js');
    assert.match(worker, /#crIconAddDay/);
    assert.match(worker, /'end_time'/);
    assert.ok(SIS_DATASETS.CASES);
  });
});
