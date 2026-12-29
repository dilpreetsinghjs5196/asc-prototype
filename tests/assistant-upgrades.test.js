import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ASSISTANT_SPEECH_SPEEDS,
  DEFAULT_SPEECH_SPEED,
  normalizeSpeechSpeed,
  buildSpeechPacingInstruction
} from '../src/utils/assistantSpeech.js';

import {
  clearAssistantHighlights,
  highlightElement,
  highlightTargetByQuery,
  highlightActiveModal,
  highlightTimeframeControl
} from '../src/utils/assistantHighlight.js';

import {
  validateRecipients,
  buildMailtoUrl,
  buildZeroPhiEmailDraft,
  sendAssistantEmail
} from '../src/services/assistantEmailService.js';

import {
  US_FEDERAL_HOLIDAYS,
  getUsHolidaysForYear,
  getUsHolidayInfo,
  getUsHolidaysInRange,
  getUpcomingUsHolidays,
  findUsHolidayByNameOrMonth,
  buildUsHolidayContextBlock
} from '../src/utils/usHolidays.js';

import { findBlockScheduleWarnings } from '../src/utils/blockScheduleGuard.js';
import { executeAssistantControlTool } from '../src/services/assistantControlRegistry.js';
import { buildAssistantMemoryContextBlock } from '../src/services/assistantMemoryService.js';
import { buildProactiveBriefing } from '../src/services/assistantProactiveService.js';
import { answerDomainQuestion } from '../src/services/assistantDomainQueryService.js';

describe('Assistant SHA Upgrade Suite (Voice Speed, Highlights, Period Sync, Email, US Holidays)', () => {
  it('normalizes speech speed presets and builds calm pacing instructions', () => {
    assert.equal(ASSISTANT_SPEECH_SPEEDS.length, 3);
    assert.equal(DEFAULT_SPEECH_SPEED, 0.85);
    assert.equal(normalizeSpeechSpeed(0.75), 0.8);
    assert.equal(normalizeSpeechSpeed(0.8), 0.8);
    assert.equal(normalizeSpeechSpeed(0.85), 0.9);
    assert.equal(normalizeSpeechSpeed(0.9), 0.9);
    assert.equal(normalizeSpeechSpeed(1.0), 1.0);
    assert.equal(normalizeSpeechSpeed(1.5), 1.0);
    assert.equal(normalizeSpeechSpeed('bad'), DEFAULT_SPEECH_SPEED);

    assert.match(buildSpeechPacingInstruction(0.8), /SLOWLY/i);
    assert.match(buildSpeechPacingInstruction(0.9), /measured|slightly slower/i);
    assert.match(buildSpeechPacingInstruction(1.0), /natural conversational/i);
  });

  it('highlight helpers fail safely without browser DOM', () => {
    assert.equal(clearAssistantHighlights(), 0);
    assert.equal(highlightElement(null), false);
    assert.equal(highlightTargetByQuery('revenue'), null);
    assert.equal(highlightActiveModal(), null);
    assert.equal(highlightTimeframeControl(), null);
  });

  it('validates email recipients strictly and rejects CR/LF header injection', () => {
    const valid = validateRecipients('ops@example.com; cfo@example.com, OPS@example.com');
    assert.equal(valid.ok, true);
    assert.deepEqual(valid.valid, ['ops@example.com', 'cfo@example.com']);

    const crlf = validateRecipients('ops@example.com\r\nBcc:evil@example.com');
    assert.equal(crlf.ok, false);
    assert.equal(crlf.valid.length, 0);

    const tooMany = validateRecipients('a@x.com,b@x.com,c@x.com,d@x.com,e@x.com,f@x.com');
    assert.equal(tooMany.ok, false);
    assert.match(tooMany.error, /Maximum 5/);

    const mailto = buildMailtoUrl({
      to: ['ops@example.com'],
      subject: 'ASC Brief\r\nInjected',
      body: 'X'.repeat(2200)
    });
    assert.equal(mailto.truncated, true);
    assert.ok(mailto.url.startsWith('mailto:ops%40example.com?subject=') || mailto.url.startsWith('mailto:ops@example.com?subject='));
    assert.ok(!mailto.url.includes('\r'));
    assert.ok(!mailto.url.includes('\n'));
  });

  it('builds Zero-PHI email drafts preserving `to` while scrubbing identifiers from subject/body', () => {
    const draft = buildZeroPhiEmailDraft({
      to: 'admin@naplessurgery.org',
      subject: 'Summary for SSN 123-45-6789',
      summary: 'Case notes with SSN 123-45-6789, phone 555-123-4567, and email patient@personal.com',
      messages: [
        { id: 1, type: 'bot', text: 'Welcome greeting ignored' },
        { id: 2, type: 'user', text: 'How did November perform?' },
        { id: 3, type: 'bot', text: 'Net revenue was $141,127 across 41 cases.' }
      ],
      appViewState: { facilityName: 'Naples Surgery Center', periodLabel: 'Nov 2026', activeTab: 'command_center' }
    });

    assert.equal(draft.status, 'PENDING_CONFIRMATION');
    assert.equal(draft.to, 'admin@naplessurgery.org');
    assert.deepEqual(draft.recipients, ['admin@naplessurgery.org']);
    assert.ok(!draft.subject.includes('123-45-6789'));
    assert.ok(!draft.body.includes('123-45-6789'));
    assert.ok(!draft.body.includes('555-123-4567'));
    assert.ok(!draft.body.includes('patient@personal.com'));
    assert.match(draft.body, /Naples Surgery Center/);
    assert.match(draft.body, /Nov 2026/);
    assert.match(draft.body, /\$141,127/);
    assert.ok(!draft.body.includes('Welcome greeting ignored'));
  });

  it('sendAssistantEmail rejects invalid recipients and never fakes delivery when backend is unavailable', async () => {
    const bad = await sendAssistantEmail({ to: 'not-an-email', subject: 'Hi', body: 'Body' });
    assert.equal(bad.ok, false);
    assert.equal(bad.mode, 'validation_error');

    const res = await sendAssistantEmail({ to: 'ops@example.com', subject: 'Brief', body: 'Zero-PHI summary' });
    assert.equal(res.ok, false);
    assert.notEqual(res.mode, 'edge_function');
    assert.ok(['not_configured', 'error'].includes(res.mode));
  });

  it('Tool #27 draft_assistant_email creates a HITL confirmation draft without auto-sending', async () => {
    const out = await executeAssistantControlTool(
      'draft_assistant_email',
      {
        to: 'director@asc.org',
        subject: 'OR Utilization Brief',
        summary: 'Overall utilization is 54.2% for November 2026.'
      },
      {
        getAppViewState: () => ({ facilityName: 'Naples Surgery Center', periodLabel: 'Nov 2026', activeTab: 'or_utilization' }),
        getConversationMessages: () => [{ id: 10, type: 'bot', text: 'November utilization reached 54.2%.' }]
      },
      { userRole: 'admin' }
    );

    assert.equal(out.ok, true);
    assert.equal(out.emailDraft?.status, 'PENDING_CONFIRMATION');
    assert.equal(out.emailDraft?.to, 'director@asc.org');
    assert.match(out.summary, /Zero-PHI email draft/i);
    assert.match(out.summary, /NOT sent yet/i);
  });

  it('inspect_kpi_card applies timeframe first and flags periodMismatch when modal shows another month', async () => {
    const calls = [];
    const out = await executeAssistantControlTool(
      'inspect_kpi_card',
      {
        action: 'click_and_read',
        cardQuery: 'Avg Contribution Margin per Case',
        timeFilter: 'Month',
        year: 2026,
        month: 11
      },
      {
        setTimeframe: (opts) => {
          calls.push(opts);
          return { ok: true, timeFilter: 'Month', filterDateIso: '2026-11-01', periodLabel: 'Nov 2026' };
        },
        inspectKpiCard: async () => ({
          ok: true,
          clickedCard: { label: 'Avg Contribution Margin per Case', value: '$3,442' },
          modal: {
            title: 'Avg Contribution Margin per Case',
            subtitle: 'December 2026 Executive Summary',
            headlineValue: '$3,442',
            badges: ['DEC 2026'],
            steps: [],
            breakdownRows: [],
            assumptions: []
          }
        })
      },
      { userRole: 'admin' }
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0].month, 11);
    assert.equal(calls[0].year, 2026);
    assert.equal(out.ok, false);
    assert.equal(out.data?.periodMismatch, true);
    assert.equal(out.data?.expectedPeriod, 'Nov 2026');
    assert.match(out.summary, /PERIOD WARNING/i);
  });

  it('computes all 11 US Federal Holidays accurately including observed Fri/Mon and cross-year Dec 31', () => {
    assert.equal(US_FEDERAL_HOLIDAYS.length, 11);

    const h2026 = getUsHolidaysForYear(2026);
    assert.ok(h2026.length >= 11);
    // July 4, 2026 is Saturday → observed Friday July 3, 2026
    const july4_2026 = getUsHolidayInfo('2026-07-03');
    assert.ok(july4_2026);
    assert.equal(july4_2026.key, 'independence_day');
    assert.equal(july4_2026.isObserved, true);

    // Christmas 2026
    assert.equal(getUsHolidayInfo('2026-12-25')?.key, 'christmas_day');
    // Thanksgiving 2026 (4th Thursday of Nov = Nov 26)
    assert.equal(getUsHolidayInfo('2026-11-26')?.key, 'thanksgiving_day');
    // Memorial Day 2026 (last Monday of May = May 25)
    assert.equal(getUsHolidayInfo('2026-05-25')?.key, 'memorial_day');
    // Labor Day 2026 (1st Monday of Sep = Sep 7)
    assert.equal(getUsHolidayInfo('2026-09-07')?.key, 'labor_day');

    // Cross-year edge case: Jan 1, 2028 is Saturday → observed Friday Dec 31, 2027
    const dec31_2027 = getUsHolidayInfo('2027-12-31');
    assert.ok(dec31_2027);
    assert.equal(dec31_2027.key, 'new_years_day');
    assert.equal(dec31_2027.isObserved, true);

    // Range & upcoming & name lookup
    const decRange = getUsHolidaysInRange('2026-12-01', '2026-12-31');
    assert.ok(decRange.some((h) => h.key === 'christmas_day'));
    const up = getUpcomingUsHolidays('2026-12-20', 14);
    assert.ok(up.some((h) => h.key === 'christmas_day'));
    assert.equal(findUsHolidayByNameOrMonth('When is Thanksgiving 2026?')?.actualDate, '2026-11-26');
    assert.match(buildUsHolidayContextBlock('2026-12-24'), /Christmas/i);
  });

  it('triggers soft US_HOLIDAY warning in blockScheduleGuard without blocking non-holiday dates', () => {
    const holidayWarnings = findBlockScheduleWarnings({
      blocks: [],
      date: '2026-12-25',
      startTime: '08:00',
      surgeon: { id: 's1', name: 'Dr. Test' },
      isBlockHolder: false
    });
    assert.ok(holidayWarnings.some((w) => w.type === 'US_HOLIDAY'));

    const normalWarnings = findBlockScheduleWarnings({
      blocks: [],
      date: '2026-12-22',
      startTime: '08:00',
      surgeon: { id: 's1', name: 'Dr. Test' },
      isBlockHolder: false
    });
    assert.equal(normalWarnings.length, 0);
  });

  it('injects US Federal Holiday memory into Assistant SHA memory block, proactive briefing, and domain answers', () => {
    const memBlock = buildAssistantMemoryContextBlock([]);
    assert.match(memBlock, /US FEDERAL HOLIDAY MEMORY/i);

    const briefing = buildProactiveBriefing({
      surgeries: [],
      surgeons: [],
      operatingRooms: [],
      orBlocks: [],
      todayIso: '2026-12-20',
      user: { firstname: 'Admin' }
    });
    assert.ok(Array.isArray(briefing.insights));
    assert.ok(
      briefing.insights.some((a) => a.id === 'upcoming_us_holiday' || /christmas/i.test(`${a.title} ${a.summary}`)),
      'Expected upcoming Christmas holiday insight in proactive briefing'
    );

    const ans = answerDomainQuestion({
      question: 'When is Thanksgiving 2026 and are we open?',
      surgeries: [{ id: 'c1', date: '2026-11-26', status: 'scheduled' }],
      surgeonsList: [],
      operatingRooms: [],
      orBlockSchedule: [],
      roomClosureEvents: [{ start_date: '2026-11-26', end_date: '2026-11-26', closure_type: 'FACILITY_HOLIDAY', reason: 'Thanksgiving Closure' }]
    });
    assert.ok(ans && typeof ans.summary === 'string');
    assert.match(ans.summary, /Thanksgiving/i);
    assert.match(ans.summary, /2026-11-26/);
  });
});
