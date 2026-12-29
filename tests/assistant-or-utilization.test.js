import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_OR_TURNOVER_MINS,
  getCaseTurnoverMins,
  resolveEffectiveCaseTurnoverMins,
  resolveReliableCaseEndMin,
  buildLiveOrAndBlockUtilization,
  formatOrUtilizationAssistantSummary,
  formatSurgeonBlockedHoursSummary,
  isSurgeonHidden,
  computeHiddenSurgeonScenarioMetrics,
  describeTurnoverSource,
  buildCaseTurnoverSourceMap
} from '../src/services/liveCaseLogAnalyticsService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool
} from '../src/services/assistantControlRegistry.js';
import {
  computeAvgRevenuePerCaseMetrics,
  buildCommandCenterMetricPayload,
  buildSurgeonFilterOptions,
  buildExecutiveSummaryMetricPayload
} from '../src/utils/executiveKpiBreakdowns.js';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Assistant SHA Per-OR Utilization & Scheduled Surgeon Blocks', () => {
  it('attaches scheduled surgeon blocks to each OR and keeps unused ORs inactive', () => {
    const operatingRooms = [
      { id: 'r1', room_name: 'OR 1', room_number: '1', is_active: true },
      { id: 'r2', room_name: 'OR 2', room_number: '2', is_active: true },
      { id: 'r3', room_name: 'OR 3', room_number: '3', is_active: true },
      { id: 'r4', room_name: 'OR 4', room_number: '4', is_active: true }
    ];
    const surgeonsList = [
      { id: 1, firstname: 'Andrea', lastname: 'Basile' },
      { id: 2, firstname: 'Mark', lastname: 'Prysi' },
      { id: 3, firstname: 'Daniela', lastname: 'Burchhardt' }
    ];
    const orBlockSchedule = [
      { id: 10, date: '2026-12-01', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '16:00' },
      { id: 11, date: '2026-12-08', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '16:00' },
      { id: 12, date: '2026-12-02', room_name: 'OR 1', provider_name: 'Mark Prysi', start_time: '07:30', end_time: '16:00' },
      { id: 13, date: '2026-12-01', room_name: 'OR 2', provider_name: 'Daniela Burchhardt', start_time: '08:00', end_time: '16:00' }
    ];
    const surgeries = [
      {
        id: 'c1',
        date: '2026-12-01',
        or_room: 'OR 1',
        surgeon_id: 1,
        doctor_name: 'Andrea Basile',
        status: 'Completed',
        actual_duration_minutes: 180,
        turnover_minutes: 30
      },
      {
        id: 'c2',
        date: '2026-12-01',
        or_room: 'OR 1',
        surgeon_id: 1,
        doctor_name: 'Andrea Basile',
        status: 'Completed',
        actual_duration_minutes: 120,
        turnover_minutes: 0
      },
      {
        id: 'c3',
        date: '2026-12-01',
        or_room: 'OR 2',
        surgeon_id: 3,
        doctor_name: 'Daniela Burchhardt',
        status: 'Completed',
        actual_duration_minutes: 240,
        turnover_minutes: 0
      }
    ];

    const util = buildLiveOrAndBlockUtilization({
      surgeries,
      operatingRooms,
      orBlockSchedule,
      surgeonsList,
      windowStartDate: '2026-12-01',
      windowEndDate: '2026-12-31'
    });

    assert.ok(Array.isArray(util.blockInstances));
    const byRoom = Object.fromEntries(util.roomSnapshots.map((r) => [r.room_name, r]));

    assert.equal(byRoom['OR 1'].is_active_in_period, true);
    assert.equal(byRoom['OR 1'].case_count, 2);
    assert.equal(byRoom['OR 1'].scheduled_block_count, 3);
    assert.equal(byRoom['OR 1'].scheduled_block_hours, 26.5);
    assert.equal(byRoom['OR 1'].scheduled_surgeon_blocks[0].surgeon_name, 'Andrea Basile');
    assert.equal(byRoom['OR 1'].scheduled_surgeon_blocks[0].block_count, 2);
    assert.equal(byRoom['OR 1'].scheduled_surgeon_blocks[0].scheduled_hours, 18);
    assert.equal(byRoom['OR 1'].scheduled_surgeon_blocks[1].surgeon_name, 'Mark Prysi');
    assert.equal(byRoom['OR 1'].scheduled_surgeon_blocks[1].scheduled_hours, 8.5);

    assert.equal(byRoom['OR 2'].is_active_in_period, true);
    assert.equal(byRoom['OR 2'].scheduled_block_count, 1);
    assert.equal(byRoom['OR 2'].scheduled_block_hours, 8);
    assert.equal(byRoom['OR 2'].scheduled_surgeon_blocks[0].surgeon_name, 'Daniela Burchhardt');

    assert.equal(byRoom['OR 3'].is_active_in_period, false);
    assert.equal(byRoom['OR 3'].in_room_case_minutes, 0);
    assert.equal(byRoom['OR 3'].scheduled_block_count, 0);

    assert.equal(byRoom['OR 4'].is_active_in_period, false);
    assert.equal(byRoom['OR 4'].in_room_case_minutes, 0);

    // Full formatted summary
    const full = formatOrUtilizationAssistantSummary(util, { periodLabel: 'December 2026 (2026-12)' });
    assert.match(full, /ORs Used: 2 of 4 \(Used: OR 1, OR 2 \| Unused\/Closed: OR 3, OR 4\)/);
    // OR 1: Case 1 (30m SIS) + Case 2 (0m TO -> 25m default) = 55m; OR 2: Case 1 (missing TO -> 25m default) = 25m
    assert.match(full, /OR 1: 5\.92 hrs used \(5\.00h in-room \+ 0\.92h \/ 55m turnover \[30m SIS \+ 25m default\/gap\]\)/);
    assert.match(full, /Andrea Basile \(2 blocks, 18\.0h, 07:00-16:00\)/);
    assert.match(full, /Mark Prysi \(1 block, 8\.5h, 07:30-16:00\)/);
    assert.match(full, /OR 2: 4\.42 hrs used/);
    assert.match(full, /Daniela Burchhardt \(1 block, 8\.0h, 08:00-16:00\)/);
    assert.match(full, /OR 3: 0\.00 hrs used/);
    assert.match(full, /None scheduled/);

    // Compact summary for per-month rollup lines
    const compact = formatOrUtilizationAssistantSummary(util, { compact: true });
    assert.match(compact, /^ORsUsed=2\/4 \[/);
    assert.match(compact, /OR 1: 5\.92h\//);
    assert.match(compact, /Andrea Basile 18\.0h/);
  });

  it('applies mandatory Manual / Default 25m / Default gap rule across every active surgery', () => {
    assert.equal(DEFAULT_OR_TURNOVER_MINS, 25);
    assert.equal(getCaseTurnoverMins({}), 25);
    assert.equal(getCaseTurnoverMins({ turnover_time: 0 }), 25);
    assert.equal(getCaseTurnoverMins({ turnover_time: 18 }), 18);

    // Branch tests
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: {}, caseIndex: 0, prevCaseEndMin: null, startMin: 480 }),
      { appliedMinutes: 25, source: 'DEFAULT_25M', hasExplicitTo: false, explicitToVal: null, clockGapMins: null, isImputed: true }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: 15 }, caseIndex: 0, prevCaseEndMin: null, startMin: 480 }),
      { appliedMinutes: 15, source: 'RECORDED', hasExplicitTo: true, explicitToVal: 15, clockGapMins: null, isImputed: false }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: 30 }, caseIndex: 1, prevCaseEndMin: 540, startMin: 580 }),
      { appliedMinutes: 30, source: 'RECORDED', hasExplicitTo: true, explicitToVal: 30, clockGapMins: 40, isImputed: false }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: null }, caseIndex: 1, prevCaseEndMin: 540, startMin: 580 }),
      { appliedMinutes: 25, source: 'DEFAULT_25M', hasExplicitTo: false, explicitToVal: null, clockGapMins: 40, isImputed: true }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: 0 }, caseIndex: 1, prevCaseEndMin: 540, startMin: 565 }),
      { appliedMinutes: 25, source: 'DEFAULT_25M', hasExplicitTo: true, explicitToVal: 0, clockGapMins: 25, isImputed: true }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: 0 }, caseIndex: 2, prevCaseEndMin: 640, startMin: 655 }),
      { appliedMinutes: 15, source: 'GAP_CAPPED', hasExplicitTo: true, explicitToVal: 0, clockGapMins: 15, isImputed: true }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: { turnover_time: 0 }, caseIndex: 3, prevCaseEndMin: 715, startMin: 715 }),
      { appliedMinutes: 25, source: 'DEFAULT_25M', hasExplicitTo: true, explicitToVal: 0, clockGapMins: 0, isImputed: true }
    );
    assert.deepEqual(
      resolveEffectiveCaseTurnoverMins({ surgery: {}, caseIndex: 1, prevCaseEndMin: null, startMin: null }),
      { appliedMinutes: 25, source: 'DEFAULT_25M_NO_CLOCK', hasExplicitTo: false, explicitToVal: null, clockGapMins: null, isImputed: true }
    );

    // End-to-end 5-case day: 25 (Case 1) + 25 (gap>=25) + 15 (gap=15) + 25 (back-to-back) + 30 (manual) = 120m (30m recorded + 90m default/gap-adjusted)
    const util = buildLiveOrAndBlockUtilization({
      operatingRooms: [{ id: 'r1', room_name: 'OR 1', room_number: '1', is_active: true }],
      surgeonsList: [
        { id: 1, firstname: 'Andrea', lastname: 'Basile' },
        { id: 2, firstname: 'Mark', lastname: 'Prysi' }
      ],
      surgeries: [
        { id: 's1', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, start_time: '08:00', actual_duration_minutes: 60 },
        { id: 's2', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, start_time: '09:40', actual_duration_minutes: 60, turnover_time: null },
        { id: 's3', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 2, start_time: '10:55', actual_duration_minutes: 60, turnover_time: 0 },
        { id: 's4', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 2, start_time: '11:55', actual_duration_minutes: 60, turnover_time: 0 },
        { id: 's5', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, start_time: '13:30', actual_duration_minutes: 60, turnover_time: 30 }
      ]
    });

    const or1 = util.roomSnapshots[0];
    assert.equal(or1.turnover_minutes, 120);
    assert.equal(or1.recorded_turnover_minutes, 30);
    assert.equal(or1.imputed_turnover_minutes, 90);
    assert.equal(or1.default_25m_turnover_count, 3);
    assert.equal(or1.gap_capped_turnover_count, 1);
    assert.equal(or1.back_to_back_zero_gap_count, 1);

    const summary = formatOrUtilizationAssistantSummary(util, { periodLabel: 'December 2026' });
    assert.match(summary, /Turnover Total: 2\.00h \(120m = 30m recorded \+ 90m default\/gap-adjusted, 25m default rule\)/);
    assert.match(summary, /3 follow-on case\(s\) credited 25m default \| 1 case\(s\) capped to actual <25m gap \| 1 back-to-back \(0m gap\)/);
    assert.match(summary, /Dr\. Basile Andrea -> Dr\. Prysi Mark\): 15m gap -> 15m turnover applied/);
    assert.match(summary, /Dr\. Prysi Mark -> Dr\. Prysi Mark\): 0m gap -> 25m turnover applied/);
  });

  it('wires per-OR breakdown, block definitions, staffing windows, and explanation rule into Chatbot.jsx', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/Chatbot.jsx'), 'utf8');
    assert.ok(src.includes('formatOrUtilizationAssistantSummary'));
    assert.ok(src.includes('OR UTILIZATION EXPLANATION RULE'));
    assert.ok(src.includes('getORBlockDefinitions'));
    assert.ok(src.includes('getRoomStaffingWindows'));
    assert.ok(src.includes('OR UTILIZATION BY OPERATING ROOM & SCHEDULED SURGEON BLOCKS'));
    assert.ok(src.includes('how many ORs are used out of total configured ORs'));
    assert.ok(src.includes('25-minute default rule'));
    assert.ok(src.includes('manage_hidden_surgeons'));
    assert.ok(src.includes('ACTIVE SURGEON EXCLUSION FILTER'));
  });

  it('hides surgeons non-destructively and recalculates block hours, surgery time, and revenue per surgery', async () => {
    const surgeonsList = [
      { id: 1, firstname: 'Andrea', lastname: 'Basile' },
      { id: 2, firstname: 'Mark', lastname: 'Prysi' }
    ];
    const operatingRooms = [
      { id: 'r1', room_name: 'OR 1', room_number: '1', is_active: true },
      { id: 'r2', room_name: 'OR 2', room_number: '2', is_active: true }
    ];
    const orBlockSchedule = [
      { id: 1, date: '2026-12-01', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '15:00' }, // 8h = 480m
      { id: 2, date: '2026-12-01', room_name: 'OR 2', provider_name: 'Mark Prysi', start_time: '07:00', end_time: '15:00' }     // 8h = 480m
    ];
    const surgeries = [
      {
        id: 'c1', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, doctor_name: 'Andrea Basile',
        status: 'Completed', start_time: '08:00', actual_duration_minutes: 120, turnover_time: 0,
        expected_reimbursement: 4000, insurance_paid: 3000, supplies_cost: 500
      },
      {
        id: 'c2', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, doctor_name: 'Andrea Basile',
        status: 'Completed', start_time: '10:30', actual_duration_minutes: 60, turnover_time: 30,
        expected_reimbursement: 2000, insurance_paid: 1500, supplies_cost: 300
      },
      {
        id: 'c3', date: '2026-12-01', or_room: 'OR 2', surgeon_id: 2, doctor_name: 'Mark Prysi',
        status: 'Completed', start_time: '08:00', actual_duration_minutes: 180, turnover_time: 0,
        expected_reimbursement: 10000, insurance_paid: 8000, supplies_cost: 1000
      }
    ];

    // Direct isSurgeonHidden matching
    assert.equal(isSurgeonHidden(surgeries[2], [{ id: 2, name: 'Mark Prysi' }], surgeonsList), true);
    assert.equal(isSurgeonHidden(orBlockSchedule[1], ['Prysi'], surgeonsList), true);
    assert.equal(isSurgeonHidden(surgeries[0], [{ id: 2, name: 'Mark Prysi' }], surgeonsList), false);

    // Scenario with Dr. Mark Prysi hidden -> only Dr. Andrea Basile remains
    const scenario = computeHiddenSurgeonScenarioMetrics({
      surgeries,
      operatingRooms,
      orBlockSchedule,
      surgeonsList,
      hiddenSurgeons: [{ id: 2, name: 'Mark Prysi' }],
      windowStartDate: '2026-12-01',
      windowEndDate: '2026-12-31',
      periodLabel: '12/2026'
    });

    assert.equal(scenario.activeCaseCount, 2);
    assert.equal(scenario.excludedCaseCount, 1);
    assert.equal(scenario.blockTime.allocatedBlockHours, 8);
    assert.equal(scenario.blockTime.usedBlockHours, 3);     // 120 + 60 = 180m = 3h
    assert.equal(scenario.blockTime.unusedBlockHours, 5);   // 480 - 180 = 300m = 5h
    assert.equal(scenario.surgeryTime.totalSurgeryHours, 3);
    assert.equal(scenario.surgeryTime.totalTurnoverHours, 0.92); // 25m default + 30m manual = 55m
    assert.equal(scenario.surgeryTime.totalOccupiedOrHours, 3.92);
    assert.equal(scenario.surgeryTime.orsUsedCount, 1);
    assert.equal(scenario.revenue.totalExpectedRevenue, 6000);
    assert.equal(scenario.revenue.revenuePerSurgery, 3000);
    assert.equal(scenario.revenue.totalCollectedRevenue, 4500);
    assert.equal(scenario.revenue.collectedRevenuePerSurgery, 2250);

    // Tool #22 registration & execution
    assert.ok(ASSISTANT_CONTROL_TOOL_DECLARATIONS.some((d) => d.name === 'manage_hidden_surgeons'));
    const toolRes = await executeAssistantControlTool(
      'manage_hidden_surgeons',
      { action: 'hide', surgeonName: 'Dr. Mark Prysi' },
      {
        manageHiddenSurgeons: async ({ action, surgeonNames }) => ({
          ok: true,
          action,
          hiddenSurgeons: surgeonNames,
          unmatchedNames: [],
          metrics: scenario
        })
      },
      { userRole: 'facility_admin', facilityId: 'fac-1' }
    );
    assert.equal(toolRes.ok, true);
    assert.equal(toolRes.actionBadge, 'Hidden: 1 surgeon');
    assert.match(toolRes.summary, /Block Time: 3\.00h used \/ 5\.00h unused/);
    assert.match(toolRes.summary, /\$3,000\.00\/surgery/);

    // Static App.jsx wiring check
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('manageHiddenSurgeons'));
    assert.ok(appSrc.includes('Show All Surgeons'));
  });

  it('calculates Blocked OR Hours per surgeon (with per-OR split) and Total Blocked Time across all surgeons', () => {
    const operatingRooms = [
      { id: 'r1', room_name: 'OR 1', room_number: '1', is_active: true },
      { id: 'r2', room_name: 'OR 2', room_number: '2', is_active: true }
    ];
    const surgeonsList = [
      { id: 1, firstname: 'Andrea', lastname: 'Basile' },
      { id: 2, firstname: 'Mark', lastname: 'Prysi' }
    ];
    const orBlockSchedule = [
      { id: 1, date: '2026-12-01', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '16:00' }, // 9h
      { id: 2, date: '2026-12-08', room_name: 'OR 1', provider_name: 'Andrea Basile', start_time: '07:00', end_time: '16:00' }, // 9h
      { id: 3, date: '2026-12-10', room_name: 'OR 2', provider_name: 'Andrea Basile', start_time: '08:00', end_time: '16:00' }, // 8h (total Basile = 26h)
      { id: 4, date: '2026-12-02', room_name: 'OR 2', provider_name: 'Mark Prysi', start_time: '07:30', end_time: '16:00' }     // 8.5h (total all = 34.5h)
    ];
    const surgeries = [
      { id: 'c1', date: '2026-12-01', or_room: 'OR 1', surgeon_id: 1, doctor_name: 'Andrea Basile', status: 'Completed', start_time: '07:30', actual_duration_minutes: 180 }, // 3h in-block
      { id: 'c2', date: '2026-12-02', or_room: 'OR 2', surgeon_id: 2, doctor_name: 'Mark Prysi', status: 'Completed', start_time: '08:00', actual_duration_minutes: 150 }     // 2.5h in-block
    ];

    const util = buildLiveOrAndBlockUtilization({
      surgeries,
      operatingRooms,
      orBlockSchedule,
      surgeonsList,
      windowStartDate: '2026-12-01',
      windowEndDate: '2026-12-31'
    });

    assert.equal(util.facilityCapacitySummary.totalBlockedHours, 34.5);
    assert.equal(util.facilityCapacitySummary.totalBlockedMinutes, 2070);
    assert.equal(util.facilityCapacitySummary.totalBlockedBlocksCount, 4);
    assert.equal(util.facilityCapacitySummary.totalUsedInBlockHours, 5.5);
    assert.equal(util.facilityCapacitySummary.totalUnusedBlockHours, 29);

    assert.equal(util.surgeonBlockedHours.length, 2);
    const basile = util.surgeonBlockedHours[0];
    assert.equal(basile.surgeon_name, 'Andrea Basile');
    assert.equal(basile.total_blocked_hours, 26);
    assert.equal(basile.block_count, 3);
    assert.equal(basile.used_in_block_hours, 3);
    assert.equal(basile.unused_block_hours, 23);
    assert.deepEqual(
      basile.by_or.map((o) => `${o.room_name}:${o.blocked_hours}h`),
      ['OR 1:18h', 'OR 2:8h']
    );

    const prysi = util.surgeonBlockedHours[1];
    assert.equal(prysi.surgeon_name, 'Mark Prysi');
    assert.equal(prysi.total_blocked_hours, 8.5);
    assert.equal(prysi.used_in_block_hours, 2.5);
    assert.equal(prysi.unused_block_hours, 6);

    const blkText = formatSurgeonBlockedHoursSummary(util, { periodLabel: 'December 2026' });
    assert.match(blkText, /Total Blocked Time \(All Surgeons\): 34\.50 hrs \(2070 mins across 4 blocks, 2 surgeons\)/);
    assert.match(blkText, /Andrea Basile: 26\.00 hrs blocked \(1560m, 3 blocks — OR 1 18\.00h, OR 2 8\.00h\)/);
    assert.match(blkText, /Mark Prysi: 8\.50 hrs blocked \(510m, 1 block — OR 2 8\.50h\)/);

    const fullText = formatOrUtilizationAssistantSummary(util, { periodLabel: 'December 2026' });
    assert.ok(fullText.includes('[Blocked OR Time by Surgeon — December 2026]'));

    const compactText = formatOrUtilizationAssistantSummary(util, { compact: true });
    assert.match(compactText, /TotalBlocked=34\.50h \(4 blks\)/);

    // Scenario with Mark Prysi hidden -> only Andrea Basile (26.00h) remains
    const scenario = computeHiddenSurgeonScenarioMetrics({
      surgeries, operatingRooms, orBlockSchedule, surgeonsList,
      hiddenSurgeons: [{ id: 2, name: 'Mark Prysi' }],
      windowStartDate: '2026-12-01', windowEndDate: '2026-12-31'
    });
    assert.equal(scenario.blockTime.totalBlockedHours, 26);
    assert.equal(scenario.blockTime.perSurgeonBlockedHours.length, 1);
    assert.equal(scenario.blockTime.perSurgeonBlockedHours[0].surgeon_name, 'Andrea Basile');
  });

  it('rejects corrupted actual_end_time (e.g., 12:53 wall-clock stamp) so real gaps receive 25m default turnover', () => {
    // 08:30 = 510m, 90m dur -> real end 10:00 (600m); corrupted actual_end_time 12:53 (773m) must be ignored
    assert.equal(resolveReliableCaseEndMin(510, 90, '12:53'), 600);
    // Genuine actual_end_time within ±15m (e.g., 10:08 = 608m) is preserved
    assert.equal(resolveReliableCaseEndMin(510, 90, '10:08'), 608);
    // Missing startMin falls back to actual_end_time
    assert.equal(resolveReliableCaseEndMin(null, 90, '10:00'), 600);

    // Reproduces 2026-11-30 OR 2 Case 3 (08:30, 90m, bad 12:53) -> Case 4 (12:00, 75m, bad 12:53) -> Case 5 (13:15, 30m)
    const util = buildLiveOrAndBlockUtilization({
      operatingRooms: [{ id: 'r2', room_name: 'OR 2', room_number: '2', is_active: true }],
      surgeonsList: [
        { id: 1, firstname: 'George', lastname: 'Arcos' },
        { id: 2, firstname: 'William', lastname: 'Burmeister' }
      ],
      surgeries: [
        { id: 'c3', date: '2026-11-30', or_room: 'OR 2', surgeon_id: 1, start_time: '08:30', actual_end_time: '12:53', duration_minutes: 90, turnover_time: 0 },
        { id: 'c4', date: '2026-11-30', or_room: 'OR 2', surgeon_id: 2, start_time: '12:00', actual_end_time: '12:53', duration_minutes: 75, turnover_time: 0 },
        { id: 'c5', date: '2026-11-30', or_room: 'OR 2', surgeon_id: 2, start_time: '13:15', actual_end_time: '13:45', duration_minutes: 30, turnover_time: 0 }
      ]
    });

    const c4Audit = util.missingTurnoverCases.find((m) => m.case_id === 'c4');
    assert.equal(c4Audit.clock_gap_minutes, 120);
    assert.equal(c4Audit.applied_turnover_minutes, 25);
    assert.equal(c4Audit.applied_turnover_source, 'DEFAULT_25M');

    const c5Audit = util.missingTurnoverCases.find((m) => m.case_id === 'c5');
    assert.equal(c5Audit.clock_gap_minutes, 0);
    assert.equal(c5Audit.applied_turnover_minutes, 25);
    assert.equal(c5Audit.applied_turnover_source, 'DEFAULT_25M');

    // c3 (Case 1, 25m default) + c4 (120m gap, 25m default) + c5 (0m gap, 25m default) = 75m
    assert.equal(util.roomSnapshots[0].turnover_minutes, 75);
  });

  it('computes exact 2-decimal Average Revenue per Case for month and full year', () => {
    const surgeries = [
      // Nov 2026 active cases: 1000.50 + 2500.25 + 0 (pro-bono) = 3500.75 / 3 = 1166.92
      { id: 's1', date: '2026-11-02', revenue: 1000.5, status: 'completed' },
      { id: 's2', date: '2026-11-15', expected_reimbursement: 3000.25, write_off: 500, status: 'completed' },
      { id: 's3', date: '2026-11-20', revenue: 9999, is_probono: true, status: 'completed' },
      // Cancelled cases must be excluded from both revenue and case count
      { id: 's4', date: '2026-11-22', revenue: 5000, status: 'cancelled' },
      { id: 's5', date: '2026-11-23', revenue: 5000, status: 'Canceled' },
      { id: 's6', date: '2026-11-24', revenue: 5000, cancelled_at: '2026-11-24T10:00:00Z', status: 'scheduled' },
      // Oct 2026 active case: 4000.00 -> Year total: 7500.75 / 4 = 1875.19
      { id: 's7', date: '2026-10-10', revenue: 4000, status: 'completed' },
      // Prior year 2025 case must be ignored for 2026 metrics
      { id: 's8', date: '2025-11-05', revenue: 9000, status: 'completed' }
    ];

    const metrics = computeAvgRevenuePerCaseMetrics(surgeries, '2026-11-15');
    assert.equal(metrics.anchorYear, 2026);
    assert.equal(metrics.anchorMonth, 11);
    assert.equal(metrics.anchorMonthKey, '2026-11');
    assert.equal(metrics.anchorMonthLabel, 'Nov 2026');
    assert.equal(metrics.monthActiveCaseCount, 3);
    assert.equal(metrics.monthRevenueTotal, 3500.75);
    assert.equal(metrics.avgRevenuePerCaseMonth, 1166.92);
    assert.equal(metrics.yearActiveCaseCount, 4);
    assert.equal(metrics.yearRevenueTotal, 7500.75);
    assert.equal(metrics.avgRevenuePerCaseYear, 1875.19);
    assert.equal(metrics.yearMonthlyBreakdown.length, 12);
    assert.equal(metrics.yearMonthlyBreakdown[9].avgRevenuePerCase, 4000);
    assert.equal(metrics.yearMonthlyBreakdown[10].avgRevenuePerCase, 1166.92);

    const payload = buildCommandCenterMetricPayload({
      key: 'avg_rev_per_case',
      kpis: metrics,
      timeframe: 'Month',
      periodLabel: 'Nov 2026',
      includeAdvancedCosts: false,
      filteredSurgeries: surgeries.slice(0, 3)
    });
    assert.equal(payload.id, 'avg_rev_per_case');
    assert.equal(payload.value, '$1,166.92');
    assert.equal(payload.status, 'warn');
    assert.equal(payload.steps[0].value, '$1,166.92 / case');
    assert.equal(payload.steps[1].value, '$1,875.19 / case');
    assert.equal(payload.breakdownRows.length, 12);
    assert.match(payload.breakdownRows[10].label, /Nov 2026 \(Selected Month\)/);
  });

  it('builds deduplicated surgeon filter options and exact 2-decimal Avg Contribution Margin payload', () => {
    const surgeonsList = [
      { id: 1, firstname: 'Andrea', lastname: 'Basile' },
      { id: 2, firstname: 'Mark', lastname: 'Prysi' },
      { id: 3, firstname: 'George', lastname: 'Arcos' }
    ];
    const surgeries = [
      // Andrea Basile: 2 active cases (1000 - 200 = 800, 1500.50 - 300 = 1200.50) -> avg 1000.25 (direct), with overhead -100/-50 -> avg 925.25
      { id: 'c1', date: '2026-11-05', doctor_name: 'Dr. Andrea Basile', revenue: 1000, supplies_cost: 200, actual_labor_cost: 100, status: 'completed' },
      { id: 'c2', date: '2026-11-12', surgeon_id: 1, doctor: 'Basile, Andrea', revenue: 1500.5, implants_cost: 300, actual_room_cost: 50, status: 'completed' },
      // Cancelled case for Andrea must be excluded
      { id: 'c3', date: '2026-11-13', doctor_name: 'Andrea Basile', revenue: 9000, supplies_cost: 100, status: 'cancelled' },
      // Mark Prysi: 1 active case using doctor-only field (4000 - 500 = 3500) -> hidden/excluded but still returned!
      { id: 'c4', date: '2026-11-15', doctor: 'Mark Prysi', revenue: 4000, supplies_cost: 500, status: 'completed' }
    ];

    const optsDirect = buildSurgeonFilterOptions({
      surgeries,
      surgeonsList,
      hiddenSurgeons: [{ id: 2, name: 'Mark Prysi' }],
      includeAdvancedCosts: false
    });
    assert.equal(optsDirect.length, 3);
    // Active-period surgeons sorted first (caseCount desc, then name asc)
    assert.equal(optsDirect[0].name, 'Andrea Basile');
    assert.equal(optsDirect[0].caseCount, 2);
    assert.equal(optsDirect[0].totalMargin, 2000.5);
    assert.equal(optsDirect[0].avgContribution, 1000.25);
    assert.equal(optsDirect[0].included, true);

    assert.equal(optsDirect[1].name, 'Mark Prysi');
    assert.equal(optsDirect[1].caseCount, 1);
    assert.equal(optsDirect[1].avgContribution, 3500);
    assert.equal(optsDirect[1].included, false);

    assert.equal(optsDirect[2].name, 'George Arcos');
    assert.equal(optsDirect[2].caseCount, 0);
    assert.equal(optsDirect[2].included, true);

    // Doctor-only record matches isSurgeonHidden
    assert.equal(isSurgeonHidden({ id: 'c4', doctor: 'Mark Prysi' }, [{ id: 2, name: 'Mark Prysi' }], surgeonsList), true);

    // Including overhead changes Andrea's average contribution
    const optsLoaded = buildSurgeonFilterOptions({
      surgeries,
      surgeonsList,
      hiddenSurgeons: [],
      includeAdvancedCosts: true
    });
    const andreaLoaded = optsLoaded.find((o) => o.id === 1);
    assert.equal(andreaLoaded.avgContribution, 925.25);

    // Exec summary modal payload with Mark Prysi excluded
    const payload = buildExecutiveSummaryMetricPayload({
      key: 'avg_contribution',
      executiveOverviewMetrics: {
        operatingMargin: 2000.5,
        avgContribution: 1000.25,
        profitableCases: 2,
        totalCases: 2,
        specialtyDist: [{ name: 'Plastic / Cosmetic', value: 2, margin: 2000.5 }]
      },
      filteredSurgeries: surgeries.slice(0, 2),
      timeframe: 'Month',
      periodLabel: 'Nov 2026',
      includeAdvancedCosts: false,
      excludedSurgeons: ['Mark Prysi']
    });
    assert.equal(payload.id, 'avg_contribution');
    assert.equal(payload.value, '$1,000.25');
    assert.equal(payload.steps[0].value, '$2,000.50');
    assert.equal(payload.steps[1].value, '2 cases');
    assert.equal(payload.steps[2].value, '$1,000.25');
    assert.match(payload.assumptions[1], /Excluded from calculation \(1\): Mark Prysi/);

    // Zero active cases handled cleanly
    const zeroPayload = buildExecutiveSummaryMetricPayload({
      key: 'avg_contribution',
      executiveOverviewMetrics: { operatingMargin: 0, avgContribution: 0, profitableCases: 0, totalCases: 0, specialtyDist: [] },
      filteredSurgeries: [],
      timeframe: 'Month',
      periodLabel: 'Nov 2026'
    });
    assert.equal(zeroPayload.value, '$0.00');
    assert.equal(zeroPayload.status, 'neutral');
    assert.equal(zeroPayload.statusLabel, 'No Active Cases');
  });

  it('labels each case turnover source as Manual vs Default 25m / Default (gap) and tracks daily split', () => {
    assert.equal(describeTurnoverSource('RECORDED').kind, 'manual');
    assert.equal(describeTurnoverSource('RECORDED').label, 'Manual');
    assert.equal(describeTurnoverSource('DEFAULT_25M', { clockGapMins: 40 }).kind, 'default');
    assert.equal(describeTurnoverSource('DEFAULT_25M', { clockGapMins: 40 }).label, 'Default 25m');
    assert.equal(describeTurnoverSource('DEFAULT_25M', { clockGapMins: 0 }).label, 'Default 25m');
    assert.equal(describeTurnoverSource('DEFAULT_25M', { clockGapMins: null }).label, 'Default 25m');
    assert.equal(describeTurnoverSource('GAP_CAPPED', { appliedMinutes: 15, clockGapMins: 15 }).label, 'Default (gap)');
    assert.equal(describeTurnoverSource('CANCELLED').kind, 'none');
    assert.equal(describeTurnoverSource('CANCELLED').label, 'Cancelled');

    const surgeries = [
      { id: 't1', date: '2026-12-01', or_room: 'OR 1', start_time: '07:00', duration_minutes: 60, turnover_time: null },
      { id: 't2', date: '2026-12-01', or_room: 'OR 1', start_time: '08:30', duration_minutes: 60, turnover_time: 18 },
      { id: 't3', date: '2026-12-01', or_room: 'OR 1', start_time: '10:30', duration_minutes: 60, turnover_time: 0 },
      { id: 't4', date: '2026-12-01', or_room: 'OR 1', start_time: '11:45', duration_minutes: 60, turnover_time: null },
      { id: 't5', date: '2026-12-01', or_room: 'OR 1', start_time: '12:45', duration_minutes: 60, turnover_time: null },
      { id: 't6', date: '2026-12-01', or_room: 'OR 1', start_time: '15:00', duration_minutes: 60, status: 'cancelled' }
    ];

    const map = buildCaseTurnoverSourceMap(surgeries);
    assert.equal(map.get('t1').appliedMinutes, 25);
    assert.equal(map.get('t1').label, 'Default 25m');
    assert.equal(map.get('t2').appliedMinutes, 18);
    assert.equal(map.get('t2').kind, 'manual');
    assert.equal(map.get('t3').appliedMinutes, 25);
    assert.equal(map.get('t3').kind, 'default');
    assert.equal(map.get('t3').label, 'Default 25m');
    assert.equal(map.get('t4').appliedMinutes, 15);
    assert.equal(map.get('t4').label, 'Default (gap)');
    assert.equal(map.get('t5').appliedMinutes, 25);
    assert.equal(map.get('t5').label, 'Default 25m');
    assert.equal(map.get('t6').label, 'Cancelled');

    const util = buildLiveOrAndBlockUtilization({
      operatingRooms: [{ id: 'r1', room_name: 'OR 1', room_number: '1', is_active: true }],
      surgeries
    });
    const day = util.dailyRoomBreakdown[0];
    assert.equal(day.recorded_turnover_minutes, 18);
    assert.equal(day.imputed_turnover_minutes, 90); // 25 + 25 + 15 + 25
    assert.equal(day.turnover_minutes, 108);
  });
});
