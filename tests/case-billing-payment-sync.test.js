import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseSisCompleteRawPayload,
  decryptAscAnalystEncryptedPayload,
  computeSisStagingDiff,
  commitApprovedSisSync
} from '../src/services/sisChromeExtractorService.js';
import {
  getCaseBillingPaymentBreakdown,
  buildLiveCaseLedgerAndMargins,
  buildLiveRcmViewPayloads
} from '../src/services/liveCaseLogAnalyticsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const MIGRATION_174_COLUMNS = [
  'billed_amount',
  'claim_status',
  'payment_status',
  'insurance_paid',
  'insurance_pending',
  'patient_paid',
  'patient_balance',
  'remittance_date',
  'paid_at',
  'carc_codes',
  'statement_date',
  'hp_cleared',
  'labs_cleared'
];

const MIGRATION_174_CONSTRAINTS = [
  'chk_surgeries_billed_amount',
  'chk_surgeries_claim_status',
  'chk_surgeries_payment_status',
  'chk_surgeries_insurance_paid',
  'chk_surgeries_insurance_pending',
  'chk_surgeries_patient_paid',
  'chk_surgeries_patient_balance'
];

const MIGRATION_174_INDEXES = [
  'idx_surgeries_claim_status',
  'idx_surgeries_payment_status',
  'idx_surgeries_remittance_date'
];

describe('Case Billing & Payment Sync Regression Suite (Migration 174)', () => {
  it('Migration 174 forward SQL adds all 13 columns, 7 CHECK constraints, 3 partial indexes, and NOTIFY pgrst non-destructively', () => {
    const upSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '174_case_billing_payment_sync.sql'),
      'utf8'
    );
    const sqlBody = upSql.replace(/--.*$/gm, '');

    // Strictly non-destructive DDL
    assert.equal(/\bDELETE\s+FROM\b/i.test(sqlBody), false, 'Up migration must not contain DELETE FROM');
    assert.equal(/\bTRUNCATE\b/i.test(sqlBody), false, 'Up migration must not contain TRUNCATE');
    assert.equal(/\bDROP\s+TABLE\b/i.test(sqlBody), false, 'Up migration must not contain DROP TABLE');
    assert.equal(/\bDROP\s+COLUMN\b/i.test(sqlBody), false, 'Up migration must not drop columns');

    // Exactly 13 idempotent columns on public.surgeries
    assert.equal(MIGRATION_174_COLUMNS.length, 13);
    const addColMatches = upSql.match(/ADD COLUMN IF NOT EXISTS\s+([a-z0-9_]+)/gi) || [];
    assert.equal(addColMatches.length, 13, 'Migration 174 must add exactly 13 columns');
    for (const col of MIGRATION_174_COLUMNS) {
      assert.match(
        upSql,
        new RegExp(`ADD COLUMN IF NOT EXISTS\\s+${col}\\b`, 'i'),
        `Missing idempotent ADD COLUMN IF NOT EXISTS for ${col}`
      );
    }

    // All 7 named chk_surgeries_* constraints
    for (const con of MIGRATION_174_CONSTRAINTS) {
      assert.match(upSql, new RegExp(`conname\\s*=\\s*'${con}'`, 'i'), `Missing idempotency guard for ${con}`);
      assert.match(upSql, new RegExp(`ADD CONSTRAINT\\s+${con}\\s+CHECK`, 'i'), `Missing CHECK constraint ${con}`);
    }

    // Canonical claim_status & payment_status domain checks
    for (const st of ['SCHEDULED', 'READY_TO_BILL', 'ON_HOLD', 'BILLED', 'SUBMITTED', 'IN_ADJUDICATION', 'PARTIALLY_PAID', 'PAID', 'DENIED', 'APPEALED', 'VOIDED', 'CLOSED']) {
      assert.ok(upSql.includes(`'${st}'`), `chk_surgeries_claim_status missing ${st}`);
    }
    for (const pst of ['UNPAID', 'PENDING_INSURANCE', 'PENDING_PATIENT', 'PARTIAL', 'PAID', 'DENIED', 'WRITEOFF']) {
      assert.ok(upSql.includes(`'${pst}'`), `chk_surgeries_payment_status missing ${pst}`);
    }

    // 3 facility-scoped partial indexes
    for (const idx of MIGRATION_174_INDEXES) {
      assert.match(
        upSql,
        new RegExp(`CREATE INDEX IF NOT EXISTS\\s+${idx}\\s+ON\\s+public\\.surgeries\\s*\\(\\s*facility_id\\s*,`, 'i'),
        `Missing facility-scoped index ${idx}`
      );
    }
    assert.match(upSql, /WHERE\s+claim_status\s+IS\s+NOT\s+NULL/i);
    assert.match(upSql, /WHERE\s+payment_status\s+IS\s+NOT\s+NULL/i);
    assert.match(upSql, /WHERE\s+remittance_date\s+IS\s+NOT\s+NULL/i);

    // Schema cache reload
    assert.match(upSql, /NOTIFY\s+pgrst\s*,\s*'reload schema'/i);
  });

  it('Migration 174 down SQL cleanly drops all 3 indexes, 7 constraints, 13 columns, and notifies pgrst', () => {
    const downSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '174_case_billing_payment_sync_down.sql'),
      'utf8'
    );

    for (const idx of MIGRATION_174_INDEXES) {
      assert.match(downSql, new RegExp(`DROP INDEX IF EXISTS\\s+public\\.${idx}\\b`, 'i'));
    }
    for (const con of MIGRATION_174_CONSTRAINTS) {
      assert.match(downSql, new RegExp(`DROP CONSTRAINT IF EXISTS\\s+${con}\\b`, 'i'));
    }
    for (const col of MIGRATION_174_COLUMNS) {
      assert.match(downSql, new RegExp(`DROP COLUMN IF EXISTS\\s+${col}\\b`, 'i'));
    }
    assert.match(downSql, /NOTIFY\s+pgrst\s*,\s*'reload schema'/i);
  });

  it('Normalized status mappings translate clearinghouse/RCM aliases deterministically (TRANSMITTED -> SUBMITTED, CLOSED_BALANCED -> CLOSED)', () => {
    const statusMatrix = [
      ['TRANSMITTED', 'SUBMITTED'],
      ['ACCEPTED_CLEARINGHOUSE', 'SUBMITTED'],
      ['ACCEPTED_PAYER', 'SUBMITTED'],
      ['SENT', 'SUBMITTED'],
      ['REBILLED', 'SUBMITTED'],
      ['CLOSED_BALANCED', 'CLOSED'],
      ['SETTLED', 'CLOSED'],
      ['BALANCED', 'CLOSED'],
      ['PARTIAL', 'PARTIALLY_PAID'],
      ['PARTIAL_PAID', 'PARTIALLY_PAID'],
      ['READY_TO_TRANSMIT', 'READY_TO_BILL'],
      ['SCRUB_PASSED', 'READY_TO_BILL'],
      ['SCRUB_FAILED', 'ON_HOLD'],
      ['DRAFT', 'SCHEDULED'],
      ['REJECTED_PAYER', 'DENIED'],
      ['CANCELLED', 'VOIDED']
    ];

    const payload = parseSisCompleteRawPayload({
      billingAndClearance: statusMatrix.map(([rawStatus], idx) => ({
        id: `st-${idx}`,
        caseNumber: `ST-${idx}`,
        claimStatus: rawStatus
      }))
    });

    assert.equal(payload.billingAndClearance.length, statusMatrix.length);
    statusMatrix.forEach(([rawStatus, expected], idx) => {
      assert.equal(
        payload.billingAndClearance[idx].claimStatus,
        expected,
        `Expected ${rawStatus} -> ${expected}`
      );
    });

    // Payment status alias normalization
    const payStatusPayload = parseSisCompleteRawPayload({
      billingAndClearance: [
        { id: 'ps-1', caseNumber: 'PS-1', paymentStatus: 'PAID_IN_FULL' },
        { id: 'ps-2', caseNumber: 'PS-2', paymentStatus: 'PARTIALLY_PAID' },
        { id: 'ps-3', caseNumber: 'PS-3', paymentStatus: 'WRITE_OFF' },
        { id: 'ps-4', caseNumber: 'PS-4', paymentStatus: 'IN_ADJUDICATION' },
        { id: 'ps-5', caseNumber: 'PS-5', paymentStatus: 'PATIENT_DUE' },
        { id: 'ps-6', caseNumber: 'PS-6', paymentStatus: 'ZERO_PAY' }
      ]
    });
    assert.deepEqual(
      payStatusPayload.billingAndClearance.map((b) => b.paymentStatus),
      ['PAID', 'PARTIAL', 'WRITEOFF', 'PENDING_INSURANCE', 'PENDING_PATIENT', 'DENIED']
    );

    // Static contract check that supabase.js mirrors the exact same bidirectional enum mapping
    const supaSrc = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'supabase.js'), 'utf8');
    assert.match(supaSrc, /s === 'TRANSMITTED'.*return 'SUBMITTED'/);
    assert.match(supaSrc, /s === 'CLOSED_BALANCED'.*return 'CLOSED'/);
    assert.match(supaSrc, /if \(s === 'SUBMITTED' \|\| s === 'BILLED'\) return 'TRANSMITTED'/);
    assert.match(supaSrc, /if \(s === 'CLOSED' \|\| s === 'SETTLED'\) return 'CLOSED_BALANCED'/);
    for (const col of MIGRATION_174_COLUMNS) {
      assert.ok(supaSrc.includes(`'${col}'`), `MIGRATION_174_BILLING_COLUMNS missing ${col} in supabase.js`);
    }
  });

  it('End-to-end deterministic flow: SIS billing/remittance payload -> diff -> non-destructive commit -> live RCM & ledger analytics', async () => {
    const extracted = parseSisCompleteRawPayload({
      tables: [
        {
          detectedTracker: 'REMITTANCE_POSTING',
          headers: ['Case ID', 'Claim Status', 'Payment Status', 'Insurance Paid', 'Insurance Pending', 'Patient Paid', 'Patient Balance', 'Remit Date', 'CARC Codes'],
          rows: [
            {
              'Case ID': 'E2E-174',
              'Claim Status': 'TRANSMITTED',
              'Payment Status': 'PARTIAL',
              'Insurance Paid': '$3,800',
              'Insurance Pending': '$700',
              'Patient Paid': '$250',
              'Patient Balance': '$350',
              'Remit Date': '2026-12-08',
              'CARC Codes': 'CO-45, PR-1'
            }
          ]
        }
      ]
    });

    const existingSurgeries = [
      {
        id: 901,
        case_number: 'E2E-174',
        date: '2026-12-01',
        status: 'Completed',
        doctor_name: 'Dr. Marcus Vance',
        primary_payer_id: 'p-bcbs',
        payers: { id: 'p-bcbs', name: 'Florida Blue (BCBS)', payer_category: 'Commercial' },
        cpt_codes: '27447',
        expected_reimbursement: 5100,
        supplies_cost: 500
      }
    ];

    const diff = computeSisStagingDiff(extracted, { surgeries: existingSurgeries });
    assert.equal(diff.billingAndClearance.length, 1);
    assert.equal(diff.billingAndClearance[0].status, 'UPDATE');
    assert.equal(diff.billingAndClearance[0].raw.claimStatus, 'SUBMITTED');

    const persistedPatches = [];
    const mockDb = {
      updateSurgeryBillingAndPayment: async (id, patch) => {
        persistedPatches.push({ id, patch });
        return { ...existingSurgeries[0], ...patch };
      },
      deleteSurgery: async () => {
        throw new Error('FORBIDDEN: deleteSurgery must never be called');
      }
    };

    const receipt = await commitApprovedSisSync({
      stagedDiff: diff,
      selectedIds: new Set([diff.billingAndClearance[0].stagingId]),
      db: mockDb,
      facilityId: 'fac-174'
    });
    assert.equal(receipt.updated, 1);
    assert.equal(persistedPatches.length, 1);

    const syncedSurgery = { ...existingSurgeries[0], ...persistedPatches[0].patch };
    const breakdown = getCaseBillingPaymentBreakdown(syncedSurgery);
    assert.equal(breakdown.claimStatus, 'SUBMITTED');
    assert.equal(breakdown.paymentStatus, 'PARTIAL');
    assert.equal(breakdown.totalCollected, 4050);
    assert.equal(breakdown.totalPending, 1050);

    const ledger = buildLiveCaseLedgerAndMargins([syncedSurgery]);
    assert.equal(ledger.summary.totalInsurancePaid, 3800);
    assert.equal(ledger.summary.totalInsurancePending, 700);
    assert.equal(ledger.summary.totalPatientPaid, 250);
    assert.equal(ledger.summary.totalPatientBalance, 350);

    const rcm = buildLiveRcmViewPayloads([syncedSurgery]);
    assert.equal(rcm.arAgingClaims[0].agingBasisNote, 'Remittance Synced');
    assert.equal(rcm.patientBalances.length, 1);
    assert.equal(rcm.patientBalances[0].patientBalance, 350);
  });

  it('All modified RCM & SIS extractor files comply with Maestro Zero-Purple policy', () => {
    const rcmAndExtractorFiles = [
      'src/services/sisChromeExtractorService.js',
      'src/components/SisChromeExtractorPanel.jsx',
      'src/components/SisChromeExtractorPanel.css',
      'src/services/liveCaseLogAnalyticsService.js',
      'src/components/ClaimsModelView.jsx',
      'src/components/Edi835RemittanceView.jsx',
      'src/components/PaymentAdjustmentView.jsx',
      'src/components/PatientBalancesView.jsx',
      'src/components/ArAgingView.jsx',
      'src/components/CaseFinancialLedgerView.jsx',
      'src/components/SurgeryScheduler.jsx',
      'src/App.jsx',
      'src/lib/supabase.js',
      'chrome-extension/popup.css',
      'chrome-extension/popup.html',
      'chrome-extension/popup.js',
      'chrome-extension/extractors/sisCompleteExtractor.js'
    ];
    const purplePattern = /#6366f1|#7c3aed|#8b5cf6|#a855f7|#9333ea|\bpurple\b|\bindigo\b|\bviolet\b|\bmagenta\b|\bfuchsia\b/i;

    for (const rel of rcmAndExtractorFiles) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(purplePattern.test(src), false, `Purple token detected in ${rel}`);
    }
  });

  it('Parses ASCANALYST v6.5 6.0-batch, Case & Ledger JSON, ASCReport CSV, and ASCANALYST_ENCRYPTED_V1 archives', async () => {
    // 1. v6.5 6.0-batch tracker capture (patient_statements + rcm) matched by MRN / MRN+DOS
    const batch60 = {
      schema_version: '6.0-batch',
      status: 'PARTIAL_UNCERTIFIED',
      created_at: '2026-12-10T18:00:00Z',
      records: [
        {
          source: 'patient_statements',
          rows: [
            {
              ordinal: 1,
              values: { mrn: '2304', billed_statements: '2026-12-09' },
              amounts_minor: { patient_balance: 32500, total_balance: 32500 }
            }
          ]
        },
        {
          source: 'rcm',
          rows: [
            {
              ordinal: 1,
              values: { dos: '2026-12-01', mrn: '2304', responsible_party: 'Insurance', last_payment_date: '2026-12-08' },
              amounts_minor: { balance: 145000 }
            }
          ]
        }
      ]
    };

    const parsedBatch = parseSisCompleteRawPayload(batch60);
    assert.equal(parsedBatch.billingAndClearance.length, 2);
    assert.equal(parsedBatch.billingAndClearance[0].patientBalance, 325);
    assert.equal(parsedBatch.billingAndClearance[0].statementDate, '2026-12-09');
    assert.equal(parsedBatch.billingAndClearance[1].insurancePending, 1450);

    const diffMrn = computeSisStagingDiff(parsedBatch, {
      surgeries: [
        {
          id: 304,
          date: '2026-12-01',
          patient_mrn: '2304',
          patients: { id: 44, mrn: '2304', name: 'Conley, Pamela' },
          doctor_name: 'Dr. Scott Thompson'
        }
      ]
    });
    assert.equal(diffMrn.billingAndClearance[0].status, 'UPDATE');
    assert.equal(diffMrn.billingAndClearance[1].status, 'UPDATE');

    // 2. v6.5 Case & Ledger JSON (`invoice.totals` + `transactions`)
    const ledgerBatch = {
      records: [
        {
          scheduleDate: '2026-12-02',
          mrn: '2360',
          caseId: '2360-SIS',
          title: 'Varlan, William | Right SHOULDER ARTHROSCOPY | Thompson, Scott',
          status: 'COMPLETE',
          invoiceStatus: 'EXTRACTED',
          invoice: {
            invoiceDate: '2026-12-04',
            totals: { insuranceDue: 2800, patientDue: 450, totalBalance: 3250 },
            transactions: [{ cptCode: '29827', charge: 5400, payment: 2150 }]
          }
        }
      ]
    };
    const parsedLedger = parseSisCompleteRawPayload(ledgerBatch);
    assert.equal(parsedLedger.cases.length, 1);
    assert.equal(parsedLedger.cases[0].cptCodes[0], '29827');
    assert.equal(parsedLedger.cases[0].billedAmount, 5400);
    assert.equal(parsedLedger.cases[0].insurancePaid, 2150);
    assert.equal(parsedLedger.cases[0].insurancePending, 2800);
    assert.equal(parsedLedger.cases[0].patientBalance, 450);
    assert.equal(parsedLedger.cases[0].claimStatus, 'SUBMITTED');

    // 3. v6.5 ASCReport CSV
    const csv = [
      'DOS,Patient Name,MRN,SIS Case ID,Procedure,Surgeon,CPT/HCPCS,Status,Invoice Status,Invoice Date,Transactions,Insurance Due,Patient Due,Total Balance,Review Notes',
      '2026-12-02,"Varlan, William",2360,2360-SIS,Right Shoulder Arthroscopy,"Thompson, Scott",29827,COMPLETE,EXTRACTED,2026-12-04,1,2800,450,3250,Verified'
    ].join('\n');
    const parsedCsv = parseSisCompleteRawPayload(csv);
    assert.equal(parsedCsv.cases.length, 1);
    assert.equal(parsedCsv.cases[0].insurancePending, 2800);
    assert.equal(parsedCsv.cases[0].patientBalance, 450);

    // 4. ASCANALYST_ENCRYPTED_V1 round-trip compatibility (`v6.5-Desktop-Hotfix/core.js#seal`)
    const pass = 'ascanalyst-test-passphrase-2026';
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMat = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    const aesKey = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
      keyMat,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      new TextEncoder().encode(JSON.stringify(batch60))
    );
    const toHex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
    const envelope = {
      format: 'ASCANALYST_ENCRYPTED_V1',
      kdf: 'PBKDF2-SHA256',
      iterations: 600000,
      salt: toHex(salt),
      iv: toHex(iv),
      ciphertext: toHex(cipherBuf)
    };
    const detectedEnc = parseSisCompleteRawPayload(JSON.stringify(envelope));
    assert.equal(detectedEnc.isEncryptedV1, true);

    const unlocked = await decryptAscAnalystEncryptedPayload(detectedEnc.encryptedEnvelope, pass);
    const parsedUnlocked = parseSisCompleteRawPayload(unlocked);
    assert.equal(parsedUnlocked.billingAndClearance.length, 2);
    assert.equal(parsedUnlocked.billingAndClearance[0].patientBalance, 325);
  });
});
