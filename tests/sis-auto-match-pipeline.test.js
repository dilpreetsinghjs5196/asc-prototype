import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIS_DATASETS,
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  extractStagingExceptions,
  runAutoMatchOnStagedPayload,
  computeRealSha256Seal,
  commitApprovedSisSync,
  inferPaymentModelFromSisCase
} from '../src/services/sisChromeExtractorService.js';

const EXISTING_DATA = {
  operatingRooms: [
    { id: 'room-1', room_number: '1', room_name: 'OR 1' },
    { id: 'room-2', room_number: '2', room_name: 'OR 2' }
  ],
  surgeons: [
    { id: 101, firstname: 'Mark', lastname: 'Prysi' },
    { id: 102, firstname: 'George', lastname: 'Arcos' }
  ],
  payers: [
    { id: 201, payer_name: 'Aetna PPO' }
  ],
  orBlockSchedule: [
    {
      id: 10,
      date: '2026-12-16',
      room_name: 'OR 1',
      provider_name: 'Dr. Mark Prysi',
      start_time: '08:00',
      end_time: '14:00'
    }
  ],
  surgeries: [
    {
      id: 501,
      case_number: 'CASE-100',
      date: '2026-12-16',
      or_room: 'OR 1',
      doctor_name: 'Dr. Mark Prysi',
      surgeon_id: 101,
      procedure_name: 'Knee Arthroscopy',
      duration_minutes: 60,
      status: 'Scheduled',
      expected_reimbursement: 4500,
      billed_amount: 8900
    }
  ]
};

test('parseSisCompleteRawPayload parses v6.2 native report & 6.0-staging top-level objects plus 3 extra v6.5 trackers', () => {
  const nativePayload = {
    schema_version: '6.2-native-report',
    source: 'insurance_billing',
    rows: [
      {
        case_number: 'CASE-100',
        date: '2026-12-16',
        payer: 'Aetna PPO',
        billed_amount: '$8,900.00',
        insurance_paid: '$4,200.00'
      }
    ]
  };
  const parsedNative = parseSisCompleteRawPayload(nativePayload);
  assert.ok(parsedNative.billingAndClearance.length > 0 || parsedNative.cases.length > 0);
  assert.equal(parsedNative.detectedTracker, 'INSURANCE_BILLING');

  const stagingObj = {
    schema_version: '6.0-staging',
    source: 'inventory_queue',
    rows: [
      {
        values: {
          surgeon: 'Dr. Mark Prysi',
          cpt: '29881',
          item_description: 'Sterile Anchor Kit',
          sku: 'ANC-01',
          qty: '1',
          unit_cost: '$350'
        }
      }
    ]
  };
  const parsedStaging = parseSisCompleteRawPayload(stagingObj);
  assert.equal(parsedStaging.detectedTracker, 'INVENTORY_QUEUE');
  assert.equal(parsedStaging.preferenceCards.length, 1);

  const reqAndRfi = parseSisCompleteRawPayload({
    schema_version: '6.0-batch',
    records: [
      {
        source: 'case_requests',
        rows: [{ case_number: 'REQ-1', dos: '2026-12-18', surgeon: 'Dr. Mark Prysi', or_room: 'OR 1', procedure: 'Shoulder Scope' }]
      },
      {
        source: 'rfi',
        rows: [{ case_number: 'CASE-100', payer: 'Aetna PPO', prior_auth: 'Pending' }]
      }
    ]
  });
  assert.match(reqAndRfi.detectedTracker, /CASE_REQUESTS/);
  assert.match(reqAndRfi.detectedTracker, /RFI/);
});

test('extractStagingExceptions & runAutoMatchOnStagedPayload flag all exception classes and separate cleanMatchIds', () => {
  const payload = {
    blocks: [
      // ROOM_COLLISION (HIGH) + UNMAPPED_ROOM (actually OR 1 maps, collision with Prysi)
      {
        id: 'blk-collision',
        roomName: 'OR 1',
        ownerName: 'Dr. George Arcos',
        date: '2026-12-16',
        startTime: '09:00',
        endTime: '12:00'
      }
    ],
    cases: [
      // Clean new case: known surgeon, room, payer, procedure -> inside cleanMatchIds
      {
        id: 'case-clean',
        caseNumber: 'CASE-200',
        date: '2026-12-18',
        orRoom: 'OR 2',
        surgeonName: 'Dr. George Arcos',
        payerName: 'Aetna PPO',
        procedureName: 'Rotator Cuff Repair',
        status: 'Scheduled'
      },
      // Dirty new case: UNMAPPED_SURGEON (HIGH), UNMAPPED_PAYER (MEDIUM), UNMAPPED_ROOM (MEDIUM), MISSING_PROCEDURE (LOW)
      {
        id: 'case-unmapped',
        caseNumber: 'CASE-201',
        date: '2026-12-18',
        orRoom: 'OR 99',
        surgeonName: 'Dr. Unknown Ghost',
        payerName: 'Mystic Health',
        procedureName: '',
        status: 'Scheduled'
      },
      // Financial FIELD_CONFLICT (HIGH): existing expected_reimbursement is 4500, incoming is 6100
      {
        id: 'case-fin-conflict',
        caseNumber: 'CASE-100',
        date: '2026-12-16',
        orRoom: 'OR 1',
        surgeonName: 'Dr. Mark Prysi',
        payerName: 'Aetna PPO',
        procedureName: 'Knee Arthroscopy',
        expectedReimbursement: 6100,
        status: 'Scheduled'
      }
    ],
    billingAndClearance: [
      // Unmatched standalone billing (MEDIUM) + UNMAPPED_PAYER (MEDIUM)
      {
        id: 'bill-orphan',
        caseNumber: 'CASE-NO-MATCH',
        date: '2026-12-19',
        payerName: 'Unknown Mutual',
        billedAmount: 3200
      }
    ]
  };

  const result = runAutoMatchOnStagedPayload(payload, EXISTING_DATA);
  const codes = new Set(result.exceptions.map((e) => e.exceptionCode));

  assert.ok(codes.has('UNMAPPED_SURGEON'));
  assert.ok(codes.has('UNMAPPED_PAYER'));
  assert.ok(codes.has('UNMAPPED_ROOM'));
  assert.ok(codes.has('MISSING_PROCEDURE'));
  assert.ok(codes.has('ROOM_COLLISION'));
  assert.ok(codes.has('UNMATCHED_BILLING'));
  assert.ok(codes.has('FIELD_CONFLICT'));

  // Clean new case should be in cleanMatchIds; HIGH-exception rows (collision, unmapped surgeon, financial conflict) must NOT be in cleanMatchIds
  assert.equal(result.cleanMatchIds.has('case:case-clean'), true);
  assert.equal(result.cleanMatchIds.has('case:case-unmapped'), false);
  assert.equal(result.cleanMatchIds.has('case:case-fin-conflict'), false);
  assert.equal(result.cleanMatchIds.has('blk:blk-collision'), false);

  assert.equal(result.summary.cleanMatchCount, result.cleanMatchIds.size);
  assert.ok(result.summary.highExceptionCount >= 3);
  assert.equal(extractStagingExceptions(computeSisStagingDiff(parseSisCompleteRawPayload(payload), EXISTING_DATA)).length, result.exceptions.length);
});

test('computeRealSha256Seal produces real SHA-256 hex digest and commitApprovedSisSync embeds it', async () => {
  const sealA = await computeRealSha256Seal({ facilityId: 'fac-1', count: 2 });
  const sealB = await computeRealSha256Seal({ facilityId: 'fac-1', count: 2 });
  const sealC = await computeRealSha256Seal({ facilityId: 'fac-1', count: 3 });

  assert.match(sealA, /^sha256_[a-f0-9]{64}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  const fakeDb = {
    addSurgery: async (p) => p
  };
  const staged = {
    blocks: [],
    cases: [
      {
        stagingId: 'case:new-1',
        dataset: SIS_DATASETS.CASES,
        status: 'NEW',
        raw: { caseNumber: 'CASE-555', date: '2026-12-20', orRoom: 'OR 1', surgeonName: 'Dr. Prysi' }
      }
    ],
    billingAndClearance: [],
    preferenceCards: []
  };

  const receipt = await commitApprovedSisSync({
    stagedDiff: staged,
    selectedIds: new Set(['case:new-1']),
    db: fakeDb,
    facilityId: 'fac-1'
  });

  assert.equal(receipt.inserted, 1);
  assert.match(receipt.provenanceSeal, /^sha256_sis_[a-f0-9]{64}$/);
});

test('inferPaymentModelFromSisCase classifies Self_Pay, Cosmetic_Fixed, Pro_Bono, Workers_Comp, Insurance, and null safely', () => {
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Self Pay' }), 'Self_Pay');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Cash Pay Patient' }), 'Self_Pay');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Self-Pay', procedureName: 'Rhinoplasty' }), 'Cosmetic_Fixed');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Aesthetic Package' }), 'Cosmetic_Fixed');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Blue Cross PPO', procedureName: 'Rhinoplasty' }), 'Insurance');
  assert.equal(inferPaymentModelFromSisCase({ isProbono: true }), 'Pro_Bono');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Workers Comp - Travelers' }), 'Workers_Comp');
  assert.equal(inferPaymentModelFromSisCase({ payerName: 'Aetna PPO' }), 'Insurance');
  // Ledger deposit with zero insurance and no payer name infers Self_Pay
  assert.equal(inferPaymentModelFromSisCase({ patientPrepayment: 1500, insurancePaid: 0, insurancePending: 0 }), 'Self_Pay');
  // Empty Schedule Grid tile returns null (so UPDATEs never overwrite an existing DB value)
  assert.equal(inferPaymentModelFromSisCase({ procedureName: 'Knee Scope' }), null);
});

import { computeCaseFinancials } from '../src/utils/financialMetricEngine.js';
import { getCaseDiscount, getCaseNetRevenue, getCaseBillingPaymentBreakdown } from '../src/services/liveCaseLogAnalyticsService.js';

test('discount_amount reduces recognized revenue & patient balance ONCE with zero double-counting against write_off', () => {
  const c = {
    id: 99,
    date: '2026-12-10',
    status: 'Completed',
    payment_model: 'Self_Pay',
    billed_amount: 5000,
    expected_reimbursement: 3000,
    write_off: 2000, // contractual gap (5000 - 3000) — must NOT reduce recognized revenue again
    discount_amount: 400, // separate self-pay / prompt-pay discount
    patient_paid: 1000,
    insurance_paid: 0
  };
  assert.equal(getCaseDiscount(c), 400);
  const fin = computeCaseFinancials(c, { asOfDate: '2026-12-23' });
  assert.equal(fin.recognizedRevenue.value, 2600); // 3000 - 400 (write_off 2000 NOT double-counted!)
  assert.equal(fin.patientOutstanding.value, 1600); // 2600 - 1000 paid
  assert.equal(getCaseNetRevenue(c), 2600);
  const breakdown = getCaseBillingPaymentBreakdown(c);
  assert.equal(breakdown.discount, 400);
  assert.equal(breakdown.patientBalance, 1600);
});
