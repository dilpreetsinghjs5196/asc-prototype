import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildSystemKnowledgeBlueprint,
  buildHumanPartnerPersonaBlock,
  buildProactiveBriefing,
  formatProactiveContextBlock
} from '../src/services/assistantProactiveService.js';

describe('Assistant SHA Proactive Intelligence & Human Persona (Zero-PHI)', () => {
  it('builds in-depth platform knowledge blueprint covering all core rules and Phase 3 engines', () => {
    const bp = buildSystemKnowledgeBlueprint();
    assert.match(bp, /Mandatory Turnover Rule/);
    assert.match(bp, /Future-Date Exclusion Rule/);
    assert.match(bp, /Block-Holder vs Open-Pool Rule/);
    assert.match(bp, /discount_amount/);
    assert.match(bp, /payment_model|Self_Pay/);
    assert.match(bp, /Zero-PHI Security Rule/);
    assert.match(bp, /SIS Navigation Memory/);
    assert.match(bp, /CP-SAT Schedule Optimizer/);
    assert.match(bp, /MPPR 42 CFR/);
    assert.match(bp, /Targets & Quality Hub/);
  });

  it('builds distinct human COO-partner persona blocks for text and live voice', () => {
    const textPersona = buildHumanPartnerPersonaBlock('text');
    const voicePersona = buildHumanPartnerPersonaBlock('voice');
    assert.match(textPersona, /TEXT CHAT/);
    assert.match(textPersona, /Chief Operating Officer/);
    assert.match(textPersona, /proactive/i);
    assert.match(voicePersona, /LIVE VOICE/);
    assert.match(voicePersona, /never read markdown/i);
  });

  it('ranks live proactive insights accurately, excludes future scheduled revenue, and leaks ZERO PHI', () => {
    const briefing = buildProactiveBriefing({
      surgeries: [
        {
          id: 1, date: '2026-12-10', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
          patient_name: 'SECRET ALPHA PATIENT', or_room: 'OR 1', duration_minutes: 60,
          turnover_time: 35, expected_reimbursement: 0
        },
        {
          id: 2, date: '2026-12-10', status: 'Completed', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
          patient_name: 'SECRET BETA PATIENT', or_room: 'OR 1', duration_minutes: 60,
          turnover_time: 40, expected_reimbursement: 5000
        },
        {
          id: 3, date: '2027-02-15', status: 'Scheduled', surgeon_id: 1, doctor_name: 'Dr. Alpha One',
          patient_name: 'FUTURE GAMMA PATIENT', or_room: 'OR 2', duration_minutes: 60,
          expected_reimbursement: 0
        }
      ],
      surgeonsList: [{ id: 1, name: 'Dr. Alpha One' }],
      operatingRooms: [{ id: 'r1', name: 'OR 1', room_number: 1 }, { id: 'r2', name: 'OR 2', room_number: 2 }],
      orBlockSchedule: [],
      edi835Batches: [{ id: 'e1', status: 'PENDING' }],
      rcmPaymentBatches: [{ id: 'p1', posted_amount: 5000, unapplied_amount: 450 }],
      rcmPatientBalances: [{ id: 'b1', original_balance_amount: 1500, adjustments_amount: 0, paid_amount: 0 }],
      staffCredentials: [{ id: 'c1', expiration_date: '2027-01-10', verification_status: 'Verified' }],
      surgeonPrivileges: [{ id: 'pr1', expiration_date: '2027-01-15', privilege_status: 'Proctored' }],
      facilityOpexConfig: {},
      activeFacility: { id: 'fac-pro-test', name: 'Naples Test SC' },
      activeTab: 'or_utilization',
      periodLabel: 'Dec 2026',
      honorific: "ma'am",
      todayIso: '2026-12-23'
    });

    assert.equal(briefing.activeCaseCount, 3);
    assert.equal(briefing.futureScheduledCount, 1);
    assert.match(briefing.greetingText, /Hello ma'am!/);
    assert.doesNotMatch(briefing.greetingText, /\bboss\b/i);
    assert.match(briefing.greetingText, /Room Utilization/);
    assert.match(briefing.greetingText, /1 past\/current active case/);
    assert.match(briefing.greetingText, /1 future scheduled excluded/);

    const ids = briefing.insights.map((i) => i.id);
    assert.ok(ids.includes('past_unbilled_cases'));
    assert.ok(ids.includes('expiring_credentials'));
    assert.ok(ids.includes('rcm_cash_exceptions'));
    assert.ok(ids.includes('turnover_overruns'));

    const block = formatProactiveContextBlock(briefing);
    assert.match(block, /LIVE PROACTIVE HEADS-UP/);
    assert.match(block, /Do NOT dump this entire list every turn/);
    assert.ok(!JSON.stringify(briefing).includes('SECRET ALPHA'));
    assert.ok(!JSON.stringify(briefing).includes('SECRET BETA'));
    assert.ok(!JSON.stringify(briefing).includes('FUTURE GAMMA'));
    assert.ok(!block.includes('SECRET'));
  });

  it('wires blueprint, human persona, proactive briefing, and strip into Chatbot.jsx with zero purple', () => {
    const jsx = fs.readFileSync('src/components/Chatbot.jsx', 'utf8');
    const css = fs.readFileSync('src/components/Chatbot.css', 'utf8');
    assert.match(jsx, /buildSystemKnowledgeBlueprint\(\)/);
    assert.match(jsx, /buildHumanPartnerPersonaBlock\('text'\)/);
    assert.match(jsx, /buildHumanPartnerPersonaBlock\('voice'\)/);
    assert.match(jsx, /formatProactiveContextBlock/);
    assert.match(jsx, /sha-proactive-bar/);
    assert.ok(!/purple|violet|#8b5cf6|#7c3aed|#a855f7/i.test(css.slice(css.indexOf('.sha-proactive-bar'))));
  });
});
