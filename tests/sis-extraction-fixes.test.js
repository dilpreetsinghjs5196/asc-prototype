import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { MAX_SAFE_VISUAL_REF_ID } from '../src/services/sisLiveAgentBridge.js';
import {
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  commitApprovedSisSync
} from '../src/services/sisChromeExtractorService.js';

const ROOT = process.cwd();
const EXT_DIR = path.join(ROOT, 'chrome-extension', 'ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix');

const readRepoFile = (...segments) => fs.readFileSync(path.join(ROOT, ...segments), 'utf8');

test('a) MAX_SAFE_VISUAL_REF_ID in sisLiveAgentBridge.js equals SHA_MAX_SAFE_ELEMENTS in sha-bridge-worker.js (80)', () => {
  const workerSrc = readRepoFile(
    'chrome-extension',
    'ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix',
    'sha-bridge-worker.js'
  );
  const match = workerSrc.match(/const\s+SHA_MAX_SAFE_ELEMENTS\s*=\s*(\d+)/);
  assert.ok(match, 'SHA_MAX_SAFE_ELEMENTS constant must exist in sha-bridge-worker.js');
  const workerMax = Number(match[1]);
  assert.equal(MAX_SAFE_VISUAL_REF_ID, 80);
  assert.equal(workerMax, 80);
  assert.equal(MAX_SAFE_VISUAL_REF_ID, workerMax);
});

test('b) requestSisDateExtract uses >= 180000ms timeout for multi-week ranges and chunks >7-day ranges', () => {
  const bridgeSrc = readRepoFile('src', 'services', 'sisLiveAgentBridge.js');
  assert.match(bridgeSrc, /const\s+MAX_SIS_EXTRACT_CHUNK_DAYS\s*=\s*7\b/);
  assert.match(bridgeSrc, /Math\.max\(\s*180000\s*,/);
  assert.match(bridgeSrc, /splitDatesIntoChunks\s*\(\s*range\.dates\s*,\s*MAX_SIS_EXTRACT_CHUNK_DAYS\s*\)/);
  assert.match(bridgeSrc, /range\.dateCount\s*>\s*MAX_SIS_EXTRACT_CHUNK_DAYS/);
  assert.match(bridgeSrc, /extractionMode\s*=\s*[\s\S]{0,160}PARTIAL_GRID_ONLY/);
});

test('c) sha-bridge-worker.js exposes START_LEDGER_RANGE and preserves primaryInsurance, refPhysician, anesthesia, orTimeBooked', () => {
  const workerSrc = readRepoFile(
    'chrome-extension',
    'ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix',
    'sha-bridge-worker.js'
  );
  assert.match(workerSrc, /case\s+['"]START_LEDGER_RANGE['"]\s*:/);
  assert.match(workerSrc, /\bprimaryInsurance\b/);
  assert.match(workerSrc, /\brefPhysician\b/);
  assert.match(workerSrc, /\banesthesia\b/);
  assert.match(workerSrc, /\borTimeBooked\b/);
});

test('d) batch.js keeps gridCases and scheduleSnapshot MRN extraction in parity and does not wipe invoice solely on status !== COMPLETE', () => {
  const batchSrc = fs.readFileSync(path.join(EXT_DIR, 'batch.js'), 'utf8');

  // Verify shared canonical helper and synced inline helpers (required for executeScript serialization)
  assert.match(batchSrc, /function\s+extractTileMrn\s*\(/);
  const gridBlock = batchSrc.slice(batchSrc.indexOf('function gridCases('), batchSrc.indexOf('function clickGridCase('));
  const snapBlock = batchSrc.slice(batchSrc.indexOf('function scheduleSnapshot('), batchSrc.indexOf('function closeLedgerPreview('));
  assert.ok(gridBlock.length > 0 && snapBlock.length > 0, 'gridCases and scheduleSnapshot must both exist in batch.js');

  const extractInlineFn = (block, label) => {
    const start = block.indexOf('const extractMrn=(lines,rawText=');
    assert.ok(start >= 0, `${label} must define inline extractMrn synced with extractTileMrn`);
    const bodyStart = block.indexOf('{', start);
    let depth = 0;
    for (let i = bodyStart; i < block.length; i += 1) {
      if (block[i] === '{') depth += 1;
      else if (block[i] === '}') {
        depth -= 1;
        if (depth === 0) return block.slice(bodyStart, i + 1);
      }
    }
    assert.fail(`Unclosed extractMrn body in ${label}`);
  };

  const gridBody = extractInlineFn(gridBlock, 'gridCases').replace(/\s+/g, '');
  const snapBody = extractInlineFn(snapBlock, 'scheduleSnapshot').replace(/\s+/g, '');
  assert.equal(gridBody, snapBody, 'gridCases and scheduleSnapshot MRN extraction logic must match exactly');

  // Behavioral parity check using the exact extracted helper body
  const mrnBody = extractInlineFn(gridBlock, 'gridCases');
  const mrnFn = (lines, rawText) => vm.runInNewContext(`(function(lines, rawText){${mrnBody}})(__lines, __rawText)`, { __lines: lines, __rawText: rawText });
  assert.equal(mrnFn(['DOE, JANE', 'MRN: 004821', 'Female'], ''), '004821');
  assert.equal(mrnFn(['DOE, JANE', 'MRN', '7712', 'Female'], ''), '7712');
  assert.equal(mrnFn(['DOE, JANE', 'Age', '45', 'Female', '12345'], ''), '12345');

  // Ensure invoice is NOT deleted/wiped solely because status !== 'COMPLETE'
  assert.doesNotMatch(batchSrc, /status\s*!==\s*['"]COMPLETE['"][\s\S]{0,80}(?:delete\s+\w+\.invoice|\.invoice\s*=\s*(?:null|undefined))/);
  assert.match(batchSrc, /if\s*\(\s*!status\.invoice\s*\)\s*status\.invoiceStatus\s*=\s*['"]EXTRACTION_ERROR['"]/);
});

test('e) mapV65UnifiedRecordIntoDatasets preserves primaryInsurance, refPhysician, anesthesia, orTimeBooked, caseIdStatus, caseIdReason, failedStage, actualStartTime, actualEndTime', () => {
  const payload = {
    source: 'sis_unified_v6_5_extension',
    dateLabel: '2026-12-29',
    records: [
      {
        caseId: 'CASE-901',
        scheduleDate: '2026-12-29',
        mrn: '004821',
        patientName: 'Test Patient',
        status: 'NEEDS_REVIEW',
        caseIdStatus: 'VERIFIED',
        caseIdReason: 'Matched on facesheet',
        failedStage: 'PRINT_LEDGER_PREVIEW',
        actualStartTime: '08:05',
        actualEndTime: '09:20',
        caseDetails: {
          orRoom: 'OR 2',
          startTime: '08:00',
          endTime: '09:15',
          procedure: 'Laparoscopic Cholecystectomy',
          physician: 'Dr. Patel',
          primaryInsurance: 'Blue Cross PPO',
          refPhysician: 'Dr. Referring MD',
          anesthesia: 'General',
          orTimeBooked: '75 min'
        },
        invoice: {
          patientName: 'Test Patient',
          mrn: '004821',
          transactions: []
        }
      }
    ]
  };

  const parsed = parseSisCompleteRawPayload(payload);
  assert.equal(parsed.cases.length, 1);
  const c = parsed.cases[0];
  assert.equal(c.primaryInsurance, 'Blue Cross PPO');
  assert.equal(c.payerName, 'Blue Cross PPO');
  assert.equal(c.refPhysician, 'Dr. Referring MD');
  assert.equal(c.anesthesia, 'General');
  assert.equal(c.orTimeBooked, '75 min');
  assert.equal(c.caseIdStatus, 'VERIFIED');
  assert.equal(c.caseIdReason, 'Matched on facesheet');
  assert.equal(c.failedStage, 'PRINT_LEDGER_PREVIEW');
  assert.equal(c.actualStartTime, '08:05');
  assert.equal(c.actualEndTime, '09:20');
  assert.equal(c.endTime, '09:15');
  assert.equal(c.durationMinutes, 75);
});

test('e2) buildCaseInsertPayload/buildCaseSparseUpdatePayload derive duration_minutes from startTime/endTime without sending non-existent DB columns', async () => {
  const inserted = [];
  const updated = [];
  const mockDb = {
    async addSurgery(row) {
      inserted.push(row);
      return { id: 9001, ...row };
    },
    async updateSurgery(id, patch) {
      updated.push({ id, patch });
      return { id, ...patch };
    }
  };

  const parsed = parseSisCompleteRawPayload({
    dateLabel: '2026-12-29',
    records: [
      {
        caseId: 'CASE-NEW-1',
        scheduleDate: '2026-12-29',
        mrn: '551100',
        caseDetails: {
          orRoom: 'OR 1',
          startTime: '07:30',
          endTime: '09:00',
          procedure: 'Knee Arthroscopy',
          physician: 'Dr. Patel',
          primaryInsurance: 'Aetna PPO',
          refPhysician: 'Dr. Ref',
          anesthesia: 'MAC',
          orTimeBooked: '90 min'
        }
      },
      {
        caseId: 'CASE-UPD-1',
        scheduleDate: '2026-12-29',
        mrn: '551101',
        caseDetails: {
          orRoom: 'OR 2',
          startTime: '10:00',
          endTime: '11:30',
          procedure: 'Hernia Repair',
          physician: 'Dr. Patel',
          primaryInsurance: 'Cigna',
          refPhysician: 'Dr. Ref2',
          anesthesia: 'General',
          orTimeBooked: '90 min'
        }
      }
    ]
  });

  const diff = computeSisStagingDiff(parsed, {
    surgeries: [
      {
        id: 777,
        case_number: 'CASE-UPD-1',
        date: '2026-12-29',
        or_room: 'OR 2',
        doctor_name: 'Dr. Patel',
        duration_minutes: 60,
        patients: { id: 2, mrn: '551101' }
      }
    ],
    surgeons: [{ id: 10, firstname: 'Alice', lastname: 'Patel' }],
    operatingRooms: [{ id: 1, room_name: 'OR 1' }, { id: 2, room_name: 'OR 2' }],
    patients: [{ id: 1, mrn: '551100' }, { id: 2, mrn: '551101' }],
    payers: []
  });

  const selectedIds = new Set(diff.cases.map((r) => r.stagingId));
  await commitApprovedSisSync({
    stagedDiff: diff,
    selectedIds,
    db: mockDb,
    facilityId: 'fac-1',
    existingData: { surgeons: [{ id: 10, firstname: 'Alice', lastname: 'Patel' }] }
  });

  const forbiddenCols = [
    'end_time',
    'scheduled_end_time',
    'anesthesia_type',
    'referring_physician',
    'ref_physician',
    'or_time_booked',
    'case_id_status',
    'case_id_reason',
    'failed_stage'
  ];

  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].duration_minutes, 90);
  for (const col of forbiddenCols) {
    assert.equal(Object.hasOwn(inserted[0], col), false, `Insert payload must not include unknown column "${col}"`);
  }

  assert.equal(updated.length, 1);
  assert.equal(updated[0].patch.duration_minutes, 90);
  for (const col of forbiddenCols) {
    assert.equal(Object.hasOwn(updated[0].patch, col), false, `Update payload must not include unknown column "${col}"`);
  }
});

test('f) SurgeryScheduler.jsx does not call window.location.reload() in handleOneClickLoadSisCases', () => {
  const src = readRepoFile('src', 'components', 'SurgeryScheduler.jsx');
  const start = src.indexOf('const handleOneClickLoadSisCases');
  assert.ok(start >= 0, 'handleOneClickLoadSisCases must exist');
  const nextHandler = src.indexOf('const handleClearStagedSisCases', start);
  assert.ok(nextHandler > start, 'Expected handleClearStagedSisCases after handleOneClickLoadSisCases');
  const handlerBody = src.slice(start, nextHandler);
  assert.doesNotMatch(handlerBody, /window\.location\.reload\s*\(/);
  assert.match(handlerBody, /onRefreshSurgeries/);
});

test('f2) App.jsx forwards { date, startDate, endDate, period } to requestSisLedgerBatchStart, logs merge warnings, and surfaces extractionMode', () => {
  const appSrc = readRepoFile('src', 'App.jsx');
  assert.match(appSrc, /extractSisCaseLedgers\s*:\s*\(\s*dateOrRange\s*\)/);
  assert.match(appSrc, /const\s*\{\s*date\s*,\s*startDate\s*,\s*endDate\s*,\s*period\s*\}\s*=\s*dateOrRange/);
  assert.match(appSrc, /ledgerMergeWarning\s*=\s*mergeErr\?\.message/);
  assert.match(appSrc, /console\.warn\('\[verifySurgicalCasesAgainstSis\] Optional ledger batch merge failed:'/);
  assert.match(appSrc, /'FULL_LEDGER_MERGED'/);
  assert.match(appSrc, /'PARTIAL_GRID_ONLY'/);
  assert.match(appSrc, /onRefreshSurgeries=\{handleRefreshDatabaseData\}/);
});

test('g) ledger-cloud.js scopes loading selector to grid/main containers instead of raw global document spinners', () => {
  const src = fs.readFileSync(path.join(EXT_DIR, 'ledger-cloud.js'), 'utf8');
  assert.match(src, /const\s+gridContainer\s*=\s*document\.querySelector\(/);
  assert.match(src, /gridContainer\.querySelectorAll\(loadingSel\)/);
  assert.match(src, /el\.closest\(['"]nav,aside,\.sidebar/);
  assert.doesNotMatch(src, /loadingEl\s*=\s*\[\s*\.\.\.\s*document\.querySelectorAll\(loadingSel\)/);
});
