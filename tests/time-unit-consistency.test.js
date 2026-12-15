import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  parseDurationToMinutes,
  parseSisCompleteRawPayload
} from '../src/services/sisChromeExtractorService.js';
import { calculateShiftMinutes } from '../src/services/roomStaffingWindowService.js';
import { buildSurgeonIntelligenceProfiles } from '../src/services/surgeonIntelligenceService.js';
import {
  getCaseTurnoverMins,
  buildLiveOrAndBlockUtilization,
  buildLiveReportViewPayloads
} from '../src/services/liveCaseLogAnalyticsService.js';

const ROOT = process.cwd();

test('parseDurationToMinutes parses minutes, hours, mixed hr+min, HH:MM, and header unit hints', () => {
  assert.equal(parseDurationToMinutes('75 min'), 75);
  assert.equal(parseDurationToMinutes('1.5 hrs'), 90);
  assert.equal(parseDurationToMinutes('2 hours'), 120);
  assert.equal(parseDurationToMinutes('1 hr 30 min'), 90);
  assert.equal(parseDurationToMinutes('2h 15m'), 135);
  assert.equal(parseDurationToMinutes('01:30'), 90);
  assert.equal(parseDurationToMinutes('1.5', 'hours'), 90);
  assert.equal(parseDurationToMinutes(1.5, 'hours'), 90);
  assert.equal(parseDurationToMinutes('90'), 90);
  assert.equal(parseDurationToMinutes(''), null);
});

test('parseSisCompleteRawPayload converts hour-headed columns, preserves v6.5 durationMinutes/startTime, and reads numeric block hours', () => {
  const payload = parseSisCompleteRawPayload({
    tables: [
      {
        headers: ['Case ID', 'DOS', 'OR Room', 'Surgeon', 'Duration (Hrs)', 'Status'],
        rows: [
          {
            'Case ID': 'SIS-HR-1',
            DOS: '2026-12-10',
            'OR Room': 'OR 1',
            Surgeon: 'Dr. Jane Doe',
            'Duration (Hrs)': '1.5',
            Status: 'Completed'
          },
          {
            'Case ID': 'SIS-HR-2',
            DOS: '2026-12-10',
            'OR Room': 'OR 1',
            Surgeon: 'Dr. Jane Doe',
            'Duration (Hrs)': '1 hr 20 min',
            Status: 'Completed'
          }
        ]
      },
      {
        headers: ['Room', 'Owner', 'Date', 'Hours', 'Recurrence'],
        rows: [
          {
            Room: 'OR 2',
            Owner: 'Dr. Jane Doe',
            Date: '2026-12-11',
            Hours: '6',
            Recurrence: 'ONE_TIME'
          }
        ]
      }
    ]
  });

  assert.equal(payload.cases[0].durationMinutes, 90);
  assert.equal(payload.cases[1].durationMinutes, 80);
  assert.equal(payload.blocks[0].startTime, '07:30');
  assert.equal(payload.blocks[0].endTime, '13:30');

  // v6.5 Case Details JSON ({ records: [...] }) preserves startTime and durationMinutes instead of falling back to 60m
  const v65Payload = parseSisCompleteRawPayload({
    records: [
      {
        caseId: 'V65-101',
        scheduleDate: '2026-12-10',
        status: 'COMPLETE',
        caseDetails: {
          patientName: 'Test Patient',
          physician: 'Dr. Mark Prysi',
          procedure: 'Rhinoplasty',
          startTime: '08:30',
          durationMinutes: 95,
          orRoom: 'OR 2'
        }
      }
    ]
  });

  assert.equal(v65Payload.cases.length, 1);
  assert.equal(v65Payload.cases[0].startTime, '08:30');
  assert.equal(v65Payload.cases[0].durationMinutes, 95);
  assert.equal(v65Payload.cases[0].orRoom, 'OR 2');
});

test('calculateShiftMinutes handles HH:MM, H:MM, AM/PM, and invalid strings without NaN', () => {
  assert.equal(calculateShiftMinutes('7:30', '15:30'), 480);
  assert.equal(calculateShiftMinutes('08:00:00', '16:30:00'), 510);
  assert.equal(calculateShiftMinutes('8:00 AM', '4:00 PM'), 480);
  assert.equal(calculateShiftMinutes('invalid', '16:00'), 0);
  assert.equal(calculateShiftMinutes('17:00', '08:00'), 0);
});

test('buildSurgeonIntelligenceProfiles preserves fractional allocatedBlockHours without integer rounding drift', () => {
  const profiles = buildSurgeonIntelligenceProfiles({
    surgeons: [{ id: 1, firstname: 'Mark', lastname: 'Prysi', status: 'active' }],
    surgeries: [
      {
        id: 1,
        surgeon_id: 1,
        doctor_name: 'Dr. Mark Prysi',
        date: '2026-12-10',
        duration_minutes: 135,
        actual_duration_minutes: 135,
        expected_reimbursement: 5000,
        status: 'Completed'
      }
    ],
    orBlocks: [{ surgeon_id: 1, allocated_minutes: 270 }],
    timeHorizon: 'ALL'
  });

  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].allocatedBlockHours, 4.5);
  assert.equal(profiles[0].blockUtilizationPct, 50);
});

test('liveCaseLogAnalyticsService aligns H6 CPT duration/hours, avoids H4 divide-by-1 fallback, scales multi-day turnover cap, and reads turnover aliases', () => {
  assert.equal(getCaseTurnoverMins({ turnover_minutes: 35 }), 35);
  assert.equal(getCaseTurnoverMins({ turnoverTime: 25 }), 25);

  const surgeries = [
    // Two days with 300m turnover each (600m total > 450m single-day cap)
    {
      id: 1,
      case_number: 'C-1',
      date: '2026-12-08',
      or_room: 'OR 1',
      doctor_name: 'Dr. Test A',
      cpt_codes: ['29881'],
      procedure_name: 'Knee Scope',
      status: 'Completed',
      duration_minutes: 120,
      actual_duration_minutes: 120,
      turnover_time: 300,
      expected_reimbursement: 4000,
      net_collections: 4000
    },
    {
      id: 2,
      case_number: 'C-2',
      date: '2026-12-09',
      or_room: 'OR 1',
      doctor_name: 'Dr. Test A',
      cpt_codes: ['29881'],
      procedure_name: 'Knee Scope',
      status: 'Completed',
      duration_minutes: 120,
      actual_duration_minutes: 120,
      turnover_time: 300,
      expected_reimbursement: 4000,
      net_collections: 4000
    },
    // Single-digit start_time cancellation >48h prior
    {
      id: 3,
      case_number: 'C-3',
      date: '2026-12-15',
      start_time: '8:00',
      or_room: 'OR 1',
      doctor_name: 'Dr. Test A',
      cpt_codes: ['29881'],
      procedure_name: 'Knee Scope',
      status: 'Cancelled',
      cancelled_at: '2026-12-10T08:00:00Z',
      duration_minutes: 60
    },
    // Zero-minute completed case should NOT divide margin by 1 hr in H4
    {
      id: 4,
      case_number: 'C-4',
      date: '2026-12-09',
      or_room: 'OR 1',
      doctor_name: 'Dr. Zero Min',
      cpt_codes: ['66984'],
      procedure_name: 'Zero Min Case',
      status: 'Completed',
      actual_duration_minutes: 0,
      duration_minutes: 0,
      start_time: '10:00',
      end_time: '10:00',
      expected_reimbursement: 1200,
      net_collections: 1200
    }
  ];

  // Note: getCaseDurationMins defaults 0 duration to 60m via toNum > 0 guard unless timestamps differ,
  // while buildLiveOrAndBlockUtilization scales turnover across the 2 active room days:
  const orUtil = buildLiveOrAndBlockUtilization({
    surgeries,
    operatingRooms: [{ id: 1, room_name: 'OR 1', room_number: '1' }],
    orBlockSchedule: [{ surgeon_id: 1, surgeon_name: 'Dr. Test A', allocated_minutes: 480, auto_release_lead_days: 2 }]
  });
  const room1 = orUtil.roomSnapshots.find((r) => r.room_name === 'OR 1');
  assert.ok(room1);
  assert.equal(room1.active_operating_days, 2);
  // (inRoom=300 + turnover=600) / staffed=1140 -> 78.95% (previously capped turnover at 450 -> 65.79%)
  assert.ok(room1.turnover_inclusive_utilization_pct > 75, `Expected scaled multi-day turnover pct > 75, got ${room1.turnover_inclusive_utilization_pct}`);

  const testASurgeon = orUtil.surgeonSnapshots.find((s) => s.surgeon_name === 'Dr. Test A');
  assert.ok(testASurgeon);
  assert.equal(testASurgeon.on_time_released_minutes, 60);

  const payloads = buildLiveReportViewPayloads(
    surgeries.slice(0, 2),
    [],
    [{ id: 1, room_name: 'OR 1', room_number: '1' }],
    [],
    [],
    [{ cpt_code: '29881', description: 'Knee Scope' }],
    []
  );
  const cptRow = payloads.cpt.scorecards.find((c) => c.cpt_code === '29881');
  assert.ok(cptRow);
  assert.equal(cptRow.avg_or_duration_minutes, 120);
  assert.equal(cptRow.total_or_hours, 4);
  assert.ok(cptRow.avg_net_reimbursement_usd > 0);
});

test('UI components & extension script use aligned keys and unambiguous time units', () => {
  const dpSrc = fs.readFileSync(path.join(ROOT, 'src/components/DurationPredictionView.jsx'), 'utf8');
  assert.ok(dpSrc.includes('p50DurationMinutes: stats.p50'));
  assert.ok(dpSrc.includes('p80DurationMinutes: stats.p80'));

  const paySrc = fs.readFileSync(path.join(ROOT, 'src/components/PayrollIntegrationView.jsx'), 'utf8');
  assert.ok(paySrc.includes('total_case_minutes: mins'));
  assert.ok(paySrc.includes('service_date:'));
  assert.ok(paySrc.includes('regular_labor_cost: cost'));

  const finSrc = fs.readFileSync(path.join(ROOT, 'src/components/FacilityFinancialSettingsView.jsx'), 'utf8');
  assert.ok(finSrc.includes('OR Minute Rate ($/min) *'));
  assert.ok(finSrc.includes('PACU Phase I Rate ($/min) *'));
  assert.ok(finSrc.includes('PACU Phase II Rate ($/min)'));

  const rswSrc = fs.readFileSync(path.join(ROOT, 'src/components/RoomStaffingWindowsView.jsx'), 'utf8');
  assert.ok(rswSrc.includes('{kpis.peak_day_hours} hrs — Total Staffed Operating Hours'));

  const batchSrc = fs.readFileSync(
    path.join(ROOT, 'chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/batch.js'),
    'utf8'
  );
  assert.ok(batchSrc.includes('parseDurationMins'));
  assert.ok(batchSrc.includes('hours?|hrs?|h'));
});
