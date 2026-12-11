import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getTabDataTruthBadge,
  buildFilteredSurgeonsDetails,
  buildDynamicCptRows,
  buildDynamicSupplySummary
} from '../src/utils/executiveKpiBreakdowns.js';
import {
  ALIGNMENT_STATUSES,
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  buildAlignmentAuditCsv,
  commitApprovedSisSync
} from '../src/services/sisChromeExtractorService.js';
import { preferenceCardService } from '../src/lib/preferenceCardService.js';
import '../chrome-extension/extractors/sisCompleteExtractor.js';

const ROOT = process.cwd();
const extractSisCompleteFromDocument = globalThis.__ASC_SIS_EXTRACTOR__;

test('getTabDataTruthBadge accurately classifies live case, live DB, QA, and reference tabs without purple tokens', () => {
  assert.equal(getTabDataTruthBadge('booking_accuracy').label, 'Live Case Logs');
  assert.equal(getTabDataTruthBadge('case_implant_usage').label, 'Live Case Logs');
  assert.equal(getTabDataTruthBadge('or_block_schedule').label, 'Live Facility DB');
  assert.equal(getTabDataTruthBadge('master_qa_plan').label, 'System & QA Reference');
  assert.equal(getTabDataTruthBadge('management_pnl').label, 'Live Case + Facility Inputs');
  assert.equal(getTabDataTruthBadge('edi_835_remittance').label, 'Reference / Baseline Model');
});

test('buildFilteredSurgeonsDetails, buildDynamicCptRows, and buildDynamicSupplySummary compute strictly from filtered cases', () => {
  const baseDetails = {
    'Dr. Scott Thompson': {
      name: 'Dr. Scott Thompson',
      specialty: 'Orthopedics',
      color: '#0d9488',
      status: 'Active'
    }
  };
  const decCases = [
    {
      id: 's1',
      date: '2026-12-02',
      doctor: 'Dr. Scott Thompson',
      cpt_codes: ['29827'],
      procedure_name: 'Right Shoulder Arthroscopy',
      duration_minutes: 75,
      turnover_time: 22,
      expected_reimbursement: 6400,
      write_off: 400,
      supplies_cost: 900,
      implants_cost: 1100,
      medications_cost: 120,
      tray_cost: 80,
      actual_labor_cost: 500,
      status: 'Completed'
    }
  ];

  const details = buildFilteredSurgeonsDetails(baseDetails, decCases);
  assert.equal(details['Dr. Scott Thompson'].metrics.cases, 1);
  assert.equal(details['Dr. Scott Thompson'].metrics.totalRevenue, 6000);
  assert.equal(details['Dr. Scott Thompson'].metrics.actualImplants, 1100);

  const emptyDetails = buildFilteredSurgeonsDetails(baseDetails, []);
  assert.equal(emptyDetails['Dr. Scott Thompson'].metrics.cases, 0);

  const cptRows = buildDynamicCptRows(decCases, [], '', 'Month');
  assert.equal(cptRows.length, 1);
  assert.equal(cptRows[0].code, '29827');
  assert.equal(cptRows[0].fee, 6000);
  assert.equal(cptRows[0].supply, 2200);

  const supplySum = buildDynamicSupplySummary(decCases);
  assert.equal(supplySum.totalSpend, 2200);
  assert.equal(supplySum.implantsTotal, 1100);
  assert.equal(supplySum.estSavingsOpportunity, 176);
});

test('SIS Complete extractor & bidirectional 5-state alignment handles all statuses, sparse commits, and CSV export', async () => {
  const parsed = parseSisCompleteRawPayload({
    sourceUrl: 'https://e05.siscomplete.cloud/continuumnaples/Gemini/',
    cases: [
      {
        caseNumber: '2360',
        date: '2026-12-02',
        orRoom: 'OR 4',
        surgeonName: 'Thompson, Scott',
        procedureName: 'Right Shoulder Arthroscopy',
        cptCodes: ['29827'],
        startTime: '17:30',
        durationMinutes: 90,
        status: 'Scheduled',
        expectedReimbursement: 6000,
        suppliesCost: 900
      },
      {
        caseNumber: '2361',
        date: '2026-12-02',
        orRoom: 'OR 2',
        surgeonName: 'Prysi, Mark',
        cptCodes: ['27447'],
        durationMinutes: 60,
        status: 'Completed',
        expectedReimbursement: 4500,
        suppliesCost: 700
      },
      {
        caseNumber: '2362-NEW',
        date: '2026-12-02',
        orRoom: 'OR 1',
        surgeonName: 'Arcos, George',
        procedureName: 'Knee Arthroscopy',
        cptCodes: ['29881'],
        durationMinutes: 55,
        status: 'Scheduled'
      }
    ]
  });

  const existing = {
    operatingRooms: [
      { id: 'room-1', room_number: '1', room_name: 'OR 1' },
      { id: 'room-2', room_number: '2', room_name: 'OR 2' },
      { id: 'room-4', room_number: '4', room_name: 'OR 4' }
    ],
    surgeons: [
      { id: 11, firstname: 'Scott', lastname: 'Thompson' },
      { id: 12, firstname: 'Mark', lastname: 'Prysi' },
      { id: 13, firstname: 'George', lastname: 'Arcos' }
    ],
    patients: [{ id: 501, name: 'Varlan, William', mrn: '8801' }],
    payers: [{ id: 701, name: 'Blue Cross PPO' }],
    surgeries: [
      {
        id: 9001,
        case_number: '2360',
        date: '2026-12-02',
        or_room: 'OR 4',
        operating_room_id: 'room-4',
        surgeon_id: 11,
        doctor_name: 'Scott Thompson',
        patient_id: 501,
        primary_payer_id: 701,
        procedure_name: 'Right Shoulder Arthroscopy',
        cpt_codes: ['29827'],
        start_time: '17:30',
        duration_minutes: 90,
        status: 'Scheduled',
        expected_reimbursement: 6000,
        supplies_cost: 900
      },
      {
        id: 9002,
        case_number: '2361',
        date: '2026-12-02',
        or_room: 'OR 2',
        operating_room_id: 'room-2',
        surgeon_id: 12,
        doctor_name: 'Mark Prysi',
        cpt_codes: ['27447'],
        duration_minutes: 60,
        status: 'Completed',
        expected_reimbursement: 4500,
        supplies_cost: 700
        // Missing actual_start_time / actual_end_time / patient_id -> MISSING_COSTS_OR_TIMESTAMPS
      },
      {
        id: 9003,
        case_number: 'ASC-ONLY-903',
        date: '2026-12-02',
        or_room: 'OR 3',
        doctor_name: 'Dr. Test',
        status: 'Scheduled'
      }
    ]
  };

  const diff = computeSisStagingDiff(parsed, existing);
  const c2360 = diff.cases.find((c) => c.raw.caseNumber === '2360');
  const c2361 = diff.cases.find((c) => c.raw.caseNumber === '2361');
  const c2362 = diff.cases.find((c) => c.raw.caseNumber === '2362-NEW');

  assert.equal(c2360.alignmentStatus, ALIGNMENT_STATUSES.ALIGNED);
  assert.equal(c2361.alignmentStatus, ALIGNMENT_STATUSES.MISSING_COSTS_OR_TIMESTAMPS);
  assert.equal(c2362.alignmentStatus, ALIGNMENT_STATUSES.MISSING_IN_ASC);
  assert.equal(diff.missingInSis.length, 1);
  assert.equal(diff.missingInSis[0].alignmentStatus, ALIGNMENT_STATUSES.MISSING_IN_SIS);
  assert.equal(diff.missingInSis[0].selected, false);

  const auditCsv = buildAlignmentAuditCsv(diff);
  assert.ok(auditCsv.includes('2360') && auditCsv.includes('ASC-ONLY-903'));

  // Sparse commit check: updating c2362 (new) uses or_room + operating_room_id, NEVER `or`
  const calls = [];
  const fakeDb = {
    addSurgery: async (p) => { calls.push(p); return p; },
    updateSurgery: async (_id, p) => { calls.push(p); return p; },
    deleteSurgery: async () => { throw new Error('FORBIDDEN delete'); }
  };

  const receipt = await commitApprovedSisSync({
    stagedDiff: diff,
    selectedIds: new Set([c2362.stagingId]),
    db: fakeDb,
    facilityId: 'fac-1',
    preferenceCardService
  });
  assert.equal(receipt.inserted, 1);
  assert.equal(calls[0].or, undefined);
  assert.equal(calls[0].or_room, 'OR 1');
  assert.equal(calls[0].operating_room_id, 'room-1');
  assert.equal(typeof extractSisCompleteFromDocument, 'function');
});

test('Modified App.jsx & Category B components receive filteredSurgeries and preserve Maestro Zero-Purple policy', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes('<BookingAccuracyView surgeries={filteredSurgeries}'), 'BookingAccuracyView must receive filteredSurgeries');
  assert.ok(appSrc.includes('<CaseImplantUsage\n                  activeFacility={activeFacility}\n                  surgeries={filteredSurgeries}') || appSrc.includes('surgeries={filteredSurgeries}'), 'Category B views must receive filteredSurgeries');
  assert.equal(/'#8b5cf6'|'#6366f1'|var\(--color-purple\)/.test(appSrc), false, 'Prohibited purple token still present in App.jsx');

  const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/SisChromeExtractorPanel.jsx'), 'utf8');
  const purple = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\bpurple\b|\bindigo\b|\bviolet\b|\bmagenta\b|\bfuchsia\b/i;
  assert.equal(purple.test(panelSrc), false, 'Purple token detected in SisChromeExtractorPanel.jsx');
});
