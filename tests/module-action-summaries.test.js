import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODULE_SUMMARY_IDS,
  buildModuleActionSummary,
  buildAllModuleActionSummaries,
  detectScheduleTimeOptimizations
} from '../src/services/moduleActionSummaryService.js';
import { NAVIGATION_GROUPS } from '../src/data/navigationConfig.js';
import { extractFacilitySnapshot } from '../src/services/moduleAnalysis/analysisHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const TODAY_ISO = '2026-12-20';
const PHI_SENTINELS = {
  patientName: 'Secret TestPatient',
  ssn: '123-45-6789',
  dobIso: '1975-04-12',
  dobUs: '04/12/1975'
};

function buildValidNavTabSet() {
  const valid = new Set();
  for (const group of NAVIGATION_GROUPS) {
    for (const item of group.items || []) {
      if (item.tabId) valid.add(item.tabId);
      for (const sub of item.subTabs || []) {
        if (sub) valid.add(sub);
      }
    }
  }
  return valid;
}

const VALID_NAV_TABS = buildValidNavTabSet();

const EXPECTED_CUSTOMER_MODULE_IDS = NAVIGATION_GROUPS
  .filter((g) => g.id !== 'platform_administration')
  .map((g) => g.id);

const OPERATING_ROOMS = [
  { id: 'or-1', name: 'OR 1', room_number: 1, is_active: true },
  { id: 'or-2', name: 'OR 2', room_number: 2, is_active: true },
  { id: 'or-3', name: 'OR 3', room_number: 3, is_active: true }
];

const SURGEONS = [
  { id: 1, name: 'Dr. Vance Marcus', firstname: 'Marcus', lastname: 'Vance', specialty: 'Orthopedics' },
  { id: 2, name: 'Dr. Jacobs Aaron', firstname: 'Aaron', lastname: 'Jacobs', specialty: 'Sports Medicine' }
];

const PAYERS = [
  { id: 'p-1', name: 'Acme Health PPO' },
  { id: 'p-2', name: 'Medicare' }
];

const CPT_CODES = [
  { code: '27130', description: 'Total Hip Arthroplasty', estimated_reimbursement: 16250 },
  { code: '27447', description: 'Total Knee Arthroplasty', estimated_reimbursement: 14500 },
  { code: '29881', description: 'Knee Arthroscopy Meniscectomy', estimated_reimbursement: 4200 }
];

const RICH_SURGERIES = [
  // 2026-12-10 OR 1: 75m idle gap before first case (07:00 -> 08:15) + 75m gap before second case (09:15 -> 10:30)
  {
    id: 101,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '27130',
    cpt_codes: ['27130'],
    date: '2026-12-10',
    start_time: '08:15',
    duration_minutes: 60,
    actual_duration_minutes: 60,
    turnover_time: 20,
    revenue: 16250,
    expected_reimbursement: 16250,
    billed_amount: 21000,
    insurance_paid: 16250,
    supplies: 2200,
    supplies_cost: 2200,
    implants: 4500,
    implants_cost: 4500,
    labor: 1200,
    roomCost: 850,
    margin: 7500,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 10,
    patient_name: PHI_SENTINELS.patientName,
    ssn: PHI_SENTINELS.ssn,
    dob: PHI_SENTINELS.dobIso
  },
  // 2026-12-10 OR 1: >25m recorded turnover (40m) + 75m idle gap from Case 101 end (09:15 -> 10:30)
  {
    id: 102,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '29881',
    cpt_codes: ['29881'],
    date: '2026-12-10',
    start_time: '10:30',
    duration_minutes: 90,
    actual_duration_minutes: 90,
    turnover_time: 40,
    revenue: 5200,
    expected_reimbursement: 5200,
    billed_amount: 6800,
    insurance_paid: 4100,
    supplies: 900,
    supplies_cost: 900,
    implants: 600,
    implants_cost: 600,
    labor: 800,
    roomCost: 600,
    margin: 2300,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 11,
    patient_name: PHI_SENTINELS.patientName,
    ssn: PHI_SENTINELS.ssn,
    dob: PHI_SENTINELS.dobIso
  },
  // 2026-12-10 OR 2: Completed unbilled past case missing CPT + PHI fields
  {
    id: 401,
    or: 'OR 2',
    or_room: 'OR 2',
    doctor: 'Dr. Jacobs Aaron',
    doctor_name: 'Dr. Jacobs Aaron',
    surgeon_id: 2,
    code: '',
    cpt_codes: [],
    date: '2026-12-10',
    start_time: '07:00',
    duration_minutes: 60,
    actual_duration_minutes: 60,
    turnover_time: 18,
    revenue: 0,
    expected_reimbursement: 0,
    billed_amount: 0,
    insurance_paid: 0,
    supplies: 0,
    supplies_cost: 0,
    implants: 0,
    implants_cost: 0,
    labor: 550,
    roomCost: 450,
    margin: -1000,
    status: 'Completed',
    payer_name: 'Medicare',
    patient_id: 12,
    patient_name: PHI_SENTINELS.patientName,
    ssn: PHI_SENTINELS.ssn,
    dob: PHI_SENTINELS.dobIso
  },
  // 2026-12-10 OR 3: Negative implant margin case
  {
    id: 402,
    or: 'OR 3',
    or_room: 'OR 3',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '27447',
    cpt_codes: ['27447'],
    date: '2026-12-10',
    start_time: '07:00',
    duration_minutes: 110,
    actual_duration_minutes: 110,
    turnover_time: 22,
    revenue: 4200,
    expected_reimbursement: 4200,
    billed_amount: 12500,
    insurance_paid: 4200,
    supplies: 1500,
    supplies_cost: 1500,
    implants: 3800,
    implants_cost: 3800,
    labor: 900,
    roomCost: 600,
    margin: -2600,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 13
  },
  // 2026-12-11: Split rooms that easily fit in <= 480m on one OR (140m + 140m = 280m)
  {
    id: 201,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '29881',
    cpt_codes: ['29881'],
    date: '2026-12-11',
    start_time: '07:00',
    duration_minutes: 120,
    actual_duration_minutes: 120,
    turnover_time: 20,
    revenue: 7200,
    expected_reimbursement: 7200,
    billed_amount: 9500,
    insurance_paid: 7200,
    supplies: 1100,
    supplies_cost: 1100,
    implants: 500,
    implants_cost: 500,
    labor: 900,
    roomCost: 700,
    margin: 4000,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 14
  },
  {
    id: 202,
    or: 'OR 2',
    or_room: 'OR 2',
    doctor: 'Dr. Jacobs Aaron',
    doctor_name: 'Dr. Jacobs Aaron',
    surgeon_id: 2,
    code: '29881',
    cpt_codes: ['29881'],
    date: '2026-12-11',
    start_time: '07:30',
    duration_minutes: 120,
    actual_duration_minutes: 120,
    turnover_time: 20,
    revenue: 6800,
    expected_reimbursement: 6800,
    billed_amount: 8800,
    insurance_paid: 6800,
    supplies: 950,
    supplies_cost: 950,
    implants: 400,
    implants_cost: 400,
    labor: 850,
    roomCost: 650,
    margin: 3950,
    status: 'Completed',
    payer_name: 'Medicare',
    patient_id: 15
  },
  // 2026-12-11: Cancelled case
  {
    id: 403,
    or: 'OR 3',
    or_room: 'OR 3',
    doctor: 'Dr. Jacobs Aaron',
    doctor_name: 'Dr. Jacobs Aaron',
    surgeon_id: 2,
    code: '29881',
    cpt_codes: ['29881'],
    date: '2026-12-11',
    start_time: '09:00',
    duration_minutes: 75,
    turnover_time: 20,
    revenue: 5500,
    expected_reimbursement: 5500,
    margin: 2800,
    status: 'cancelled',
    cancellation_reason: 'Missing insurance authorization',
    payer_name: 'Acme Health PPO',
    patient_id: 16
  },
  // 2026-12-12: Overrun past 16:00 (960m) in OR 1 while OR 2 has open capacity (and combined > 480m)
  {
    id: 300,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '27130',
    cpt_codes: ['27130'],
    date: '2026-12-12',
    start_time: '07:00',
    duration_minutes: 420,
    actual_duration_minutes: 420,
    turnover_time: 20,
    revenue: 18500,
    expected_reimbursement: 18500,
    billed_amount: 24000,
    insurance_paid: 18500,
    supplies: 3000,
    supplies_cost: 3000,
    implants: 5200,
    implants_cost: 5200,
    labor: 2100,
    roomCost: 1400,
    margin: 6800,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 17
  },
  {
    id: 301,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Vance Marcus',
    doctor_name: 'Dr. Vance Marcus',
    surgeon_id: 1,
    code: '27447',
    cpt_codes: ['27447'],
    date: '2026-12-12',
    start_time: '14:30',
    duration_minutes: 150,
    actual_duration_minutes: 150,
    turnover_time: 20,
    revenue: 14500,
    expected_reimbursement: 14500,
    billed_amount: 19000,
    insurance_paid: 14500,
    supplies: 2200,
    supplies_cost: 2200,
    implants: 4000,
    implants_cost: 4000,
    labor: 1300,
    roomCost: 900,
    margin: 6100,
    status: 'Completed',
    payer_name: 'Acme Health PPO',
    patient_id: 18
  },
  {
    id: 302,
    or: 'OR 2',
    or_room: 'OR 2',
    doctor: 'Dr. Jacobs Aaron',
    doctor_name: 'Dr. Jacobs Aaron',
    surgeon_id: 2,
    code: '29881',
    cpt_codes: ['29881'],
    date: '2026-12-12',
    start_time: '07:00',
    duration_minutes: 90,
    actual_duration_minutes: 90,
    turnover_time: 20,
    revenue: 6200,
    expected_reimbursement: 6200,
    billed_amount: 8000,
    insurance_paid: 6200,
    supplies: 800,
    supplies_cost: 800,
    implants: 300,
    implants_cost: 300,
    labor: 700,
    roomCost: 500,
    margin: 3900,
    status: 'Completed',
    payer_name: 'Medicare',
    patient_id: 19
  },
  // Future scheduled unbilled case (MUST be excluded from leakage/billing recovery)
  {
    id: 501,
    or: 'OR 1',
    or_room: 'OR 1',
    doctor: 'Dr. Jacobs Aaron',
    doctor_name: 'Dr. Jacobs Aaron',
    surgeon_id: 2,
    code: '',
    cpt_codes: [],
    date: '2027-02-15',
    start_time: '08:00',
    duration_minutes: 60,
    turnover_time: 0,
    revenue: 0,
    expected_reimbursement: 0,
    billed_amount: 0,
    insurance_paid: 0,
    supplies: 0,
    implants: 0,
    status: 'Scheduled',
    payer_name: 'Acme Health PPO',
    patient_id: 20,
    patient_name: PHI_SENTINELS.patientName,
    ssn: PHI_SENTINELS.ssn,
    dob: PHI_SENTINELS.dobIso
  }
];

const RICH_CONTEXT = {
  activeFacility: { id: 'fac-test-1', name: 'Test Surgery Center' },
  todayIso: TODAY_ISO,
  surgeries: RICH_SURGERIES,
  filteredSurgeries: RICH_SURGERIES,
  surgeonsList: SURGEONS,
  operatingRooms: OPERATING_ROOMS,
  orBlocks: [
    { id: 1, date: '2026-12-10', room_name: 'OR 1', surgeon_id: 1, provider_name: 'Dr. Vance Marcus', start_time: '07:00', end_time: '15:00' },
    { id: 2, date: '2026-12-11', room_name: 'OR 2', surgeon_id: 2, provider_name: 'Dr. Jacobs Aaron', start_time: '07:00', end_time: '15:00' }
  ],
  patients: [
    { id: 10, name: PHI_SENTINELS.patientName, ssn: PHI_SENTINELS.ssn, dob: PHI_SENTINELS.dobIso, mrn: 'MRN-9001', insurance: 'Acme Health PPO' },
    { id: 12, name: PHI_SENTINELS.patientName, ssn: PHI_SENTINELS.ssn, dob: PHI_SENTINELS.dobUs, mrn: 'MRN-9002', insurance: 'Medicare' }
  ],
  payers: PAYERS,
  cptCodesList: CPT_CODES,
  cptTableData: [
    { code: '27130', desc: 'Total Hip Arthroplasty', time: 60, fee: 16250, supply: 6700, margin: 7500 },
    { code: '27447', desc: 'Total Knee Arthroplasty', time: 110, fee: 4200, supply: 5300, margin: -2600 }
  ],
  staffList: [
    { id: 'st-1', name: 'RN Lead 1', role: 'RN' },
    { id: 'st-2', name: 'Surg Tech 1', role: 'CST' }
  ],
  otExtraCosts: [],
  waitlist: [
    { id: 901, code: '29881', desc: 'Knee Scope', duration: 60, margin: 3800 }
  ],
  claims: [
    { id: 'cl-1', status: 'denied', denial_amount: 1800, payer_name: 'Acme Health PPO', dos: '2026-12-10' }
  ]
};

const EMPTY_CONTEXT = {
  activeFacility: { id: 'fac-test-1', name: 'Test Surgery Center' },
  todayIso: TODAY_ISO,
  surgeries: [],
  filteredSurgeries: [],
  surgeonsList: SURGEONS,
  operatingRooms: OPERATING_ROOMS,
  orBlocks: [],
  patients: [],
  payers: PAYERS,
  cptCodesList: CPT_CODES,
  staffList: [],
  otExtraCosts: [],
  waitlist: [],
  claims: []
};

function assertNoNaNOrUndefinedText(value, label) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label} must be finite number, got ${value}`);
    return;
  }
  if (typeof value === 'string') {
    assert.equal(/\bNaN\b/.test(value), false, `${label} leaked NaN: "${value}"`);
    assert.equal(/\bundefined\b/i.test(value), false, `${label} leaked undefined: "${value}"`);
  }
}

function assertNoPhi(value, label) {
  const text = String(value ?? '');
  assert.equal(text.toLowerCase().includes(PHI_SENTINELS.patientName.toLowerCase()), false, `${label} leaked patient name`);
  assert.equal(text.includes(PHI_SENTINELS.ssn), false, `${label} leaked SSN`);
  assert.equal(text.includes(PHI_SENTINELS.dobIso), false, `${label} leaked ISO DOB`);
  assert.equal(text.includes(PHI_SENTINELS.dobUs), false, `${label} leaked US DOB`);
}

function assertValidSummaryShape(summary, expectedModuleId, { expectNoActivity = false } = {}) {
  assert.ok(summary && typeof summary === 'object', `Missing summary object for ${expectedModuleId}`);
  assert.equal(summary.moduleId, expectedModuleId);
  assert.ok(typeof summary.label === 'string' && summary.label.trim().length > 0, `${expectedModuleId}: missing label`);
  assert.ok(typeof summary.plainEnglishHeadline === 'string' && summary.plainEnglishHeadline.trim().length > 10, `${expectedModuleId}: missing plainEnglishHeadline`);
  assertNoNaNOrUndefinedText(summary.plainEnglishHeadline, `${expectedModuleId}.plainEnglishHeadline`);
  assertNoNaNOrUndefinedText(summary.healthScore, `${expectedModuleId}.healthScore`);
  assert.ok(summary.healthScore >= 0 && summary.healthScore <= 100, `${expectedModuleId}: healthScore out of range (${summary.healthScore})`);
  assert.ok(typeof summary.statusTone === 'string' && summary.statusTone.length > 0, `${expectedModuleId}: missing statusTone`);

  assert.ok(Array.isArray(summary.keyNumbers), `${expectedModuleId}: keyNumbers must be an array`);
  for (const kn of summary.keyNumbers) {
    assert.ok(kn && typeof kn.label === 'string' && kn.label.trim().length > 0, `${expectedModuleId}: keyNumber missing label`);
    assertNoNaNOrUndefinedText(kn.label, `${expectedModuleId}.keyNumber.label`);
    assertNoNaNOrUndefinedText(kn.value, `${expectedModuleId}.keyNumber.value`);
    assertNoNaNOrUndefinedText(kn.hint, `${expectedModuleId}.keyNumber.hint`);
  }

  assert.ok(Array.isArray(summary.actions), `${expectedModuleId}: actions must be an array`);
  for (const action of summary.actions) {
    assert.ok(action.id, `${expectedModuleId}: action missing id`);
    assert.ok(['DO_FIRST', 'DO_SOON', 'MONITOR'].includes(action.priority), `${expectedModuleId}: invalid priority ${action.priority}`);
    assert.ok(typeof action.title === 'string' && action.title.trim().length > 0, `${expectedModuleId}: action missing title`);
    assert.ok(typeof action.plainAction === 'string' && action.plainAction.trim().length > 0, `${expectedModuleId}: action missing plainAction`);
    assert.ok(typeof action.whyItMatters === 'string' && action.whyItMatters.trim().length > 0, `${expectedModuleId}: action missing whyItMatters`);
    assertNoNaNOrUndefinedText(action.title, `${expectedModuleId}.action.title`);
    assertNoNaNOrUndefinedText(action.plainAction, `${expectedModuleId}.action.plainAction`);
    assertNoNaNOrUndefinedText(action.whyItMatters, `${expectedModuleId}.action.whyItMatters`);
    assertNoNaNOrUndefinedText(action.impactLabel, `${expectedModuleId}.action.impactLabel`);
    assertNoNaNOrUndefinedText(action.impactUsd, `${expectedModuleId}.action.impactUsd`);
    assertNoNaNOrUndefinedText(action.minutesSaved, `${expectedModuleId}.action.minutesSaved`);
    assert.ok(VALID_NAV_TABS.has(action.targetTab), `${expectedModuleId}: invalid targetTab "${action.targetTab}" not in navigationConfig.js`);
    assert.ok(
      ['live_schedule', 'live_case', 'live_optimization', 'module_playbook', 'predictive'].includes(action.sourceType),
      `${expectedModuleId}: invalid sourceType "${action.sourceType}"`
    );
  }

  assert.ok(Array.isArray(summary.childPagesGuide), `${expectedModuleId}: childPagesGuide must be an array`);
  for (const page of summary.childPagesGuide) {
    assert.ok(VALID_NAV_TABS.has(page.tabId), `${expectedModuleId}: childPagesGuide tabId "${page.tabId}" not in navigationConfig.js`);
    assert.ok(typeof page.label === 'string' && page.label.trim().length > 0);
    assert.ok(typeof page.oneLiner === 'string' && page.oneLiner.trim().length > 0);
  }

  assertNoNaNOrUndefinedText(summary.totalUpsideUsd, `${expectedModuleId}.totalUpsideUsd`);
  assertNoNaNOrUndefinedText(summary.totalHoursRecovered, `${expectedModuleId}.totalHoursRecovered`);
  assert.ok(Array.isArray(summary.dataCaveats), `${expectedModuleId}: dataCaveats must be an array`);

  if (expectNoActivity) {
    assert.equal(summary.dataConfidence, 'no_activity', `${expectedModuleId}: expected dataConfidence === 'no_activity'`);
    assert.equal(summary.statusTone, 'neutral', `${expectedModuleId}: expected statusTone === 'neutral'`);
    assert.match(
      summary.plainEnglishHeadline,
      /no (active |scheduled |surgical )?(cases|activity|surgeries|data)|empty|none/i,
      `${expectedModuleId}: expected honest empty-state headline, got "${summary.plainEnglishHeadline}"`
    );
  }
}

describe('Module Action Summaries Suite', () => {
  it('MODULE_SUMMARY_IDS matches the exact 8 customer-facing NAVIGATION_GROUPS IDs (excluding platform_administration)', () => {
    assert.equal(EXPECTED_CUSTOMER_MODULE_IDS.length, 8);
    assert.deepEqual([...MODULE_SUMMARY_IDS], EXPECTED_CUSTOMER_MODULE_IDS);
    assert.equal(MODULE_SUMMARY_IDS.includes('platform_administration'), false);
  });

  it('builds valid plain-English summaries with valid targetTabs for all 8 modules on rich live context', () => {
    for (const moduleId of MODULE_SUMMARY_IDS) {
      const summary = buildModuleActionSummary(moduleId, RICH_CONTEXT);
      assertValidSummaryShape(summary, moduleId);
      assert.ok(summary.actions.length >= 1, `${moduleId}: expected at least 1 action on rich context`);
    }
  });

  it('builds honest no_activity neutral summaries with zero NaN/undefined for all 8 modules on empty context', () => {
    for (const moduleId of MODULE_SUMMARY_IDS) {
      const summary = buildModuleActionSummary(moduleId, EMPTY_CONTEXT);
      assertValidSummaryShape(summary, moduleId, { expectNoActivity: true });
    }
  });

  it('detectScheduleTimeOptimizations detects idle_gap_shift, room_consolidation, overrun_shift, and turnover_reduction', () => {
    const scheduleSurgeries = [
      // 2026-12-10: idle_gap_shift (07:00->08:15 and 09:15->10:30) + turnover_reduction (40m > 25m)
      {
        id: 101,
        date: '2026-12-10',
        or_room: 'OR 1',
        start_time: '08:15',
        duration_minutes: 60,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '27130',
        patient_name: PHI_SENTINELS.patientName
      },
      {
        id: 102,
        date: '2026-12-10',
        or_room: 'OR 1',
        start_time: '10:30',
        duration_minutes: 90,
        turnover_time: 40,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '29881',
        patient_name: PHI_SENTINELS.patientName
      },
      // 2026-12-11: room_consolidation (OR 1 140m + OR 2 140m = 280m <= 480m)
      {
        id: 201,
        date: '2026-12-11',
        or_room: 'OR 1',
        start_time: '07:00',
        duration_minutes: 120,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '29881'
      },
      {
        id: 202,
        date: '2026-12-11',
        or_room: 'OR 2',
        start_time: '07:30',
        duration_minutes: 120,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Jacobs Aaron',
        code: '29881'
      },
      // 2026-12-12: overrun_shift (OR 1 runs 14:30 -> 17:00 past 16:00/960m while OR 2 has open capacity; total > 480m)
      {
        id: 300,
        date: '2026-12-12',
        or_room: 'OR 1',
        start_time: '07:00',
        duration_minutes: 420,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '27130'
      },
      {
        id: 301,
        date: '2026-12-12',
        or_room: 'OR 1',
        start_time: '14:30',
        duration_minutes: 150,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '27447'
      },
      {
        id: 302,
        date: '2026-12-12',
        or_room: 'OR 2',
        start_time: '07:00',
        duration_minutes: 90,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Jacobs Aaron',
        code: '29881'
      }
    ];

    const detected = detectScheduleTimeOptimizations(scheduleSurgeries, {
      operatingRooms: OPERATING_ROOMS,
      todayIso: TODAY_ISO
    });
    assert.ok(Array.isArray(detected), 'detectScheduleTimeOptimizations must return an array');
    assert.ok(detected.length >= 4, `Expected >=4 schedule optimization actions, got ${detected.length}`);

    const types = new Set(detected.map((d) => d.kind || d.type || d.optimizationType));
    for (const requiredKind of ['idle_gap_shift', 'room_consolidation', 'overrun_shift', 'turnover_reduction']) {
      assert.equal(types.has(requiredKind), true, `Missing "${requiredKind}" in detected schedule optimizations: ${[...types].join(', ')}`);
    }

    for (const item of detected) {
      assertNoNaNOrUndefinedText(item.title, 'schedule.title');
      assertNoNaNOrUndefinedText(item.plainAction, 'schedule.plainAction');
      assertNoNaNOrUndefinedText(item.whyItMatters, 'schedule.whyItMatters');
      assertNoNaNOrUndefinedText(item.minutesSaved, 'schedule.minutesSaved');
      assertNoPhi(item.title, 'schedule.title');
      assertNoPhi(item.plainAction, 'schedule.plainAction');
      assertNoPhi(item.whyItMatters, 'schedule.whyItMatters');
      assertNoPhi(item.entityTag, 'schedule.entityTag');
      if (item.targetTab) {
        assert.ok(VALID_NAV_TABS.has(item.targetTab), `Invalid schedule targetTab "${item.targetTab}"`);
      }
    }
  });

  it('buildAllModuleActionSummaries returns 8 modules and accurate non-NaN centerTotals', () => {
    const all = buildAllModuleActionSummaries(RICH_CONTEXT);
    assert.ok(all && typeof all === 'object');
    const moduleList = Array.isArray(all.modules) ? all.modules : Object.values(all.modules || {});
    assert.equal(moduleList.length, 8);
    assert.deepEqual(moduleList.map((m) => m.moduleId), [...MODULE_SUMMARY_IDS]);

    assert.ok(all.centerTotals && typeof all.centerTotals === 'object', 'centerTotals must exist');
    for (const [key, val] of Object.entries(all.centerTotals)) {
      if (typeof val === 'number') {
        assert.ok(Number.isFinite(val), `centerTotals.${key} must be finite, got ${val}`);
        assert.ok(val >= 0, `centerTotals.${key} must be non-negative, got ${val}`);
      } else {
        assertNoNaNOrUndefinedText(val, `centerTotals.${key}`);
      }
    }
    assert.ok(all.centerTotals.totalUpsideUsd >= 0);
    assert.ok(all.centerTotals.totalHoursRecovered >= 0);

    const allEmpty = buildAllModuleActionSummaries(EMPTY_CONTEXT);
    const emptyList = Array.isArray(allEmpty.modules) ? allEmpty.modules : Object.values(allEmpty.modules || {});
    assert.equal(emptyList.length, 8);
    for (const [key, val] of Object.entries(allEmpty.centerTotals)) {
      if (typeof val === 'number') {
        assert.ok(Number.isFinite(val), `empty centerTotals.${key} must be finite, got ${val}`);
      }
    }
    assert.equal(allEmpty.centerTotals.totalUpsideUsd, 0);
    assert.equal(allEmpty.centerTotals.totalHoursRecovered, 0);
  });

  it('enforces Zero-PHI across all emitted action strings for all 8 modules', () => {
    for (const moduleId of MODULE_SUMMARY_IDS) {
      const summary = buildModuleActionSummary(moduleId, RICH_CONTEXT);
      assertNoPhi(summary.plainEnglishHeadline, `${moduleId}.plainEnglishHeadline`);
      for (const action of summary.actions) {
        assertNoPhi(action.title, `${moduleId}.${action.id}.title`);
        assertNoPhi(action.plainAction, `${moduleId}.${action.id}.plainAction`);
        assertNoPhi(action.whyItMatters, `${moduleId}.${action.id}.whyItMatters`);
        assertNoPhi(action.entityTag, `${moduleId}.${action.id}.entityTag`);
      }
    }
  });

  it('excludes future scheduled unbilled cases from leakage and billing recovery actions', () => {
    const futureOnlySurgeries = [
      {
        id: 501,
        or: 'OR 1',
        or_room: 'OR 1',
        doctor: 'Dr. Jacobs Aaron',
        doctor_name: 'Dr. Jacobs Aaron',
        surgeon_id: 2,
        code: '',
        cpt_codes: [],
        date: '2027-02-15',
        start_time: '08:00',
        duration_minutes: 60,
        turnover_time: 0,
        revenue: 0,
        expected_reimbursement: 0,
        billed_amount: 0,
        insurance_paid: 0,
        supplies: 0,
        implants: 0,
        status: 'Scheduled',
        payer_name: 'Acme Health PPO',
        patient_id: 20,
        patient_name: PHI_SENTINELS.patientName,
        ssn: PHI_SENTINELS.ssn,
        dob: PHI_SENTINELS.dobIso
      }
    ];
    const futureContext = {
      ...EMPTY_CONTEXT,
      surgeries: futureOnlySurgeries,
      filteredSurgeries: futureOnlySurgeries
    };

    const billingSummary = buildModuleActionSummary('billing_collections', futureContext);
    const leakageRecoveryActions = billingSummary.actions.filter((a) => {
      if (a.sourceType === 'module_playbook') return false;
      const text = `${a.title} ${a.plainAction} ${a.whyItMatters} ${a.entityTag || ''}`;
      return /unbilled|missing charge|leakage|2027-02-15|501/i.test(text);
    });
    assert.deepEqual(
      leakageRecoveryActions,
      [],
      `Future scheduled unbilled case leaked into billing_collections recovery actions: ${JSON.stringify(leakageRecoveryActions)}`
    );
    assert.equal(
      billingSummary.actions.some((a) => a.impactUsd > 0 && /unbilled|leakage/i.test(`${a.title} ${a.plainAction}`)),
      false,
      'Future scheduled unbilled case must not produce positive leakage recovery USD'
    );
  });

  it('extractFacilitySnapshot does NOT fall back to unfiltered surgeries when filteredSurgeries is explicitly []', () => {
    const snap = extractFacilitySnapshot({
      activeFacility: { id: 'fac-test-1', name: 'Test Surgery Center' },
      todayIso: TODAY_ISO,
      surgeries: RICH_SURGERIES,
      filteredSurgeries: []
    });
    assert.equal(snap.rawSurgeries.length, 0, 'Expected rawSurgeries to respect explicit empty filteredSurgeries');
    assert.equal(snap.activeCount, 0, 'Expected activeCount === 0 for empty filteredSurgeries');
    assert.equal(snap.totalCases, 0, 'Expected totalCases === 0 for empty filteredSurgeries');
    assert.equal(snap.totalRevenue, 0, 'Expected totalRevenue === 0 for empty filteredSurgeries');
  });

  it('passes static regression checks (no payer_performance, Zero-Purple view, App.jsx wiring)', () => {
    const optSource = fs.readFileSync(path.join(ROOT, 'src', 'services', 'assistantOptimizationService.js'), 'utf8');
    assert.equal(
      optSource.includes("'payer_performance'") || optSource.includes('"payer_performance"'),
      false,
      'assistantOptimizationService.js must not emit nonexistent tab "payer_performance"'
    );

    const purplePattern = /(#8b5cf6|#7c3aed|#6366f1|#a855f7|purple|violet|indigo)/i;
    for (const rel of ['src/components/ModuleActionSummaryView.jsx', 'src/components/ModuleActionSummaryView.css']) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(purplePattern.test(content), false, `Prohibited purple/violet/indigo token found in ${rel}`);
    }

    const appSource = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8');
    assert.match(appSource, /ModuleActionSummaryView/, 'App.jsx must import/render ModuleActionSummaryView');
    assert.match(appSource, /activeTab === 'module_summary'/, "App.jsx must wire activeTab === 'module_summary'");
  });

  it('classifies schedule actions by todayIso horizon (PAST -> MONITOR, TODAY -> DO_FIRST, UPCOMING kept actionable)', () => {
    const datedSurgeries = [
      // Past late start (2026-12-10 < 2026-12-29)
      {
        id: 701,
        date: '2026-12-10',
        or_room: 'OR 1',
        start_time: '09:00',
        duration_minutes: 60,
        turnover_time: 20,
        status: 'Completed',
        doctor_name: 'Dr. Vance Marcus',
        code: '27130'
      },
      // Today late start (2026-12-29 === 2026-12-29)
      {
        id: 702,
        date: '2026-12-29',
        or_room: 'OR 1',
        start_time: '09:00',
        duration_minutes: 60,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '27130'
      },
      // Upcoming late start (2026-12-30 > 2026-12-29)
      {
        id: 703,
        date: '2026-12-30',
        or_room: 'OR 1',
        start_time: '08:15',
        duration_minutes: 60,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Jacobs Aaron',
        code: '29881'
      }
    ];

    const detected = detectScheduleTimeOptimizations(datedSurgeries, OPERATING_ROOMS, [], {
      todayIso: '2026-12-29'
    });
    const pastItem = detected.find((d) => d.date === '2026-12-10');
    const todayItem = detected.find((d) => d.date === '2026-12-29');
    const upcomingItem = detected.find((d) => d.date === '2026-12-30');

    assert.ok(pastItem, 'Expected past schedule action');
    assert.equal(pastItem.horizon, 'PAST');
    assert.equal(pastItem.priority, 'MONITOR', 'Past schedule action must downgrade to MONITOR, never DO_FIRST');
    assert.match(pastItem.title, /^Past · /);
    assert.match(pastItem.plainAction, /Already passed on 2026-12-10/);

    assert.ok(todayItem, 'Expected today schedule action');
    assert.equal(todayItem.horizon, 'TODAY');
    assert.equal(todayItem.priority, 'DO_FIRST', 'Today schedule action must be promoted to DO_FIRST');

    assert.ok(upcomingItem, 'Expected upcoming schedule action');
    assert.equal(upcomingItem.horizon, 'UPCOMING');
    assert.equal(upcomingItem.priority, 'DO_SOON', 'Upcoming 75m late start should remain actionable DO_SOON');
  });

  it('emits predictive New Years Day holiday & pattern actions and excludes PAST actions from centerTotals', () => {
    const decEndSurgeries = [
      {
        id: 801,
        date: '2026-12-05',
        or_room: 'OR 1',
        start_time: '09:00',
        duration_minutes: 60,
        turnover_time: 35,
        status: 'Completed',
        doctor_name: 'Dr. Vance Marcus',
        code: '27130',
        revenue: 9000,
        expected_reimbursement: 9000
      },
      {
        id: 802,
        date: '2026-12-05',
        or_room: 'OR 2',
        start_time: '09:30',
        duration_minutes: 60,
        turnover_time: 40,
        status: 'Completed',
        doctor_name: 'Dr. Jacobs Aaron',
        code: '29881',
        revenue: 4200,
        expected_reimbursement: 4200
      },
      {
        id: 803,
        date: '2027-01-01',
        or_room: 'OR 1',
        start_time: '08:00',
        duration_minutes: 90,
        turnover_time: 20,
        status: 'Scheduled',
        doctor_name: 'Dr. Vance Marcus',
        code: '27447',
        revenue: 0,
        expected_reimbursement: 14500
      }
    ];
    const ctx = {
      ...EMPTY_CONTEXT,
      todayIso: '2026-12-29',
      surgeries: decEndSurgeries,
      filteredSurgeries: decEndSurgeries
    };

    const opsSummary = buildModuleActionSummary('surgical_operations', ctx);
    assert.equal(opsSummary.todayIso, '2026-12-29');
    assert.ok(opsSummary.horizonCounts && typeof opsSummary.horizonCounts === 'object');
    assert.ok(opsSummary.horizonCounts.predictive >= 1, 'Expected at least 1 predictive action');
    assert.ok(opsSummary.horizonCounts.past >= 1, 'Expected at least 1 past pattern action');

    const newYearPred = opsSummary.actions.find((a) => a.horizon === 'PREDICTIVE' && /2027-01-01|New Year/i.test(a.title));
    assert.ok(newYearPred, `Expected predictive New Year's Day (2027-01-01) action, got: ${opsSummary.actions.map((a) => a.title).join(' | ')}`);
    assert.equal(newYearPred.sourceType, 'predictive');
    assert.equal(newYearPred.priority, 'DO_FIRST', 'Holiday with a scheduled case should escalate to DO_FIRST');

    const all = buildAllModuleActionSummaries(ctx);
    assert.equal(all.centerTotals.todayIso, '2026-12-29');
    assert.ok(all.centerTotals.pastPatternCount >= 1, 'Expected pastPatternCount >= 1');
    assert.ok(all.centerTotals.predictiveCount >= 1, 'Expected predictiveCount >= 1');

    // Past actions must never count as DO_FIRST
    const pastOps = opsSummary.actions.filter((a) => a.horizon === 'PAST');
    assert.equal(pastOps.some((a) => a.priority === 'DO_FIRST'), false, 'No PAST action may be DO_FIRST');
    assert.equal(
      all.centerTotals.totalHoursRecovered,
      1,
      `Expected only upcoming 2027-01-01 60m gap (1h) and zero hours from past 2026-12-05 patterns; got ${all.centerTotals.totalHoursRecovered}`
    );
  });
});
