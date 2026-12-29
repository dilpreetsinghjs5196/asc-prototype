import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  recordRuntimeError,
  getRecentRuntimeDiagnostics,
  clearRuntimeDiagnostics,
  getDomScreenSnapshot
} from '../src/utils/runtimeTelemetry.js';
import {
  createFixProposal,
  submitFixProposalToDevBridge
} from '../src/services/assistantFixProposalService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  resolvePageTarget,
  executeAssistantControlTool,
  getAssistantControlAuditLog,
  estimateAssistantToolEta,
  buildCommandAckMessage
} from '../src/services/assistantControlRegistry.js';
import { resolveSurgeonProfileKey } from '../src/utils/executiveKpiBreakdowns.js';

describe('Assistant SHA App Vision, Control & Safe Fix Proposals', () => {
  beforeEach(() => {
    clearRuntimeDiagnostics();
  });

  it('runtimeTelemetry sanitizes PHI and enforces 50-entry ring buffer cap', () => {
    for (let i = 0; i < 65; i++) {
      recordRuntimeError({
        source: 'window.error',
        message: `Boom #${i} SSN 123-45-6789 email jane.doe@clinic.org phone 239-555-0199`,
        stack: 'TypeError: boom\n    at render (App.jsx:100:5)',
        route: 'block_utilization'
      });
    }

    const recent = getRecentRuntimeDiagnostics(100);
    assert.equal(recent.length, 50, 'Ring buffer must cap at 50 entries');
    assert.ok(recent[0].message.includes('Boom #64'), 'Newest entry should come first');
    assert.ok(!recent[0].message.includes('123-45-6789'), 'SSN must be redacted');
    assert.ok(!recent[0].message.includes('jane.doe@clinic.org'), 'Email must be redacted');
    assert.ok(!recent[0].message.includes('239-555-0199'), 'Phone must be redacted');
  });

  it('getDomScreenSnapshot safely returns null outside browser DOM', () => {
    assert.equal(getDomScreenSnapshot(), null);
  });

  it('resolvePageTarget resolves exact IDs, aliases, and natural language labels', () => {
    assert.equal(resolvePageTarget('block_utilization')?.tabId, 'block_utilization');
    assert.equal(resolvePageTarget('Block Management')?.tabId, 'block_utilization');
    assert.equal(resolvePageTarget('command center')?.tabId, 'dashboard');
    assert.equal(resolvePageTarget('calendar')?.tabId, 'or_block_schedule');
    assert.equal(resolvePageTarget('report center')?.tabId, 'report_center');
    assert.equal(resolvePageTarget('room utilization')?.tabId, 'or_utilization');
    assert.equal(resolvePageTarget('profit & loss')?.tabId, 'management_pnl');
    assert.equal(resolvePageTarget('pnl')?.tabId, 'management_pnl');
    assert.equal(resolvePageTarget('reports')?.tabId, 'report_center');
    assert.equal(resolvePageTarget('totally nonexistent xyzzy page'), null);
  });

  it('declares all 9 OpenAPI-compatible control tools for Gemini Text & Live Voice', () => {
    const names = ASSISTANT_CONTROL_TOOL_DECLARATIONS.map((d) => d.name);
    for (const expected of [
      'get_current_screen_state',
      'navigate_to_page',
      'set_timeframe_filter',
      'switch_facility',
      'open_surgeon_profile',
      'close_surgeon_profile',
      'set_ui_preferences',
      'trigger_app_action',
      'diagnose_and_propose_fix'
    ]) {
      assert.ok(names.includes(expected), `Missing tool declaration: ${expected}`);
    }
  });

  it('executeAssistantControlTool enforces RBAC on navigate_to_page and switch_facility', async () => {
    const navigated = [];
    const switched = [];
    const bridge = {
      getAppViewState: () => ({ activeTab: 'dashboard', facilityId: 'fac-1', facilityName: 'Naples SC' }),
      navigateToTab: (tabId) => { navigated.push(tabId); },
      switchFacility: (idOrObj, obj) => { switched.push(obj || idOrObj); return true; }
    };

    // Viewer should be denied admin/finance pages like facility_management or management_pnl
    const deniedAdmin = await executeAssistantControlTool(
      'navigate_to_page',
      { page: 'facility_management' },
      bridge,
      { userRole: 'viewer', facilities: [{ id: 'fac-1', name: 'Naples SC' }] }
    );
    assert.equal(deniedAdmin.ok, false);
    assert.equal(navigated.length, 0);

    // Facility admin can navigate to Block Management
    const allowedBlock = await executeAssistantControlTool(
      'navigate_to_page',
      { page: 'Block Management' },
      bridge,
      { userRole: 'facility_admin', facilities: [{ id: 'fac-1', name: 'Naples SC' }] }
    );
    assert.equal(allowedBlock.ok, true);
    assert.deepEqual(navigated, ['block_utilization']);
    assert.ok(allowedBlock.actionBadge);

    // Unassigned facility switch must be denied
    const deniedFac = await executeAssistantControlTool(
      'switch_facility',
      { facility: 'Secret Unassigned Center' },
      bridge,
      { userRole: 'facility_admin', facilities: [{ id: 'fac-1', name: 'Naples SC' }] }
    );
    assert.equal(deniedFac.ok, false);
    assert.equal(switched.length, 0);

    // Assigned facility switch succeeds
    const allowedFac = await executeAssistantControlTool(
      'switch_facility',
      { facility: 'Naples' },
      bridge,
      { userRole: 'facility_admin', facilities: [{ id: 'fac-1', name: 'Naples SC' }] }
    );
    assert.equal(allowedFac.ok, true);
    assert.equal(switched.length, 1);

    assert.ok(getAssistantControlAuditLog(10).length >= 4);
  });

  it('executeAssistantControlTool dispatches timeframe, surgeon, UI prefs, and app actions', async () => {
    const calls = [];
    const bridge = {
      getAppViewState: () => ({ activeTab: 'block_utilization', timeFilter: 'Month', periodLabel: '11/2026' }),
      navigateToTab: (t) => calls.push(['nav', t]),
      setTimeframe: (tf) => calls.push(['timeframe', tf]),
      openSurgeonProfile: (s) => calls.push(['surgeon_open', s]),
      closeSurgeonProfile: () => calls.push(['surgeon_close']),
      setUiPreferences: (p) => calls.push(['prefs', p]),
      triggerAction: (a) => calls.push(['action', a])
    };
    const ctx = { userRole: 'facility_admin', facilities: [] };

    const r1 = await executeAssistantControlTool('set_timeframe_filter', { timeFilter: 'Month', year: 2026, month: 11 }, bridge, ctx);
    assert.equal(r1.ok, true);
    const r2 = await executeAssistantControlTool('open_surgeon_profile', { surgeonName: 'Dr. Basile Andrea' }, bridge, ctx);
    assert.equal(r2.ok, true);
    const r3 = await executeAssistantControlTool('close_surgeon_profile', {}, bridge, ctx);
    assert.equal(r3.ok, true);
    const r4 = await executeAssistantControlTool('set_ui_preferences', { theme: 'dark', cleanMode: true }, bridge, ctx);
    assert.equal(r4.ok, true);
    const r5 = await executeAssistantControlTool('trigger_app_action', { action: 'reset_filters' }, bridge, ctx);
    assert.equal(r5.ok, true);

    assert.equal(calls.length, 5);
    assert.deepEqual(calls[0], ['timeframe', { timeFilter: 'Month', year: 2026, month: 11 }]);
  });

  it('diagnose_and_propose_fix produces Zero-PHI PENDING_APPROVAL proposal and blocks dev bridge outside DEV', async () => {
    recordRuntimeError({
      source: 'ErrorBoundary',
      message: 'Cannot read properties of undefined for SSN 987-65-4321',
      route: 'block_utilization'
    });

    const bridge = {
      getAppViewState: () => ({
        activeTab: 'block_utilization',
        facilityName: 'Naples SC',
        periodLabel: '12/2026'
      })
    };

    const res = await executeAssistantControlTool(
      'diagnose_and_propose_fix',
      {
        issueSummary: 'Null crash for patient test@example.com SSN 123-45-6789',
        suspectedArea: 'src/components/BlockUtilizationMetricsView.jsx',
        proposedFix: 'Guard optional array before calling .map()',
        severity: 'high'
      },
      bridge,
      { userRole: 'facility_admin', facilities: [] }
    );

    assert.equal(res.ok, true);
    assert.ok(res.proposal);
    assert.equal(res.proposal.status, 'PENDING_APPROVAL');
    assert.ok(!res.proposal.issueSummary.includes('123-45-6789'));
    assert.ok(!res.proposal.markdownBrief.includes('test@example.com'));
    assert.ok(!res.proposal.markdownBrief.includes('987-65-4321'));

    // Outside Vite DEV (Node test environment), submitFixProposalToDevBridge must fail closed without network
    const bridgeRes = await submitFixProposalToDevBridge(res.proposal);
    assert.equal(bridgeRes.ok, false);
    assert.equal(bridgeRes.reason, 'dev_bridge_disabled_in_production');
  });

  it('createFixProposal handles minimal input safely', () => {
    const p = createFixProposal({ issueSummary: 'Minor alignment glitch', suspectedArea: 'Chatbot.css', proposedFix: 'Add flex-wrap' });
    assert.equal(p.severity, 'medium');
    assert.equal(p.status, 'PENDING_APPROVAL');
    assert.ok(p.markdownBrief.includes('Chatbot.css'));
  });

  it('gemini.js and geminiLiveAudio.js wire bounded tool-calling and vite.config.js restricts dev bridge to serve-only localhost', () => {
    const geminiSrc = fs.readFileSync(new URL('../src/lib/gemini.js', import.meta.url), 'utf8');
    assert.ok(geminiSrc.includes('functionDeclarations'));
    assert.ok(geminiSrc.includes('functionResponse'));
    assert.ok(geminiSrc.includes('MAX_TOOL_CALL_HOPS'));
    assert.ok(
      geminiSrc.includes("role: 'user', parts: [...responseParts, ...visionParts]"),
      'functionResponse turns must use role: user (not legacy role: function) and support redacted visionParts'
    );

    const liveSrc = fs.readFileSync(new URL('../src/lib/geminiLiveAudio.js', import.meta.url), 'utf8');
    assert.ok(liveSrc.includes('msg.toolCall'));
    assert.ok(liveSrc.includes('toolResponse'));
    assert.ok(liveSrc.includes('toolsEnabled'));

    const viteSrc = fs.readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
    assert.ok(viteSrc.includes('__asc_dev_fix_proposal'));
    assert.ok(viteSrc.includes('127.0.0.1'));
    assert.ok(viteSrc.includes('!isPreview'));
  });

  it('resolveSurgeonProfileKey matches First Last, Last First, surname, and ID variants', () => {
    const details = {
      'Dr. Arcos George': { id: 3, metrics: { cases: 4 } },
      'Dr. Prysi Mark': { id: 7, metrics: { cases: 10 } }
    };
    const list = [
      { id: 3, firstname: 'George', lastname: 'Arcos' },
      { id: 7, firstname: 'Mark', lastname: 'Prysi' }
    ];

    assert.equal(resolveSurgeonProfileKey('Dr. George Arcos', details, list), 'Dr. Arcos George');
    assert.equal(resolveSurgeonProfileKey('George Arcos', details, list), 'Dr. Arcos George');
    assert.equal(resolveSurgeonProfileKey('Arcos, George', details, list), 'Dr. Arcos George');
    assert.equal(resolveSurgeonProfileKey('Arcos', details, list), 'Dr. Arcos George');
    assert.equal(resolveSurgeonProfileKey('3', details, list), 'Dr. Arcos George');
    assert.equal(resolveSurgeonProfileKey('Dr. Nonexistent Nobody', details, list), null);
  });

  it('executeAssistantControlTool propagates resolvedName for open_surgeon_profile', async () => {
    const bridge = {
      getAppViewState: () => ({ activeTab: 'block_utilization' }),
      openSurgeonProfile: () => ({ ok: true, resolvedName: 'Dr. Arcos George' })
    };
    const res = await executeAssistantControlTool(
      'open_surgeon_profile',
      { surgeonName: 'Dr. George Arcos' },
      bridge,
      { userRole: 'facility_admin', facilities: [] }
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.surgeonName, 'Dr. Arcos George');
    assert.ok(res.summary.includes('Dr. Arcos George'));
  });

  it('inspect_kpi_card clicks card, reads modal values, lists cards, and closes modal', async () => {
    assert.ok(ASSISTANT_CONTROL_TOOL_DECLARATIONS.some((d) => d.name === 'inspect_kpi_card'));
    const bridge = {
      inspectKpiCard: async ({ action, cardQuery }) => {
        if (action === 'list_cards') {
          return { ok: true, availableCards: [{ label: 'Avg Revenue / Case', value: '$4,250.50', clickable: true }] };
        }
        if (action === 'close_modal') {
          return { ok: true, summary: 'Closed the open KPI calculation modal.' };
        }
        return {
          ok: true,
          clickedCard: { label: cardQuery, value: '$4,250.50', clickable: true },
          modal: {
            title: 'Average Revenue per Case (Month & Year)',
            headlineValue: '$4,250.50',
            subtitle: 'Nov 2026: $4,250.50 (10 cases)',
            formula: 'Total Net Case Revenue ÷ Active Case Count',
            steps: [{ label: 'Monthly Average', value: '$4,250.50 / case', detail: '$42,505.00 ÷ 10' }],
            breakdownRows: [{ label: 'Nov 2026', value: '$4,250.50 / case' }],
            assumptions: ['Cancelled cases excluded.']
          }
        };
      }
    };

    const res = await executeAssistantControlTool(
      'inspect_kpi_card',
      { action: 'click_and_read', cardQuery: 'Avg Revenue / Case' },
      bridge,
      { userRole: 'facility_admin' }
    );
    assert.equal(res.ok, true);
    assert.match(res.summary, /Average Revenue per Case/);
    assert.match(res.summary, /\$4,250\.50/);
    assert.match(res.summary, /Formula: Total Net Case Revenue/);
    assert.match(res.summary, /Monthly Average=\$4,250\.50/);

    const listRes = await executeAssistantControlTool('inspect_kpi_card', { action: 'list_cards' }, bridge, { userRole: 'viewer' });
    assert.equal(listRes.ok, true);
    assert.match(listRes.summary, /Avg Revenue \/ Case: \$4,250\.50/);

    const closeRes = await executeAssistantControlTool('inspect_kpi_card', { action: 'close_modal' }, bridge, { userRole: 'viewer' });
    assert.equal(closeRes.ok, true);
    assert.equal(closeRes.actionBadge, 'Modal Closed');
  });

  it('estimateAssistantToolEta and buildCommandAckMessage address user as sir/ma\'am or neutrally (never boss)', () => {
    assert.equal(estimateAssistantToolEta('navigate_to_page').label, '1–3 seconds');
    assert.equal(estimateAssistantToolEta('get_optimization_recommendations').label, '2–4 seconds');
    assert.equal(estimateAssistantToolEta('analyze_entire_system').label, '3–6 seconds');
    assert.equal(estimateAssistantToolEta('extract_sis_block_schedule', { period: 'day', date: '2026-12-10' }).label, '10–15 seconds');
    assert.equal(estimateAssistantToolEta('extract_sis_block_schedule', { period: 'week' }).label, '20–45 seconds');
    assert.equal(estimateAssistantToolEta('extract_sis_block_schedule', { period: 'month' }).label, '1–2 minutes');
    assert.equal(estimateAssistantToolEta('check_sis_date_data', { startDate: '2027-01-01', endDate: '2027-01-20' }).label, '1–2 minutes');
    assert.equal(estimateAssistantToolEta('extract_sis_case_ledgers').label, '1–3 minutes');

    assert.match(buildCommandAckMessage('analyze_entire_system', {}, { gender: 'Male' }), /^Okay sir, I am working on it! This should take about 3–6 seconds\.$/);
    assert.match(buildCommandAckMessage('analyze_entire_system', {}, { gender: 'Female' }), /^Okay ma'am, I am working on it! This should take about 3–6 seconds\.$/);
    assert.match(buildCommandAckMessage('analyze_entire_system', {}, { name: 'Ms. Jane Doe' }), /^Okay ma'am, I am working on it! This should take about 3–6 seconds\.$/);
    assert.match(buildCommandAckMessage('analyze_entire_system', {}, null), /^Okay, I am working on it! This should take about 3–6 seconds\.$/);
  });
});
