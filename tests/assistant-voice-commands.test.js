import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VOICE_COMMAND_SECTIONS,
  VOICE_COMMAND_CATEGORIES,
  ALL_VOICE_COMMANDS_FLAT,
  VOICE_COMMANDS_STATS
} from '../src/data/assistantVoiceCommandsCatalog.js';
import {
  resolveDomainKeyForQuestion,
  answerDomainQuestion
} from '../src/services/assistantDomainQueryService.js';
import {
  ASSISTANT_CONTROL_TOOL_DECLARATIONS,
  executeAssistantControlTool,
  resolvePageTarget
} from '../src/services/assistantControlRegistry.js';
import {
  saveAscOperationsInputs,
  resetAscOperationsInputs
} from '../src/services/ascOperationsInputsService.js';
import { secureCsvExport } from '../src/utils/secureExport.js';

const mockSurgeries = [
  {
    id: 1,
    date: '2026-12-01',
    status: 'Completed',
    surgeon_id: 1,
    doctor_name: 'Dr. Alpha One',
    patient_name: 'SECRET PATIENT JOHN',
    or_room: 'OR 1',
    cpt_codes: ['29881'],
    payer_name: 'Acme Health',
    duration_minutes: 90,
    actual_duration_minutes: 95,
    turnover_time: 35,
    expected_reimbursement: 5000,
    insurance_paid: 4800,
    patient_paid: 200,
    supplies_cost: 600,
    implants_cost: 1200,
    actual_labor_cost: 400
  },
  {
    id: 2,
    date: '2026-12-02',
    status: 'Completed',
    surgeon_id: 2,
    doctor_name: 'Dr. Beta Two',
    patient_name: 'SECRET PATIENT JANE',
    or_room: 'OR 2',
    cpt_codes: ['64721'],
    payer_name: 'Beta Payer',
    duration_minutes: 60,
    actual_duration_minutes: 60,
    turnover_time: 20,
    expected_reimbursement: 0,
    supplies_cost: 0,
    implants_cost: 0,
    actual_labor_cost: 0
  },
  {
    id: 3,
    date: '2027-01-20',
    status: 'Scheduled',
    surgeon_id: 2,
    doctor_name: 'Dr. Beta Two',
    patient_name: 'FUTURE PATIENT BOB',
    or_room: 'OR 1',
    cpt_codes: [],
    payer_name: 'Beta Payer',
    duration_minutes: 60,
    expected_reimbursement: 0
  }
];

const analyticsInputs = {
  surgeries: mockSurgeries,
  surgeonsList: [
    { id: 1, name: 'Dr. Alpha One', firstname: 'One', lastname: 'Alpha' },
    { id: 2, name: 'Dr. Beta Two', firstname: 'Two', lastname: 'Beta' }
  ],
  operatingRooms: [
    { id: 'r1', name: 'OR 1', room_number: 1 },
    { id: 'r2', name: 'OR 2', room_number: 2 }
  ],
  orBlockSchedule: [
    { id: 10, date: '2026-12-01', room_name: 'OR 1', surgeon_id: 1, provider_name: 'Dr. Alpha One', start_time: '07:00:00', end_time: '15:00:00' }
  ],
  payers: [{ id: 1, name: 'Acme Health' }, { id: 2, name: 'Beta Payer' }],
  cptCodes: [{ code: '29881', reimbursement: 5000 }],
  staffList: [{ id: 1, role: 'RN', is_active: true }],
  claims: [],
  activeFacility: { id: 'fac-1', name: 'Test SC' },
  todayIso: '2026-12-23'
};

describe('Assistant SHA 400 Voice Commands Catalog & Tool #26', () => {
  it('contains all 9 sections (A–I), 40 categories (1–40), and 400 questions', () => {
    assert.equal(VOICE_COMMAND_SECTIONS.length, 9);
    assert.equal(VOICE_COMMAND_CATEGORIES.length, 40);
    assert.equal(ALL_VOICE_COMMANDS_FLAT.length, 400);
    assert.equal(VOICE_COMMANDS_STATS.questions, 400);
  });

  it('registers answer_domain_question tool and voice_commands navigation route', () => {
    assert.ok(ASSISTANT_CONTROL_TOOL_DECLARATIONS.some((d) => d.name === 'answer_domain_question'));
    assert.equal(resolvePageTarget('voice_commands')?.tabId, 'voice_commands');
    assert.equal(resolvePageTarget('Voice Commands')?.tabId, 'voice_commands');
  });

  it('maps representative questions accurately across all sections and answers with ZERO PHI', async () => {
    assert.equal(resolveDomainKeyForQuestion('What happens if we operate at 72% facility utilization?'), 'what_if_scenarios');
    assert.equal(resolveDomainKeyForQuestion('What is our projected revenue from 2027 through 2031?'), 'five_year_forecast');
    assert.equal(resolveDomainKeyForQuestion('Compare discounted cash-flow valuations using 10% and 15% discount rates.'), 'debt_valuation');
    assert.equal(resolveDomainKeyForQuestion('What is our documented unplanned hospital transfer rate?'), 'clinical_quality');
    assert.equal(resolveDomainKeyForQuestion('Why does a surgeon with completed cases have N/A block utilization?'), 'non_block_activity');
    assert.equal(resolveDomainKeyForQuestion('How many completed surgeries have not yet been billed?'), 'pre_billing');

    const whatIf = await executeAssistantControlTool(
      'answer_domain_question',
      { question: 'How many cases are needed to generate $9.5 million in net revenue?' },
      { analyticsInputs },
      { userRole: 'facility_admin' }
    );
    assert.equal(whatIf.ok, true);
    assert.match(whatIf.summary, /\$9\.5M rev target needs/);
    assert.ok(!whatIf.summary.includes('SECRET PATIENT'));

    const quality = answerDomainQuestion({
      ...analyticsInputs,
      question: 'Are we ready for our required CMS ASC quality reporting submissions?'
    });
    assert.equal(quality.dataStatus, 'requires_feed');
    assert.match(quality.summary, /CMS ASCQR/);

    const preBill = answerDomainQuestion({
      ...analyticsInputs,
      question: 'How many completed surgeries have not yet been billed?'
    });
    assert.match(preBill.summary, /Past\/Current Unbilled \(\$0 rev\): 1 case\(s\) \(1 future scheduled excluded\)/);
  });

  it('executes every single category (1..40) cleanly with zero errors and zero PHI', () => {
    for (const cat of VOICE_COMMAND_CATEGORIES) {
      const res = answerDomainQuestion({
        ...analyticsInputs,
        question: cat.questions[0],
        domainKey: cat.domainKey
      });
      assert.equal(res.domainKey, cat.domainKey);
      assert.ok(res.summary.length > 20, `Empty answer for ${cat.domainKey}`);
      assert.ok(!res.summary.includes('SECRET PATIENT'), `PHI leaked in ${cat.domainKey}`);
      assert.ok(!res.summary.includes('FUTURE PATIENT'), `PHI leaked in ${cat.domainKey}`);
    }
  });

  it('routes ALL 400 / 400 (100%) catalogued questions to their exact category domainKey', () => {
    const mismatches = [];
    for (const item of ALL_VOICE_COMMANDS_FLAT) {
      const got = resolveDomainKeyForQuestion(item.question);
      if (got !== item.domainKey) mismatches.push(`${item.id}: ${item.domainKey} -> ${got}`);
    }
    assert.deepEqual(mismatches, []);
    assert.equal(resolvePageTarget('targets_governance')?.tabId, 'targets_governance');
  });

  it('feeds saved Targets, Clinical Quality, Debt/DSCR, and Governance inputs directly into Assistant SHA', () => {
    const facId = 'fac-ops-test';
    saveAscOperationsInputs(facId, {
      targets: { monthlyCaseVolume: 100, monthlyNetRevenue: 500000, orUtilizationPct: 75 },
      clinicalQuality: { unplannedHospitalTransfers: 0, surgicalSiteInfections: 0, patientSatisfactionPct: 97.2, cmsAscqrStatus: 'Ready for Submission' },
      cashAndDebt: { verifiedCashBalance: 450000, outstandingDebt: 1000000, monthlyDebtPayment: 2000, minDscrCovenant: 1.25 },
      governance: { lastBackupRestoreTestDate: '2026-12-15', backupRestoreStatus: 'Passed', unresolvedSecurityIncidents: 0 }
    });
    const inputs = { ...analyticsInputs, activeFacility: { id: facId, name: 'Test SC' } };

    const tRes = answerDomainQuestion({ ...inputs, question: 'Are we meeting our monthly revenue target?' });
    assert.match(tRes.summary, /Revenue target: \$500,000\.00\/mo/);

    const cqRes = answerDomainQuestion({ ...inputs, question: 'Are we ready for our required CMS ASC quality reporting submissions?' });
    assert.match(cqRes.summary, /Ready for Submission/);
    assert.match(cqRes.summary, /97\.2%/);

    const dRes = answerDomainQuestion({ ...inputs, question: 'What is our current debt service coverage ratio?' });
    assert.match(dRes.summary, /DSCR/);
    assert.match(dRes.summary, /\$1,000,000(?:\.00)? outstanding/);

    const gRes = answerDomainQuestion({ ...inputs, question: 'Are our latest backups and restore-test results satisfactory?' });
    assert.match(gRes.summary, /Passed \(2026-12-15\)/);

    resetAscOperationsInputs(facId);
  });

  it('supports date/room/weekday slicing, FCOTS + median turnover, P50/P75/P90 + MAE, case mix, and budget break-even', () => {
    const richSurgeries = [
      {
        id: 11, date: '2026-12-22', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
        or_room: 'OR 1', cpt_codes: ['29881'], payer_name: 'Acme Health', payment_model: 'Insurance',
        scheduled_start_time: '07:30:00', actual_start_time: '07:30:00',
        duration_minutes: 60, actual_duration_minutes: 70, turnover_time: 20,
        expected_reimbursement: 4000, discount_amount: 100, supplies_cost: 500, implants_cost: 500, actual_labor_cost: 200
      },
      {
        id: 12, date: '2026-12-22', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
        or_room: 'OR 1', cpt_codes: ['29881'], payer_name: 'Self-Pay', payment_model: 'Self_Pay',
        scheduled_start_time: '09:00:00', actual_start_time: '09:10:00',
        duration_minutes: 90, actual_duration_minutes: 100, turnover_time: 30,
        expected_reimbursement: 6000, discount_amount: 250, supplies_cost: 400, implants_cost: 600, actual_labor_cost: 300
      },
      {
        id: 13, date: '2026-12-18', status: 'Completed', surgeon_id: 2, doctor_name: 'Dr. Beta Two',
        or_room: 'OR 2', cpt_codes: ['64721'], payer_name: 'Beta Payer', payment_model: 'Insurance',
        scheduled_start_time: '08:00:00', actual_start_time: '08:25:00',
        duration_minutes: 50, actual_duration_minutes: 50, turnover_time: 40,
        expected_reimbursement: 2000, supplies_cost: 200, implants_cost: 0, actual_labor_cost: 100
      }
    ];
    const inputs = {
      ...analyticsInputs,
      surgeries: richSurgeries,
      todayIso: '2026-12-23',
      facilityOpexConfig: { monthlyFixedOpex: 20000 }
    };

    const yRes = answerDomainQuestion({ ...inputs, question: 'How many surgeries were performed yesterday in OR 1?' });
    assert.match(yRes.summary, /Yesterday \(2026-12-22\) · OR 1/);
    assert.match(yRes.summary, /2 active in scope/);

    const friRes = answerDomainQuestion({ ...inputs, question: 'How many surgeries were performed on Friday?' });
    assert.match(friRes.summary, /Friday/);
    assert.match(friRes.summary, /1 active in scope/);

    const toRes = answerDomainQuestion({ ...inputs, question: 'What is our average turnover time and first-case on-time start rate?' });
    assert.match(toRes.summary, /median 30m/);
    assert.match(toRes.summary, /FCOTS/);

    const durRes = answerDomainQuestion({ ...inputs, question: 'What are the P50, P75 and P90 duration estimates?' });
    assert.match(durRes.summary, /P50 70m/);
    assert.match(durRes.summary, /P90 94m/);
    assert.match(durRes.summary, /MAE 6\.7m/);

    const mixRes = answerDomainQuestion({ ...inputs, question: 'What percentage of our cases are insurance versus self-pay?' });
    assert.match(mixRes.summary, /\$350\.00 discounts/);
    assert.match(mixRes.summary, /2 insurance .* \$6,000\.00 rev/);
    assert.match(mixRes.summary, /1 self-pay\/cosmetic .* \$6,000\.00 rev/);

    const beRes = answerDomainQuestion({ ...inputs, question: 'How many surgical cases are required to break even?' });
    assert.match(beRes.summary, /Break-Even Engine:/);
    assert.match(beRes.summary, /Fixed Overhead \$20,000\.00\/mo/);
  });

  it('routes 10k-style paraphrases accurately without debt/what-if/budget collisions', () => {
    assert.equal(
      resolveDomainKeyForQuestion('Can you show me projected outstanding debt principal at the end of 2027, under the conservative financial scenario?'),
      'debt_valuation'
    );
    assert.equal(
      resolveDomainKeyForQuestion('Can you show me the projected cash flow after debt service for 2027, using 53% staffed OR utilization?'),
      'what_if_scenarios'
    );
    assert.equal(
      resolveDomainKeyForQuestion('Could you report the contribution gap to cover fixed costs for the previous completed quarter?'),
      'budget_breakeven'
    );
    assert.equal(
      resolveDomainKeyForQuestion('Can you show me the capacity required for additional surgeon demand for the remainder of today?'),
      'capacity_expansion'
    );
    assert.equal(
      resolveDomainKeyForQuestion('Can you show me turnover time against the approved target for today so far?'),
      'targets_benchmarking'
    );
  });

  it('Phase 3: wires CP-SAT optimizer, 13-week cash, rolling forecast, MPPR, and live RCM/staff/audit tables with ZERO PHI', () => {
    const inputs = {
      ...analyticsInputs,
      surgeries: [
        {
          id: 21, date: '2026-12-24', status: 'Scheduled', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
          patient_name: 'SECRET PHASE3 PATIENT', or_room: 'OR 1', cpt_codes: ['29881', '29877'],
          payer_name: 'Acme Health', duration_minutes: 90, expected_reimbursement: 5000,
          supplies_cost: 500, implants_cost: 600, actual_labor_cost: 300
        },
        {
          id: 22, date: '2026-12-20', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
          patient_name: 'SECRET PHASE3 PATIENT 2', or_room: 'OR 1', cpt_codes: ['29881'],
          payer_name: 'Acme Health', duration_minutes: 60, actual_duration_minutes: 60,
          expected_reimbursement: 4000, supplies_cost: 400, implants_cost: 400, actual_labor_cost: 200
        }
      ],
      cptCodes: [
        { code: '29881', reimbursement: 3000 },
        { code: '29877', reimbursement: 2000 }
      ],
      facilityOpexConfig: { monthlyFixedOpex: 10000, openingCashBalance: 50000, minimumCashCovenant: 20000 },
      edi835Batches: [{ id: 'e1', status: 'PENDING' }, { id: 'e2', status: 'POSTED' }],
      rcmPaymentBatches: [{ id: 'p1', posted_amount: 12500, unapplied_amount: 350 }],
      rcmPatientBalances: [{ id: 'b1', original_balance_amount: 500, adjustments_amount: 50, paid_amount: 100 }],
      staffShifts: [{ id: 's1', start_time: '07:00:00', end_time: '15:00:00', is_cancelled: false }],
      staffCredentials: [{ id: 'c1', expiration_date: '2027-01-10', verification_status: 'Verified' }],
      surgeonPrivileges: [{ id: 'pr1', expiration_date: '2027-01-15', privilege_status: 'Proctored' }],
      auditLogs: [{ id: 'a1', action: 'UPDATE', created_at: '2026-12-23T10:00:00Z' }]
    };

    const optRes = answerDomainQuestion({ ...inputs, question: 'Generate a proposed optimized schedule for administrator review.' });
    assert.match(optRes.summary, /CP-SAT Optimizer/);
    assert.ok(!optRes.summary.includes('SECRET PHASE3'));

    const cashRes = answerDomainQuestion({ ...inputs, question: 'Give me a cash-flow projection for the next 13 weeks.' });
    assert.match(cashRes.summary, /13-Week Cash Forecast Engine:/);

    const rfRes = answerDomainQuestion({ ...inputs, question: 'What is our projected revenue from 2027 through 2031?' });
    assert.match(rfRes.summary, /12-Mo Capacity-Constrained Rolling Forecast:/);

    const mpprRes = answerDomainQuestion({ ...inputs, question: 'How do applicable multiple-procedure payment rules affect expected reimbursement?' });
    assert.match(mpprRes.summary, /MPPR Engine \(42 CFR § 416\.172\): 1\/1 multi-CPT cases/);
    assert.match(mpprRes.summary, /\$1,000/);

    const eraRes = answerDomainQuestion({ ...inputs, question: 'Which 835 remittance records contain exceptions?' });
    assert.match(eraRes.summary, /Live EDI 835 ERA Batches: 2 batches \(1 pending\/exception\)/);
    assert.match(eraRes.summary, /\$12,500\.00 posted \| \$350\.00 unapplied/);

    const arRes = answerDomainQuestion({ ...inputs, question: 'What is our outstanding patient receivable balance?' });
    assert.match(arRes.summary, /Live Patient Balance Ledger: 1 accounts \| \$350\.00 open/);

    const staffRes = answerDomainQuestion({ ...inputs, question: 'How many staff members are scheduled today?' });
    assert.match(staffRes.summary, /Live Staff Shifts: 1 active shifts \(8h scheduled\)/);
    assert.match(staffRes.summary, /1 expiring within 60d/);

    const credRes = answerDomainQuestion({ ...inputs, question: 'Which surgeons have expiring credentials?' });
    assert.match(credRes.summary, /Live Surgeon Privileges: 1 records \| 1 expiring within 60d \| 1 restricted\/proctored/);

    const govRes = answerDomainQuestion({ ...inputs, question: 'What changes have recently been made to our system and calculated metrics?' });
    assert.match(govRes.summary, /Live Audit Log: 1 recent events/);
  });

  it('Phase 4: performs named entity drilldowns (head-to-head surgeons, single CPT, single payer) with ZERO PHI', () => {
    const inputs = {
      ...analyticsInputs,
      surgeries: [
        {
          id: 31, date: '2026-12-10', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Mark Prysi',
          patient_name: 'SECRET DRILL PATIENT A', or_room: 'OR 1', cpt_codes: ['29881'],
          payer_name: 'Blue Cross FL', payment_model: 'Insurance',
          duration_minutes: 60, actual_duration_minutes: 65,
          expected_reimbursement: 5000, insurance_paid: 4500, insurance_pending: 500,
          discount_amount: 100, write_off: 200, supplies_cost: 500, implants_cost: 500, actual_labor_cost: 200
        },
        {
          id: 32, date: '2026-12-11', status: 'Completed', surgeon_id: 2, doctor_name: 'Dr. Christie McGee',
          patient_name: 'SECRET DRILL PATIENT B', or_room: 'OR 2', cpt_codes: ['29881'],
          payer_name: 'Blue Cross FL', payment_model: 'Self_Pay',
          duration_minutes: 90, actual_duration_minutes: 95,
          expected_reimbursement: 6000, insurance_paid: 0, patient_paid: 5800,
          discount_amount: 200, supplies_cost: 600, implants_cost: 800, actual_labor_cost: 300
        }
      ],
      surgeonsList: [
        { id: 1, name: 'Dr. Mark Prysi', firstname: 'Mark', lastname: 'Prysi' },
        { id: 2, name: 'Dr. Christie McGee', firstname: 'Christie', lastname: 'McGee' }
      ],
      payers: [{ id: 1, name: 'Blue Cross FL' }],
      cptCodes: [{ code: '29881', reimbursement: 4800 }]
    };

    const vsRes = answerDomainQuestion({ ...inputs, question: 'Compare Dr. Prysi vs Dr. McGee on revenue and margin.' });
    assert.match(vsRes.summary, /Head-to-Head Surgeon Comparison:/);
    assert.match(vsRes.summary, /Dr\. Mark Prysi/);
    assert.match(vsRes.summary, /Dr\. Christie McGee/);
    assert.match(vsRes.summary, / VS /);
    assert.ok(!vsRes.summary.includes('SECRET DRILL'));

    const singleSurg = answerDomainQuestion({ ...inputs, question: 'Give me a complete performance summary for Dr. Prysi.' });
    assert.match(singleSurg.summary, /Surgeon Drilldown — Dr\. Mark Prysi:/);
    assert.match(singleSurg.summary, /Discounts \$100/);

    const cptRes = answerDomainQuestion({ ...inputs, question: 'What is the applicable Medicare ASC rate for CPT 29881?' });
    assert.match(cptRes.summary, /CPT 29881 Drilldown: Catalog rate \$4,800\.00 \| 2 active cases/);
    assert.match(cptRes.summary, /P50 80m/);
    assert.match(cptRes.summary, /By surgeon:/);

    const payerRes = answerDomainQuestion({ ...inputs, question: 'How is Blue Cross FL paying compared with expected rates?' });
    assert.match(payerRes.summary, /Payer Drilldown — Blue Cross FL: 2 active/);
    assert.match(payerRes.summary, /Expected Rev \$11,000/);
    assert.match(payerRes.summary, /Discounts \$300/);
  });

  it('secureCsvExport still strips PHI header columns even when phiHeaders: [] is passed', async () => {
    let exported = null;
    const out = await secureCsvExport({
      fileName: 'test.csv',
      headers: ['Case ID', 'Patient Name', 'OR Room'],
      rows: [['1', 'SECRET PATIENT', 'OR 1']],
      exportType: 'test_export',
      tableName: 'surgeries',
      facilityId: 'fac-1',
      phiHeaders: [],
      deps: {
        authorize: async () => ({ allowed: true, phi_allowed: false }),
        audit: async () => ({ id: 'aud-1' }),
        phiExportsEnabled: false,
        download: (csv) => { exported = csv; }
      }
    });
    assert.equal(out.ok, true);
    assert.equal(out.phiIncluded, false);
    assert.ok(out.removedColumns.includes('Patient Name'));
    assert.ok(!String(exported).includes('SECRET PATIENT'));
  });

  it('serves a complete lazy-loadable 10,000-question library JSON matching all 40 modules and 400 intents', () => {
    const raw = fs.readFileSync('public/data/assistant-voice-commands-10k.json', 'utf8');
    const lib = JSON.parse(raw);
    assert.equal(lib.total, 10000);
    assert.equal(lib.moduleCount, 40);
    assert.equal(lib.intentCount, 400);
    assert.equal(lib.modules.length, 40);
    assert.equal(lib.items.length, 10000);
    const validDomains = new Set(VOICE_COMMAND_CATEGORIES.map((c) => c.domainKey));
    for (const m of lib.modules) {
      assert.equal(m.intents.length, 10, `Module ${m.code} should have 10 intents`);
      assert.ok(validDomains.has(m.domainKey), `Invalid domainKey ${m.domainKey}`);
    }
    const ids = new Set(lib.items.map((r) => r[0]));
    assert.equal(ids.size, 10000);
    assert.equal(lib.items[0][0], 'ASC-Q00001');
    assert.equal(lib.items[9999][0], 'ASC-Q10000');
  });
});
