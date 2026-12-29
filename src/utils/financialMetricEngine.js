// ==============================================================================
// ASCANALYST Canonical Financial Metric Engine (Phase 1B)
// Single authoritative definition of case-level financial metrics. Pure functions, no I/O.
// Definitions: docs/reporting-remediation/FINANCIAL_METRIC_DICTIONARY.md
//
// Rules enforced here:
//  * Expected contractual reimbursement is NEVER reported as cash collected.
//  * Contractual adjustments are never deducted twice.
//  * Missing values are returned as null with basis UNAVAILABLE, never fabricated as 0.
//  * Every metric carries a basis: ACTUAL | EXPECTED | ESTIMATED | PROJECTED | UNAVAILABLE.
//  * Cancelled, voided, deleted and future-dated cases are excluded from ACTUAL reporting.
//  * Patient prepayments keep the existing anti-double-counting rule:
//      patientPaid = max(patient_paid, patient_prepayment)  (prepayment is a subset of patient_paid).
// ==============================================================================

export const BASIS = Object.freeze({
  ACTUAL: 'ACTUAL',
  EXPECTED: 'EXPECTED',
  ESTIMATED: 'ESTIMATED',
  PROJECTED: 'PROJECTED',
  UNAVAILABLE: 'UNAVAILABLE',
});

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const has = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v));
const num = (v) => (has(v) ? Number(v) : 0);

export const metric = (value, basis, note = null) => ({
  value: basis === BASIS.UNAVAILABLE ? null : round2(value),
  basis,
  ...(note ? { note } : {}),
});

const EXCLUDED_STATUSES = new Set(['cancelled', 'canceled', 'void', 'voided', 'deleted', 'no-show', 'no_show']);

/** YYYY-MM-DD for "today" in an IANA timezone. */
export function todayIso(timeZone = 'UTC', now = new Date()) {
  let safeTz = timeZone || 'UTC';
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: safeTz, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    safeTz = 'UTC';
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: safeTz, year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  const parts = formatter.formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Case lifecycle classification used by every ACTUAL report. */
export function classifyCaseForReporting(surgery, { asOfDate } = {}) {
  if (!surgery) return { include: false, reason: 'MISSING' };
  const status = String(surgery.status || '').trim().toLowerCase();
  if (surgery.deleted_at || surgery.is_active === false) return { include: false, reason: 'DELETED' };
  if (EXCLUDED_STATUSES.has(status) || surgery.cancelled_at) return { include: false, reason: 'CANCELLED' };
  const asOf = asOfDate || todayIso();
  const dos = String(surgery.date ?? surgery.dos ?? '').slice(0, 10);
  if (!dos) return { include: false, reason: 'NO_DATE_OF_SERVICE' };
  if (dos > asOf) return { include: false, reason: 'FUTURE', projected: true };
  return { include: true, reason: 'PERFORMED' };
}

export function isSelfPayOrCosmetic(surgery) {
  const model = String(surgery?.payment_model || surgery?.paymentModel || '').toLowerCase();
  const cls = String(surgery?.case_classification || '').toLowerCase();
  return model.includes('self') || model.includes('cosmetic') || model.includes('cash') || cls.includes('cosmetic');
}

/**
 * Normalize payment transactions: drop duplicates (same id, or same type/amount/date/reference
 * when no id) and remove reversed transactions together with their reversal entries.
 */
export function normalizeTransactions(transactions = []) {
  const seen = new Set();
  const list = [];
  for (const t of transactions || []) {
    if (!t) continue;
    const type = String(t.type || '').toUpperCase();
    const key = t.id ? `id:${t.id}` : `k:${type}|${round2(num(t.amount))}|${t.date || ''}|${t.reference || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ ...t, type, amount: Math.abs(num(t.amount)) });
  }
  const reversed = new Set(list.filter((t) => t.type === 'REVERSAL' && t.reversal_of).map((t) => String(t.reversal_of)));
  return list.filter((t) => t.type !== 'REVERSAL' && !reversed.has(String(t.id)));
}

/**
 * Canonical case financials.
 * @param {object} surgery  row from public.surgeries (snake_case)
 * @param {object} opts     { transactions?: Array, asOfDate?: 'YYYY-MM-DD' }
 */
export function computeCaseFinancials(surgery, { transactions = null, asOfDate } = {}) {
  const lifecycle = classifyCaseForReporting(surgery, { asOfDate });
  const probono = Boolean(surgery?.is_probono);
  const selfPay = isSelfPayOrCosmetic(surgery);

  // Charges & expected reimbursement
  const gross = has(surgery?.billed_amount) && num(surgery.billed_amount) > 0
    ? metric(num(surgery.billed_amount), BASIS.ACTUAL)
    : (has(surgery?.gross_charge) && num(surgery.gross_charge) > 0
      ? metric(num(surgery.gross_charge), BASIS.ACTUAL)
      : metric(null, BASIS.UNAVAILABLE, 'No billed/gross charge recorded'));

  const expectedReimb = probono
    ? metric(0, BASIS.EXPECTED, 'Pro bono')
    : (has(surgery?.expected_reimbursement)
      ? metric(Math.max(0, num(surgery.expected_reimbursement)), BASIS.EXPECTED)
      : metric(null, BASIS.UNAVAILABLE, 'No expected reimbursement'));

  // Write-off classification (prevents double deduction of contractual adjustments)
  const rawWriteOff = Math.max(0, num(surgery?.write_off));
  let contractualAdj;
  let otherAdjustment = 0;
  let writeOffClassification = 'NONE';
  if (gross.value !== null && expectedReimb.value !== null) {
    const derived = Math.max(0, gross.value - expectedReimb.value);
    contractualAdj = metric(derived, BASIS.EXPECTED);
    if (rawWriteOff > 0) {
      if (Math.abs(rawWriteOff - derived) <= 1) writeOffClassification = 'CONTRACTUAL';
      else if (rawWriteOff > derived) { writeOffClassification = 'CONTRACTUAL_PLUS_OTHER'; otherAdjustment = rawWriteOff - derived; }
      else writeOffClassification = 'CONTRACTUAL_PARTIAL';
    }
  } else if (rawWriteOff > 0 && expectedReimb.value !== null) {
    // Gross charge not recorded. A write-off >= expected reimbursement can only be a contractual
    // adjustment measured from an unrecorded gross charge; subtracting it would zero revenue.
    // Strictly greater only: write_off == expected (e.g. payment_status WRITEOFF) is a full
    // non-contractual write-off of the receivable, not a contractual adjustment.
    const explicitWriteOffStatus = /WRITE.?OFF/i.test(String(surgery?.payment_status || ''));
    if (rawWriteOff > expectedReimb.value && !explicitWriteOffStatus) {
      writeOffClassification = 'CONTRACTUAL_ASSUMED';
      contractualAdj = metric(rawWriteOff, BASIS.ESTIMATED, 'Gross charge missing; write-off treated as contractual');
    } else {
      writeOffClassification = 'NON_CONTRACTUAL_ASSUMED';
      otherAdjustment = rawWriteOff;
      contractualAdj = metric(null, BASIS.UNAVAILABLE, 'Gross charge missing');
    }
  } else {
    contractualAdj = metric(null, BASIS.UNAVAILABLE, 'Gross charge or expected reimbursement missing');
  }

  // Cash: transactions (authoritative when supplied) or surgery columns
  let insurancePaid; let secondaryInsurancePaid = 0; let patientPaid; let prepayment;
  let refunds = 0; let recoupments = 0; let badDebt = 0; let charity = 0;
  let cashBasis = BASIS.ACTUAL;
  if (Array.isArray(transactions)) {
    const txns = normalizeTransactions(transactions);
    const sum = (types) => txns.filter((t) => types.includes(t.type)).reduce((a, t) => a + t.amount, 0);
    insurancePaid = sum(['INSURANCE_PAYMENT']);
    secondaryInsurancePaid = sum(['SECONDARY_INSURANCE_PAYMENT']);
    prepayment = sum(['PREPAYMENT']);
    patientPaid = sum(['PATIENT_PAYMENT']) + prepayment;
    refunds = sum(['REFUND', 'PATIENT_REFUND', 'INSURANCE_REFUND']);
    recoupments = sum(['RECOUPMENT']);
    badDebt = sum(['ADJUSTMENT_BAD_DEBT']);
    charity = sum(['ADJUSTMENT_CHARITY']);
  } else {
    const hasIns = has(surgery?.insurance_paid);
    const hasPat = has(surgery?.patient_paid);
    prepayment = Math.max(0, num(surgery?.patient_prepayment));
    patientPaid = Math.max(hasPat ? Math.max(0, num(surgery.patient_paid)) : 0, prepayment);
    insurancePaid = hasIns ? Math.max(0, num(surgery.insurance_paid)) : 0;
    if (!hasIns && !hasPat && prepayment === 0) cashBasis = BASIS.UNAVAILABLE;
  }
  if (otherAdjustment > 0) badDebt += otherAdjustment; // unclassified non-contractual write-off

  const grossCollections = insurancePaid + secondaryInsurancePaid + patientPaid;
  const netCollections = grossCollections - refunds - recoupments;

  // Dedicated patient / self-pay / prompt-pay / courtesy discount (separate from contractual write_off)
  const discount = Math.max(0, num(surgery?.discount_amount ?? surgery?.discountAmount ?? surgery?.discount));

  // Recognized (net patient) revenue = expected allowed net of discounts and implicit price concessions.
  // When actual net collections exceed the expected estimate AND match/fall within billed_amount
  // (e.g., settled case billed $1,800 & paid $1,800 with a stale $1,258 estimate), recognize actual collected.
  const rawBilledAmt = has(surgery?.billed_amount) ? Math.max(0, num(surgery.billed_amount)) : 0;
  let recognized;
  if (!lifecycle.include) recognized = metric(null, BASIS.UNAVAILABLE, `Not recognized: ${lifecycle.reason}`);
  else if (probono) recognized = metric(0, BASIS.ACTUAL, 'Pro bono');
  else if (expectedReimb.value === null) {
    recognized = cashBasis === BASIS.ACTUAL
      ? metric(netCollections, BASIS.ACTUAL, 'Cash basis: no expected reimbursement')
      : metric(null, BASIS.UNAVAILABLE, 'No expected reimbursement or payments');
  } else {
    const expectedNet = Math.max(0, expectedReimb.value - discount - badDebt - charity);
    if (netCollections > expectedNet + 0.009 && rawBilledAmt >= netCollections - 0.009) {
      recognized = metric(netCollections, BASIS.ACTUAL, 'Actual collected matches billed amount (exceeds estimate)');
    } else {
      recognized = metric(expectedNet, BASIS.EXPECTED);
    }
  }

  // Outstanding balances
  let insuranceOutstanding = metric(null, BASIS.UNAVAILABLE);
  let patientOutstanding = metric(null, BASIS.UNAVAILABLE);
  const denied = /DENIED|REJECTED/.test(String(surgery?.claim_status || '').toUpperCase());
  if (probono) {
    insuranceOutstanding = metric(0, BASIS.ACTUAL);
    patientOutstanding = metric(0, BASIS.ACTUAL);
  } else if (expectedReimb.value !== null && lifecycle.include) {
    const remaining = Math.max(0, expectedReimb.value - discount - netCollections - badDebt - charity);
    if (selfPay) {
      patientOutstanding = metric(has(surgery?.patient_balance) ? Math.max(0, num(surgery.patient_balance)) : remaining,
        has(surgery?.patient_balance) ? BASIS.ACTUAL : BASIS.ESTIMATED);
      insuranceOutstanding = metric(0, BASIS.ACTUAL);
    } else {
      const patBal = has(surgery?.patient_balance) ? Math.max(0, num(surgery.patient_balance)) : 0;
      const insPend = has(surgery?.insurance_pending) ? Math.max(0, num(surgery.insurance_pending)) : Math.max(0, remaining - patBal);
      insuranceOutstanding = metric(insPend, has(surgery?.insurance_pending) ? BASIS.ACTUAL : BASIS.ESTIMATED);
      patientOutstanding = metric(patBal, BASIS.ACTUAL);
    }
  }

  // Direct clinical cost
  const costFields = ['supplies_cost', 'implants_cost', 'medications_cost', 'tray_cost', 'actual_labor_cost', 'actual_room_cost'];
  const anyCost = costFields.some((f) => has(surgery?.[f]) && num(surgery[f]) > 0);
  const directCost = anyCost
    ? metric(costFields.reduce((a, f) => a + Math.max(0, num(surgery?.[f])), 0), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'No direct cost recorded');

  const suppliesCost = has(surgery?.supplies_cost)
    ? metric(Math.max(0, num(surgery.supplies_cost)), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'No supplies cost recorded');
  const implantsCost = has(surgery?.implants_cost)
    ? metric(Math.max(0, num(surgery.implants_cost)), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'No implants cost recorded');
  const laborCost = has(surgery?.actual_labor_cost)
    ? metric(Math.max(0, num(surgery.actual_labor_cost)), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'No labor cost recorded');
  const roomCost = has(surgery?.actual_room_cost)
    ? metric(Math.max(0, num(surgery.actual_room_cost)), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'No room cost recorded');

  const contribution = (recognized.value !== null && directCost.value !== null)
    ? metric(recognized.value - directCost.value, recognized.basis === BASIS.ACTUAL ? BASIS.ACTUAL : BASIS.EXPECTED)
    : metric(null, BASIS.UNAVAILABLE, 'Requires recognized revenue and direct cost');

  const cash = (v) => metric(v, cashBasis);
  return {
    caseId: surgery?.id ?? null,
    lifecycle,
    flags: { probono, selfPay, denied, writeOffClassification },
    grossCharges: gross,
    expectedReimbursement: expectedReimb,
    contractualAdjustment: probono ? metric(0, BASIS.ACTUAL, 'Pro bono') : contractualAdj,
    insurancePayments: cash(insurancePaid + secondaryInsurancePaid),
    secondaryInsurancePayments: cash(secondaryInsurancePaid),
    patientPayments: cash(patientPaid),
    patientPrepayments: cash(prepayment),
    refunds: cash(refunds),
    recoupments: cash(recoupments),
    badDebt: metric(badDebt, BASIS.ACTUAL),
    charityCare: metric(charity, BASIS.ACTUAL),
    netCollections: cash(netCollections),
    insuranceOutstanding,
    patientOutstanding,
    recognizedRevenue: recognized,
    suppliesCost,
    implantsCost,
    laborCost,
    roomCost,
    directClinicalCost: directCost,
    contributionMargin: contribution,
  };
}

/**
 * Legacy-compatible scalar used by App.jsx `surg.revenue`: recognized revenue for performed cases,
 * expected (projected) revenue for future cases, 0 for cancelled/pro bono. Never double-deducts
 * contractual write-offs.
 */
export function legacyCaseRevenue(surgery) {
  if (!surgery || surgery.is_probono) return 0;
  const f = computeCaseFinancials(surgery, { asOfDate: '9999-12-31' });
  return f.recognizedRevenue.value ?? 0;
}

/**
 * Payer-specific multiple-procedure reduction. Lines sorted by rate × units (desc); each payer
 * rule declares its own methodology — no single reduction is assumed for all payers.
 * rule: { method: 'NONE' | 'PERCENT_LADDER', ladder: [1, 0.5, 0.5], exemptCpts: [] }
 */
export function computeExpectedContractualReimbursement(lines = [], rule = { method: 'NONE' }) {
  const valid = (lines || []).filter((l) => l && has(l.rate));
  if (valid.length === 0) return { total: metric(null, BASIS.UNAVAILABLE, 'No contracted rates'), lines: [] };
  const exempt = new Set(rule?.exemptCpts || []);
  const ladder = rule?.method === 'PERCENT_LADDER' && Array.isArray(rule.ladder) && rule.ladder.length ? rule.ladder : [1];
  const sorted = [...valid].sort((a, b) => num(b.rate) * (num(b.units) || 1) - num(a.rate) * (num(a.units) || 1));
  let rank = 0;
  const out = sorted.map((l) => {
    const units = Math.max(1, num(l.units) || 1);
    let factor = 1;
    if (rule?.method === 'PERCENT_LADDER' && !exempt.has(l.cpt)) {
      factor = ladder[Math.min(rank, ladder.length - 1)];
      rank += 1;
    }
    return { cpt: l.cpt, rate: num(l.rate), units, factor, allowed: round2(num(l.rate) * units * factor) };
  });
  return { total: metric(out.reduce((a, l) => a + l.allowed, 0), BASIS.EXPECTED), lines: out };
}

/** Allocate an amount across surgeons by share (equal if absent); totals preserved to the cent. */
export function allocateCaseToSurgeons(amount, surgeons = []) {
  const list = (surgeons || []).filter(Boolean);
  if (list.length === 0) return [];
  const shares = list.map((s) => (has(s.share) ? num(s.share) : 1 / list.length));
  const totalShare = shares.reduce((a, b) => a + b, 0) || 1;
  const cents = Math.round(num(amount) * 100);
  let assigned = 0;
  return list.map((s, i) => {
    const c = i === list.length - 1 ? cents - assigned : Math.round((cents * shares[i]) / totalShare);
    assigned += c;
    return { surgeonId: s.surgeonId ?? s.id, amount: c / 100 };
  });
}

const AGG_KEYS = ['grossCharges', 'expectedReimbursement', 'contractualAdjustment', 'insurancePayments', 'patientPayments',
  'patientPrepayments', 'refunds', 'recoupments', 'badDebt', 'charityCare', 'netCollections', 'insuranceOutstanding',
  'patientOutstanding', 'recognizedRevenue', 'directClinicalCost', 'contributionMargin'];

/** Aggregate cases into facility totals; unavailable values are counted, never zero-filled. */
export function aggregateFinancials(cases = [], opts = {}) {
  const totals = Object.fromEntries(AGG_KEYS.map((k) => [k, { value: 0, included: 0, unavailable: 0 }]));
  const excluded = {};
  let included = 0;
  for (const s of cases || []) {
    const f = computeCaseFinancials(s, opts);
    if (!f.lifecycle.include) { excluded[f.lifecycle.reason] = (excluded[f.lifecycle.reason] || 0) + 1; continue; }
    included += 1;
    for (const k of AGG_KEYS) {
      if (f[k].value === null) totals[k].unavailable += 1;
      else { totals[k].value = round2(totals[k].value + f[k].value); totals[k].included += 1; }
    }
  }
  for (const k of AGG_KEYS) {
    const t = totals[k];
    t.availability = t.included === 0 ? 'UNAVAILABLE' : (t.unavailable > 0 ? 'PARTIAL' : 'COMPLETE');
    if (t.included === 0) t.value = null;
  }
  return { caseCount: included, excluded, totals };
}

/** Net collection rate = net collections / (expected allowed − bad debt − charity). Null when undefined. */
export function netCollectionRate({ netCollections, expectedAllowed, badDebt = 0, charity = 0 }) {
  const denom = num(expectedAllowed) - num(badDebt) - num(charity);
  if (!has(netCollections) || !has(expectedAllowed) || denom <= 0) return null;
  return round2((num(netCollections) / denom) * 100);
}

/** DSO = AR balance / (net revenue in period / days in period). Null when not computable. */
export function daysSalesOutstanding({ arBalance, netRevenueInPeriod, daysInPeriod }) {
  if (!has(arBalance) || !has(netRevenueInPeriod) || !has(daysInPeriod) || num(netRevenueInPeriod) <= 0 || num(daysInPeriod) <= 0) return null;
  return round2(num(arBalance) / (num(netRevenueInPeriod) / num(daysInPeriod)));
}

export const AR_BUCKETS = Object.freeze(['0-30', '31-60', '61-90', '91-120', '120+']);

const isoToUtc = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Canonical 5-bucket AR aging from date of service against an explicit as-of date. */
export function arAgingBucket(dateOfService, asOfDate) {
  if (!dateOfService || !asOfDate) return null;
  const days = Math.floor((isoToUtc(asOfDate) - isoToUtc(dateOfService)) / 86400000);
  if (!Number.isFinite(days) || days < 0) return null;
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  if (days <= 120) return '91-120';
  return '120+';
}

/** Facility P&L layering. EBITDA requires configured operating costs; it is never contribution margin. */
export function computeFacilityPnl({ recognizedRevenue, directClinicalCost, facilityOperatingCosts }) {
  const contribution = has(recognizedRevenue) && has(directClinicalCost)
    ? metric(num(recognizedRevenue) - num(directClinicalCost), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE);
  const ebitda = contribution.value !== null && has(facilityOperatingCosts)
    ? metric(contribution.value - num(facilityOperatingCosts), BASIS.ACTUAL)
    : metric(null, BASIS.UNAVAILABLE, 'Facility operating costs (OpEx) not configured');
  return { contributionMargin: contribution, ebitda };
}

/**
 * Cash flow is cash-basis only: opening cash + net collections − cash operating outflows.
 * Returns UNAVAILABLE when opening cash is not configured (never substitutes accrual EBITDA).
 */
export function computeCashFlow({ openingCash, netCollections, cashOperatingOutflows = 0, capexAndDebtOutflows = 0 }) {
  if (!has(netCollections)) return { netCashFlow: metric(null, BASIS.UNAVAILABLE), endingCash: metric(null, BASIS.UNAVAILABLE) };
  const net = num(netCollections) - num(cashOperatingOutflows) - num(capexAndDebtOutflows);
  return {
    netCashFlow: metric(net, BASIS.ACTUAL),
    endingCash: has(openingCash) ? metric(num(openingCash) + net, BASIS.ACTUAL) : metric(null, BASIS.UNAVAILABLE, 'Opening cash not configured'),
  };
}

// ---------------------------------------------------------------------------------------------
// Break-even (cost-volume-profit) model
// ---------------------------------------------------------------------------------------------
/**
 * Canonical break-even model.
 * revenuePerCase / variableCostPerCase: per-case averages (recognized revenue, direct variable cost)
 * fixedOpex: fixed operating expenses for the same period; actualCases: cases in that period.
 * Break-even is UNAVAILABLE (null) when fixed OpEx is not configured or contribution per case <= 0,
 * because a break-even volume does not exist / cannot be derived honestly.
 */
export function computeBreakEvenModel({ revenuePerCase, variableCostPerCase, fixedOpex, actualCases = 0 } = {}) {
  const rev = Number(revenuePerCase);
  const varCost = Number(variableCostPerCase);
  const fixed = Number(fixedOpex);
  const cases = Math.max(0, Number(actualCases) || 0);
  const haveUnit = Number.isFinite(rev) && Number.isFinite(varCost) && rev > 0;
  const contributionPerCase = haveUnit ? round2(rev - varCost) : null;
  const cmRatio = haveUnit && rev > 0 ? round2(((rev - varCost) / rev) * 100) : null;
  const fixedKnown = Number.isFinite(fixed) && fixed > 0;

  let reason = null;
  if (!haveUnit) reason = 'NO_CASE_REVENUE';
  else if (!fixedKnown) reason = 'FIXED_OPEX_NOT_CONFIGURED';
  else if (contributionPerCase <= 0) reason = 'NON_POSITIVE_CONTRIBUTION';

  const breakEvenCases = reason ? null : Math.ceil(fixed / contributionPerCase);
  const breakEvenRevenue = breakEvenCases === null ? null : round2(breakEvenCases * rev);
  const marginOfSafetyCases = breakEvenCases === null ? null : cases - breakEvenCases;
  const marginOfSafetyPct = breakEvenCases === null || cases <= 0 ? null : round2((marginOfSafetyCases / cases) * 100);

  return {
    revenuePerCase: haveUnit ? round2(rev) : null,
    variableCostPerCase: haveUnit ? round2(varCost) : null,
    contributionPerCase,
    contributionMarginRatioPct: cmRatio,
    fixedOpex: fixedKnown ? round2(fixed) : null,
    actualCases: cases,
    actualRevenue: haveUnit ? round2(rev * cases) : null,
    breakEvenCases,
    breakEvenRevenue,
    marginOfSafetyCases,
    marginOfSafetyPct,
    basis: reason ? BASIS.UNAVAILABLE : BASIS.EXPECTED,
    unavailableReason: reason,
  };
}

// ---------------------------------------------------------------------------------------------
// First Case On-Time Start (FCOTS)
// ---------------------------------------------------------------------------------------------
/**
 * FCOTS = first cases (earliest scheduled start per room per day) whose recorded patient-in-room /
 * actual start is within `graceMinutes` of the scheduled start, divided by first cases with BOTH
 * timestamps. Required source fields: surgeries.date, room (or_room/operating_room_id),
 * scheduled start (scheduled_start_time or start_time) and actual start (patient_in_room_time,
 * wheels_in_time or actual_start_time). Returns pct null ("Insufficient data") when no first case
 * has an actual timestamp; never assumes 100%.
 */
export function computeFcots(surgeries = [], { graceMinutes = 5 } = {}) {
  const toMin = (t) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const firstByRoomDay = new Map();
  (Array.isArray(surgeries) ? surgeries : []).forEach((s) => {
    if (!s || ['cancelled', 'canceled'].includes(String(s.status || '').toLowerCase())) return;
    const sched = toMin(s.scheduled_start_time ?? s.start_time);
    const room = s.operating_room_id ?? s.or_room ?? s.or ?? null;
    if (!s.date || sched === null || room === null) return;
    const key = `${s.date}|${room}`;
    const prev = firstByRoomDay.get(key);
    if (!prev || sched < prev.sched) firstByRoomDay.set(key, { sched, s });
  });
  let eligible = 0;
  let onTime = 0;
  firstByRoomDay.forEach(({ sched, s }) => {
    const actual = toMin(s.patient_in_room_time ?? s.wheels_in_time ?? s.actual_start_time);
    if (actual === null) return;
    eligible += 1;
    if (actual - sched <= graceMinutes) onTime += 1;
  });
  return {
    pct: eligible > 0 ? round2((onTime / eligible) * 100) : null,
    firstCases: firstByRoomDay.size,
    eligibleFirstCases: eligible,
    onTimeFirstCases: onTime,
    basis: eligible > 0 ? BASIS.ACTUAL : BASIS.UNAVAILABLE,
    unavailableReason: eligible > 0 ? null : 'NO_ACTUAL_START_TIMESTAMPS',
  };
}
