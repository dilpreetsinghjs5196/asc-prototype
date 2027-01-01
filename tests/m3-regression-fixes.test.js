import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import {
  buildCommandCenterMetricPayload,
  buildExecutiveSummaryMetricPayload
} from '../src/utils/executiveKpiBreakdowns.js';
import { analyzeDashboardAndScheduling } from '../src/services/moduleAnalysis/analyzers/dashboardAndSchedulingAnalyzers.js';
import {
  CLEAN_MODE_NAV,
  CLEAN_MODE_QUICK_TOOLS,
  resolveTabId
} from '../src/data/navigationConfig.js';
import {
  parseEdi835RemittanceBatch,
  parseQapiClinicalBatch
} from '../src/reporting/inputs/externalImportParsers.js';

const readText = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Milestone 3 Regression Fixes', () => {
  it('buildExecutiveSummaryMetricPayload handles all 8 or_perf_* keys without ReferenceError and returns valid breakdown payloads', () => {
    const orPerfKeys = [
      'or_perf_turnover',
      'or_perf_leakage',
      'or_perf_gaps',
      'or_perf_overtime',
      'or_perf_room',
      'or_perf_root_cause',
      'or_perf_block_alloc',
      'or_perf_turnover_dist'
    ];

    const orPerformanceMetrics = {
      avgTurnover: 22,
      turnoverCount: 8,
      leakageHrs: 12.5,
      operatingDaysCount: 5,
      gaps: 2,
      ovHrs: 1.5,
      overtimeCases: 1,
      roomUtilization: [{ room: 'OR 1', val: 72, rawVal: 60 }],
      rootCausesPie: [{ name: 'Late Starts', percentage: 40, value: 5 }],
      blockAllocPie: [{ name: 'Utilized', percentage: 60, value: 18 }],
      turnoverEffPie: [{ name: 'Optimal (<20m)', percentage: 70, value: 7 }]
    };

    const filteredSurgeries = [
      {
        id: 'case-1',
        date: '2026-12-10',
        or_room: 'OR 1',
        doctor_name: 'Dr. Test',
        procedure_name: 'Knee Arthroscopy',
        status: 'Completed',
        turnover_time: 22,
        duration_minutes: 60,
        actual_duration_minutes: 75
      }
    ];

    for (const key of orPerfKeys) {
      const payload = buildExecutiveSummaryMetricPayload({
        key,
        orPerformanceMetrics,
        filteredSurgeries,
        facilityRow: { room: 'OR 1', name: 'Late Starts' }
      });
      assert.ok(payload && typeof payload === 'object', `Expected payload object for ${key}`);
      assert.equal(payload.id, key);
      assert.ok(typeof payload.title === 'string' && payload.title.length > 0, `Missing title for ${key}`);
      assert.ok(typeof payload.value === 'string' && payload.value.length > 0, `Missing value for ${key}`);
      assert.ok(typeof payload.actionTab === 'string' && payload.actionTab.length > 0, `Missing actionTab for ${key}`);
    }
  });

  it('analyzeDashboardAndScheduling defaults inRoomMins safely to 0 (not NaN) when totalInRoomMinutes and totalOrHours are missing', () => {
    const snap = {
      facilityName: 'Test ASC',
      liveOrBlock: { facilityCapacitySummary: {}, summary: {} },
      roomStats: [{ room: 'OR 1', cases: 2, mins: 120, margin: 4000, turnover: 40, turnoverCount: 2 }],
      surgeonStats: [{ doctor: 'Dr. Test', cases: 2, margin: 4000, supplies: 500, implants: 300, turnover: 40, turnoverCount: 2 }],
      slowTurnoverCount: 0,
      orPerf: {},
      cancelled: [],
      cancellationRate: 0,
      totalCases: 2,
      cancelledMargin: 0,
      waitlist: [],
      waitlistMargin: 0,
      avgTurnover: 20,
      avgDuration: 60,
      negativeMarginCount: 0,
      activeCount: 2,
      totalOrHours: undefined,
      marginPerOrHour: 1500,
      orBlocks: [],
      totalMargin: 4000,
      marginPct: 40
    };

    const result = analyzeDashboardAndScheduling(
      'or_utilization',
      { title: 'OR Utilization', domain: 'Scheduling', subtitle: 'Test', howItWorks: 'Test' },
      snap
    );

    const serialized = JSON.stringify(result);
    assert.equal(/\bNaN\b/.test(serialized), false, `Result must not contain NaN: ${serialized}`);
    const occupiedKpi = result.kpis.find((k) => k.label === 'Occupied OR Time');
    assert.ok(occupiedKpi, 'Expected Occupied OR Time KPI');
    assert.equal(occupiedKpi.value, '0 min (0.0 hrs)');
  });

  it('CLEAN_MODE_NAV and CLEAN_MODE_QUICK_TOOLS contain zero unresolved or unrendered route IDs', () => {
    const appSrc = readText('src/App.jsx');
    const renderedTabs = new Set(
      [...appSrc.matchAll(/activeTab\s*===\s*'([^']+)'/g)].map((m) => m[1])
    );

    for (const item of CLEAN_MODE_NAV) {
      const resolvedTop = resolveTabId(item.tabId);
      assert.ok(
        renderedTabs.has(resolvedTop),
        `CLEAN_MODE_NAV item "${item.id}" tabId "${item.tabId}" -> "${resolvedTop}" is not rendered in App.jsx`
      );
      for (const sub of item.subTabs || []) {
        const resolvedSub = resolveTabId(sub);
        assert.ok(
          renderedTabs.has(resolvedSub),
          `CLEAN_MODE_NAV item "${item.id}" subTab "${sub}" -> "${resolvedSub}" is not rendered in App.jsx`
        );
      }
    }

    for (const tool of CLEAN_MODE_QUICK_TOOLS) {
      const resolvedTool = resolveTabId(tool.tabId);
      assert.ok(
        renderedTabs.has(resolvedTool),
        `CLEAN_MODE_QUICK_TOOLS tabId "${tool.tabId}" -> "${resolvedTool}" is not rendered in App.jsx`
      );
    }
  });

  it('RevenueLeakageView.jsx has no undefined setLocalOpportunities reference', () => {
    const jsx = readText('src/components/RevenueLeakageView.jsx');
    const callsSetLocal = /\bsetLocalOpportunities\s*\(/.test(jsx);
    if (callsSetLocal) {
      assert.match(
        jsx,
        /\bconst\s*\[\s*localOpportunities\s*,\s*setLocalOpportunities\s*\]\s*=\s*useState/,
        'RevenueLeakageView.jsx calls setLocalOpportunities without declaring it'
      );
    } else {
      assert.equal(callsSetLocal, false);
    }
  });

  it('externalImportParsers.js has no static node:crypto import and produces deterministic SHA-256 keys via isomorphicSha256', () => {
    const src = readText('src/reporting/inputs/externalImportParsers.js');
    assert.equal(/node:crypto/.test(src), false, 'externalImportParsers.js must not statically import node:crypto');
    assert.match(src, /isomorphicSha256\.js/, 'externalImportParsers.js must use isomorphicSha256.js');

    const facId = 'f0000000-0000-4000-8000-0000000000a1';
    const ediRes = parseEdi835RemittanceBatch({
      facilityId: facId,
      rows: [
        {
          claim_id: 'CLM-900',
          payer_name: 'Aetna',
          remittance_date: '2026-12-10',
          allowed_amount: 1500,
          paid_amount: 1200,
          carc_codes: ['CO-45']
        }
      ]
    });
    assert.equal(ediRes.acceptedCount, 1);
    const expectedEdiKey = createHash('sha256')
      .update(`${facId}|CLM-900|Aetna|2026-12-10|1500.00|1200.00|CO-45`)
      .digest('hex');
    assert.equal(ediRes.accepted[0].idempotency_key, expectedEdiKey);

    const qapiRes = parseQapiClinicalBatch({
      facilityId: facId,
      rows: [{ event_type: 'SSI', event_date: '2026-12-10', case_ref: 'CASE-42' }]
    });
    assert.equal(qapiRes.acceptedCount, 1);
    assert.match(qapiRes.accepted[0].idempotency_key, /^[a-f0-9]{64}$/);
  });

  it('contributionYieldService.js is deleted and has zero imports in src/', () => {
    const deadPath = path.resolve(process.cwd(), 'src/services/contributionYieldService.js');
    assert.equal(fs.existsSync(deadPath), false, 'src/services/contributionYieldService.js must be deleted');

    const walk = (dir) => {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(entry.name)) out.push(full);
      }
      return out;
    };

    const hits = [];
    for (const file of walk(path.resolve(process.cwd(), 'src'))) {
      if (fs.readFileSync(file, 'utf8').includes('contributionYieldService')) {
        hits.push(file);
      }
    }
    assert.deepEqual(hits, [], `Unexpected references to contributionYieldService: ${hits.join(', ')}`);
  });

  it('parseEdi835RemittanceBatch rejects blank/null amounts, impossible calendar dates, and handles null rows safely', () => {
    const facId = 'f0000000-0000-4000-8000-0000000000a1';

    const blankRes = parseEdi835RemittanceBatch({
      facilityId: facId,
      rows: [{
        claim_id: 'CLM-1',
        payer_name: 'Aetna',
        remittance_date: '2026-12-01',
        allowed_amount: '',
        paid_amount: null
      }]
    });
    assert.equal(blankRes.acceptedCount, 0);
    assert.equal(blankRes.rejectedCount, 1);

    for (const badDate of ['2026-99-99', '2026-02-30']) {
      const badDateRes = parseEdi835RemittanceBatch({
        facilityId: facId,
        rows: [{
          claim_id: 'CLM-2',
          payer_name: 'Aetna',
          remittance_date: badDate,
          allowed_amount: 100,
          paid_amount: 80
        }]
      });
      assert.equal(badDateRes.acceptedCount, 0, `Expected rejection for ${badDate}`);
      assert.equal(badDateRes.rejectedCount, 1, `Expected rejectedCount=1 for ${badDate}`);
    }

    const nullRowsRes = parseEdi835RemittanceBatch({ facilityId: facId, rows: null });
    assert.equal(nullRowsRes.acceptedCount, 0);
    assert.equal(nullRowsRes.rejectedCount, 0);

    const nullItemRes = parseEdi835RemittanceBatch({ facilityId: facId, rows: [null] });
    assert.equal(nullItemRes.acceptedCount, 0);
    assert.equal(nullItemRes.rejectedCount, 1);
    assert.equal(nullItemRes.rejected[0].reason, 'INVALID_ROW_OBJECT');
  });

  it('parseQapiClinicalBatch rejects impossible calendar dates and handles null rows safely', () => {
    const facId = 'f0000000-0000-4000-8000-0000000000a1';

    for (const badDate of ['2026-99-99', '2026-02-30']) {
      const res = parseQapiClinicalBatch({
        facilityId: facId,
        rows: [{ event_type: 'SSI', event_date: badDate, case_ref: 'CASE-1' }]
      });
      assert.equal(res.acceptedCount, 0, `Expected rejection for ${badDate}`);
      assert.equal(res.rejectedCount, 1, `Expected rejectedCount=1 for ${badDate}`);
    }

    const nullRowsRes = parseQapiClinicalBatch({ facilityId: facId, rows: null });
    assert.equal(nullRowsRes.acceptedCount, 0);
    assert.equal(nullRowsRes.rejectedCount, 0);

    const nullItemRes = parseQapiClinicalBatch({ facilityId: facId, rows: [null] });
    assert.equal(nullItemRes.acceptedCount, 0);
    assert.equal(nullItemRes.rejectedCount, 1);
    assert.equal(nullItemRes.rejected[0].reason, 'INVALID_ROW_OBJECT');
  });

  it('analyzeDashboardAndScheduling never leaks NaN or Infinity into outputs for invalid numeric inputs', () => {
    const meta = { title: 'Test View', domain: 'Scheduling', subtitle: 'Sub', howItWorks: 'How' };
    for (const badHours of [NaN, Infinity]) {
      const snap = {
        facilityName: 'Test ASC',
        liveOrBlock: { facilityCapacitySummary: { totalTurnoverMinutes: 'bad' }, summary: {} },
        roomStats: [],
        surgeonStats: [],
        slowTurnoverCount: 0,
        orPerf: { leakageHrs: 'bad' },
        cancelled: [],
        cancellationRate: 0,
        totalCases: 0,
        cancelledMargin: 0,
        waitlist: [],
        waitlistMargin: 0,
        avgTurnover: 'bad',
        avgDuration: 'bad',
        negativeMarginCount: 0,
        activeCount: 0,
        totalOrHours: badHours,
        marginPerOrHour: 0,
        orBlocks: [],
        totalMargin: 0,
        marginPct: 0
      };

      for (const tabId of ['or_utilization', 'turnover_metrics', 'recoverable_capacity', 'dashboard']) {
        const result = analyzeDashboardAndScheduling(tabId, meta, snap);
        const serialized = JSON.stringify(result);
        assert.equal(/\bNaN\b/.test(serialized), false, `NaN leaked in ${tabId} for totalOrHours=${String(badHours)}: ${serialized}`);
        assert.equal(/\bInfinity\b/.test(serialized), false, `Infinity leaked in ${tabId} for totalOrHours=${String(badHours)}: ${serialized}`);
      }
    }
  });

  it('executiveKpiBreakdowns handles null metrics/arrays and empty facilityRow without throwing or undefined/NaN strings', () => {
    const execPayload = buildExecutiveSummaryMetricPayload({
      key: 'net_revenue',
      executiveOverviewMetrics: null,
      filteredSurgeries: null
    });
    assert.ok(execPayload && typeof execPayload === 'object');
    assert.equal(execPayload.id, 'net_revenue');

    const cmdPayload = buildCommandCenterMetricPayload({
      key: 'or_util',
      kpis: null,
      filteredSurgeries: null
    });
    assert.ok(cmdPayload && typeof cmdPayload === 'object');
    assert.equal(cmdPayload.id, 'or_util');

    const facPayload = buildExecutiveSummaryMetricPayload({
      key: 'facility_scorecard_row',
      facilityRow: {}
    });
    assert.ok(facPayload && typeof facPayload === 'object');
    const serialized = JSON.stringify(facPayload);
    assert.equal(serialized.includes('undefined'), false, `Unexpected "undefined" in facility_scorecard_row: ${serialized}`);
    assert.equal(/\bNaN\b/.test(serialized), false, `Unexpected NaN in facility_scorecard_row: ${serialized}`);
  });

  it('App.jsx header h1 includes explicit title branches for all 10 previously missing tabs', () => {
    const appSrc = readText('src/App.jsx');
    const h1Match = appSrc.match(/<h1 className="header-title">([\s\S]*?)<\/h1>/);
    assert.ok(h1Match, 'Expected <h1 className="header-title"> block in src/App.jsx');
    const h1Block = h1Match[1];

    const requiredTabs = [
      'or_block_schedule',
      'ot_cost_manage',
      'staff_manage',
      'implant_vendors',
      'implant_skus',
      'vendor_component_mappings',
      'facility_vendor_contracts',
      'facility_implant_pricing',
      'surgeon_preference_cards',
      'case_implant_usage'
    ];

    for (const tabId of requiredTabs) {
      assert.match(
        h1Block,
        new RegExp(`activeTab\\s*===\\s*'${tabId}'\\s*&&\\s*'[^']+'`),
        `Missing explicit <h1> title branch for tab "${tabId}"`
      );
    }
  });
});
