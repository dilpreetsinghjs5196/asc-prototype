import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SIS_DATASETS,
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  commitApprovedSisSync
} from '../src/services/sisChromeExtractorService.js';
import '../chrome-extension/extractors/sisCompleteExtractor.js';

const extractSisCompleteFromDocument = globalThis.__ASC_SIS_EXTRACTOR__;

const ROOT = process.cwd();

test('Chrome extension manifest.json is valid MV3 with activeTab and bridge content script', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'chrome-extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('scripting'));
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.content_scripts[0].js[0], 'asc_bridge.js');
});

test('extractSisCompleteFromDocument extracts mock SIS tables and block cards cleanly', () => {
  const mkEl = (tag, text, attrs = {}, children = []) => ({
    tagName: tag.toUpperCase(),
    textContent: text,
    getAttribute: (k) => attrs[k] ?? null,
    closest: () => null,
    querySelectorAll: (sel) => {
      if (sel.includes('td, th')) return children;
      return [];
    }
  });

  const mockDoc = {
    title: 'SIS Complete — OR Block Schedule',
    querySelector: () => null,
    querySelectorAll: (sel) => {
      if (sel === 'iframe') return [];
      if (sel === 'table') {
        return [
          {
            querySelector: () => ({ tagName: 'THEAD' }),
            querySelectorAll: (q) => {
              if (q.includes('thead th')) {
                return [mkEl('th', 'Room'), mkEl('th', 'Surgeon'), mkEl('th', 'Block Start'), mkEl('th', 'Block End')];
              }
              return [
                mkEl('tr', '', {}, [mkEl('td', 'OR 2'), mkEl('td', 'Dr. Arcos'), mkEl('td', '08:00'), mkEl('td', '14:00')])
              ];
            }
          }
        ];
      }
      if (sel.includes('[data-block-id]')) {
        return [mkEl('div', 'Dr. Prysi 07:30 - 15:30', { 'data-block-id': 'b1', 'data-room': 'OR 1', 'data-date': '2026-12-15' })];
      }
      return [];
    }
  };

  const out = extractSisCompleteFromDocument(mockDoc, 'https://siscomplete.example.com/schedule');
  assert.equal(out.sourcePlatform, 'SIS_COMPLETE');
  assert.equal(out.isLikelyLoginScreen, false);
  assert.equal(out.rawTablesCount, 1);
  assert.equal(out.blocks.length, 1);
  assert.equal(out.blocks[0].ownerName, 'Dr. Prysi');
  assert.equal(out.blocks[0].roomName, 'OR 1');
});

test('parseSisCompleteRawPayload classifies CSV and extension JSON into all 4 SIS datasets', () => {
  const csvBlocks = [
    'Room,Surgeon Owner,Date,Start Time,End Time,Release Lead Days',
    'OR 2,Dr. George Arcos,2026-12-18,08:00,15:00,5'
  ].join('\n');

  const fromCsv = parseSisCompleteRawPayload(csvBlocks);
  assert.equal(fromCsv.blocks.length, 1);
  assert.equal(fromCsv.blocks[0].roomName, 'OR 2');
  assert.equal(fromCsv.blocks[0].startTime, '08:00');

  const jsonPayload = {
    tables: [
      {
        headers: ['Case ID', 'DOS', 'OR Room', 'Surgeon', 'CPT', 'Procedure', 'Duration', 'Status', 'Expected Reimbursement'],
        rows: [
          {
            'Case ID': 'SIS-1001',
            DOS: '2026-12-18',
            'OR Room': 'OR 1',
            Surgeon: 'Dr. Alice Patel',
            CPT: '29881',
            Procedure: 'Knee Scope',
            Duration: '75 min',
            Status: 'Completed',
            'Expected Reimbursement': '$4,900'
          }
        ]
      },
      {
        headers: ['Surgeon', 'CPT', 'Item Description', 'SKU', 'Qty', 'Unit Cost', 'Staging'],
        rows: [
          {
            Surgeon: 'Dr. Alice Patel',
            CPT: '29881',
            'Item Description': 'Meniscal Repair Implant',
            SKU: 'SKU-77',
            Qty: '1',
            'Unit Cost': '$420',
            Staging: 'HOLD'
          }
        ]
      },
      {
        headers: ['Case ID', 'Payer', 'Prior Auth', 'Billed Amount', 'Expected Reimb', 'Supplies Cost'],
        rows: [
          {
            'Case ID': 'SIS-1001',
            Payer: 'Aetna PPO',
            'Prior Auth': 'Approved',
            'Billed Amount': '$9,200',
            'Expected Reimb': '$4,900',
            'Supplies Cost': '$510'
          }
        ]
      }
    ]
  };

  const parsed = parseSisCompleteRawPayload(jsonPayload);
  assert.equal(parsed.cases.length, 1);
  assert.equal(parsed.preferenceCards.length, 1);
  assert.equal(parsed.preferenceCards[0].stagingBehavior, 'HOLD');
  assert.equal(parsed.billingAndClearance.length, 1);
  assert.equal(parsed.billingAndClearance[0].priorAuthStatus, 'APPROVED');
});

test('computeSisStagingDiff tags NEW, UPDATE, CONFLICT, and UNCHANGED cleanly', () => {
  const extracted = parseSisCompleteRawPayload({
    blocks: [
      { id: 'b-same', roomName: 'OR 1', ownerName: 'Dr. Mark Prysi', date: '2026-12-16', startTime: '08:00', endTime: '14:00' },
      { id: 'b-conflict', roomName: 'OR 1', ownerName: 'Dr. George Arcos', date: '2026-12-16', startTime: '09:00', endTime: '12:00' }
    ],
    cases: [
      { id: 'c-upd', caseNumber: 'CASE-42', date: '2026-12-16', orRoom: 'OR 1', surgeonName: 'Dr. Mark Prysi', durationMinutes: 90, status: 'Completed' },
      { id: 'c-new', caseNumber: 'CASE-99', date: '2026-12-17', orRoom: 'OR 2', surgeonName: 'Dr. George Arcos', durationMinutes: 45, status: 'Scheduled' }
    ]
  });

  const existing = {
    operatingRooms: [
      { id: 'r1', room_number: '1', room_name: 'OR 1' },
      { id: 'r2', room_number: '2', room_name: 'OR 2' }
    ],
    surgeons: [
      { id: 1, firstname: 'Mark', lastname: 'Prysi' },
      { id: 2, firstname: 'George', lastname: 'Arcos' }
    ],
    orBlockSchedule: [
      { id: 10, date: '2026-12-16', room_name: 'OR 1', provider_name: 'Dr. Mark Prysi', start_time: '08:00', end_time: '14:00' }
    ],
    surgeries: [
      { id: 201, case_number: 'CASE-42', date: '2026-12-16', or: 'OR 1', doctor_name: 'Dr. Mark Prysi', duration_minutes: 60, status: 'Scheduled' }
    ]
  };

  const diff = computeSisStagingDiff(extracted, existing);
  assert.equal(diff.blocks.find((b) => b.raw.id === 'b-same').status, 'UNCHANGED');
  assert.equal(diff.blocks.find((b) => b.raw.id === 'b-conflict').status, 'CONFLICT');
  assert.equal(diff.cases.find((c) => c.raw.id === 'c-upd').status, 'UPDATE');
  assert.equal(diff.cases.find((c) => c.raw.id === 'c-new').status, 'NEW');
  assert.equal(diff.summary.newCount, 1);
  assert.equal(diff.summary.updateCount, 1);
  assert.equal(diff.summary.conflictCount, 1);
  assert.equal(diff.summary.unchangedCount, 1);
});

test('commitApprovedSisSync commits only approved rows and never deletes existing cases', async () => {
  const calls = [];
  const fakeDb = {
    addORBlockSchedule: async (p) => { calls.push({ op: 'addORBlockSchedule', p }); return p; },
    addSurgery: async (p) => { calls.push({ op: 'addSurgery', p }); return p; },
    updateSurgery: async (id, p) => { calls.push({ op: 'updateSurgery', id, p }); return p; },
    deleteSurgery: async () => { throw new Error('FORBIDDEN: deleteSurgery must never be called'); },
    deleteORBlockSchedule: async () => { throw new Error('FORBIDDEN: deleteORBlockSchedule must never be called'); }
  };

  const staged = {
    blocks: [
      {
        stagingId: 'blk:1',
        dataset: SIS_DATASETS.BLOCKS,
        existingTargetTable: 'or_block_schedule',
        resolvedRoom: { id: 'r2', room_name: 'OR 2' },
        resolvedSurgeon: { id: 's1', firstname: 'Juan', lastname: 'Arcos' },
        resolvedSurgeonName: 'Dr. Arcos Juan',
        raw: { roomName: 'OR 2', ownerName: 'Dr. Arcos', date: '2026-12-20', startTime: '08:00', endTime: '14:00' }
      }
    ],
    cases: [
      {
        stagingId: 'case:upd',
        dataset: SIS_DATASETS.CASES,
        matchedExistingId: 201,
        raw: { caseNumber: 'CASE-42', date: '2026-12-16', orRoom: 'OR 1', surgeonName: 'Dr. Prysi', durationMinutes: 90, status: 'Completed' }
      },
      {
        stagingId: 'case:ignored',
        dataset: SIS_DATASETS.CASES,
        raw: { caseNumber: 'CASE-IGNORE', date: '2026-12-21', orRoom: 'OR 1', surgeonName: 'Dr. Prysi' }
      }
    ],
    billingAndClearance: [],
    preferenceCards: []
  };

  const receipt = await commitApprovedSisSync({
    stagedDiff: staged,
    selectedIds: new Set(['blk:1', 'case:upd']),
    db: fakeDb,
    facilityId: 'fac-1'
  });

  assert.equal(receipt.inserted, 1);
  assert.equal(receipt.updated, 1);
  assert.equal(receipt.errors.length, 0);
  assert.ok(receipt.provenanceSeal.startsWith('sha256_sis_'));
  assert.equal(calls.length, 2);
});

test('SIS Chrome Extractor & Extension files follow Maestro Zero-Purple policy', () => {
  const files = [
    'src/services/sisChromeExtractorService.js',
    'src/components/SisChromeExtractorPanel.jsx',
    'src/components/SisChromeExtractorPanel.css',
    'chrome-extension/popup.css',
    'chrome-extension/popup.html',
    'chrome-extension/popup.js',
    'chrome-extension/asc_bridge.js',
    'chrome-extension/extractors/sisCompleteExtractor.js'
  ];
  const purplePattern = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\bpurple\b|\bindigo\b|\bviolet\b|\bmagenta\b|\bfuchsia\b/i;

  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(purplePattern.test(src), false, `Purple token detected in ${rel}`);
  }
});

test('extractSisCompleteFromDocument handles all 5 SIS billing/clearance trackers, pagination, and summary-row filtering', () => {
  const mkEl = (tag, text, attrs = {}, children = [], opts = {}) => ({
    tagName: tag.toUpperCase(),
    textContent: text,
    disabled: Boolean(opts.disabled),
    value: opts.value ?? '',
    getAttribute: (k) => attrs[k] ?? null,
    closest: (sel) => (opts.closestTfoot && sel === 'tfoot' ? { tagName: 'TFOOT' } : null),
    querySelectorAll: (sel) => {
      if (sel.includes('td, th')) return children;
      if (opts.queryMap) {
        for (const [key, val] of Object.entries(opts.queryMap)) {
          if (sel.includes(key)) return val;
        }
      }
      return [];
    }
  });

  const makeMockTable = (headers, dataRows, summaryRows = []) => ({
    querySelector: (sel) => (sel === 'thead' ? { tagName: 'THEAD' } : null),
    querySelectorAll: (sel) => {
      if (sel.includes('thead th')) {
        return headers.map((h) => mkEl('th', h));
      }
      return [
        ...dataRows.map((cells) =>
          mkEl('tr', '', {}, cells.map((c) => mkEl('td', c)))
        ),
        ...summaryRows.map((s) =>
          mkEl('tr', '', s.attrs || {}, s.cells.map((c) => mkEl('td', c)), { closestTfoot: Boolean(s.inTfoot) })
        )
      ];
    }
  });

  const makeDoc = ({ title, url, headers, dataRows, summaryRows = [], pagination = null }) => {
    const table = makeMockTable(headers, dataRows, summaryRows);
    const pagerEl = pagination
      ? mkEl('nav', pagination.text, { 'aria-label': 'Pagination' }, [], {
          queryMap: {
            'aria-current="page"': pagination.activePage ? [mkEl('span', String(pagination.activePage), { 'aria-current': 'page' })] : [],
            'button, a, [role="button"]': [
              mkEl('button', 'Previous', { 'aria-label': 'Previous page' }, [], { disabled: !pagination.hasPrev }),
              mkEl('button', 'Next', { 'aria-label': 'Next page' }, [], { disabled: !pagination.hasNext })
            ]
          }
        })
      : null;

    const doc = {
      title,
      querySelector: () => null,
      querySelectorAll: (sel) => {
        if (sel === 'iframe') return [];
        if (sel === 'table') return [table];
        if (sel.includes('paginat') && pagerEl) return [pagerEl];
        return [];
      }
    };
    return extractSisCompleteFromDocument(doc, url);
  };

  // 1. Insurance Billing
  const insBill = makeDoc({
    title: 'SIS Complete — Insurance Billing Tracker',
    url: 'https://siscomplete.example.com/billing/insurance',
    headers: ['Case ID', 'DOS', 'Patient', 'Payer', 'Billed Amount', 'Claim Status', 'Insurance Paid', 'Insurance Pending'],
    dataRows: [['SIS-201', '2026-12-02', 'Alice Smith', 'Aetna PPO', '$9,400', 'Transmitted', '$0', '$4,800']],
    summaryRows: [{ cells: ['Total:', '', '', '', '$9,400', '', '$0', '$4,800'] }],
    pagination: { text: 'Page 1 of 3 (1 - 25 of 68 records)', activePage: 1, hasPrev: false, hasNext: true }
  });
  assert.equal(insBill.detectedTracker, 'INSURANCE_BILLING');
  assert.equal(insBill.tables[0].rows.length, 1);
  assert.equal(insBill.tables[0].summaryRows.length, 1);
  assert.equal(insBill.tables[0].summaryRows[0].isSummaryRow, true);
  assert.deepEqual(insBill.pagination, {
    currentPage: 1,
    totalPages: 3,
    totalRecords: 68,
    pageSize: 25,
    hasNextPage: true,
    hasPrevPage: false,
    summary: 'Page 1 of 3 (1 - 25 of 68 records)'
  });

  // 2. Remittance Posting
  const remit = makeDoc({
    title: 'SIS Complete — Remittance Posting (ERA 835)',
    url: 'https://siscomplete.example.com/billing/remittance',
    headers: ['Case ID', 'Remit Date', 'Claim Status', 'Payment Status', 'Insurance Paid', 'Insurance Pending', 'CARC Codes'],
    dataRows: [['SIS-202', '2026-12-06', 'Partially Paid', 'Partial', '$4,000', '$800', 'CO-45, PR-2']],
    summaryRows: [{ cells: ['Grand Total', '', '', '', '$4,000', '$800', ''] }]
  });
  assert.equal(remit.detectedTracker, 'REMITTANCE_POSTING');
  assert.equal(remit.tables[0].rows.length, 1);
  assert.equal(remit.tables[0].summaryRows.length, 1);

  // 3. Patient Statements
  const stmt = makeDoc({
    title: 'SIS Complete — Patient Statements',
    url: 'https://siscomplete.example.com/billing/statements',
    headers: ['Case ID', 'Patient', 'Statement Date', 'Patient Paid', 'Patient Balance'],
    dataRows: [['SIS-203', 'Bob Jones', '2026-12-05', '$200', '$300']],
    summaryRows: [{ cells: ['Subtotal:', '', '', '$200', '$300'] }]
  });
  assert.equal(stmt.detectedTracker, 'PATIENT_STATEMENTS');
  assert.equal(stmt.tables[0].rows.length, 1);

  // 4. Balance / Reconciliation
  const recon = makeDoc({
    title: 'SIS Complete — Balance & Reconciliation',
    url: 'https://siscomplete.example.com/billing/reconciliation',
    headers: ['Case ID', 'Billed Amount', 'Insurance Paid', 'Insurance Balance', 'Patient Paid', 'Patient Balance', 'Payment Status'],
    dataRows: [['SIS-204', '$6,500', '$4,500', '$0', '$500', '$0', 'Paid']],
    summaryRows: [{ cells: ['Summary Row', '$6,500', '$4,500', '$0', '$500', '$0', ''], inTfoot: true }]
  });
  assert.equal(recon.detectedTracker, 'BALANCE_RECONCILIATION');
  assert.equal(recon.tables[0].rows.length, 1);

  // 5. Financial Clearance
  const clearance = makeDoc({
    title: 'SIS Complete — Financial Clearance',
    url: 'https://siscomplete.example.com/clearance',
    headers: ['Case ID', 'Patient', 'Prior Auth', 'H&P Cleared', 'Labs Cleared'],
    dataRows: [['SIS-205', 'Carol White', 'Approved', 'Cleared', 'Passed']]
  });
  assert.equal(clearance.detectedTracker, 'FINANCIAL_CLEARANCE');
  assert.equal(clearance.tables[0].rows.length, 1);

  // Confirm parseSisCompleteRawPayload preserves all extracted billing/payment/clearance fields
  const parsed = parseSisCompleteRawPayload({
    tables: [
      insBill.tables[0],
      remit.tables[0],
      stmt.tables[0],
      recon.tables[0],
      clearance.tables[0]
    ]
  });
  assert.equal(parsed.billingAndClearance.length, 5);

  const rBill = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-201');
  assert.equal(rBill.claimStatus, 'SUBMITTED');
  assert.equal(rBill.paymentStatus, 'PENDING_INSURANCE');
  assert.equal(rBill.insurancePaid, 0);
  assert.equal(rBill.insurancePending, 4800);

  const rRemit = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-202');
  assert.equal(rRemit.claimStatus, 'PARTIALLY_PAID');
  assert.equal(rRemit.paymentStatus, 'PARTIAL');
  assert.equal(rRemit.insurancePaid, 4000);
  assert.equal(rRemit.insurancePending, 800);
  assert.equal(rRemit.remittanceDate, '2026-12-06');
  assert.deepEqual(rRemit.carcCodes, ['CO-45', 'PR-2']);

  const rStmt = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-203');
  assert.equal(rStmt.statementDate, '2026-12-05');
  assert.equal(rStmt.patientPaid, 200);
  assert.equal(rStmt.patientBalance, 300);

  const rRecon = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-204');
  assert.equal(rRecon.paymentStatus, 'PAID');
  assert.equal(rRecon.insurancePaid, 4500);
  assert.equal(rRecon.patientPaid, 500);

  const rClear = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-205');
  assert.equal(rClear.priorAuthStatus, 'APPROVED');
  assert.equal(rClear.hpCleared, true);
  assert.equal(rClear.labsCleared, true);
});

test('parseSisCompleteRawPayload honors requestedScopes booleans across blocks and billing sub-scopes', () => {
  const rawPayload = {
    requestedScopes: {
      blocks: false,
      cases: true,
      preferenceCards: false,
      insuranceBilling: true,
      remittancePosting: false,
      patientStatements: true,
      balanceReconciliation: true,
      financialClearance: true
    },
    blocks: [
      { id: 'b1', roomName: 'OR 1', ownerName: 'Dr. Prysi', date: '2026-12-18', startTime: '08:00', endTime: '14:00' }
    ],
    preferenceCards: [
      { surgeonName: 'Dr. Prysi', itemName: 'Suture Anchor' }
    ],
    tables: [
      {
        detectedTracker: 'REMITTANCE_POSTING',
        headers: ['Case ID', 'Remit Date', 'Insurance Paid', 'CARC Codes'],
        rows: [{ 'Case ID': 'SIS-REM-1', 'Remit Date': '2026-12-06', 'Insurance Paid': '$2,500', 'CARC Codes': 'CO-45' }]
      },
      {
        detectedTracker: 'INSURANCE_BILLING',
        headers: ['Case ID', 'Claim Status', 'Billed Amount', 'Insurance Pending'],
        rows: [{ 'Case ID': 'SIS-INS-1', 'Claim Status': 'Transmitted', 'Billed Amount': '$8,000', 'Insurance Pending': '$4,000' }]
      },
      {
        detectedTracker: 'PATIENT_STATEMENTS',
        headers: ['Case ID', 'Statement Date', 'Patient Paid', 'Patient Balance'],
        rows: [{ 'Case ID': 'SIS-STMT-1', 'Statement Date': '2026-12-07', 'Patient Paid': '$100', 'Patient Balance': '$250' }]
      },
      {
        detectedTracker: 'FINANCIAL_CLEARANCE',
        headers: ['Case ID', 'Prior Auth', 'H&P Cleared', 'Labs Cleared'],
        rows: [{ 'Case ID': 'SIS-CLR-1', 'Prior Auth': 'Approved', 'H&P Cleared': 'Yes', 'Labs Cleared': 'No' }]
      }
    ]
  };

  const parsed = parseSisCompleteRawPayload(rawPayload);
  assert.equal(parsed.blocks.length, 0, 'blocks must be excluded when requestedScopes.blocks === false');
  assert.equal(parsed.preferenceCards.length, 0, 'preferenceCards must be excluded when requestedScopes.preferenceCards === false');
  assert.equal(parsed.billingAndClearance.some((b) => b.caseNumber === 'SIS-REM-1'), false, 'remittancePosting: false must filter out REMITTANCE_POSTING rows');
  assert.equal(parsed.billingAndClearance.length, 3);

  const insRow = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-INS-1');
  assert.equal(insRow.claimStatus, 'SUBMITTED');
  assert.equal(insRow.paymentStatus, 'PENDING_INSURANCE');

  const stmtRow = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-STMT-1');
  assert.equal(stmtRow.statementDate, '2026-12-07');
  assert.equal(stmtRow.patientPaid, 100);
  assert.equal(stmtRow.patientBalance, 250);

  const clrRow = parsed.billingAndClearance.find((b) => b.caseNumber === 'SIS-CLR-1');
  assert.equal(clrRow.hpCleared, true);
  assert.equal(clrRow.labsCleared, false);
});

test('computeSisStagingDiff produces exact diffs across all 11 billing, payment, and clearance fields', () => {
  const extracted = parseSisCompleteRawPayload({
    billingAndClearance: [
      {
        id: 'bill-diff-1',
        caseNumber: 'CASE-700',
        claimStatus: 'PARTIALLY_PAID',
        paymentStatus: 'PARTIAL',
        insurancePaid: 4000,
        insurancePending: 800,
        patientPaid: 200,
        patientBalance: 300,
        remittanceDate: '2026-12-08',
        carcCodes: ['CO-45', 'PR-2'],
        statementDate: '2026-12-09',
        hpCleared: true,
        labsCleared: false
      }
    ]
  });

  const existing = {
    surgeries: [
      {
        id: 700,
        case_number: 'CASE-700',
        date: '2026-12-01',
        doctor_name: 'Dr. Mark Prysi',
        claim_status: 'SUBMITTED',
        payment_status: 'PENDING_INSURANCE',
        insurance_paid: 0,
        insurance_pending: 5000,
        patient_paid: 0,
        patient_balance: 0,
        remittance_date: null,
        carc_codes: null,
        statement_date: null,
        hp_cleared: false,
        labs_cleared: true
      }
    ]
  };

  const diff = computeSisStagingDiff(extracted, existing);
  assert.equal(diff.billingAndClearance.length, 1);
  const item = diff.billingAndClearance[0];
  assert.equal(item.status, 'UPDATE');
  assert.equal(item.matchedExistingId, 700);

  const byField = Object.fromEntries(item.diffs.map((d) => [d.field, d]));
  const expectedFields = [
    'claim_status',
    'payment_status',
    'insurance_paid',
    'insurance_pending',
    'patient_paid',
    'patient_balance',
    'remittance_date',
    'carc_codes',
    'statement_date',
    'hp_cleared',
    'labs_cleared'
  ];
  for (const field of expectedFields) {
    assert.ok(byField[field], `Expected diff for ${field}`);
  }
  assert.deepEqual(byField.claim_status, { field: 'claim_status', oldVal: 'SUBMITTED', newVal: 'PARTIALLY_PAID' });
  assert.deepEqual(byField.payment_status, { field: 'payment_status', oldVal: 'PENDING_INSURANCE', newVal: 'PARTIAL' });
  assert.deepEqual(byField.insurance_paid, { field: 'insurance_paid', oldVal: '$0', newVal: '$4000' });
  assert.deepEqual(byField.insurance_pending, { field: 'insurance_pending', oldVal: '$5000', newVal: '$800' });
  assert.deepEqual(byField.patient_paid, { field: 'patient_paid', oldVal: '$0', newVal: '$200' });
  assert.deepEqual(byField.patient_balance, { field: 'patient_balance', oldVal: '$0', newVal: '$300' });
  assert.deepEqual(byField.remittance_date, { field: 'remittance_date', oldVal: '—', newVal: '2026-12-08' });
  assert.deepEqual(byField.carc_codes, { field: 'carc_codes', oldVal: '—', newVal: 'CO-45, PR-2' });
  assert.deepEqual(byField.statement_date, { field: 'statement_date', oldVal: '—', newVal: '2026-12-09' });
  assert.deepEqual(byField.hp_cleared, { field: 'hp_cleared', oldVal: 'false', newVal: 'true' });
  assert.deepEqual(byField.labs_cleared, { field: 'labs_cleared', oldVal: 'true', newVal: 'false' });
});

test('commitApprovedSisSync uses updateSurgeryBillingAndPayment (and falls back cleanly) non-destructively without deleteSurgery', async () => {
  const billingCalls = [];
  const coreCalls = [];
  const dbWithBillingRpc = {
    updateSurgeryBillingAndPayment: async (id, patch) => {
      billingCalls.push({ id, patch });
      return { id, ...patch };
    },
    updateSurgery: async (id, patch) => {
      coreCalls.push({ id, patch });
      return { id, ...patch };
    },
    deleteSurgery: async () => {
      throw new Error('FORBIDDEN: deleteSurgery must never be called');
    }
  };

  const staged = {
    blocks: [],
    cases: [],
    billingAndClearance: [
      {
        stagingId: 'bill:1',
        dataset: SIS_DATASETS.BILLING,
        matchedExistingId: 700,
        raw: {
          caseNumber: 'CASE-700',
          claimStatus: 'PAID',
          paymentStatus: 'PAID',
          insurancePaid: 4500,
          insurancePending: 0,
          patientPaid: 500,
          patientBalance: 0,
          remittanceDate: '2026-12-08',
          carcCodes: ['CO-45'],
          statementDate: '2026-12-09',
          hpCleared: true,
          labsCleared: true
        }
      }
    ],
    preferenceCards: []
  };

  const receipt1 = await commitApprovedSisSync({
    stagedDiff: staged,
    selectedIds: new Set(['bill:1']),
    db: dbWithBillingRpc,
    facilityId: 'fac-1'
  });

  assert.equal(receipt1.updated, 1);
  assert.equal(receipt1.errors.length, 0);
  assert.equal(billingCalls.length, 1);
  assert.equal(billingCalls[0].id, 700);
  assert.equal(billingCalls[0].patch.claim_status, 'PAID');
  assert.equal(billingCalls[0].patch.payment_status, 'PAID');
  assert.equal(billingCalls[0].patch.insurance_paid, 4500);
  assert.equal(billingCalls[0].patch.patient_paid, 500);
  assert.equal(billingCalls[0].patch.carc_codes, 'CO-45');
  assert.equal(billingCalls[0].patch.hp_cleared, true);
  assert.equal(billingCalls[0].patch.labs_cleared, true);

  // Fallback path when updateSurgeryBillingAndPayment is absent
  const fallbackCalls = [];
  const dbFallbackOnly = {
    updateSurgery: async (id, patch) => {
      fallbackCalls.push({ id, patch });
      return { id, ...patch };
    },
    deleteSurgery: async () => {
      throw new Error('FORBIDDEN: deleteSurgery must never be called');
    }
  };

  const receipt2 = await commitApprovedSisSync({
    stagedDiff: staged,
    selectedIds: new Set(['bill:1']),
    db: dbFallbackOnly,
    facilityId: 'fac-1'
  });

  assert.equal(receipt2.updated, 1);
  assert.equal(receipt2.errors.length, 0);
  assert.equal(fallbackCalls.length, 1);
  assert.equal(fallbackCalls[0].id, 700);
  assert.equal(fallbackCalls[0].patch.claim_status, 'PAID');
  assert.equal(fallbackCalls[0].patch.insurance_paid, 4500);
});
