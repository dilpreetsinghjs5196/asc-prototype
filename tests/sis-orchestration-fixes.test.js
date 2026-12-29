import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeSisStagingDiff,
  commitApprovedSisSync,
  parseSisCompleteRawPayload,
  persistSurgeryPatch
} from '../src/services/sisChromeExtractorService.js';
import {
  executeAssistantControlTool
} from '../src/services/assistantControlRegistry.js';
import {
  buildDeidentifiedSisDiffSummary,
  buildDeidentifiedVerificationReport,
  requestSisDateExtract,
  stageSisCasesForScheduler,
  stageSisBlocksForCalendar
} from '../src/services/sisLiveAgentBridge.js';

test('Last-First surgeon name ("Dr. Basile Andrea") matches SIS surname "BASILE" and preserves full doctor_name', () => {
  const surgeons = [
    { id: 101, name: 'Dr. Basile Andrea' }
  ];
  const surgeries = [
    {
      id: 501,
      case_number: 'C-501',
      date: '2026-12-29',
      start_time: '07:00',
      or_room: 'OR 1',
      surgeon_id: null,
      doctor_name: 'Dr. Basile Andrea',
      duration_minutes: 60,
      status: 'Scheduled',
      patients: { id: 901, mrn: '2340' }
    }
  ];
  const payload = parseSisCompleteRawPayload({
    cases: [
      {
        caseNumber: 'C-501',
        date: '2026-12-29',
        startTime: '07:00',
        orRoom: 'OR 1',
        surgeonName: 'BASILE',
        mrn: '002340',
        durationMinutes: 90,
        status: 'Scheduled'
      }
    ]
  });

  const diff = computeSisStagingDiff(payload, {
    surgeries,
    surgeons,
    operatingRooms: [{ id: 1, room_name: 'OR 1' }],
    patients: [{ id: 901, mrn: '2340' }],
    payers: []
  });

  assert.equal(diff.cases.length, 1);
  const row = diff.cases[0];
  assert.equal(row.matchedExistingId, 501);
  assert.equal(row.resolvedSurgeon?.id, 101);
  assert.equal(row.patientLinkStatus, 'MATCHED');
  assert.equal(row.diffs.some((d) => d.field === 'doctor_name'), false);
});

test('Leading-zero and MRN-prefixed IDs ("MRN-002288" vs "2288") match on Tier 2', () => {
  const payload = parseSisCompleteRawPayload({
    cases: [
      {
        date: '2026-12-30',
        startTime: '08:15', // shifted 75 min from DB
        orRoom: 'OR 2',
        surgeonName: 'Jacobs',
        mrn: 'MRN-002288',
        durationMinutes: 120
      }
    ]
  });
  const diff = computeSisStagingDiff(payload, {
    surgeries: [
      {
        id: 601,
        date: '2026-12-30',
        start_time: '07:00',
        or_room: 'OR 1',
        surgeon_id: 201,
        doctor_name: 'Dr. Aaron Jacobs',
        patients: { id: 902, mrn: '2288' }
      },
      {
        id: 602,
        date: '2026-12-30',
        start_time: '10:30',
        or_room: 'OR 1',
        surgeon_id: 201,
        doctor_name: 'Dr. Aaron Jacobs',
        patients: { id: 903, mrn: '2385' }
      }
    ],
    surgeons: [{ id: 201, firstname: 'Aaron', lastname: 'Jacobs' }],
    operatingRooms: [{ id: 1, room_name: 'OR 1' }, { id: 2, room_name: 'OR 2' }],
    patients: [{ id: 902, mrn: '2288' }, { id: 903, mrn: '2385' }],
    payers: []
  });

  assert.equal(diff.cases[0].matchedExistingId, 601);
  assert.equal(diff.cases[0].matchMethod, 'PATIENT_DATE_SURGEON');
  assert.equal(diff.cases[0].patientLinkStatus, 'MATCHED');
});

test('Standalone billingRows exclude already-matched cases, avoid greedy multi-case bind, protect Self_Pay and $0 values', async () => {
  const payload = parseSisCompleteRawPayload({
    cases: [
      {
        caseNumber: 'C-700',
        date: '2026-12-29',
        startTime: '07:00',
        orRoom: 'OR 1',
        surgeonName: 'BASILE',
        mrn: '2340',
        durationMinutes: 60
      },
      {
        caseNumber: 'C-702',
        date: '2026-12-29',
        startTime: '13:00',
        orRoom: 'OR 1',
        surgeonName: 'BASILE',
        mrn: '2399',
        durationMinutes: 60
      }
    ],
    billingAndClearance: [
      {
        date: '2026-12-29',
        surgeonName: 'BASILE',
        billedAmount: 0,
        insurancePaid: 0,
        patientPaid: 0,
        payerName: 'Blue Cross'
      }
    ]
  });

  const surgeries = [
    {
      id: 700,
      case_number: 'C-700',
      date: '2026-12-29',
      start_time: '07:00',
      or_room: 'OR 1',
      surgeon_id: 101,
      doctor_name: 'Dr. Basile Andrea',
      payment_model: 'Self_Pay',
      billed_amount: 4500,
      patient_paid: 2000,
      patients: { id: 901, mrn: '2340' }
    },
    {
      id: 702,
      case_number: 'C-702',
      date: '2026-12-29',
      start_time: '13:00',
      or_room: 'OR 1',
      surgeon_id: 101,
      doctor_name: 'Dr. Basile Andrea',
      payment_model: 'Insurance',
      billed_amount: 3200,
      patients: { id: 905, mrn: '2399' }
    },
    {
      id: 701,
      case_number: 'C-701',
      date: '2026-12-29',
      start_time: '10:30',
      or_room: 'OR 1',
      surgeon_id: 101,
      doctor_name: 'Dr. Basile Andrea',
      payment_model: 'Cosmetic_Fixed',
      billed_amount: 6000,
      patient_paid: 3000,
      patients: { id: 904, mrn: '2385' }
    }
  ];

  const diff = computeSisStagingDiff(payload, {
    surgeries,
    surgeons: [{ id: 101, firstname: 'Andrea', lastname: 'Basile' }],
    operatingRooms: [{ id: 1, room_name: 'OR 1' }],
    patients: [{ id: 901, mrn: '2340' }, { id: 904, mrn: '2385' }],
    payers: [{ id: 301, name: 'Blue Cross' }]
  });

  const billingRow = diff.billingAndClearance[0];
  assert.ok(billingRow);
  // 700 & 702 were claimed by case rows; only 701 remains unmatched for BASILE on 2026-12-29.
  assert.equal(billingRow.matchedExistingId, 701);
  assert.equal(billingRow.existingPaymentModel, 'Cosmetic_Fixed');
  // $0 fields and Self_Pay/Cosmetic_Fixed flip must NOT appear as destructive updates.
  const diffFields = billingRow.diffs.map((d) => d.field);
  assert.equal(diffFields.includes('billed_amount'), false);
  assert.equal(diffFields.includes('insurance_paid'), false);
  assert.equal(diffFields.includes('patient_paid'), false);
  assert.equal(diffFields.includes('payment_model'), false);
});

test('normalizeCaseRecord derives paymentStatus using merged patientPrepayment', () => {
  const payload = parseSisCompleteRawPayload({
    cases: [
      {
        date: '2026-12-28',
        surgeonName: 'Andrea Basile',
        payerName: 'Self-Pay',
        billedAmount: 2500,
        patientPrepayment: 2500
      }
    ]
  });
  assert.equal(payload.cases[0].paymentModel, 'Self_Pay');
  assert.equal(payload.cases[0].patientPaid, 2500);
  assert.equal(payload.cases[0].paymentStatus, 'PAID');
});

test('overrideSurgeonName resolves and persists surgeon_id on case updates', async () => {
  const corePatches = [];
  const mockDb = {
    async updateSurgery(id, patch) {
      corePatches.push({ id, patch });
      return { id, ...patch };
    },
    async updateSurgeryBillingAndPayment() {
      return {};
    },
    async logAuditEvent() {}
  };

  const receipt = await commitApprovedSisSync({
    db: mockDb,
    facilityId: 'fac-1',
    existingData: {
      surgeons: [{ id: 101, firstname: 'Andrea', lastname: 'Basile' }]
    },
    stagedDiff: {
      cases: [
        {
          stagingId: 'case:1',
          dataset: 'cases',
          status: 'UPDATE',
          matchedExistingId: 800,
          overrideSurgeonName: 'Andrea Basile',
          resolvedSurgeon: null,
          raw: { surgeonName: 'BASILE', durationMinutes: 75 },
          diffComparable: { duration_minutes: 75 },
          diffs: [{ field: 'duration_minutes', oldVal: '60m', newVal: '75m' }]
        }
      ]
    },
    selectedIds: new Set(['case:1'])
  });

  assert.equal(receipt.errors.length, 0);
  assert.equal(corePatches.length, 1);
  assert.equal(corePatches[0].patch.surgeon_id, 101);
});

test('persistSurgeryPatch defaults strictColumns to true', async () => {
  let receivedOpts = null;
  const mockDb = {
    async updateSurgeryBillingAndPayment(_id, _patch, opts) {
      receivedOpts = opts;
      return { ok: true };
    }
  };
  await persistSurgeryPatch(mockDb, 900, { billed_amount: 1200 });
  assert.equal(receivedOpts?.strictColumns, true);
});

test('blockRows matches timestamped dates and unpadded start_time without false UPDATE', () => {
  const payload = parseSisCompleteRawPayload({
    blocks: [
      {
        date: '2026-12-29',
        roomName: 'OR 1',
        ownerName: 'BASILE',
        startTime: '08:00',
        endTime: '16:00'
      }
    ]
  });
  const diff = computeSisStagingDiff(payload, {
    orBlockSchedule: [
      {
        id: 1,
        date: '2026-12-29T00:00:00Z',
        room_name: 'OR 1',
        provider_name: 'Andrea Basile',
        start_time: '8:00',
        end_time: '16:00'
      }
    ],
    surgeons: [{ id: 101, firstname: 'Andrea', lastname: 'Basile' }],
    operatingRooms: [{ id: 1, room_name: 'OR 1' }]
  });

  assert.equal(diff.blocks[0].status, 'UNCHANGED');
  assert.equal(diff.blocks[0].diffs.length, 0);
});

test('SIS tools accept standalone date param without requiring period', async () => {
  const seen = [];
  const bridge = {
    async checkSisDateData(startDate, endDate) {
      seen.push({ tool: 'check', startDate, endDate });
      return { ok: true, source: 'chrome_extension_v6_5', dayResults: [] };
    },
    async compareSisVsAscDate(startDate, endDate) {
      seen.push({ tool: 'compare', startDate, endDate });
      return { ok: true, source: 'chrome_extension_v6_5', matchResult: { stagedDiff: { cases: [], missingInSis: [] } } };
    },
    async verifySurgicalCasesAgainstSis(startDate, endDate) {
      seen.push({ tool: 'verify', startDate, endDate });
      return { ok: true, source: 'chrome_extension_v6_5', matchResult: { stagedDiff: { cases: [], missingInSis: [] } } };
    }
  };

  const r1 = await executeAssistantControlTool('check_sis_date_data', { date: '2026-12-30' }, bridge, { userRole: 'admin' });
  const r2 = await executeAssistantControlTool('compare_sis_vs_asc_date', { date: '2026-12-30' }, bridge, { userRole: 'admin' });
  const r3 = await executeAssistantControlTool('verify_surgical_cases_against_sis', { date: '2026-12-30' }, bridge, { userRole: 'admin' });

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.deepEqual(seen, [
    { tool: 'check', startDate: '2026-12-30', endDate: '2026-12-30' },
    { tool: 'compare', startDate: '2026-12-30', endDate: '2026-12-30' },
    { tool: 'verify', startDate: '2026-12-30', endDate: '2026-12-30' }
  ]);
});

test('Offline requestSisDateExtract returns ok: false with OFFLINE status when no browser/window is connected', async () => {
  const res = await requestSisDateExtract('2026-12-01', '2026-12-31', { facilityId: null });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'OFFLINE');
  assert.equal(res.offlineFallback, true);
  assert.ok(res.error);
});

test('stageSisCasesForScheduler & stageSisBlocksForCalendar set skipAutoNavigate without hijacking route', () => {
  const prevWindow = globalThis.window;
  const posted = [];
  globalThis.window = {
    location: { origin: 'https://asc-management.japnaazsoftware.com' },
    sessionStorage: { setItem() {}, getItem() { return null; }, removeItem() {} },
    postMessage(msg) { posted.push(msg); },
    dispatchEvent() {}
  };
  try {
    stageSisCasesForScheduler({ cases: [{ date: '2026-12-30' }] }, { startDate: '2026-12-30' });
    stageSisBlocksForCalendar({ blocks: [{ date: '2026-12-30' }] }, { startDate: '2026-12-30' });
    const hijackMsgs = posted.filter((m) => m?.type === 'ASC_SIS_EXTENSION_PAYLOAD');
    assert.equal(hijackMsgs.length, 0);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('buildDeidentifiedVerificationReport marks extractionQuality accurately and excludes PHI', () => {
  const report = buildDeidentifiedVerificationReport(
    {
      stagedDiff: {
        cases: [
          {
            status: 'UNCHANGED',
            alignmentStatus: 'ALIGNED',
            raw: {
              date: '2026-12-30',
              orRoom: 'OR 1',
              patientName: 'SECRET PATIENT NAME',
              mrn: '999999',
              procedureName: 'Cataract Extraction',
              cptCodes: ['66984'],
              payerName: 'Medicare',
              durationMinutes: 45,
              startTime: '07:00',
              endTime: '07:45',
              billedAmount: 1500
            },
            diffs: []
          }
        ],
        missingInSis: []
      },
      exceptions: []
    },
    { sourcesChecked: ['schedule_grid', 'tracker_empty'], secondaryMatchedCount: 0 }
  );

  assert.equal(report.sourceCoverage.extractionQuality, 'COMPLETE');
  assert.equal(report.caseFindings[0].procedureName, 'Cataract Extraction');
  assert.deepEqual(report.caseFindings[0].cptCodes, ['66984']);

  // Plain grid-only case with empty secondary tracker must report PARTIAL_GRID_ONLY.
  const partialReport = buildDeidentifiedVerificationReport(
    {
      stagedDiff: {
        cases: [
          {
            status: 'UNCHANGED',
            alignmentStatus: 'ALIGNED',
            raw: { date: '2026-12-30', orRoom: 'OR 1', startTime: '07:00', durationMinutes: 45 },
            diffs: []
          }
        ],
        missingInSis: []
      },
      exceptions: []
    },
    { sourcesChecked: ['schedule_grid', 'tracker_empty'], secondaryMatchedCount: 0 }
  );
  assert.equal(partialReport.sourceCoverage.extractionQuality, 'PARTIAL_GRID_ONLY');
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('SECRET PATIENT NAME'), false);
  assert.equal(serialized.includes('999999'), false);

  const summary = buildDeidentifiedSisDiffSummary(null, {
    status: 'OFFLINE',
    offlineFallback: true,
    error: 'Reload extension'
  });
  assert.equal(summary.offlineFallback, true);
  assert.equal(summary.error, 'Reload extension');
});
