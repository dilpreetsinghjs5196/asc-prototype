import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOptimizationRecommendations,
  formatOptimizationRecommendationsSummary,
  formatSystemWideAnalysisSummary,
  SYSTEM_ANALYSIS_DOMAINS
} from '../src/services/assistantOptimizationService.js';
import { extractFacilitySnapshot } from '../src/services/moduleAnalysis/analysisHelpers.js';
import { buildLiveDataQualityAudit } from '../src/services/liveCaseLogAnalyticsService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool
} from '../src/services/assistantControlRegistry.js';

const sampleRooms = [
  { id: 'r1', name: 'OR 1', room_number: 1 },
  { id: 'r2', name: 'OR 2', room_number: 2 },
  { id: 'r3', name: 'OR 3', room_number: 3 }
];

const sampleSurgeons = [
  { id: 1, name: 'Dr. Alpha One', firstname: 'One', lastname: 'Alpha' },
  { id: 2, name: 'Dr. Beta Two', firstname: 'Two', lastname: 'Beta' }
];

const sampleBlocks = [
  { id: 101, date: '2026-12-01', room_name: 'OR 1', surgeon_id: 1, provider_name: 'Dr. Alpha One', start_time: '07:00:00', end_time: '15:00:00' },
  { id: 102, date: '2026-12-02', room_name: 'OR 2', surgeon_id: 1, provider_name: 'Dr. Alpha One', start_time: '07:00:00', end_time: '15:00:00' }
];

const sampleSurgeries = [
  // Past completed case with manual turnover overrun (>25m)
  {
    id: 1,
    date: '2026-12-01',
    start_time: '07:30',
    duration_minutes: 90,
    actual_duration_minutes: 90,
    turnover_time: 55,
    status: 'Completed',
    surgeon_id: 1,
    doctor_name: 'Dr. Alpha One',
    patient_name: 'SECRET PATIENT JOHN DOE',
    or_room: 'OR 1',
    cpt_codes: ['29881'],
    payer_name: 'Acme Health',
    expected_reimbursement: 4500,
    billed_amount: 6000,
    insurance_paid: 4500,
    supplies_cost: 600,
    implants_cost: 0,
    medications_cost: 150
  },
  // Past completed case with missing revenue / unbilled (should show in leakage)
  {
    id: 2,
    date: '2026-12-02',
    start_time: '08:00',
    duration_minutes: 60,
    actual_duration_minutes: 60,
    turnover_time: 45,
    status: 'Completed',
    surgeon_id: 1,
    doctor_name: 'Dr. Alpha One',
    patient_name: 'SECRET PATIENT JANE SMITH',
    or_room: 'OR 2',
    cpt_codes: ['64721'],
    payer_name: 'Acme Health',
    expected_reimbursement: 0,
    billed_amount: 0,
    insurance_paid: 0,
    supplies_cost: 0,
    medications_cost: 0,
    tray_cost: 0
  },
  // Future scheduled case with $0 revenue — MUST be excluded from past leakage
  {
    id: 3,
    date: '2027-01-15',
    start_time: '08:00',
    duration_minutes: 60,
    status: 'Scheduled',
    surgeon_id: 2,
    doctor_name: 'Dr. Beta Two',
    patient_name: 'FUTURE PATIENT BOB',
    or_room: 'OR 1',
    cpt_codes: [],
    payer_name: 'Beta Payer',
    expected_reimbursement: 0,
    billed_amount: 0,
    insurance_paid: 0
  }
];

describe('Assistant SHA Optimization Recommendations (Zero-PHI)', () => {
  it('declares get_optimization_recommendations tool in control registry', () => {
    const names = ASSISTANT_CONTROL_TOOL_DECLARATIONS.map((d) => d.name);
    assert.ok(names.includes('get_optimization_recommendations'));
  });

  it('produces ranked recommendations, flags >25m manual turnover overruns, excludes future leakage, and leaks ZERO patient PHI', () => {
    const report = buildOptimizationRecommendations({
      surgeries: sampleSurgeries,
      surgeonsList: sampleSurgeons,
      operatingRooms: sampleRooms,
      orBlockSchedule: sampleBlocks,
      activeFacility: { id: 'fac-1', name: 'Test SC' },
      todayIso: '2026-12-23',
      focus: 'all',
      limit: 10
    });

    assert.equal(report.facilityName, 'Test SC');
    assert.equal(report.summary.activeRoomsCount, 2);
    assert.equal(report.summary.configuredRoomsCount, 3);
    assert.equal(report.summary.turnoverOverrunCasesCount, 2);
    assert.equal(report.summary.turnoverOverrunMinutes, 50); // (55-25) + (45-25)
    assert.ok(report.recommendations.some((r) => r.category === 'blocks'));
    assert.ok(report.recommendations.some((r) => r.category === 'or_utilization'));
    assert.ok(report.recommendations.some((r) => r.category === 'turnover'));

    const serialized = JSON.stringify(report);
    const textSummary = formatOptimizationRecommendationsSummary(report);
    assert.ok(!serialized.includes('SECRET PATIENT JOHN DOE'));
    assert.ok(!serialized.includes('SECRET PATIENT JANE SMITH'));
    assert.ok(!serialized.includes('FUTURE PATIENT BOB'));
    assert.ok(!textSummary.includes('SECRET PATIENT'));
    assert.ok(!textSummary.includes('FUTURE PATIENT'));
    assert.match(textSummary, /Optimization Plan/);
  });

  it('filters cleanly by focus and executes via executeAssistantControlTool', async () => {
    const res = await executeAssistantControlTool(
      'get_optimization_recommendations',
      { focus: 'turnover', limit: 5 },
      {
        analyticsInputs: {
          surgeries: sampleSurgeries,
          surgeonsList: sampleSurgeons,
          operatingRooms: sampleRooms,
          orBlockSchedule: sampleBlocks,
          activeFacility: { id: 'fac-1', name: 'Test SC' },
          todayIso: '2026-12-23'
        }
      },
      { userRole: 'facility_admin' }
    );

    assert.equal(res.ok, true);
    assert.ok(res.actionBadge.startsWith('Opt Plan'));
    assert.ok(res.data.recommendations.every((r) => r.category === 'turnover'));
    assert.ok(!res.summary.includes('SECRET PATIENT'));
  });

  it('declares and runs analyze_entire_system across all 7 domains + module deep dive with ZERO PHI', async () => {
    const names = ASSISTANT_CONTROL_TOOL_DECLARATIONS.map((d) => d.name);
    assert.ok(names.includes('analyze_entire_system'));
    assert.equal(SYSTEM_ANALYSIS_DOMAINS.length, 7);

    const res = await executeAssistantControlTool(
      'analyze_entire_system',
      { moduleId: 'or_utilization' },
      {
        analyticsInputs: {
          surgeries: sampleSurgeries,
          surgeonsList: sampleSurgeons,
          operatingRooms: sampleRooms,
          orBlockSchedule: sampleBlocks,
          patients: [{ id: 101, name: 'SECRET PATIENT JOHN DOE', mrn: 'MRN-99999' }],
          claims: [],
          activeFacility: { id: 'fac-1', name: 'Test SC' },
          todayIso: '2026-12-23'
        }
      },
      { userRole: 'facility_admin' }
    );

    assert.equal(res.ok, true);
    assert.ok(res.actionBadge.startsWith('System:'));
    assert.equal(res.data.domainsEvaluated, 7);
    assert.ok(res.data.catalogModulesTotal >= 150);
    assert.ok(res.data.overallHealthScore >= 0 && res.data.overallHealthScore <= 100);
    assert.equal(res.data.focusedModule.tabId, 'or_utilization');
    assert.equal(res.data.caseCounts.futureScheduled, 1);
    assert.equal(res.data.caseCounts.pastUnbilled, 1);

    const serialized = JSON.stringify(res.data);
    assert.ok(!serialized.includes('SECRET PATIENT JOHN DOE'));
    assert.ok(!serialized.includes('MRN-99999'));
    assert.ok(!res.summary.includes('SECRET PATIENT'));
    const formatted = formatSystemWideAnalysisSummary(res.data);
    assert.match(formatted, /WHOLE-SYSTEM AI ANALYSIS/);
    assert.match(formatted, /DOMAIN HEALTH SCORECARD \(7 DOMAINS\)/);
  });

  it('excludes future scheduled cases from missingCpt/missingCost/negativeMargin and Data Quality tickets, and counts medications/tray/labour_cost as direct costs', () => {
    const cases = [
      // Past priced case with ONLY medications_cost + tray_cost (must NOT count as missing direct cost)
      {
        id: 10,
        date: '2026-12-10',
        status: 'Completed',
        patient_id: 1,
        surgeon_id: 1,
        cpt_codes: ['29881'],
        duration_minutes: 60,
        actual_duration_minutes: 60,
        expected_reimbursement: 3200,
        supplies_cost: 0,
        implants_cost: 0,
        actual_labor_cost: 0,
        medications_cost: 120,
        tray_cost: 80
      },
      // Future scheduled case with empty CPT & $0 rev/cost — MUST be excluded
      {
        id: 11,
        date: '2027-01-20',
        status: 'Scheduled',
        patient_id: 2,
        surgeon_id: 1,
        cpt_codes: [],
        duration_minutes: 45,
        expected_reimbursement: 0,
        supplies_cost: 0,
        implants_cost: 0,
        actual_labor_cost: 100
      }
    ];

    const snap = extractFacilitySnapshot({ surgeries: cases, todayIso: '2026-12-23' });
    assert.equal(snap.futureScheduledCount, 1);
    assert.equal(snap.missingCostCount, 0);
    assert.equal(snap.missingCptCount, 0);
    assert.equal(snap.negativeMarginCount, 0);

    const dq = buildLiveDataQualityAudit(cases, [], [], [], [], { todayIso: '2026-12-23' });
    assert.equal(dq.futureScheduledExcludedCount, 1);
    assert.equal(dq.exceptionTickets.some((t) => t.surgeryId === 11), false);
    assert.equal(dq.domainScores.find((d) => d.domain === 'CPT & Procedural Coding').score, 100);
  });
});
