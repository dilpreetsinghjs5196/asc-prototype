import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AgentOrchestrator } from '../src/agents/AgentOrchestrator.js';
import {
  dispatchToolCall,
  calculateGatewayTelemetry,
  getGatewayExecutionHistory,
  EXECUTION_STATUSES
} from '../src/services/aiToolGatewayService.js';
import { subscribeFacilityRealtime, db } from '../src/lib/supabase.js';
import {
  determineTasksForRealtimeEvent,
  runRealtimeAgentEvent,
  runFacilityReadinessScan,
  createRealtimeAgentController
} from '../src/services/realtimeAgentRunner.js';
import {
  NOTIFICATION_CATEGORIES,
  buildLiveSystemNotifications
} from '../src/services/notificationCenterService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function buildLiveFacilityFixture() {
  // 2026-12-15 is a Tuesday (UTC day_of_week = 2)
  const targetDate = '2026-12-15';
  const facilityId = 'fac-live-001';

  const patients = [
    {
      id: 'pat-101',
      facility_id: facilityId,
      name: 'Elena Rostova',
      mrn: 'MRN-884210',
      dob: '1968-04-12',
      hp_cleared: true,
      labs_cleared: true,
      prior_auth_status: 'APPROVED',
      payer_id: 'pay-bcbs',
      insurance_provider: 'Florida Blue'
    },
    {
      id: 'pat-phi-999',
      facility_id: facilityId,
      name: 'Alice Wonderland',
      mrn: 'MRN-998877',
      dob: '1975-09-19',
      hp_cleared: false,
      labs_cleared: false,
      prior_auth_status: 'DENIED',
      payer_id: 'pay-bcbs',
      insurance_provider: 'Florida Blue'
    }
  ];

  const surgeons = [
    {
      id: 11,
      facility_id: facilityId,
      firstname: 'Marcus',
      lastname: 'Vance',
      specialty: 'Orthopedics',
      status: 'Active'
    },
    {
      id: 12,
      facility_id: facilityId,
      firstname: 'Priya',
      lastname: 'Nair',
      specialty: 'Sports Medicine',
      status: 'Active'
    }
  ];

  const cptCodes = [
    {
      code: '27447',
      description: 'Total Knee Arthroplasty',
      category: 'Orthopedics',
      reimbursement: 11800,
      gross_charge: 41300,
      cost: 5200,
      average_duration: 90,
      turnover_time: 20
    },
    {
      code: '29881',
      description: 'Knee Arthroscopy Meniscectomy',
      category: 'Orthopedics',
      reimbursement: 4500,
      gross_charge: 15750,
      cost: 1200,
      average_duration: 45,
      turnover_time: 15
    }
  ];

  const operatingRooms = [
    { id: 'or-1', facility_id: facilityId, name: 'OR 1', room_number: 1, hourly_cost_rate: 600, is_active: true },
    { id: 'or-2', facility_id: facilityId, name: 'OR 2', room_number: 2, hourly_cost_rate: 550, is_active: true }
  ];

  const roomStaffingWindows = [
    {
      id: 'win-or1-tue',
      operating_room_id: 'or-1',
      room_name: 'OR 1',
      day_of_week: 2,
      start_time: '07:30',
      end_time: '16:30',
      gross_staffed_minutes: 540,
      is_active: true
    },
    {
      id: 'win-or2-tue',
      operating_room_id: 'or-2',
      room_name: 'OR 2',
      day_of_week: 2,
      start_time: '07:30',
      end_time: '16:30',
      gross_staffed_minutes: 540,
      is_active: true
    }
  ];

  const orBlockSchedule = [
    {
      id: 'blk-live-1',
      facility_id: facilityId,
      date: targetDate,
      room_name: 'OR 1',
      surgeon_id: 11,
      provider_name: 'Dr. Marcus Vance',
      start_time: '07:30',
      end_time: '12:30'
    }
  ];

  const staffList = [
    { id: 'st-crna-1', firstname: 'Jordan', lastname: 'Lee', role: 'CRNA Anesthesiologist', is_active: true },
    { id: 'st-rn-1', firstname: 'Taylor', lastname: 'Brooks', role: 'Circulator Nurse RN', is_active: true },
    { id: 'st-cst-1', firstname: 'Sam', lastname: 'Rivera', role: 'Scrub Tech CST', is_active: true }
  ];

  const staffShifts = [
    { id: 'sh-1', staff_id: 'st-crna-1', shift_date: targetDate, start_time: '07:00', end_time: '17:00' },
    { id: 'sh-2', staff_id: 'st-rn-1', shift_date: targetDate, start_time: '07:00', end_time: '17:00' },
    { id: 'sh-3', staff_id: 'st-cst-1', shift_date: targetDate, start_time: '07:00', end_time: '17:00' }
  ];

  const payers = [
    { id: 'pay-bcbs', name: 'Florida Blue', payer_code: 'FLBCBS', payer_category: 'COMMERCIAL' }
  ];

  const payerContracts = [
    {
      id: 'ctr-bcbs-1',
      payer_id: 'pay-bcbs',
      reimbursement_methodology: 'PERCENT_OF_MEDICARE',
      medicare_multiplier: 1.25,
      patient_coinsurance_pct: 15,
      effective_date: '2026-01-01',
      termination_date: '2027-12-31'
    }
  ];

  const surgeries = [
    {
      id: 501,
      facility_id: facilityId,
      case_number: 'CASE-501',
      date: '2026-12-01',
      start_time: '08:00',
      duration_minutes: 95,
      turnover_time: 18,
      status: 'Completed',
      surgeon_id: 11,
      operating_room_id: 'or-1',
      or_room: 'OR 1',
      patient_id: 'pat-101',
      patient_mrn: 'MRN-884210',
      primary_payer_id: 'pay-bcbs',
      payer_id: 'pay-bcbs',
      cpt_codes: '27447',
      procedure_name: 'Total Knee Arthroplasty',
      supplies_cost: 1100,
      implants_cost: 3400,
      billed_amount: 41300,
      expected_reimbursement: 12400,
      insurance_paid: 10540,
      patient_balance: 1860,
      claim_status: 'PAID',
      payment_status: 'PAID',
      hp_cleared: true,
      labs_cleared: true,
      prior_auth_status: 'APPROVED'
    },
    {
      id: 502,
      facility_id: facilityId,
      case_number: 'CASE-502',
      date: targetDate,
      start_time: '07:30',
      duration_minutes: 80,
      turnover_time: 20,
      status: 'Scheduled',
      surgeon_id: 12,
      operating_room_id: 'or-1',
      or_room: 'OR 1',
      patient_id: 'pat-101',
      patient_mrn: 'MRN-884210',
      primary_payer_id: 'pay-bcbs',
      payer_id: 'pay-bcbs',
      cpt_codes: '29881',
      procedure_name: 'Knee Arthroscopy Meniscectomy',
      supplies_cost: 450,
      implants_cost: 0,
      billed_amount: 10325,
      expected_reimbursement: 3687.5,
      claim_status: 'SCHEDULED',
      hp_cleared: true,
      labs_cleared: true,
      prior_auth_status: 'APPROVED'
    },
    {
      id: 503,
      facility_id: facilityId,
      case_number: 'CASE-503',
      date: targetDate,
      start_time: '13:00',
      duration_minutes: 45,
      status: 'Cancelled',
      surgeon_id: 11,
      operating_room_id: 'or-2',
      or_room: 'OR 2',
      primary_payer_id: 'pay-bcbs',
      cpt_codes: '29881',
      procedure_name: 'Knee Arthroscopy Meniscectomy',
      supplies_cost: 400,
      implants_cost: 0,
      expected_reimbursement: 2950
    },
    {
      id: 504,
      facility_id: facilityId,
      case_number: 'CASE-504',
      date: '2026-12-18',
      start_time: '10:00',
      duration_minutes: 60,
      status: 'Waitlist',
      surgeon_id: 11,
      primary_payer_id: 'pay-bcbs',
      cpt_codes: '29881',
      procedure_name: 'Knee Arthroscopy Meniscectomy',
      supplies_cost: 400,
      implants_cost: 0,
      expected_reimbursement: 2950,
      claim_status: 'READY_TO_BILL',
      hp_cleared: false,
      labs_cleared: false,
      prior_auth_status: 'DENIED'
    }
  ];

  return {
    facilityId,
    activeFacility: { id: facilityId, name: 'Naples Live ASC' },
    targetDate,
    patients,
    surgeons,
    cptCodes,
    surgeries,
    staffList,
    staffShifts,
    staffTimeOff: [],
    staffCredentials: [],
    operatingRooms,
    orBlockSchedule,
    orBlockDefinitions: [],
    roomStaffingWindows,
    payers,
    payerContracts
  };
}

describe('1. 8-Agent Live Pipeline (AgentOrchestrator)', () => {
  test('executes all 8 agents with live systemContext, propagates upstream context, and resolves real profit/staff/slots/contracts', async () => {
    const systemContext = buildLiveFacilityFixture();
    const orchestrator = new AgentOrchestrator('REQ-LIVE-8-001', 'realtime_event');

    const tasks = [
      {
        agent: 'patient',
        action: 'validate_intake_and_clearance',
        dependsOn: [],
        date: systemContext.targetDate,
        patient: { id: 'pat-101', name: 'Elena Rostova', mrn: 'MRN-884210' },
        procedure: { description: 'Total Knee Arthroplasty', date: systemContext.targetDate }
      },
      {
        agent: 'cpt',
        action: 'verify_cpt_coding',
        dependsOn: ['patient'],
        surgeon: 11,
        procedure: { description: 'Total Knee Arthroplasty', date: systemContext.targetDate }
      },
      {
        agent: 'cost',
        action: 'estimate_case_margin',
        dependsOn: ['cpt'],
        orRoom: 'OR 1',
        input: { suppliesCost: 1100, implantCost: 3400 }
      },
      {
        agent: 'orTime',
        action: 'predict_or_duration',
        dependsOn: ['cpt'],
        surgeon: 11
      },
      {
        agent: 'staff',
        action: 'verify_staffing_coverage',
        dependsOn: ['cpt'],
        date: systemContext.targetDate,
        startTime: '10:00',
        durationMinutes: 90,
        surgeon: 11
      },
      {
        agent: 'scheduling',
        action: 'check_schedule_conflicts',
        dependsOn: ['orTime', 'staff'],
        date: systemContext.targetDate,
        startTime: '10:00',
        surgeon: 11
      },
      {
        agent: 'optimization',
        action: 'optimize_backfill_capacity',
        dependsOn: ['scheduling', 'cost'],
        date: systemContext.targetDate
      },
      {
        agent: 'billing',
        action: 'verify_prebill_readiness',
        dependsOn: ['cost', 'patient', 'cpt'],
        facilityId: systemContext.facilityId,
        date: systemContext.targetDate,
        hp_cleared: true,
        labs_cleared: true,
        prior_auth_status: 'APPROVED'
      }
    ];

    const finalContext = await orchestrator.executePipeline(tasks, systemContext);

    const expectedAgents = ['patient', 'cpt', 'cost', 'orTime', 'staff', 'scheduling', 'optimization', 'billing'];
    const completedAgents = finalContext.agentHistory
      .filter((h) => h.status === 'completed')
      .map((h) => h.agentName);
    const failedAgents = finalContext.agentHistory.filter((h) => h.status === 'failed');

    assert.equal(failedAgents.length, 0, `Expected 0 failed agents, got: ${JSON.stringify(failedAgents)}`);
    for (const agentName of expectedAgents) {
      assert.ok(completedAgents.includes(agentName), `Expected agent "${agentName}" to complete`);
    }

    // Upstream propagation checks
    assert.equal(finalContext.patient.matched, true);
    assert.equal(finalContext.cpt.primaryCpt.code, '27447');
    assert.equal(finalContext.costs.cptCode, '27447');
    assert.equal(finalContext.orTime.cptCode, '27447');

    // CostAgent computes real positive net profit from resolved revenue (never 0 - totalCost)
    assert.ok(finalContext.costs.expectedRevenue > 0, 'CostAgent must resolve positive expectedRevenue');
    assert.ok(finalContext.costs.totalCost > 0, 'CostAgent must compute positive totalCost');
    assert.ok(finalContext.costs.netProfit > 0, 'CostAgent must compute positive netProfit for profitable CPT 27447');
    assert.equal(
      finalContext.costs.netProfit,
      Number((finalContext.costs.expectedRevenue - finalContext.costs.totalCost).toFixed(2))
    );
    assert.equal(finalContext.costs.benchmarks.operatingRoomRateApplied, true);

    // StaffAgent & SchedulingAgent evaluate live shifts, rooms, and staffing windows
    assert.equal(finalContext.staff.basis, 'Live facility staff roster');
    assert.equal(finalContext.staff.availabilityConfirmed, true);
    assert.equal(finalContext.schedule.basis, 'Live OR schedule + room_staffing_windows');
    assert.ok(finalContext.schedule.feasibleSlots.length > 0, 'SchedulingAgent must find real open slots');
    assert.equal(finalContext.schedule.conflictsDetected, false);
    assert.equal(finalContext.schedule.feasibleSlots[0].blockOwnership, 'SURGEON_BLOCK');

    // OptimizationAgent uses live backlog/rooms/windows
    assert.equal(finalContext.optimization.basis, 'Live operatingRooms + roomStaffingWindows + cptCodes');
    assert.ok(finalContext.optimization.selectedSurgeries.length > 0);
    assert.ok(finalContext.optimization.currentProfit > 0);

    // BillingAgent resolves contract multiplier (11800 * 1.25 = 14750) cleanly
    assert.equal(finalContext.billing.paymentStatus, 'ready_for_submission');
    assert.equal(finalContext.billing.payer?.payerName, 'Florida Blue');
    assert.equal(finalContext.billing.expectedReimbursement, 14750);
    assert.equal(finalContext.billing.estimatedPatientResponsibility, Number((14750 * 0.15).toFixed(2)));

    // Verify BillingAgent does not reference removed calculateExpectedReimbursement
    const billingSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/agents/billing/BillingAgent.js'), 'utf8');
    assert.equal(billingSrc.includes('calculateExpectedReimbursement'), false);
  });

  test('StaffAgent and SchedulingAgent detect real time-off gaps and OR room overlap conflicts', async () => {
    const systemContext = buildLiveFacilityFixture();
    systemContext.staffTimeOff = [
      { id: 'to-1', staff_id: 'st-crna-1', start_date: systemContext.targetDate, end_date: systemContext.targetDate, time_off_type: 'PTO', status: 'approved' }
    ];

    const orchestrator = new AgentOrchestrator('REQ-LIVE-CONFLICT', 'realtime_event');
    const result = await orchestrator.executePipeline([
      {
        agent: 'staff',
        action: 'verify_staffing_coverage',
        dependsOn: [],
        date: systemContext.targetDate,
        startTime: '08:00',
        durationMinutes: 60,
        surgeon: 11
      },
      {
        agent: 'scheduling',
        action: 'check_schedule_conflicts',
        dependsOn: ['staff'],
        date: systemContext.targetDate,
        startTime: '08:00',
        durationMinutes: 60,
        orRoom: 'OR 1',
        surgeon: 11
      }
    ], systemContext);

    assert.equal(result.staff.availabilityConfirmed, false);
    assert.ok(result.staff.coverageGaps.includes('Anesthesiologist'));
    assert.ok(result.staff.timeOffConflicts.length > 0);
    assert.equal(result.schedule.conflictsDetected, true);
    assert.ok(result.schedule.conflicts.some((c) => c.type === 'OR_ROOM_OVERLAP'));
  });
});

describe('2. AI Tool Gateway (aiToolGatewayService)', () => {
  test('calculateGatewayTelemetry([]) returns zeroed telemetry and source has no 3412/99.4 hardcodes', () => {
    const emptyTelemetry = calculateGatewayTelemetry([]);
    assert.equal(emptyTelemetry.totalInvocations24h, 0);
    assert.equal(emptyTelemetry.gatewaySuccessRatePct, 0);
    assert.equal(emptyTelemetry.avgGatewayLatencyMs, 0);
    assert.equal(emptyTelemetry.successfulInvocationsCount, 0);
    assert.equal(emptyTelemetry.blockedInvocationsCount, 0);
    assert.equal(emptyTelemetry.errorInvocationsCount, 0);

    const gatewaySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/aiToolGatewayService.js'), 'utf8');
    assert.equal(/\b3412\b/.test(gatewaySrc), false);
    assert.equal(/\b99\.4\b/.test(gatewaySrc), false);
  });

  test('dispatchToolCall with liveContext computes live facility results rather than SEED_* data', () => {
    const liveContext = {
      activeFacility: { id: 'fac-live-gw', name: 'Live Gateway ASC' },
      surgeons: [
        { id: 901, firstname: 'Ada', lastname: 'Lovelace', specialty: 'Orthopedics', status: 'Active' }
      ],
      patients: [
        { id: 'p-gw-1', name: 'Test Patient', mrn: 'MRN-770011' }
      ],
      cptCodes: [
        { code: '27447', description: 'Total Knee Arthroplasty', reimbursement: 12000, cost: 4800, average_duration: 90 }
      ],
      payers: [
        { id: 'pay-live-1', name: 'LiveCare Health', payer_code: 'LIVE1', payer_category: 'COMMERCIAL' }
      ],
      payerContracts: [
        { id: 'ctr-live-1', payer_id: 'pay-live-1', reimbursement_methodology: 'PERCENT_OF_MEDICARE', medicare_multiplier: 1.1 }
      ],
      operatingRooms: [
        { id: 'or-gw-9', name: 'OR-Live-9', room_number: 9, is_active: true }
      ],
      orBlockSchedule: [
        { id: 'blk-gw-1', date: '2026-12-15', room_name: 'OR-Live-9', surgeon_id: 901, provider_name: 'Dr. Ada Lovelace', start_time: '08:00', end_time: '14:00' }
      ],
      roomStaffingWindows: [
        { id: 'win-gw-9', operating_room_id: 'or-gw-9', room_name: 'OR-Live-9', day_of_week: 2, start_time: '07:30', end_time: '16:30', gross_staffed_minutes: 540, is_active: true }
      ],
      staffList: [],
      surgeries: [
        {
          id: 9001,
          case_number: 'LIVE-77',
          date: '2026-12-15',
          duration_minutes: 90,
          status: 'Completed',
          surgeon_id: 901,
          doctor_name: 'Dr. Ada Lovelace',
          patient_id: 'p-gw-1',
          operating_room_id: 'or-gw-9',
          or_room: 'OR-Live-9',
          primary_payer_id: 'pay-live-1',
          payers: { id: 'pay-live-1', name: 'LiveCare Health', payer_category: 'COMMERCIAL' },
          cpt_codes: '27447',
          billed_amount: 42000,
          expected_reimbursement: 12000,
          insurance_paid: 11500,
          supplies_cost: 1200,
          implants_cost: 3200,
          claim_status: 'DENIED',
          carc_codes: 'CO-50'
        }
      ]
    };

    const sessionContext = {
      facilityId: 'fac-live-gw',
      userId: 'usr-gw-test',
      role: 'facility_admin',
      liveContext
    };

    const surgeonRes = dispatchToolCall('surgeon_intelligence_get_profile', {}, sessionContext);
    assert.equal(surgeonRes.status, EXECUTION_STATUSES.SUCCESS);
    assert.ok(surgeonRes.data.some((row) => String(row.surgeonName).includes('Lovelace')));
    assert.equal(surgeonRes.data.some((row) => String(row.surgeonName).includes('Marcus Vance')), false);

    const payerRes = dispatchToolCall('payer_intelligence_portfolio_summary', {}, sessionContext);
    assert.equal(payerRes.status, EXECUTION_STATUSES.SUCCESS);
    assert.ok(payerRes.data.some((row) => row.payerName === 'LiveCare Health'));

    const kpiRes = dispatchToolCall('facility_executive_kpis_synthesis', {}, sessionContext);
    assert.equal(kpiRes.status, EXECUTION_STATUSES.SUCCESS);
    assert.equal(kpiRes.data.length, 1);
    assert.ok(kpiRes.data[0].totalNetRevenue > 0);

    const claimRes = dispatchToolCall('claim_scrubber_rejection_audit', {}, sessionContext);
    assert.equal(claimRes.status, EXECUTION_STATUSES.SUCCESS);
    assert.ok(claimRes.data.some((row) => row.claimId === 'CLM-LIVE-77' && row.primaryPayer === 'LiveCare Health'));
    assert.equal(claimRes.data.some((row) => row.claimId === 'CLM-9081'), false);

    const liveTelemetry = calculateGatewayTelemetry();
    assert.ok(getGatewayExecutionHistory().length >= 4);
    assert.ok(liveTelemetry.totalInvocations24h >= 4);
    assert.equal(liveTelemetry.gatewaySuccessRatePct, 100);
  });
});

describe('3. Chatbot & Gemini Guard (gemini.js / Chatbot.jsx)', () => {
  test('gemini.js enforces active facility requirement and <64KB contextData cap with no hardcoded facility fallback', () => {
    const geminiSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/gemini.js'), 'utf8');

    assert.match(geminiSrc, /if\s*\(!activeFacilityId\)/);
    assert.match(geminiSrc, /No active facility is selected/);
    assert.equal(geminiSrc.includes('00000000-0000-0000-0000-000000000002'), false);
    assert.equal(geminiSrc.includes('00000000-0000-0000-0000-000000000001'), false);

    const capMatch = geminiSrc.match(/MAX_SAFE_PROXY_CONTEXT_CHARS\s*=\s*(\d+)/);
    assert.ok(capMatch, 'MAX_SAFE_PROXY_CONTEXT_CHARS constant must be defined');
    const maxChars = Number(capMatch[1]);
    assert.ok(maxChars > 0 && maxChars < 64000, `Expected MAX_SAFE_PROXY_CONTEXT_CHARS < 64000, got ${maxChars}`);
    assert.match(geminiSrc, /facilityId:\s*activeFacilityId/);
  });

  test('Chatbot.jsx omits settings?.gemini_api_key check, bounds context <64KB, and uses canonical start_time and component cost fields', () => {
    const chatbotSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Chatbot.jsx'), 'utf8');

    assert.equal(chatbotSrc.includes('gemini_api_key'), false);

    const ctxCapMatch = chatbotSrc.match(/MAX_CONTEXT_CHARS\s*=\s*(\d+)/);
    assert.ok(ctxCapMatch, 'Chatbot.jsx must bound context with MAX_CONTEXT_CHARS');
    assert.ok(Number(ctxCapMatch[1]) < 64000);

    // Must prioritize start_time over legacy s.time and sum live cost components
    assert.match(chatbotSrc, /s\.start_time\s*\|\|\s*s\.time/);
    assert.doesNotMatch(chatbotSrc, /\$\{s\.time\}/);
    assert.match(chatbotSrc, /s\.supplies_cost/);
    assert.match(chatbotSrc, /s\.implants_cost/);
    assert.match(chatbotSrc, /s\.expected_reimbursement/);
    assert.match(chatbotSrc, /deidentifyTextForAI/);
  });
});

describe('4. Realtime Runner & Notification Integration', () => {
  test('subscribeFacilityRealtime degrades safely when facilityId is missing or Supabase client is unconfigured', () => {
    const noFac = subscribeFacilityRealtime(null, () => {});
    assert.equal(noFac.status, 'UNAVAILABLE');
    assert.equal(noFac.channelName, null);
    assert.doesNotThrow(() => noFac.unsubscribe());

    const unconfigured = subscribeFacilityRealtime('fac-live-001', () => {});
    assert.equal(unconfigured.status, 'UNAVAILABLE');
    assert.equal(unconfigured.channelName, null);
    assert.doesNotThrow(() => unconfigured.unsubscribe());

    const viaDb = db.subscribeFacilityRealtime('fac-live-001', () => {});
    assert.equal(viaDb.status, 'UNAVAILABLE');
    assert.doesNotThrow(() => viaDb.unsubscribe());
  });

  test('determineTasksForRealtimeEvent routes surgeries, claims, and staff_time_off events accurately', () => {
    const sysCtx = buildLiveFacilityFixture();

    const cancelTasks = determineTasksForRealtimeEvent(
      { table: 'surgeries', eventType: 'UPDATE', new: { id: 503, status: 'Cancelled', date: '2026-12-15', duration_minutes: 45 } },
      sysCtx
    );
    assert.deepEqual(
      cancelTasks.map((t) => t.agent),
      ['scheduling', 'optimization']
    );
    assert.deepEqual(cancelTasks[1].dependsOn, ['scheduling']);

    const completedTasks = determineTasksForRealtimeEvent(
      { table: 'surgeries', eventType: 'UPDATE', new: { id: 501, status: 'Completed', date: '2026-12-01', cpt_codes: '27447' } },
      sysCtx
    );
    assert.deepEqual(
      completedTasks.map((t) => t.agent),
      ['cost', 'billing']
    );
    assert.deepEqual(completedTasks[1].dependsOn, ['cost']);

    const claimTasks = determineTasksForRealtimeEvent(
      { table: 'claims', eventType: 'INSERT', new: { id: 'clm-22', surgery_id: 501, service_date: '2026-12-01', total_gross_charge: 12000 } },
      sysCtx
    );
    assert.deepEqual(claimTasks.map((t) => t.agent), ['billing']);
    assert.equal(claimTasks[0].action, 'scrub_claim');

    const timeOffTasks = determineTasksForRealtimeEvent(
      { table: 'staff_time_off', eventType: 'INSERT', new: { id: 'to-9', staff_id: 'st-crna-1', start_date: '2026-12-15' } },
      sysCtx
    );
    assert.deepEqual(timeOffTasks.map((t) => t.agent), ['staff']);
    assert.equal(timeOffTasks[0].action, 'check_roster_coverage');
  });

  test('runRealtimeAgentEvent & runFacilityReadinessScan scrub PHI and merge cleanly into NotificationCenter', async () => {
    const sysCtx = buildLiveFacilityFixture();

    const eventRes = await runRealtimeAgentEvent(
      {
        table: 'surgeries',
        eventType: 'UPDATE',
        new: {
          id: 777,
          case_number: 'CASE-777',
          date: '2026-12-15',
          start_time: '10:00',
          duration_minutes: 60,
          status: 'Scheduled',
          patient_id: 'pat-phi-999',
          patient_name: 'Alice Wonderland',
          patient_mrn: 'MRN-998877',
          procedure_name: 'Total Knee Arthroplasty for Alice Wonderland SSN 123-45-6789 email alice@example.com phone 555-234-5678',
          cpt_codes: '27447',
          surgeon_id: 11,
          primary_payer_id: 'pay-bcbs',
          hp_cleared: false,
          labs_cleared: false,
          prior_auth_status: 'DENIED'
        }
      },
      sysCtx
    );

    assert.ok(eventRes.alerts.length > 0, 'Blocked clearances must emit realtime alerts');
    const serializedAlerts = JSON.stringify(eventRes.alerts);
    assert.equal(serializedAlerts.includes('Alice Wonderland'), false, 'Patient name PHI must not leak into alerts');
    assert.equal(serializedAlerts.includes('998877'), false, 'Raw unmasked MRN must not leak into alerts');
    assert.equal(serializedAlerts.includes('123-45-6789'), false, 'SSN must be scrubbed');
    assert.equal(serializedAlerts.includes('alice@example.com'), false, 'Email must be scrubbed');
    assert.equal(serializedAlerts.includes('555-234-5678'), false, 'Phone must be scrubbed');
    assert.ok(serializedAlerts.includes('***877'), 'Masked MRN suffix should be preserved');

    const validCategories = new Set(Object.values(NOTIFICATION_CATEGORIES));
    for (const alert of eventRes.alerts) {
      assert.ok(alert.id && typeof alert.id === 'string');
      assert.ok(validCategories.has(alert.category));
      assert.ok(['critical', 'warning', 'info', 'success'].includes(alert.severity));
      assert.ok(alert.title && alert.message && alert.targetTab && alert.actionLabel && alert.createdAt);
    }

    const scanRes = await runFacilityReadinessScan(sysCtx);
    assert.ok(scanRes.scannedCount >= 1);
    assert.ok(scanRes.alerts.length > 0);
    const scanText = JSON.stringify(scanRes.alerts);
    assert.equal(scanText.includes('Alice Wonderland'), false);

    const merged = buildLiveSystemNotifications({
      surgeries: sysCtx.surgeries,
      facility: sysCtx.activeFacility,
      realtimeAgentAlerts: eventRes.alerts
    });
    for (const alert of eventRes.alerts) {
      assert.ok(merged.some((n) => n.id === alert.id), `Expected merged notifications to include ${alert.id}`);
    }
  });

  test('createRealtimeAgentController debounces duplicate/burst events and rejects stale out-of-order timestamps', async () => {
    const sysCtx = buildLiveFacilityFixture();
    const emittedBatches = [];

    const controller = createRealtimeAgentController({
      getSystemContext: () => sysCtx,
      debounceMs: 25,
      onAlerts: (alerts, meta) => {
        emittedBatches.push({ alerts, meta });
      }
    });

    try {
      const firstAccepted = controller.enqueueEvent({
        table: 'surgeries',
        eventType: 'UPDATE',
        commitTimestamp: '2026-12-11T10:05:00.000Z',
        new: { id: 504, status: 'Waitlist', updated_at: '2026-12-11T10:05:00.000Z' }
      });
      assert.equal(firstAccepted, true);

      // Exact duplicate signature should be dropped immediately
      const dupAccepted = controller.enqueueEvent({
        table: 'surgeries',
        eventType: 'UPDATE',
        commitTimestamp: '2026-12-11T10:05:00.000Z',
        new: { id: 504, status: 'Waitlist', updated_at: '2026-12-11T10:05:00.000Z' }
      });
      assert.equal(dupAccepted, false);

      // Out-of-order older timestamp for same record must be rejected
      const staleAccepted = controller.enqueueEvent({
        table: 'surgeries',
        eventType: 'UPDATE',
        commitTimestamp: '2026-12-11T10:04:00.000Z',
        new: { id: 504, status: 'Scheduled', updated_at: '2026-12-11T10:04:00.000Z' }
      });
      assert.equal(staleAccepted, false);

      // Newer burst update coalesces onto same pending key before flush
      const burstAccepted = controller.enqueueEvent({
        table: 'surgeries',
        eventType: 'UPDATE',
        commitTimestamp: '2026-12-11T10:06:00.000Z',
        new: { id: 504, status: 'Cancelled', date: '2026-12-15', updated_at: '2026-12-11T10:06:00.000Z' }
      });
      assert.equal(burstAccepted, true);

      const flushed = await controller.flush();
      assert.ok(Array.isArray(flushed) && flushed.length > 0);
      assert.equal(emittedBatches.length, 1);
      assert.equal(emittedBatches[0].meta.processedCount, 1);
    } finally {
      controller.dispose();
    }
  });
});

describe('5. Maestro Zero-Purple Compliance Audit', () => {
  const TARGET_FILES = [
    'src/App.jsx',
    'src/agents/AgentOrchestrator.js',
    'src/agents/agentHelpers.js',
    'src/agents/CPTAgent.js',
    'src/agents/patient/PatientIntakeAgent.js',
    'src/agents/cost/CostAgent.js',
    'src/agents/staff/StaffAgent.js',
    'src/agents/orTime/ORTimeAgent.js',
    'src/agents/scheduling/SchedulingAgent.js',
    'src/agents/optimization/OROptimizationAgent.js',
    'src/agents/billing/BillingAgent.js',
    'src/services/aiToolGatewayService.js',
    'src/services/aiAnalystService.js',
    'src/services/aiOperations/HistoricalIntelligence.js',
    'src/services/realtimeAgentRunner.js',
    'src/services/notificationCenterService.js',
    'src/lib/gemini.js',
    'src/lib/supabase.js',
    'src/components/AIOperationsAnalyst.jsx',
    'src/components/MultiAgentConsole.jsx',
    'src/components/AIAnalystView.jsx',
    'src/components/AIToolGatewayView.jsx',
    'src/components/NotificationCenter.jsx',
    'src/components/NotificationCenter.css',
    'src/components/Chatbot.jsx'
  ];

  const FORBIDDEN_PURPLE_REGEX = /\b(purple|violet|indigo|magenta|fuchsia)\b|#(?:7c3aed|8b5cf6|6366f1|4f46e5|a855f7|d946ef|9333ea|6d28d9|5b21b6|4338ca|3730a3)\b/i;

  test('all files modified or created for realtime-live-agents.md contain zero purple/violet/indigo/magenta/fuchsia tokens', () => {
    const violations = [];
    for (const relPath of TARGET_FILES) {
      const fullPath = path.join(ROOT_DIR, relPath);
      assert.ok(fs.existsSync(fullPath), `Expected file to exist: ${relPath}`);
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const match = line.match(FORBIDDEN_PURPLE_REGEX);
        if (match) {
          violations.push(`${relPath}:${idx + 1} (${match[0]})`);
        }
      });
    }
    assert.deepEqual(violations, [], `Zero-purple violations found: ${violations.join(', ')}`);
  });
});
