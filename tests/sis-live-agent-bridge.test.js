import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_INTERACTIVE_SIS_DAYS,
  MAX_BLOCK_SCHEDULE_DAYS,
  EXTENSION_PING_TIMEOUT_MS,
  SAFE_DIFF_FIELDS,
  VALID_SIS_TRACKERS,
  normalizeSisTrackerKey,
  validateIsoDate,
  normalizeSisDateRange,
  normalizeSisBlockDateRange,
  getLocalAgentConfig,
  setLocalAgentConfig,
  buildDeidentifiedVerificationReport,
  buildDeidentifiedSisDiffSummary,
  sanitizeVisualSnapshot,
  stripVisionImageFromToolResult,
  requestSisVisualInspection
} from '../src/services/sisLiveAgentBridge.js';
import {
  SIS_DATASETS,
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  commitApprovedSisSync,
  isNonSurgeonBlockLabel,
  runAutoMatchOnStagedPayload,
  buildDatasetAuditTable
} from '../src/services/sisChromeExtractorService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool
} from '../src/services/assistantControlRegistry.js';
import {
  VALID_TRACKERS,
  normalizeTrackerKey,
  expandIsoDateRange,
  validateSisOrigin,
  validateLoopbackHost,
  isOriginAllowed,
  buildStagingBatchEnvelope
} from '../scripts/sis-chrome-agent/agent-core.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('SIS Live Agent Bridge & Option 3 Security', () => {
  it('validates ISO dates and enforces 31-day full-month interactive cap', () => {
    assert.equal(validateIsoDate('2026-11-04'), '2026-11-04');
    assert.equal(validateIsoDate('2026-02-30'), null);
    assert.equal(validateIsoDate('11/04/2026'), null);

    const single = normalizeSisDateRange('2026-11-04');
    assert.equal(single.ok, true);
    assert.equal(single.dateCount, 1);

    const fullMonth = normalizeSisDateRange('2026-12-01', '2026-12-31');
    assert.equal(fullMonth.ok, true);
    assert.equal(fullMonth.dateCount, MAX_INTERACTIVE_SIS_DAYS);

    const tooLong = normalizeSisDateRange('2026-12-01', '2027-01-01');
    assert.equal(tooLong.ok, false);
    assert.match(tooLong.error, /31-day/i);

    const reversed = normalizeSisDateRange('2026-11-05', '2026-11-01');
    assert.equal(reversed.ok, false);
  });

  it('setLocalAgentConfig enforces loopback-only URLs (rejects remote hosts)', () => {
    assert.throws(() => setLocalAgentConfig({ baseUrl: 'https://evil.example.com:47821' }));
    assert.throws(() => setLocalAgentConfig({ baseUrl: 'http://192.168.1.50:47821' }));
    assert.throws(() => setLocalAgentConfig({ baseUrl: 'http://user:pass@127.0.0.1:47821' }));

    const cfg = setLocalAgentConfig({ baseUrl: 'http://127.0.0.1:47821/', token: 'tok', enabled: true });
    assert.equal(cfg.baseUrl, 'http://127.0.0.1:47821');
    assert.equal(cfg.enabled, true);

    const fallback = getLocalAgentConfig();
    assert.ok(fallback.baseUrl.startsWith('http://127.0.0.1'));
  });

  it('buildDeidentifiedSisDiffSummary enforces strict allowlist and strips all PHI', () => {
    const dirtyMatch = {
      stagedDiff: {
        blocks: [{ status: 'NEW', patientName: 'Jane Doe', mrn: '123456' }],
        cases: [
          { status: 'UPDATE', patient_name: 'John Smith', dob: '1980-01-01', ssn: '123-45-6789' },
          { status: 'MATCHED', title: 'John Smith Knee Scope MRN 999888' }
        ],
        preferenceCards: [],
        billingAndClearance: [{ status: 'CONFLICT', email: 'jane@example.com' }]
      },
      summary: {
        totalExtracted: 4,
        cleanMatchCount: 2,
        exceptionCount: 1,
        highExceptionCount: 1,
        byCode: { UNMAPPED_SURGEON: 1, patientName: 'SHOULD_DROP' },
        alignmentSummary: { exactMatches: 1, fuzzyMatches: 1, note: 'DROP_NON_NUMERIC' }
      },
      rawTables: [['Jane Doe', '123456']]
    };

    const projected = buildDeidentifiedSisDiffSummary(dirtyMatch, {
      startDate: '2026-11-04',
      endDate: '2026-11-04',
      dateCount: 1,
      source: 'chrome_extension_v6_5',
      message: 'Contact jane.doe@example.com or 239-555-0199 MRN:987654 DOB: 01/02/1980 SSN 123-45-6789',
      dayResults: [{ date: '2026-11-04', kind: 'rows', rowCount: 4, rawText: 'Jane Doe' }]
    });

    const json = JSON.stringify(projected);
    for (const key of Object.keys(projected)) {
      assert.ok(SAFE_DIFF_FIELDS.includes(key), `Unexpected field in summary: ${key}`);
    }
    assert.ok(!json.includes('Jane Doe'));
    assert.ok(!json.includes('John Smith'));
    assert.ok(!json.includes('123456'));
    assert.ok(!json.includes('123-45-6789'));
    assert.ok(!json.includes('jane.doe@example.com'));
    assert.ok(!json.includes('239-555-0199'));
    assert.ok(!json.includes('SHOULD_DROP'));
    assert.ok(!json.includes('DROP_NON_NUMERIC'));
    assert.equal(projected.newCount, 1);
    assert.equal(projected.updateCount, 1);
    assert.equal(projected.matchedCount, 1);
    assert.equal(projected.conflictCount, 1);
    assert.deepEqual(projected.byCode, { UNMAPPED_SURGEON: 1 });
    assert.deepEqual(projected.alignmentSummary, { exactMatches: 1, fuzzyMatches: 1 });
  });

  it('registers 27 Assistant SHA tools including domain query engine, whole-system analyzer, optimization recommendations, KPI card inspector, email drafter, all 10 SIS tools, hidden surgeon tool, and 2 memory tools', () => {
    const names = ASSISTANT_CONTROL_TOOL_DECLARATIONS.map((d) => d.name);
    assert.equal(names.length, 27);
    assert.ok(names.includes('draft_assistant_email'));
    assert.ok(names.includes('answer_domain_question'));
    assert.ok(names.includes('analyze_entire_system'));
    assert.ok(names.includes('get_optimization_recommendations'));
    assert.ok(names.includes('inspect_kpi_card'));
    assert.ok(names.includes('manage_hidden_surgeons'));
    assert.ok(names.includes('open_sis_portal_for_date'));
    assert.ok(names.includes('check_sis_date_data'));
    assert.ok(names.includes('compare_sis_vs_asc_date'));
    assert.ok(names.includes('capture_sis_tracker'));
    assert.ok(names.includes('extract_sis_block_schedule'));
    assert.ok(names.includes('extract_sis_case_ledgers'));
    assert.ok(names.includes('get_sis_extraction_status'));
    assert.ok(names.includes('verify_surgical_cases_against_sis'));
    assert.ok(names.includes('inspect_sis_screen_visual'));
    assert.ok(names.includes('click_sis_safe_element'));
    assert.ok(names.includes('save_assistant_memory'));
    assert.ok(names.includes('manage_assistant_memory'));
  });

  it('normalizes SIS tracker keys and enforces RBAC + Zero-PHI on tracker & ledger tools', async () => {
    assert.equal(normalizeSisTrackerKey('Financial Clearance'), 'financial_clearance');
    assert.equal(normalizeSisTrackerKey('Cases to Code'), 'coding_queue');
    assert.equal(normalizeSisTrackerKey('Balance/Reconciliation'), 'reconciliation');
    assert.equal(normalizeSisTrackerKey('RCM'), 'rcm');
    assert.equal(normalizeSisTrackerKey('Remittance Posting'), 'remittance');
    assert.equal(normalizeSisTrackerKey('unknown tracker xyz'), null);
    assert.equal(VALID_SIS_TRACKERS.length, 12);
    assert.equal(VALID_TRACKERS.length, 12);
    assert.equal(normalizeTrackerKey('Charge Entry'), 'charge_queue');

    const audits = [];
    const bridge = {
      getAppViewState: () => ({ activeTab: 'sis_integration', facilityId: 'fac-1' }),
      captureSisTracker: async (tracker, { maxPages }) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        tracker,
        pagesCaptured: Math.min(2, maxPages),
        rowCount: 14,
        matchResult: {
          stagedDiff: {
            cases: [{ status: 'NEW', patientName: 'HIDDEN PATIENT', mrn: '888777' }],
            blocks: [],
            preferenceCards: [],
            billingAndClearance: []
          },
          summary: { totalExtracted: 14, cleanMatchCount: 10, exceptionCount: 4, highExceptionCount: 1, byCode: {} }
        }
      }),
      extractSisCaseLedgers: async (date) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        running: true,
        startDate: date,
        endDate: date,
        message: `Started ledger batch for ${date}.`
      }),
      getSisExtractionStatus: async ({ action }) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        running: action !== 'stop',
        done: 2,
        total: 5,
        completeCount: 2,
        pendingInvoiceCount: 0,
        needsReviewCount: 0,
        failedCount: 0,
        stopRequested: action === 'stop'
      }),
      logSisAuditEvent: async (evt) => { audits.push(evt); }
    };

    const viewerDenied = await executeAssistantControlTool(
      'capture_sis_tracker',
      { tracker: 'Financial Clearance' },
      bridge,
      { userRole: 'viewer' }
    );
    assert.equal(viewerDenied.ok, false);

    const badTracker = await executeAssistantControlTool(
      'capture_sis_tracker',
      { tracker: 'delete_all_cases' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(badTracker.ok, false);

    const captured = await executeAssistantControlTool(
      'capture_sis_tracker',
      { tracker: 'Financial Clearance', maxPages: 3 },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(captured.ok, true);
    assert.equal(captured.data.tracker, 'financial_clearance');
    assert.equal(captured.data.pagesCaptured, 2);
    assert.ok(!JSON.stringify(captured).includes('HIDDEN PATIENT'));
    assert.ok(!JSON.stringify(captured).includes('888777'));

    const started = await executeAssistantControlTool(
      'extract_sis_case_ledgers',
      { date: '2026-12-21' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(started.ok, true);
    assert.equal(started.data.running, true);

    const status = await executeAssistantControlTool(
      'get_sis_extraction_status',
      { action: 'status' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(status.ok, true);
    assert.equal(status.data.done, 2);
    assert.equal(status.data.total, 5);
    assert.equal(audits.length, 2);
  });

  it('enforces RBAC, 31-day cap, audit logging, and Zero-PHI on SIS tools', async () => {
    const audits = [];
    const bridge = {
      getAppViewState: () => ({ activeTab: 'dashboard', facilityId: 'fac-1' }),
      openSisPortalForDate: async (date) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        data: { targetDate: date, aligned: true }
      }),
      checkSisDateData: async (startDate, endDate) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        startDate,
        endDate,
        dayResults: [{ date: startDate, kind: 'rows', rowCount: 3 }]
      }),
      compareSisVsAscDate: async (startDate, endDate) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        startDate,
        endDate,
        dayResults: [{ date: startDate, kind: 'rows', rowCount: 2 }],
        matchResult: {
          stagedDiff: {
            cases: [
              { status: 'NEW', patientName: 'SECRET PATIENT' },
              { status: 'MATCHED', mrn: 'MRN99999' }
            ],
            blocks: [],
            preferenceCards: [],
            billingAndClearance: []
          },
          summary: { totalExtracted: 2, cleanMatchCount: 1, exceptionCount: 0, highExceptionCount: 0, byCode: {} }
        }
      }),
      logSisAuditEvent: async (evt) => {
        audits.push(evt);
      }
    };

    // Viewer must be denied
    const denied = await executeAssistantControlTool(
      'check_sis_date_data',
      { startDate: '2026-11-04' },
      bridge,
      { userRole: 'viewer' }
    );
    assert.equal(denied.ok, false);
    assert.match(denied.summary, /access denied/i);

    // Date span > 31 days must be rejected even for facility_admin
    const overRange = await executeAssistantControlTool(
      'compare_sis_vs_asc_date',
      { startDate: '2026-11-01', endDate: '2026-12-15' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(overRange.ok, false);
    assert.match(overRange.summary, /31-day/i);

    // Valid compare returns Zero-PHI summary and records audit
    const cmp = await executeAssistantControlTool(
      'compare_sis_vs_asc_date',
      { startDate: '2026-11-04', endDate: '2026-11-04' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(cmp.ok, true);
    assert.equal(cmp.data.newCount, 1);
    assert.equal(cmp.data.matchedCount, 1);
    assert.ok(!JSON.stringify(cmp).includes('SECRET PATIENT'));
    assert.ok(!JSON.stringify(cmp).includes('MRN99999'));
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'ASSISTANT_COMPARE_SIS_DATE');
  });

  it('validates local Playwright agent pure helpers & SHA-256 6.0-batch envelope', () => {
    assert.equal(validateSisOrigin('https://demo.siscomplete.cloud/schedule'), 'https://demo.siscomplete.cloud');
    assert.throws(() => validateSisOrigin('http://demo.siscomplete.cloud'));
    assert.throws(() => validateSisOrigin('https://evil.example.com'));

    assert.equal(validateLoopbackHost('127.0.0.1'), '127.0.0.1');
    assert.equal(validateLoopbackHost('localhost'), 'localhost');
    assert.throws(() => validateLoopbackHost('0.0.0.0'));

    assert.equal(isOriginAllowed('http://localhost:5173', ['http://localhost:5173']), true);
    assert.equal(isOriginAllowed('*', ['*']), false);
    assert.equal(isOriginAllowed('https://evil.example.com', ['http://localhost:5173']), false);

    assert.equal(expandIsoDateRange('2026-11-01', '2026-11-03').length, 3);
    assert.equal(expandIsoDateRange('2026-12-01', '2026-12-31').length, 31);
    assert.throws(() => expandIsoDateRange('2026-12-01', '2027-01-01'));

    const env = buildStagingBatchEnvelope({
      connectorId: '11111111-1111-1111-1111-111111111111',
      facilityId: '22222222-2222-2222-2222-222222222222',
      facilityDisplayName: 'Test ASC',
      startDate: '2026-11-04',
      endDate: '2026-11-04',
      dayResults: [{ date: '2026-11-04', kind: 'rows', rowCount: 1 }],
      cases: [{ date: '2026-11-04', title: 'Sample Case', appointmentId: 'evt-1' }]
    });
    assert.equal(env.schema_version, '6.0-batch');
    assert.equal(env.status, 'PARTIAL_UNCERTIFIED');
    assert.match(env.sha256, /^[a-f0-9]{64}$/);
    const { sha256, ...rest } = env;
    const recomputed = crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex');
    assert.equal(sha256, recomputed);
  });

  it('static security checks on extensions and Edge Function CORS', () => {
    const v1Manifest = fs.readFileSync(path.join(ROOT, 'chrome-extension/manifest.json'), 'utf8');
    const v1Popup = fs.readFileSync(path.join(ROOT, 'chrome-extension/popup.js'), 'utf8');
    const v1Bridge = fs.readFileSync(path.join(ROOT, 'chrome-extension/asc_bridge.js'), 'utf8');
    const v65Dir = path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix');
    const v65Manifest = fs.readFileSync(path.join(v65Dir, 'manifest.json'), 'utf8');
    const v65Bridge = fs.readFileSync(path.join(v65Dir, 'asc_bridge.js'), 'utf8');
    const v65Worker = fs.readFileSync(path.join(v65Dir, 'sha-bridge-worker.js'), 'utf8');
    const v65Entry = fs.readFileSync(path.join(v65Dir, 'unified-worker.js'), 'utf8');
    const edgeCors = fs.readFileSync(path.join(ROOT, 'supabase/functions/ingest-sis-staging/index.ts'), 'utf8');

    // No wildcard vercel origins anywhere
    assert.ok(!v1Manifest.includes('*.vercel.app'));
    assert.ok(!v1Popup.includes('*.vercel.app'));
    assert.ok(!v65Manifest.includes('*.vercel.app'));

    // Sender & source validation enforced in both bridges
    assert.ok(v1Bridge.includes('sender?.id !== chrome.runtime.id'));
    assert.ok(v1Bridge.includes('event.source !== window'));
    assert.ok(v65Bridge.includes('sender?.id !== chrome.runtime.id'));
    assert.ok(v65Bridge.includes('event.source !== window'));

    // v6.5 worker is classic MV3 script (no ES import/export) and loaded in unified-worker.js
    assert.ok(!/^\s*(import|export)\s/m.test(v65Worker));
    assert.ok(v65Entry.includes('sha-bridge-worker.js'));
    assert.ok(v65Worker.includes('detectSisAuthGate'));
    assert.ok(v65Worker.includes('CAPTURE_TRACKER'));
    assert.ok(v65Worker.includes('START_LEDGER_BATCH'));
    assert.ok(v65Worker.includes('GET_LEDGER_BATCH_STATUS'));
    assert.ok(v65Worker.includes('STOP_LEDGER_BATCH'));
    assert.ok(v65Bridge.includes('CAPTURE_TRACKER'));
    assert.ok(v65Bridge.includes('START_LEDGER_BATCH'));

    // Edge Function restricts chrome-extension origins via ALLOWED_EXTENSION_IDS
    assert.ok(edgeCors.includes('ALLOWED_EXTENSION_IDS'));
    assert.ok(!edgeCors.includes("Access-Control-Allow-Origin', '*'"));
  });

  it('verifies Assistant SHA audit allowlist, Gemini 503 follow-up cooldown, and cross-tab audio lock', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    const chatbotSrc = fs.readFileSync(path.join(ROOT, 'src/components/Chatbot.jsx'), 'utf8');
    const geminiSrc = fs.readFileSync(path.join(ROOT, 'src/lib/gemini.js'), 'utf8');

    // App.jsx logSisAuditEvent must use authorized fn_log_manual_audit_event action/source
    const auditIdx = appSrc.indexOf('logSisAuditEvent:');
    assert.ok(auditIdx > -1, 'Expected logSisAuditEvent in App.jsx');
    const auditBlock = appSrc.slice(auditIdx, auditIdx + 550);
    assert.ok(auditBlock.includes("action: 'AI_ANALYSIS'"), 'Expected action: AI_ANALYSIS');
    assert.ok(auditBlock.includes("source: 'AI_AGENT'"), 'Expected source: AI_AGENT');
    assert.ok(!auditBlock.includes("source: 'ASSISTANT_SHA'"), 'Unauthorized source ASSISTANT_SHA must be removed');

    // Chatbot.jsx must prevent simultaneous voices across tabs via BroadcastChannel
    assert.ok(
      chatbotSrc.includes("BroadcastChannel('asc_assistant_sha_audio_lock')"),
      'Expected cross-tab audio lock BroadcastChannel in Chatbot.jsx'
    );
    assert.ok(chatbotSrc.includes('claimExclusiveAudio()'), 'Expected claimExclusiveAudio() calls');

    // gemini.js must put failed tool follow-up model into cooldown instead of pinning it
    const followUpIdx = geminiSrc.indexOf('catch (followUpErr)');
    assert.ok(followUpIdx > -1, 'Expected catch (followUpErr) in gemini.js');
    const followUpBlock = geminiSrc.slice(followUpIdx, followUpIdx + 1800);
    assert.ok(
      followUpBlock.includes('failedModelUntil.set(modelName'),
      'Expected failed follow-up model to be placed into cooldown'
    );
    assert.ok(
      followUpBlock.includes('createModelInstance(apiKey, backupModel, null)'),
      'Expected synthesis-only backup call with tools=null'
    );
    assert.ok(
      geminiSrc.indexOf('if (name === "gemini-3.1-flash-lite") return 1;') > -1,
      'Expected gemini-3.1-flash-lite ranked #1 ahead of slower/deprecated models'
    );

    const liveSrc = fs.readFileSync(path.join(ROOT, 'src/lib/geminiLiveAudio.js'), 'utf8');
    assert.ok(liveSrc.includes('if (closed || ws !== socket) return;'), 'Expected ghost WebSocket guard');
    assert.ok(liveSrc.includes('activeToolCalls > 0'), 'Expected activeToolCalls mic pause guard');
    assert.ok(chatbotSrc.includes('triggerBrowserFallback'), 'Expected single-shot TTS fallback guard');
  });

  it('hardens Schedule Grid date-heading detection across batch.js, ledger-cloud.js, and agent-core.mjs', () => {
    const v65Dir = path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix');
    const batchSrc = fs.readFileSync(path.join(v65Dir, 'batch.js'), 'utf8');
    const ledgerSrc = fs.readFileSync(path.join(v65Dir, 'ledger-cloud.js'), 'utf8');
    const agentSrc = fs.readFileSync(path.join(ROOT, 'scripts/sis-chrome-agent/agent-core.mjs'), 'utf8');

    for (const [label, src] of [['batch.js', batchSrc], ['ledger-cloud.js', ledgerSrc], ['agent-core.mjs', agentSrc]]) {
      assert.ok(src.includes('#crDatePicker .date-picker-display'), `${label} must check #crDatePicker .date-picker-display`);
      assert.ok(src.includes('.fc-toolbar-title'), `${label} must include .fc-toolbar-title fallback`);
      assert.ok(src.includes('[class*="date-picker-display"]'), `${label} must include [class*="date-picker-display"] fallback`);
      assert.ok(src.includes('Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec'), `${label} must support abbreviated month names`);
      assert.ok(src.includes('(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})'), `${label} must support MM/DD/YYYY dates`);
    }

    // Verify canonical date formatting against normalizeSISDate() in ledger-cloud.js
    const normMatch = ledgerSrc.match(/function normalizeSISDate\(value\)\{[\s\S]*?\n\}/);
    assert.ok(normMatch, 'Expected normalizeSISDate in ledger-cloud.js');
    const normalizeSISDate = new Function(`${normMatch[0]}; return normalizeSISDate;`)();

    const dateFromGridMatch = batchSrc.match(/function dateFromGrid\(\)\{[\s\S]*?\n\}/);
    assert.ok(dateFromGridMatch, 'Expected dateFromGrid in batch.js');

    const runDateFromGrid = (headingText, selector = '#crDatePicker .date-picker-display') => {
      const mockEl = { innerText: headingText, textContent: headingText, value: '', getAttribute: () => '' };
      const mockDoc = {
        querySelectorAll: (sel) => (sel === selector ? [mockEl] : [])
      };
      return new Function('document', `${dateFromGridMatch[0]}; return dateFromGrid();`)(mockDoc);
    };

    const samples = [
      ['Friday (December 18, 2026)', '2026-12-18'],
      ['Monday, December 21, 2026', '2026-12-21'],
      ['Dec 21, 2026', '2026-12-21'],
      ['12/21/2026', '2026-12-21'],
      ['2026-12-21', '2026-12-21']
    ];
    for (const [text, expectedIso] of samples) {
      const parsed = runDateFromGrid(text);
      assert.ok(parsed, `Failed to parse heading: ${text}`);
      assert.equal(normalizeSISDate(parsed.label), expectedIso, `Canonical label mismatch for ${text}: ${parsed.label}`);
    }
  });

  it('Phase 2: parses Schedule Grid, plural Patient Ledger charges/adjustments, rawTables, 4-tier matching, $0 fill non-conflict, and Zero-PHI verificationReport', () => {
    // 1. Schedule Grid title + orRoom + mrn parsing
    const gridParsed = parseSisCompleteRawPayload({
      source: 'sis_unified_v6_5_extension',
      cases: [{
        date: '2026-12-21',
        orRoom: 'OR 2',
        startTime: '08:00',
        title: 'Doe, Jane 55 Yrs | Knee Arthroscopy | Dr. Smith | 998877'
      }]
    });
    assert.equal(gridParsed.cases.length, 1);
    assert.equal(gridParsed.cases[0].orRoom, 'OR 2');
    assert.equal(gridParsed.cases[0].mrn, '998877');
    assert.ok(gridParsed.cases[0].surgeonName.includes('Smith'));

    // 2. Patient Ledger v6.5 plural charges/adjustments/dxCode/deposit under `cases` OR `records`
    const ledgerParsed = parseSisCompleteRawPayload({
      source: 'sis_unified_v6_5_ledger_batch',
      dateLabel: 'Monday (December 21, 2026)',
      cases: [{
        mrn: '998877',
        caseId: 'SIS-7001',
        status: 'COMPLETE',
        caseDetails: {
          patientName: 'SECRET JANE DOE',
          physician: 'Dr. Smith',
          procedure: 'Knee Arthroscopy',
          orRoom: 'OR 2',
          startTime: '08:00',
          durationMinutes: 90,
          primaryInsurance: 'Aetna Commercial',
          deposit: '250.00'
        },
        invoice: {
          patientName: 'SECRET JANE DOE',
          mrn: '998877',
          invoiceDate: '2026-12-21',
          transactions: [
            { date: '2026-12-21', description: 'CPT 29881 Knee Scope', dxCode: 'M23.201', charges: '3500.00', adjustments: '0' },
            { date: '2026-12-22', description: 'Aetna Insurance Payment ERA', charges: '0', adjustments: '-1200.00' },
            { date: '2026-12-22', description: 'Contractual Adj CO-45', charges: '0', adjustments: '-800.00' }
          ],
          totals: { insuranceDue: '1250.00', patientDue: '250.00', totalBalance: '1500.00' }
        }
      }]
    });
    assert.equal(ledgerParsed.cases.length, 1);
    const lc = ledgerParsed.cases[0];
    assert.equal(lc.date, '2026-12-21');
    assert.equal(lc.billedAmount, 3500);
    assert.equal(lc.insurancePaid, 1200);
    assert.equal(lc.writeOff, 800);
    assert.equal(lc.patientPrepayment, 250);
    assert.ok(lc.cptCodes.includes('29881'));
    assert.equal(lc.preOpDiagnosis, 'M23.201');

    // 3. rawTables 2D array fallback
    const rawTblParsed = parseSisCompleteRawPayload({
      source: 'sis_unified_v6_5_tracker',
      tracker: 'block_schedule',
      rawTables: [{
        headers: ['Room', 'Surgeon', 'Day', 'Start', 'End'],
        rows: [['OR 1', 'Dr. Smith', 'Monday', '07:00', '15:00']]
      }]
    });
    assert.ok(rawTblParsed.blocks.length + rawTblParsed.cases.length >= 1);

    // 4. 4-tier matching catches OR room & duration mismatch via local MRN/patient AND $0 -> $1200 is NOT a FIELD_CONFLICT
    const match = runAutoMatchOnStagedPayload(
      {
        source: 'sis_unified_v6_5_ledger_batch',
        dateLabel: 'Monday (December 21, 2026)',
        records: [{
          dayISO: '2026-12-21',
          mrn: '998877',
          caseId: 'SIS-7001',
          status: 'COMPLETE',
          caseDetails: {
            patientName: 'SECRET JANE DOE',
            physician: 'Dr. Smith',
            procedure: 'Knee Arthroscopy',
            orRoom: 'OR 2',
            startTime: '08:00',
            durationMinutes: 90,
            primaryInsurance: 'Aetna Commercial'
          },
          invoice: {
            patientName: 'SECRET JANE DOE',
            mrn: '998877',
            transactions: [
              { date: '2026-12-21', description: 'CPT 29881', charges: '3500.00' },
              { date: '2026-12-22', description: 'Aetna Payment ERA', adjustments: '-1200.00' }
            ],
            totals: { insuranceDue: '0', patientDue: '0', totalBalance: '0' }
          }
        }]
      },
      {
        surgeries: [{
          id: 412,
          date: '2026-12-21',
          or_room: 1,
          surgeon_id: 7,
          doctor_name: 'Dr. Smith',
          patient_id: 55,
          patients: { id: 55, name: 'SECRET JANE DOE', mrn: '998877' },
          start_time: '08:00',
          duration_minutes: 60,
          billed_amount: 0,
          insurance_paid: 0,
          cpt_codes: ['29881']
        }],
        operatingRooms: [{ id: 'r1', room_number: 1, room_name: 'OR 1' }, { id: 'r2', room_number: 2, room_name: 'OR 2' }],
        surgeons: [{ id: 7, firstname: 'John', lastname: 'Smith', name: 'Dr. Smith' }],
        payers: [{ id: 'p1', name: 'Aetna Commercial' }],
        patients: [{ id: 55, name: 'SECRET JANE DOE', mrn: '998877' }],
        dateRange: { startDate: '2026-12-21', endDate: '2026-12-21' }
      }
    );

    assert.equal(match.stagedDiff.cases.length, 1);
    assert.equal(match.stagedDiff.cases[0].matchMethod, 'PATIENT_DATE_SURGEON');
    assert.equal(match.stagedDiff.cases[0].patientLinkStatus, 'MATCHED');
    assert.equal(match.stagedDiff.cases[0].matchedExistingId, 412);
    const finConflictExcs = match.exceptions.filter((e) => e.exceptionCode === 'FIELD_CONFLICT');
    assert.equal(finConflictExcs.length, 0, 'Filling $0 -> $3500/$1200 must NOT raise false HIGH FIELD_CONFLICT');

    // 5. Empty date window guard (must NOT return entire DB as MISSING_IN_SIS)
    const emptyMatch = runAutoMatchOnStagedPayload(
      { source: 'sis_unified_v6_5_extension', cases: [] },
      { surgeries: [{ id: 999, date: '2025-01-01', doctor_name: 'Dr. Old' }] }
    );
    assert.equal(emptyMatch.stagedDiff.missingInSis.length, 0);

    // 6. Zero-PHI verificationReport (adversarial leak check)
    const report = buildDeidentifiedVerificationReport(match, {
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      sourcesChecked: ['schedule_grid', 'case_ledger']
    });
    assert.equal(report.verdict, 'DISCREPANCIES_FOUND');
    assert.equal(report.totals.fieldMismatchCount, 1);
    assert.equal(report.caseFindings[0].patientLinkStatus, 'MATCHED');
    assert.ok(report.caseFindings[0].fieldDiffs.some((d) => d.field === 'or_room'));
    assert.ok(report.caseFindings[0].fieldDiffs.some((d) => d.field === 'duration_minutes'));
    const reportJson = JSON.stringify(report);
    assert.ok(!reportJson.includes('SECRET JANE DOE'), 'Patient name MUST NEVER leak into verificationReport');
    assert.ok(!reportJson.includes('998877'), 'MRN MUST NEVER leak into verificationReport');
  });

  it('Option A Vision: enforces RBAC, hard-blocks write clicks, scrubs visualSnapshot PHI, and strips _visionImage from JSON tool responses', async () => {
    // 1. stripVisionImageFromToolResult separates valid redacted image and rejects bad mime types
    const { cleanResult, visionImage } = stripVisionImageFromToolResult({
      ok: true,
      summary: 'Inspected',
      _visionImage: { mimeType: 'image/jpeg', data: 'QUJDRA==' }
    });
    assert.equal('_visionImage' in cleanResult, false);
    assert.deepEqual(visionImage, { mimeType: 'image/jpeg', data: 'QUJDRA==' });

    const rejectedImg = stripVisionImageFromToolResult({
      ok: true,
      _visionImage: { mimeType: 'image/svg+xml', data: '<svg></svg>' }
    });
    assert.equal(rejectedImg.visionImage, null);

    // 2. sanitizeVisualSnapshot strips PHI, rawTables, rows, phiMaskRects, and forbidden click controls
    const snap = sanitizeVisualSnapshot({
      routePath: '/continuumnaples/Gemini/cases/987654',
      activeHeading: 'Schedule Grid jane.doe@example.com 239-555-0199',
      dateIso: '2026-12-21',
      activeTabs: ['Overview', 'SSN 123-45-6789'],
      openModals: ['Patient Summary'],
      tableSummaries: [{ headers: ['Room', 'Status'], rowCount: 6, rows: [['SECRET PATIENT']] }],
      rawTables: [['SECRET PATIENT']],
      phiMaskRects: [{ x: 1, y: 2, w: 3, h: 4 }],
      safeElements: [
        { refId: 1, role: 'link', label: 'Financial Clearance', region: 'sidebar' },
        { refId: 2, role: 'button', label: 'Create a Case', region: 'main' },
        { refId: 3, role: 'button', label: 'Delete', region: 'main' },
        { refId: 4, role: 'button', label: 'Save Changes', region: 'modal' }
      ],
      redactedImageAttached: true,
      redactedBoxCount: 9
    });
    const snapJson = JSON.stringify(snap);
    assert.ok(!snapJson.includes('987654'));
    assert.ok(!snapJson.includes('jane.doe@example.com'));
    assert.ok(!snapJson.includes('239-555-0199'));
    assert.ok(!snapJson.includes('123-45-6789'));
    assert.ok(!snapJson.includes('SECRET PATIENT'));
    assert.ok(!snapJson.includes('phiMaskRects'));
    assert.ok(!snapJson.includes('rawTables'));
    assert.equal(snap.safeElements.length, 1);
    assert.equal(snap.safeElements[0].label, 'Financial Clearance');

    // 3. Tool execution: RBAC, forbidden-click blocking, and Zero-PHI audit logging (no image bytes)
    const audits = [];
    const bridge = {
      getAppViewState: () => ({ activeTab: 'sis_integration', facilityId: 'fac-1' }),
      inspectSisScreenVisual: async () => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        visualSnapshot: snap,
        redactedImage: { mimeType: 'image/jpeg', data: 'QUJDRA==', redactedBoxCount: 9 }
      }),
      clickSisSafeElement: async (refId) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        clickedRefId: refId,
        clickedLabel: 'Financial Clearance',
        visualSnapshot: { ...snap, clickedRefId: refId, clickedLabel: 'Financial Clearance' }
      }),
      logSisAuditEvent: async (evt) => { audits.push(evt); }
    };

    const viewerInspect = await executeAssistantControlTool(
      'inspect_sis_screen_visual',
      {},
      bridge,
      { userRole: 'viewer' }
    );
    assert.equal(viewerInspect.ok, false);

    const viewerClick = await executeAssistantControlTool(
      'click_sis_safe_element',
      { refId: 1 },
      bridge,
      { userRole: 'viewer' }
    );
    assert.equal(viewerClick.ok, false);

    for (const badLabel of ['Create a Case', 'Save', 'Delete', 'Submit', 'Post', 'Logout', 'Charge']) {
      const blocked = await executeAssistantControlTool(
        'click_sis_safe_element',
        { refId: 2, labelHint: badLabel },
        bridge,
        { userRole: 'facility_admin' }
      );
      assert.equal(blocked.ok, false, `Expected ${badLabel} to be blocked`);
      assert.equal(blocked.actionBadge, 'Blocked (Read-Only)');
    }

    const inspectOk = await executeAssistantControlTool(
      'inspect_sis_screen_visual',
      { includeRedactedScreenshot: true },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(inspectOk.ok, true);
    assert.deepEqual(inspectOk._visionImage, { mimeType: 'image/jpeg', data: 'QUJDRA==' });
    assert.ok(!JSON.stringify(inspectOk.data).includes('QUJDRA=='));
    assert.ok(!JSON.stringify(audits).includes('QUJDRA=='));

    const clickOk = await executeAssistantControlTool(
      'click_sis_safe_element',
      { refId: 1, labelHint: 'Financial Clearance' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(clickOk.ok, true);
    assert.equal(clickOk.actionBadge, 'Clicked [1]');

    // 4. Static checks on v6.5 extension fail-closed redaction & capabilities
    const v65Dir = path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix');
    const v65Bridge = fs.readFileSync(path.join(v65Dir, 'asc_bridge.js'), 'utf8');
    const v65Worker = fs.readFileSync(path.join(v65Dir, 'sha-bridge-worker.js'), 'utf8');
    assert.ok(v65Bridge.includes('INSPECT_SIS_VISUAL'));
    assert.ok(v65Bridge.includes('CLICK_SIS_ELEMENT'));
    assert.ok(v65Worker.includes('SHA_FORBIDDEN_CLICK_PATTERN'));
    assert.ok(v65Worker.includes('OffscreenCanvas'));
    assert.ok(v65Worker.includes('phiMaskRects'));
    assert.ok(v65Worker.includes('PHI REDACTED'));
    assert.ok(v65Worker.includes('INSPECT_SIS_VISUAL'));
    assert.ok(v65Worker.includes('CLICK_SIS_ELEMENT'));
    assert.ok(!/^\s*(import|export)\s/m.test(v65Worker));
    assert.ok(!v65Worker.includes('String.fromCharCode(...'));

    // 5. Fast-path PING handshake must never block on executeScript unless deep===true
    assert.ok(EXTENSION_PING_TIMEOUT_MS >= 3000);
    assert.ok(v65Worker.includes('async function shaHandlePing(payload)'));
    assert.ok(v65Worker.includes('payload?.deep === true'));
    assert.ok(v65Bridge.includes('const payload = msg.payload && typeof msg.payload'));

    // 6. Visual Surgery Schedule, surgery_card, date_nav, facesheet_open, and Zero-PHI Case Details extraction
    assert.ok(v65Worker.includes('surgery_card'));
    assert.ok(v65Worker.includes('facesheet_open'));
    assert.ok(v65Worker.includes('date_nav'));
    assert.ok(v65Worker.includes('shaExtractOpenCaseDetails'));
    assert.ok(v65Worker.includes('shaBuildVisualExtraction'));
    assert.ok(v65Worker.includes('#crIconLeft'));
    assert.ok(v65Worker.includes('#crIconAddDay'));

    const schedSnap = sanitizeVisualSnapshot({
      routePath: '/continuumnaples/Gemini/',
      dateIso: '2026-12-21',
      scheduleGridSummary: { dateIso: '2026-12-21', surgeryCardCount: 4, rooms: ['OR 1', 'OR 2'] },
      extractedCaseSummary: {
        date: '2026-12-21',
        orRoom: 'OR 2',
        startTime: '08:00',
        durationMinutes: 90,
        orTimeBooked: '1HR 30MINS',
        surgeon: 'Dr. Smith',
        procedure: 'Knee Arthroscopy',
        anesthesia: 'General',
        primaryInsurance: 'Aetna Commercial',
        deposit: '$250.00',
        caseStatus: 'Scheduled',
        patientName: 'MUST_STRIP_PATIENT',
        mrn: 'MUST_STRIP_MRN',
        dob: '1980-01-01',
        email: 'secret@example.com',
        phone: '239-555-0199',
        hasPatientName: true,
        hasMrn: true,
        facesheetAvailable: true
      },
      safeElements: [
        { refId: 5, role: 'surgery_card', label: 'Surgery Card #1 (OR 1, 08:00)', region: 'schedule_grid', kind: 'surgery_card' }
      ]
    });
    const schedJson = JSON.stringify(schedSnap);
    assert.equal(schedSnap.scheduleGridSummary.surgeryCardCount, 4);
    assert.equal(schedSnap.extractedCaseSummary.orRoom, 'OR 2');
    assert.equal(schedSnap.extractedCaseSummary.hasPatientName, true);
    assert.equal(schedSnap.safeElements[0].kind, 'surgery_card');
    assert.ok(!schedJson.includes('MUST_STRIP_PATIENT'));
    assert.ok(!schedJson.includes('MUST_STRIP_MRN'));
    assert.ok(!schedJson.includes('1980-01-01'));
    assert.ok(!schedJson.includes('secret@example.com'));
    assert.ok(!schedJson.includes('239-555-0199'));

    const cardClickBridge = {
      getAppViewState: () => ({ activeTab: 'sis_integration', facilityId: 'fac-1' }),
      inspectSisScreenVisual: async ({ extractVisibleData }) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        extractionKind: extractVisibleData ? 'schedule_grid' : null,
        rowCount: extractVisibleData ? 4 : 0,
        visualSnapshot: schedSnap
      }),
      clickSisSafeElement: async (refId) => ({
        ok: true,
        source: 'chrome_extension_v6_5',
        clickedRefId: refId,
        clickedLabel: 'Surgery Card #1 (OR 1, 08:00)',
        extractionKind: 'case_details',
        rowCount: 1,
        visualSnapshot: { ...schedSnap, clickedRefId: refId, clickedLabel: 'Surgery Card #1 (OR 1, 08:00)' }
      }),
      logSisAuditEvent: async () => {}
    };

    const inspectExtract = await executeAssistantControlTool(
      'inspect_sis_screen_visual',
      { extractVisibleData: true },
      cardClickBridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(inspectExtract.ok, true);
    assert.match(inspectExtract.summary, /4 surgery card/i);
    assert.match(inspectExtract.summary, /extracted 4 row/i);

    const cardClick = await executeAssistantControlTool(
      'click_sis_safe_element',
      { refId: 5, labelHint: 'Surgery Card #1 (OR 1, 08:00)' },
      cardClickBridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(cardClick.ok, true);
    assert.match(cardClick.summary, /Case Details \(Zero-PHI\)/);
    assert.match(cardClick.summary, /Knee Arthroscopy/);
  });

  it('ignores legacy v1.0 untagged PONG race and succeeds with v6.5 bridge', async () => {
    const v65BridgeSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/asc_bridge.js'),
      'utf8'
    );
    const v1BridgeSrc = fs.readFileSync(path.join(ROOT, 'chrome-extension/asc_bridge.js'), 'utf8');
    assert.ok(v65BridgeSrc.includes("bridgeKind: 'v6_5_unified'"));
    assert.ok(v65BridgeSrc.includes('ascSisBridgeVersion'));
    assert.ok(v65BridgeSrc.includes('BRIDGE_TOKEN'));
    assert.ok(v65BridgeSrc.includes('ascSisBridgeToken'));
    assert.ok(v65BridgeSrc.includes('receiving end does not exist|message port closed'));
    assert.ok(v1BridgeSrc.includes('if (event.data.requestId) return;'));
    const v65WorkerSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js'),
      'utf8'
    );
    const v65ManifestSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/manifest.json'),
      'utf8'
    );
    assert.ok(v65WorkerSrc.includes('shaReinjectAscBridgeIntoOpenTabs'));
    assert.ok(v65WorkerSrc.includes('REINJECT_ASC_BRIDGE'));
    const v65PopupHtml = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/popup.html'),
      'utf8'
    );
    assert.ok(v65PopupHtml.includes('sha-popup-status.js'));
    assert.ok(v65PopupHtml.includes('6.5.1'));
    assert.equal(JSON.parse(v65ManifestSrc).version, '6.5.1');
    assert.ok(v65WorkerSrc.includes('sis-desktop-sidebar div.desktop-nav-button'));
    assert.ok(v65WorkerSrc.includes('cardIndex'));
    assert.ok(v65WorkerSrc.includes('elementId'));
    assert.ok(v65WorkerSrc.includes('allTables'));
    assert.ok(v65WorkerSrc.includes('.mat-tab-label'));
    const agentSrc = fs.readFileSync(path.join(ROOT, 'scripts/sis-chrome-agent/agent-core.mjs'), 'utf8');
    assert.ok(agentSrc.includes('sis-desktop-sidebar div.desktop-nav-button'));
    assert.ok(!v65ManifestSrc.includes('<all_urls>'));
    assert.ok(!v65ManifestSrc.includes('*.vercel.app'));

    const origWindow = globalThis.window;
    const listeners = new Set();
    const mockOrigin = 'http://localhost:4173';
    const mockWindow = {
      location: { origin: mockOrigin },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: (type, fn) => { if (type === 'message') listeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === 'message') listeners.delete(fn); },
      postMessage: (msg, origin) => {
        if (msg?.type === 'ASC_SIS_EXTENSION_PING') {
          // 1. Legacy v1.0 untagged PONG fires synchronously FIRST
          for (const fn of [...listeners]) {
            fn({ source: mockWindow, origin, data: { type: 'ASC_SIS_EXTENSION_PONG', version: '1.0.0' } });
          }
          // 2. Real v6.5 PONG arrives 15ms later with matching requestId
          setTimeout(() => {
            for (const fn of [...listeners]) {
              fn({
                source: mockWindow,
                origin,
                data: {
                  type: 'ASC_SIS_EXTENSION_PONG',
                  requestId: msg.requestId,
                  bridgeKind: 'v6_5_unified',
                  version: '6.5.0',
                  ok: true,
                  capabilities: ['PING', 'INSPECT_SIS_VISUAL', 'CLICK_SIS_ELEMENT']
                }
              });
            }
          }, 15);
        } else if (msg?.type === 'ASC_SIS_TOOL_REQUEST' && msg?.action === 'INSPECT_SIS_VISUAL') {
          setTimeout(() => {
            for (const fn of [...listeners]) {
              fn({
                source: mockWindow,
                origin,
                data: {
                  type: 'ASC_SIS_TOOL_RESPONSE',
                  requestId: msg.requestId,
                  bridgeKind: 'v6_5_unified',
                  action: 'INSPECT_SIS_VISUAL',
                  ok: true,
                  data: { routePath: '/continuumnaples/Gemini/', safeElements: [] }
                }
              });
            }
          }, 10);
        }
      }
    };

    globalThis.window = mockWindow;
    try {
      const res = await requestSisVisualInspection({ includeScreenshot: false, timeoutMs: 1000 });
      assert.equal(res.ok, true);
      assert.equal(res.source, 'chrome_extension_v6_5');
    } finally {
      globalThis.window = origWindow;
    }
  });

  it('supports SIS Block Schedule day/week/month ranges (max 31 days) and enforces Tool #21', async () => {
    assert.equal(MAX_BLOCK_SCHEDULE_DAYS, 31);
    assert.equal(ASSISTANT_CONTROL_TOOL_DECLARATIONS.length, 27);
    assert.ok(ASSISTANT_CONTROL_TOOL_DECLARATIONS.some((d) => d.name === 'extract_sis_block_schedule'));

    // Day
    const day = normalizeSisBlockDateRange({ period: 'day', date: '2026-12-01' });
    assert.equal(day.ok, true);
    assert.equal(day.startDate, '2026-12-01');
    assert.equal(day.endDate, '2026-12-01');
    assert.equal(day.dateCount, 1);

    // Week (Tue 2026-12-01 -> Mon 2026-11-30 .. Sun 2026-12-06)
    const week = normalizeSisBlockDateRange({ period: 'week', date: '2026-12-01' });
    assert.equal(week.ok, true);
    assert.equal(week.startDate, '2026-11-30');
    assert.equal(week.endDate, '2026-12-06');
    assert.equal(week.dateCount, 7);

    // Month (Feb 28, Nov 30, Dec 31)
    const feb = normalizeSisBlockDateRange({ period: 'month', year: 2026, month: 2 });
    assert.equal(feb.ok, true);
    assert.equal(feb.startDate, '2026-02-01');
    assert.equal(feb.endDate, '2026-02-28');
    assert.equal(feb.dateCount, 28);

    const nov = normalizeSisBlockDateRange({ period: 'month', year: 2026, month: 11 });
    assert.equal(nov.dateCount, 30);

    const dec = normalizeSisBlockDateRange({ period: 'month', year: 2026, month: 12 });
    assert.equal(dec.startDate, '2026-12-01');
    assert.equal(dec.endDate, '2026-12-31');
    assert.equal(dec.dateCount, 31);

    // >31 days rejected
    const tooLong = normalizeSisBlockDateRange({ startDate: '2026-12-01', endDate: '2027-01-01' });
    assert.equal(tooLong.ok, false);
    assert.match(tooLong.error, /31-day limit/);

    // Extension & Playwright static parity checks
    const v65BridgeSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/asc_bridge.js'),
      'utf8'
    );
    const v65WorkerSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js'),
      'utf8'
    );
    const agentSrc = fs.readFileSync(path.join(ROOT, 'scripts/sis-chrome-agent/agent-core.mjs'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(ROOT, 'scripts/sis-chrome-agent/server.mjs'), 'utf8');
    assert.ok(v65BridgeSrc.includes('EXTRACT_BLOCK_SCHEDULE'));
    assert.ok(v65WorkerSrc.includes('shaProbeBlockSchedule'));
    assert.ok(v65WorkerSrc.includes('shaHandleExtractBlockSchedule'));
    assert.ok(v65WorkerSrc.includes('.fc-timegrid-slot-lane[data-time]'));
    assert.ok(v65WorkerSrc.includes("case 'EXTRACT_BLOCK_SCHEDULE'"));
    assert.ok(agentSrc.includes('extractSisBlockScheduleWithPlaywright'));
    assert.ok(serverSrc.includes('/api/sis/extract-block-schedule'));

    // RBAC check on Tool #21
    const denied = await executeAssistantControlTool(
      'extract_sis_block_schedule',
      { period: 'month', year: 2026, month: 12 },
      {},
      { userRole: 'viewer', facilityId: 'fac-1' }
    );
    assert.equal(denied.ok, false);
    assert.equal(denied.actionBadge, 'Access Denied');

    // Allowed admin call returns deidentified blockScheduleSummary
    const adminRes = await executeAssistantControlTool(
      'extract_sis_block_schedule',
      { period: 'month', year: 2026, month: 12 },
      {
        extractSisBlockSchedule: async (args) => ({
          ok: true,
          source: 'chrome_extension_v6_5',
          startDate: args.startDate,
          endDate: args.endDate,
          dayResults: [{ date: '2026-12-01', kind: 'blocks', rowCount: 3 }],
          message: 'Extracted 3 surgeon blocks.',
          matchResult: {
            stagedDiff: {
              blocks: [
                { stagingId: 'b1', status: 'NEW', resolvedSurgeonName: 'Andrea Basile', raw: { roomName: 'OR 1', ownerName: 'BASILE' } },
                { stagingId: 'b2', status: 'UPDATE', resolvedSurgeonName: 'Christie McGee', raw: { roomName: 'OR 4', ownerName: 'McGee' } },
                { stagingId: 'b3', status: 'NEW', resolvedSurgeonName: '', raw: { roomName: 'OR 2', ownerName: 'UNKNOWN' } }
              ]
            }
          }
        })
      },
      { userRole: 'facility_admin', facilityId: 'fac-1' }
    );
    assert.equal(adminRes.ok, true);
    assert.equal(adminRes.data.blockScheduleSummary.totalBlocks, 3);
    assert.equal(adminRes.data.blockScheduleSummary.matchedSurgeonBlocks, 2);
    assert.equal(adminRes.data.blockScheduleSummary.unmatchedSurgeonBlocks, 1);
    assert.equal(adminRes.data.blockScheduleSummary.readyForOneClickLoad, true);
  });

  it('matches SIS Block Schedule surnames uniquely, deduplicates against canonical names, and commits canonical provider_name', async () => {
    const surgeons = [
      { id: 1, firstname: 'Andrea', lastname: 'Basile' },
      { id: 2, firstname: 'Christie', lastname: 'McGee' },
      { id: 3, firstname: 'Daniel', lastname: 'Lee' },
      { id: 4, firstname: 'John', lastname: 'Smith' },
      { id: 5, firstname: 'Jane', lastname: 'Smith' }
    ];
    const operatingRooms = [
      { id: 'r1', room_name: 'OR 1' },
      { id: 'r2', room_name: 'OR 2' },
      { id: 'r4', room_name: 'OR 4' }
    ];
    const existingBlocks = [
      // Same surgeon already saved canonically, different end_time -> UPDATE
      { id: 10, date: '2026-12-01', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '15:00' },
      // Same surgeon & exact same time -> UNCHANGED
      { id: 11, date: '2026-12-01', room_name: 'OR 4', provider_name: 'Christie McGee', start_time: '07:00', end_time: '12:00' }
    ];

    const normalized = parseSisCompleteRawPayload({
      source: 'sis_unified_v6_5_block_schedule',
      blocks: [
        { date: '2026-12-01', roomName: 'OR 1', ownerName: 'BASILE', startTime: '07:00', endTime: '16:00' },
        { date: '2026-12-01', roomName: 'OR 4', ownerName: 'McGee', startTime: '07:00', endTime: '12:00' },
        { date: '2026-12-01', roomName: 'OR 2', ownerName: 'Lee', startTime: '08:00', endTime: '14:00' },
        { date: '2026-12-01', roomName: 'OR 2', ownerName: 'SMITH', startTime: '14:00', endTime: '16:00' }
      ]
    });

    const diff = computeSisStagingDiff(normalized, {
      operatingRooms,
      surgeons,
      orBlockSchedule: existingBlocks
    });

    const byOwner = Object.fromEntries(diff.blocks.map((b) => [b.raw.ownerName, b]));
    assert.equal(byOwner.BASILE.resolvedSurgeonName, 'Andrea Basile');
    assert.equal(byOwner.BASILE.status, 'UPDATE');
    assert.equal(byOwner.BASILE.matchedExistingId, 10);

    assert.equal(byOwner.McGee.resolvedSurgeonName, 'Christie McGee');
    assert.equal(byOwner.McGee.status, 'UNCHANGED');

    // Short 3-char unique surname "Lee" matches Daniel Lee
    assert.equal(byOwner.Lee.resolvedSurgeonName, 'Daniel Lee');
    assert.equal(byOwner.Lee.status, 'NEW');

    // Ambiguous shared surname "SMITH" does NOT silently pick wrong surgeon
    assert.equal(byOwner.SMITH.resolvedSurgeon, null);
    assert.equal(byOwner.SMITH.matchConfidence, 'UNMATCHED');

    // Verify commit writes canonical provider_name via updateORBlockSchedule / addORBlockSchedule
    const inserted = [];
    const updated = [];
    const mockDb = {
      addORBlockSchedule: async (row) => { inserted.push(row); return row; },
      updateORBlockSchedule: async (id, row) => { updated.push({ id, row }); return row; }
    };
    const selectedIds = new Set([byOwner.BASILE.stagingId, byOwner.Lee.stagingId]);
    const receipt = await commitApprovedSisSync({
      facilityId: 'fac-naples',
      stagedDiff: diff,
      selectedIds,
      db: mockDb
    });
    assert.equal(receipt.inserted, 1);
    assert.equal(receipt.updated, 1);
    assert.equal(updated[0].id, 10);
    assert.equal(updated[0].row.provider_name, 'Andrea Basile');
    assert.equal(updated[0].row.end_time, '16:00');
    assert.equal(inserted[0].provider_name, 'Daniel Lee');
    assert.equal(inserted[0].room_name, 'OR 2');
    assert.equal(inserted[0].facility_id, 'fac-naples');
  });

  it('skips vacation/non-operative labels, refuses unmatched writes, and replaces colliding blocks in place', async () => {
    const surgeons = [
      { id: 1, firstname: 'Mark', lastname: 'Prysi' },
      { id: 2, firstname: 'Andrea', lastname: 'Basile' },
      { id: 3, firstname: 'Christie', lastname: 'McGee' },
      { id: 4, firstname: 'Daniela', lastname: 'Burchhardt' },
      { id: 5, firstname: 'William', lastname: 'Burmeister' }
    ];
    const operatingRooms = [
      { id: 'r1', room_name: 'OR 1' },
      { id: 'r2', room_name: 'OR 2' }
    ];
    const existingBlocks = [
      { id: 201, date: '2027-01-25', room_name: 'OR 1', provider_name: 'Christie McGee', start_time: '07:30', end_time: '16:00' },
      { id: 202, date: '2027-01-26', room_name: 'OR 2', provider_name: 'William Burmeister', start_time: '08:00', end_time: '12:00' },
      { id: 203, date: '2027-01-26', room_name: 'OR 2', provider_name: 'Christie McGee', start_time: '12:00', end_time: '16:00' }
    ];

    for (const lbl of ['Prysi vacation', 'PRYSI - VACATION', 'Mark Prysi PTO', 'BASILE OFF', 'OR CLOSED', 'HOLIDAY']) {
      assert.equal(isNonSurgeonBlockLabel(lbl), true, `Expected non-surgeon label: ${lbl}`);
    }
    assert.equal(isNonSurgeonBlockLabel('PRYSI'), false);
    assert.equal(isNonSurgeonBlockLabel('Mark Prysi'), false);

    // Static extractor filter checks
    const v65WorkerSrc = fs.readFileSync(
      path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js'),
      'utf8'
    );
    const agentSrc = fs.readFileSync(path.join(ROOT, 'scripts/sis-chrome-agent/agent-core.mjs'), 'utf8');
    assert.ok(v65WorkerSrc.includes('vacation'));
    assert.ok(agentSrc.includes('vacation'));

    const normalized = parseSisCompleteRawPayload({
      source: 'sis_unified_v6_5_block_schedule',
      blocks: [
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'Prysi vacation', startTime: '07:30', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'PRYSI - VACATION', startTime: '07:30', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'Mark Prysi PTO', startTime: '07:30', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'BASILE OFF', startTime: '07:00', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'OR CLOSED', startTime: '07:00', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'HOLIDAY', startTime: '07:00', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'UnknownDoc', startTime: '07:30', endTime: '16:00' },
        { date: '2027-01-25', roomName: 'OR 1', ownerName: 'PRYSI', startTime: '07:30', endTime: '16:00' },
        { date: '2027-01-26', roomName: 'OR 2', ownerName: 'BURCHHARDT', startTime: '08:00', endTime: '16:00' }
      ]
    });

    const diff = computeSisStagingDiff(normalized, {
      operatingRooms,
      surgeons,
      orBlockSchedule: existingBlocks
    });
    const byOwner = Object.fromEntries(diff.blocks.map((b) => [b.raw.ownerName, b]));

    for (const lbl of ['Prysi vacation', 'PRYSI - VACATION', 'Mark Prysi PTO', 'BASILE OFF', 'OR CLOSED', 'HOLIDAY']) {
      assert.equal(byOwner[lbl].status, 'SKIPPED_NON_BLOCK');
      assert.equal(byOwner[lbl].resolvedSurgeon, null);
      assert.equal(byOwner[lbl].selected, false);
    }

    assert.equal(byOwner.UnknownDoc.resolvedSurgeon, null);
    assert.equal(byOwner.UnknownDoc.selected, false);

    // Single-row conflict: Christie McGee -> Mark Prysi
    assert.equal(byOwner.PRYSI.status, 'CONFLICT');
    assert.equal(byOwner.PRYSI.selected, false);
    assert.equal(byOwner.PRYSI.resolvedSurgeonName, 'Mark Prysi');
    assert.deepEqual(byOwner.PRYSI.conflictingExistingIds, [201]);

    // Multi-row conflict: William Burmeister + Christie McGee -> Daniela Burchhardt
    assert.equal(byOwner.BURCHHARDT.status, 'CONFLICT');
    assert.equal(byOwner.BURCHHARDT.resolvedSurgeonName, 'Daniela Burchhardt');
    assert.deepEqual(byOwner.BURCHHARDT.conflictingExistingIds, [202, 203]);

    const inserted = [];
    const updated = [];
    const deleted = [];
    const mockDb = {
      addORBlockSchedule: async (row) => { inserted.push(row); return row; },
      updateORBlockSchedule: async (id, row) => { updated.push({ id, row }); return row; },
      deleteORBlockSchedule: async (id) => { deleted.push(id); return true; }
    };

    // Attempt to force-commit skipped, unmatched, AND both approved conflicts
    const selectedIds = new Set([
      byOwner['Prysi vacation'].stagingId,
      byOwner.UnknownDoc.stagingId,
      byOwner.PRYSI.stagingId,
      byOwner.BURCHHARDT.stagingId
    ]);
    const receipt = await commitApprovedSisSync({
      facilityId: 'fac-naples',
      stagedDiff: diff,
      selectedIds,
      db: mockDb
    });

    assert.equal(inserted.length, 0, 'Must never insert duplicate overlapping row or unmatched/vacation block');
    assert.equal(receipt.inserted, 0);
    assert.equal(receipt.updated, 2);
    assert.equal(receipt.conflictsResolved, 2);
    assert.equal(receipt.skipped, 2);
    assert.equal(updated[0].id, 201);
    assert.equal(updated[0].row.provider_name, 'Mark Prysi');
    assert.equal(updated[1].id, 202);
    assert.equal(updated[1].row.provider_name, 'Daniela Burchhardt');
    assert.deepEqual(deleted, [203]);
  });

  it('exports OR Block Schedules CSV via buildDatasetAuditTable instead of empty cases', () => {
    const diff = {
      cases: [],
      missingInSis: [],
      blocks: [
        {
          status: 'UNCHANGED',
          matchConfidence: 'MATCHED',
          resolvedSurgeonName: 'Andrea Basile',
          resolvedRoom: { room_name: 'OR 1' },
          matchedExistingId: 42,
          existingTargetTable: 'or_block_schedule',
          raw: { date: '2027-01-05', roomName: 'OR 1', ownerName: 'BASILE', startTime: '07:00', endTime: '16:00', durationMinutes: 540 },
          conflictingBlocks: [],
          diffs: []
        },
        {
          status: 'CONFLICT',
          matchConfidence: 'MATCHED',
          resolvedSurgeonName: 'Mark Prysi',
          resolvedRoom: { room_name: 'OR 1' },
          matchedExistingId: 43,
          existingTargetTable: 'or_block_schedule',
          raw: { date: '2027-01-25', roomName: 'OR 1', ownerName: 'PRYSI', startTime: '07:30', endTime: '16:00' },
          conflictingBlocks: [{ provider_name: 'Christie McGee', start_time: '07:30', end_time: '16:00' }],
          diffs: [{ field: 'provider_name', oldVal: 'Christie McGee', newVal: 'Mark Prysi' }]
        }
      ]
    };

    const blockCsv = buildDatasetAuditTable(diff, SIS_DATASETS.BLOCKS);
    assert.equal(blockCsv.fileSlug, 'sis-block-schedule-audit');
    assert.deepEqual(blockCsv.phiHeaders, []);
    assert.equal(blockCsv.rows.length, 2);
    assert.equal(blockCsv.rows[0][3], 'Andrea Basile');
    assert.equal(blockCsv.rows[0][8], 540);
    assert.equal(blockCsv.rows[1][8], 510);
    assert.match(blockCsv.rows[1][11], /Conflicts with Christie McGee/);

    const fallbackCsv = buildDatasetAuditTable(diff, SIS_DATASETS.CASES);
    assert.equal(fallbackCsv.fileSlug, 'sis-block-schedule-audit');
    assert.equal(fallbackCsv.rows.length, 2);
  });
});
