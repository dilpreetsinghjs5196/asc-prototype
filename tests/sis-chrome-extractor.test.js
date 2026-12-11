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
