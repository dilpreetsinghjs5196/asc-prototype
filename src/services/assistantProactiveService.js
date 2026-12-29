/**
 * Proactive Intelligence & In-Depth System Knowledge Blueprint for Assistant SHA.
 *
 * Strictly ZERO-PHI (45 CFR §164.514):
 *  - Every insight and prompt block is computed deterministically from aggregate counts,
 *    durations, dollar amounts, suite names, and surgeon display names only.
 *  - Future scheduled surgeries (> todayIso) are NEVER flagged as unbilled or missing revenue.
 */

import {
  buildLiveOrAndBlockUtilization,
  isSurgeonHidden
} from './liveCaseLogAnalyticsService.js';
import { getAscOperationsInputs } from './ascOperationsInputsService.js';
import { getUpcomingUsHolidays } from '../utils/usHolidays.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';

const toNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (v) => Math.round(toNum(v) * 10) / 10;
const round2 = (v) => Math.round(toNum(v) * 100) / 100;

const fmtUsd = (n) => {
  const v = round2(n);
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `-$${abs}` : `$${abs}`;
};

const localIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDaysIso = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const isCancelled = (s) => {
  const st = String(s?.status || '').toLowerCase();
  return st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at) || Boolean(s?.deleted_at);
};

const getCaseRev = (s) => {
  const exp = toNum(s?.expected_reimbursement ?? s?.reimbursement);
  if (exp > 0) return exp;
  const billed = toNum(s?.billed_amount ?? s?.revenue);
  if (billed > 0) return billed;
  const paid = toNum(s?.insurance_paid) + toNum(s?.patient_paid);
  return paid > 0 ? paid : 0;
};

const FRIENDLY_TAB_NAMES = {
  dashboard: 'Center Overview',
  financial_summary: 'Financial Summary',
  operational_summary: 'Operational Summary',
  priority_actions: 'Priority Actions',
  ask_ai: 'Ask Assistant SHA',
  voice_commands: 'Voice Commands',
  targets_governance: 'Targets & Quality Hub',
  surgeries: 'Surgical Cases',
  calendar: 'Surgery Calendar',
  or_management: 'OR Management',
  or_utilization: 'Room Utilization',
  block_utilization: 'Block Utilization',
  or_block_schedule: 'OR Block Schedule',
  sis_gateway: 'SIS EHR Gateway',
  patient_balances: 'Patient Balances',
  management_pnl: 'Management P&L',
  cash_forecast: '13-Week Cash Forecast',
  break_even: 'Break-Even Analysis',
  rolling_forecast: 'Rolling Forecast',
  scenario_modeling: 'Scenario Modeling',
  data_quality: 'Data Health / Quality'
};

/**
 * Compact, authoritative mental model of the entire ASCANALYST platform.
 * Shared by both Text Chat and Live AI Voice so SHA understands every rule & module deeply.
 */
export function buildSystemKnowledgeBlueprint() {
  return [
    '=== ASCANALYST PLATFORM DEEP KNOWLEDGE BLUEPRINT ===',
    'Platform Map: Home (Center Overview, Financial Summary, Operational Summary, Priority Actions, Ask Assistant SHA, Voice Commands, Targets & Quality Hub) | Cases & Scheduling (Surgical Cases, Surgery Calendar, Smart Open-Pool Scheduler) | OR Operations (OR Management, Room Utilization, Block Utilization, OR Block Schedule) | Surgeons & Staff (Roster, Scorecards, Privileges, Shifts, Credentials) | Financial Performance (Management P&L, Break-Even, 13-Week Cash Forecast, Rolling Forecast, Scenario Modeling) | Billing & Collections (Claims, Patient Balances, EDI 835 Batches, Payment Batches, Denial/AR Aging) | Contracts & Supplies (Payer Contracts, CPT Economics & MPPR, Implant Pricing) | Reports (Daily Brief, Weekly Leakage, Monthly CFO, Surgeon/Payer/CPT/OR Scorecards, Board Package) | Data & Integrations (SIS EHR Gateway v6.5, Import Data, Data Health / DQI).',
    'Core Business Rules (Never Violate):',
    '1. Mandatory Turnover Rule: Every active surgery has a turnover time labeled as Manual (entered/extracted from SIS), Default 25m (missing SIS turnover with >=25m gap or Case 1), or Default (gap) (actual clock gap <25m between back-to-back cases). Never invent 0m turnover without checking the gap rule.',
    '2. Future-Date Exclusion Rule: Surgeries scheduled strictly AFTER today are NEVER counted as unbilled, missing revenue, missing CPT/cost, or revenue leakage exceptions.',
    '3. Block-Holder vs Open-Pool Rule: Surgeons with assigned block templates are Block Holders (tracked for Raw & Adjusted Block Utilization % and unused block waste). Surgeons without blocks operate in Open-Pool / Open Time slots and intentionally show N/A block utilization (excluded from wastage). Open Time blocks are shared and never flagged as OTHER_SURGEON_BLOCK conflicts.',
    '4. Discount vs Write-Off Rule: `discount_amount` (patient/self-pay/prompt-pay/courtesy discounts) is stored separately from `write_off` (contractual adjustments/bad debt) and deducted ONCE in recognized revenue and patient balance (zero double-counting).',
    '5. Payment Model Auto-Detection: Cases are classified as `Self_Pay`, `Cosmetic_Fixed`, `Pro_Bono`, `Workers_Comp`, or `Insurance` based on payer/contract cues during SIS extraction (never overwriting an existing model with null).',
    '6. Zero-PHI Security Rule (45 CFR §164.514): NEVER ask for, display, read aloud, or transmit patient names, MRNs, DOBs, phone numbers, emails, or SSNs. Always summarize using counts, dates, suites, CPTs, payer names, surgeon names, and dollar figures.',
    '7. SIS Navigation Memory: Surgical Cases ALWAYS lives on SIS `Schedule Grid`. Block Schedules ALWAYS live on SIS `Block Schedule`.',
    '8. Live Data & Engines Available: Live Supabase tables (surgeries, surgeons, ORs, blocks, block definitions, staffing windows, payers, CPTs, staff, claims, EDI 835 batches, payment batches, patient balances, staff shifts, staff credentials, surgeon privileges, audit logs), Facility OpEx Config, Targets & Quality Hub inputs, CP-SAT Schedule Optimizer, 13-Week Cash Forecast, Budget Variance Engine, 12-Month Rolling Forecast, and MPPR 42 CFR § 416.172 engine.',
    '9. Honest External-Feed Boundaries: If a question needs external feeds not yet connected (clearinghouse 837/999/277CA acknowledgements, live bank deposit feeds, PO/vendor 3-way invoice match, HR overtime feeds, or CMS ASCQR submissions), say so plainly and point the user to Home → Targets & Quality Hub where they can log verified figures.',
    '10. Smart Troubleshooting Instinct: If SIS extraction fails or says extension unavailable, check v6.5 Chrome extension reload + ASC tab refresh + SIS login state. If numbers look off (e.g. $0 EBITDA/break-even or missing budget variance), check whether Facility OpEx Config / Targets & Quality Hub inputs are filled in.',
    '11. US Federal Holidays Awareness (5 U.S.C. § 6103): You know all 11 US Federal Holidays (including observed Fri/Mon dates and cross-year Dec 31 New Year\'s Eve observations). Flag scheduled cases or staffing assumptions that fall on US holidays.'
  ].join('\n');
}

/**
 * Human, sharp COO-partner communication guidelines for Text & Live Voice.
 */
export function buildHumanPartnerPersonaBlock(mode = 'text') {
  const isVoice = mode === 'voice';
  return [
    `=== HUMAN PARTNER & PROACTIVE COMMUNICATION STYLE (${isVoice ? 'LIVE VOICE' : 'TEXT CHAT'}) ===`,
    '1. Sound like a sharp, warm, trusted Chief Operating Officer sitting right next to the administrator — NOT a stiff manual or template robot.',
    isVoice
      ? '2. Spoken rhythm: Keep answers tight and natural (2–4 crisp spoken sentences unless asked for a deep dive). Use everyday words, natural transitions ("Good news —", "One thing to watch:", "Want me to check..."), and never read markdown, bullets, asterisks, or pipe symbols aloud.'
      : '2. Written rhythm: Lead immediately with the direct answer in plain English, weave exact live numbers cleanly into short readable sentences, and only use compact bullets when comparing 3+ items.',
    '3. Explain the "why" and the business meaning behind numbers (not just dumping digits) — e.g., distinguish real operational waste from incomplete data or future scheduled cases.',
    '4. Be genuinely proactive: After answering, offer ONE smart, context-aware follow-up or flag ONE important live risk/opportunity you noticed in the proactive briefing (e.g., "Quick heads-up while we\'re looking at this — ... Want me to pull it up or run the numbers?"). Do NOT repeat the exact same alert back-to-back or nag.',
    '5. When a request is slightly ambiguous or missing an input (like a budget target or date window), make your best useful assumption, answer clearly, and ask one crisp clarifying question.',
    '6. Keep your tone calm, confident, encouraging, and grounded — own uncertainty honestly instead of guessing or fabricating numbers.'
  ].join('\n');
}

/**
 * Compute ranked, deterministic, Zero-PHI proactive insights from live facility data.
 */
export function buildProactiveBriefing({
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  edi835Batches = [],
  rcmPaymentBatches = [],
  rcmPatientBalances = [],
  staffCredentials = [],
  surgeonPrivileges = [],
  facilityOpexConfig = {},
  activeFacility = null,
  activeTab = 'dashboard',
  periodLabel = '',
  hiddenSurgeons = [],
  honorific = '',
  todayIso = null,
  maxInsights = 5
} = {}) {
  const cleanToday = typeof todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : localIsoDate();
  const exp60 = addDaysIso(cleanToday, 60);
  const facilityName = activeFacility?.name || 'your center';
  const hiddenNames = Array.isArray(hiddenSurgeons) ? hiddenSurgeons.filter(Boolean) : [];
  const opsInputs = getAscOperationsInputs(activeFacility?.id || null);

  const visibleSurgeries = (Array.isArray(surgeries) ? surgeries : []).filter((s) => {
    if (!s) return false;
    if (hiddenNames.length > 0 && isSurgeonHidden(s, hiddenNames, surgeonsList)) return false;
    return true;
  });
  const active = visibleSurgeries.filter((s) => !isCancelled(s));
  const pastActive = active.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return !/^\d{4}-\d{2}-\d{2}$/.test(ds) || ds <= cleanToday;
  });
  const futureScheduled = active.filter((s) => {
    const ds = String(s.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(ds) && ds > cleanToday;
  });

  const insights = [];
  const pushInsight = (item) => {
    insights.push({
      ...item,
      title: deidentifyTextForAI(item.title),
      summary: deidentifyTextForAI(item.summary),
      askPrompt: deidentifyTextForAI(item.askPrompt)
    });
  };

  // 1. Past-date missing revenue (never future scheduled!)
  const pastZeroRev = pastActive.filter((s) => getCaseRev(s) <= 0);
  if (pastZeroRev.length > 0) {
    pushInsight({
      id: 'past_unbilled_cases',
      priority: 95,
      severity: 'high',
      title: `${pastZeroRev.length} past case${pastZeroRev.length === 1 ? '' : 's'} missing revenue`,
      summary: `${pastZeroRev.length} past/current active case(s) show $0 expected revenue (${futureScheduled.length} future scheduled excluded).`,
      askPrompt: 'Which past surgeries are still missing revenue or unbilled, and how do we recover them?',
      targetTabId: 'data_quality'
    });
  }

  // 2. Expiring staff credentials / surgeon privileges (<= 60 days)
  const expStaffCreds = (Array.isArray(staffCredentials) ? staffCredentials : []).filter(
    (c) => (c?.expiration_date && String(c.expiration_date).slice(0, 10) <= exp60) ||
      /expired|suspended|revoked/i.test(String(c?.verification_status || ''))
  );
  const expSurgPrivs = (Array.isArray(surgeonPrivileges) ? surgeonPrivileges : []).filter(
    (p) => (p?.expiration_date && String(p.expiration_date).slice(0, 10) <= exp60) ||
      /proctor|restrict|suspend|revok/i.test(String(p?.privilege_status || p?.privilege_scope || ''))
  );
  if (expStaffCreds.length > 0 || expSurgPrivs.length > 0) {
    const parts = [
      expStaffCreds.length > 0 ? `${expStaffCreds.length} staff credential(s)` : '',
      expSurgPrivs.length > 0 ? `${expSurgPrivs.length} surgeon privilege(s)` : ''
    ].filter(Boolean).join(' & ');
    pushInsight({
      id: 'expiring_credentials',
      priority: 90,
      severity: 'high',
      title: `Compliance check: ${parts}`,
      summary: `${parts} expiring within 60 days or flagged as restricted/expired.`,
      askPrompt: 'Which staff credentials and surgeon privileges are expiring soon or restricted?',
      targetTabId: 'targets_governance'
    });
  }

  // 3. EDI 835 ERA exceptions / unapplied cash
  const eraExceptions = (Array.isArray(edi835Batches) ? edi835Batches : []).filter(
    (b) => /pending|exception|error/i.test(String(b?.status || ''))
  );
  const unappliedCash = round2(
    (Array.isArray(rcmPaymentBatches) ? rcmPaymentBatches : []).reduce((sum, b) => sum + toNum(b?.unapplied_amount), 0)
  );
  if (eraExceptions.length > 0 || unappliedCash > 0) {
    pushInsight({
      id: 'rcm_cash_exceptions',
      priority: 82,
      severity: 'medium',
      title: unappliedCash > 0 ? `${fmtUsd(unappliedCash)} unapplied cash` : `${eraExceptions.length} ERA batch${eraExceptions.length === 1 ? '' : 'es'} pending`,
      summary: `${eraExceptions.length} EDI 835 batch(es) pending/flagged and ${fmtUsd(unappliedCash)} unapplied across payment batches.`,
      askPrompt: 'Give me a payment reconciliation report showing pending 835 batches and unapplied cash.',
      targetTabId: 'patient_balances'
    });
  }

  // 4. OR Utilization, Idle Capacity, Turnover Overruns, Low-Util Blocks
  let orUtilPct = 0;
  let unusedOrHrs = 0;
  if (visibleSurgeries.length > 0) {
    const orUtil = buildLiveOrAndBlockUtilization({
      surgeries: visibleSurgeries,
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      surgeonsList
    });
    const cap = orUtil.facilityCapacitySummary || {};
    const inRoomMins = toNum(cap.totalInRoomMinutes);
    const toMins = toNum(cap.totalTurnoverMinutes);
    const staffedMins = toNum(cap.totalStaffedMinutes);
    orUtilPct = staffedMins > 0 ? round1(((inRoomMins + toMins) / staffedMins) * 100) : 0;
    unusedOrHrs = round1(toNum(cap.totalUnusedOrMinutes) / 60);

    if (unusedOrHrs >= 8 && orUtilPct < 70) {
      pushInsight({
        id: 'unused_or_capacity',
        priority: 78,
        severity: 'medium',
        title: `${unusedOrHrs}h idle OR capacity (${orUtilPct}% util)`,
        summary: `Facility OR utilization is ${orUtilPct}% with ${unusedOrHrs}h of unused staffed suite time.`,
        askPrompt: 'Give me optimization ideas to fill our idle OR capacity and increase revenue.',
        targetTabId: 'or_utilization'
      });
    }

    const manualOverruns = active.filter((s) => toNum(s.turnover_time ?? s.turnover_minutes) > 25);
    if (manualOverruns.length >= 2) {
      const extraMins = round1(manualOverruns.reduce((sum, s) => sum + (toNum(s.turnover_time ?? s.turnover_minutes) - 25), 0));
      pushInsight({
        id: 'turnover_overruns',
        priority: 74,
        severity: 'medium',
        title: `${manualOverruns.length} turnovers over 25m (+${extraMins}m)`,
        summary: `${manualOverruns.length} case(s) had recorded SIS turnover above 25m, losing ${extraMins}m of room capacity.`,
        askPrompt: 'Analyze our turnover times, first-case on-time starts, and rooms with the slowest changeovers.',
        targetTabId: 'or_utilization'
      });
    }

    const lowHolders = (orUtil.surgeonLedgers || []).filter(
      (l) => l.allocation_mode !== 'OPEN_POOL' &&
        toNum(l.adjusted_utilization_pct ?? l.adjusted_block_utilization_pct) < 70 &&
        toNum(l.unused_block_minutes) >= 120
    );
    if (lowHolders.length > 0) {
      const totalUnusedBlkHrs = round1(lowHolders.reduce((sum, l) => sum + toNum(l.unused_block_minutes), 0) / 60);
      pushInsight({
        id: 'low_block_util',
        priority: 70,
        severity: 'medium',
        title: `${lowHolders.length} low-util block holder${lowHolders.length === 1 ? '' : 's'} (${totalUnusedBlkHrs}h)`,
        summary: `${lowHolders.map((l) => l.surgeon_name).slice(0, 2).join(', ')} have <70% adjusted block utilization (${totalUnusedBlkHrs}h unused).`,
        askPrompt: 'Which block-holding surgeons have low utilization and how much block time should we reallocate?',
        targetTabId: 'block_utilization'
      });
    }
  }

  // 5. Open patient balances
  const openPatBal = round2(
    (Array.isArray(rcmPatientBalances) ? rcmPatientBalances : []).reduce(
      (sum, b) => sum + Math.max(0, toNum(b?.current_balance_amount ?? (toNum(b?.original_balance_amount) - toNum(b?.adjustments_amount) - toNum(b?.paid_amount)))),
      0
    )
  );
  if (openPatBal >= 1000) {
    pushInsight({
      id: 'open_patient_balances',
      priority: 62,
      severity: 'info',
      title: `${fmtUsd(openPatBal)} open patient balances`,
      summary: `${rcmPatientBalances.length} patient balance account(s) totaling ${fmtUsd(openPatBal)} are open for follow-up.`,
      askPrompt: 'What is our outstanding patient receivable balance and collection priority?',
      targetTabId: 'patient_balances'
    });
  }

  // 6. Upcoming US Federal Holiday check (next 14 days)
  const upcomingHolidays = getUpcomingUsHolidays(cleanToday, 14);
  if (upcomingHolidays.length > 0) {
    const nextH = upcomingHolidays[0];
    const bookedOnHoliday = active.filter((s) => String(s.date || '').slice(0, 10) === nextH.matchedDate).length;
    pushInsight({
      id: 'upcoming_us_holiday',
      priority: bookedOnHoliday > 0 ? 85 : 55,
      severity: bookedOnHoliday > 0 ? 'high' : 'info',
      title: nextH.matchedDate === cleanToday
        ? `Today is ${nextH.shortName}`
        : `US Holiday: ${nextH.shortName} (${nextH.matchedDate.slice(5)})`,
      summary: bookedOnHoliday > 0
        ? `${nextH.label} falls on ${nextH.matchedDate}, and ${bookedOnHoliday} active case(s) are currently scheduled that day.`
        : `${nextH.label} falls on ${nextH.matchedDate}. Confirm OR staffing closure rules before scheduling.`,
      askPrompt: `Check if there are any US holidays around ${nextH.matchedDate} and whether surgeries are scheduled.`,
      targetTabId: 'or_block_schedule'
    });
  }

  // 7. Missing baseline OpEx / Management targets nudge
  const hasFixedOpex = toNum(facilityOpexConfig?.monthlyFixedOpex) > 0;
  const hasTargets = opsInputs?.targets?.monthlyNetRevenue !== '' || opsInputs?.targets?.monthlyCaseVolume !== '';
  if (!hasFixedOpex || !hasTargets) {
    pushInsight({
      id: 'missing_baseline_inputs',
      priority: 40,
      severity: 'info',
      title: 'Unlock exact EBITDA & variance math',
      summary: !hasFixedOpex
        ? 'Monthly fixed overhead isn’t set yet — adding it unlocks exact break-even and EBITDA.'
        : 'Monthly revenue/volume targets aren’t set yet — add them in Targets & Quality Hub for variance alerts.',
      askPrompt: 'Show me which baseline targets or inputs are still missing to sharpen our CFO forecasts.',
      targetTabId: 'targets_governance'
    });
  }

  const ranked = insights.sort((a, b) => b.priority - a.priority).slice(0, maxInsights);
  const tabLabel = FRIENDLY_TAB_NAMES[activeTab] || 'your dashboard';
  const scopeBit = periodLabel ? ` (${periodLabel})` : '';
  const leadInsight = ranked[0] || null;
  const cleanHonorific = honorific === 'sir' || honorific === "ma'am" ? ` ${honorific}` : '';

  let greetingText;
  if (active.length === 0) {
    greetingText = `Hello${cleanHonorific}! I'm synced with ${facilityName}${scopeBit} and sitting right here on ${tabLabel}. I don't see active surgeries in this window yet — want me to check another period, pull live SIS data, or walk you through anything in the system?`;
  } else if (leadInsight) {
    greetingText = `Hello${cleanHonorific}! I'm live on ${facilityName}${scopeBit} (${active.length} active cases, ${orUtilPct}% OR util). Quick heads-up while you're on ${tabLabel}: ${leadInsight.summary} Want me to dig into that first, or is something else on your mind?`;
  } else {
    greetingText = `Hello${cleanHonorific}! Everything looks clean right now on ${facilityName}${scopeBit} (${active.length} active cases, ${orUtilPct}% OR util). Want a quick executive briefing, optimization ideas, or to jump into any report?`;
  }

  return {
    facilityName,
    activeTab: tabLabel,
    activeCaseCount: active.length,
    futureScheduledCount: futureScheduled.length,
    orUtilPct,
    unusedOrHrs,
    greetingText: deidentifyTextForAI(greetingText),
    insights: ranked,
    generatedAt: new Date().toISOString()
  };
}

/**
 * Compact Zero-PHI proactive context block injected into Text & Live Voice prompts.
 */
export function formatProactiveContextBlock(briefing) {
  if (!briefing || !Array.isArray(briefing.insights) || briefing.insights.length === 0) {
    return '';
  }
  const lines = briefing.insights.map(
    (item, idx) => `${idx + 1}. [${item.severity.toUpperCase()}] ${item.title} — ${item.summary}`
  );
  return [
    '=== LIVE PROACTIVE HEADS-UP (ZERO-PHI — MENTION NATURALLY WHEN RELEVANT) ===',
    `Current Screen: ${briefing.activeTab} | Active Cases: ${briefing.activeCaseCount} | OR Util (w/ TO): ${briefing.orUtilPct}%`,
    ...lines,
    'Instruction: Do NOT dump this entire list every turn. Pick at most ONE relevant heads-up to weave in naturally after answering the user\'s question.'
  ].join('\n');
}
