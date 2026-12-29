import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { executeAssistantControlTool } from '../src/services/assistantControlRegistry.js';
import { analyzeModule, extractFacilitySnapshot } from '../src/services/moduleAnalysis/index.js';
import { buildSystemWideAnalysis } from '../src/services/assistantOptimizationService.js';

describe('Assistant SHA Hang / Deadlock Regression Guards', () => {
  it('geminiLiveAudio.js handles overflow tool calls, counter lock, cooldowns, status restore, and send/start guards', () => {
    const src = fs.readFileSync('src/lib/geminiLiveAudio.js', 'utf8');
    assert.match(src, /const overflowCalls = allCalls\.slice\(MAX_LIVE_TOOL_CALLS_PER_BATCH\)/);
    assert.match(src, /Skipped: max \$\{MAX_LIVE_TOOL_CALLS_PER_BATCH\} tool calls per batch/);
    assert.match(src, /let activeToolCalls = 0;/);
    assert.match(src, /activeToolCalls = Math\.max\(0, activeToolCalls - 1\);/);
    assert.match(src, /failedLiveModelUntil/);
    assert.match(src, /const LIVE_SETUP_TIMEOUT_MS = 7500;/);
    assert.match(src, /armPostToolWatchdog/);
    assert.match(src, /getLiveToolTimeoutMs/);
    assert.match(src, /Setup send failed for/);
    assert.match(src, /LIVE_MIC_PERMISSION_TIMEOUT_MS/);
    assert.match(src, /if \(activeToolCalls === 0 && !closed && connected && !speaking && onStatus\)/);
  });

  it('gemini.js enforces Settings timeout + cache, turn deadline, per-tool timeout, and shorter TTS timeout', () => {
    const src = fs.readFileSync('src/lib/gemini.js', 'utf8');
    assert.match(src, /withTimeout\(db\.getSettings\(\), 4000, 'Settings lookup'\)/);
    assert.match(src, /SETTINGS_CACHE_TTL_MS/);
    assert.match(src, /(const|let) turnDeadline = Date\.now\(\) \+ 38000;/);
    assert.match(src, /toolTimeoutMs/);
    assert.match(src, /if \(!apiKey \|\| signal\?\.aborted\) return null;/);
    assert.match(src, /controller\.abort\(\), 4000\)/);
  });

  it('Chatbot.jsx uses dataOnly Live context, refresh dedupe, try/finally guard, ack counter, and audio watchdog', () => {
    const src = fs.readFileSync('src/components/Chatbot.jsx', 'utf8');
    assert.match(src, /const dataOnly = Boolean\(options\?\.dataOnly\);/);
    assert.match(src, /prepareContextData\('monthly utilization block schedule revenue surgeons cases cancelled collected', latestData, \{ dataOnly: true \}\)/);
    assert.match(src, /refreshInFlightRef/);
    assert.match(src, /activeAckCountRef/);
    assert.match(src, /pendingSpeechOnEndRef/);
    assert.match(src, /armPlaybackWatchdog/);
    assert.match(src, /bundle\.proactiveBriefing = briefing;/);
    assert.match(src, /try \{\s*const latestData = await refreshDatabaseContext\(\);/);
    assert.match(src, /28,000-character budget/);
    assert.doesNotMatch(src, /48,000-character budget/);
  });

  it('sisStagingService.js wraps supabase.rpc with an 8s timeout', () => {
    const src = fs.readFileSync('src/services/sisStagingService.js', 'utf8');
    assert.match(src, /timed out after 8s/);
    assert.match(src, /finally \{\s*if \(timer\) clearTimeout\(timer\);/);
  });

  it('executeAssistantControlTool does not throw on circular args in recordAudit', async () => {
    const circular = { name: 'loop' };
    circular.self = circular;
    const res = await executeAssistantControlTool(
      'unknown_test_tool',
      circular,
      {},
      { userRole: 'facility_admin' }
    );
    assert.equal(res.ok, false);
    assert.match(res.summary, /Unknown tool/);
  });

  it('analyzeModule accepts precomputedSnapshot and buildSystemWideAnalysis runs cleanly with precomputed analytics', () => {
    const surgeries = [
      {
        id: 1, date: '2026-12-10', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
        or_room: 'OR 1', cpt_codes: ['29881'], duration_minutes: 60, actual_duration_minutes: 65,
        turnover_time: 25, expected_reimbursement: 4000, supplies_cost: 400, implants_cost: 500, actual_labor_cost: 200
      }
    ];
    const snap = extractFacilitySnapshot({ filteredSurgeries: surgeries, surgeries, todayIso: '2026-12-24' });
    const mod = analyzeModule('dashboard', { filteredSurgeries: surgeries }, snap);
    assert.ok(mod && Number.isFinite(mod.healthScore));

    const sys = buildSystemWideAnalysis({
      surgeries,
      surgeonsList: [{ id: 1, name: 'Dr. Alpha One' }],
      operatingRooms: [{ id: 'r1', name: 'OR 1', room_number: 1 }],
      todayIso: '2026-12-24',
      includeRecommendations: true
    });
    assert.ok(sys.domainsEvaluated >= 7);
    assert.ok(sys.optimizationSummary && Number.isFinite(sys.optimizationSummary.totalEstimatedUpsideUsd));
  });
});
