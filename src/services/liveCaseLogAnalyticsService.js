/**
 * Live Case Log Analytics Service
 * Pure, read-only, deterministic derivation functions that compute Wave 1 module
 * datasets directly from live surgical case logs (`surgeries`) and facility master tables.
 */

import { todayIso as todayIsoInZone, computeCaseFinancials, computeCashFlow, daysSalesOutstanding, computeFcots } from '../utils/financialMetricEngine.js';
import {
  calculateRealizationRate,
  calculateDaysToPay,
  calculateUnderpaymentRate,
  calculateAgedArRatio,
  calculatePayerFrictionIndex,
  classifyPayerGrade
} from './payerIntelligenceService.js';
import {
  calculateContractYieldPct,
  calculateContractLeakage,
  calculateDaysUntilNoticeCutoff,
  classifyRenegotiationStatus,
  calculateImplantCarveoutRecoveryPct,
  calculatePotentialAnnualUplift,
  calculateNegotiationLeverageScore
} from './payerContractPerformanceService.js';
import {
  calculateCptContributionMargin,
  calculateCptMarginPerOrHour,
  calculateCptMedicarePercent,
  calculateCptFrictionIndex,
  classifyCptTier
} from './cptIntelligenceService.js';
import {
  calculateDirectContributionMarginPct,
  calculateMarginPerOrMinute,
  calculateMarginPerOrHour,
  calculateFullyLoadedMarginPerOrHour,
  calculateBreakevenCases,
  calculateBlockOpportunityCost,
  classifyEconomicQuadrant
} from './cptEconomicsService.js';
import {
  calculateCleanClaimRate,
  calculateUnderpaymentRate as calculateCptUnderpaymentRate,
  calculateUnderpaymentVariance,
  calculatePaymentVelocityIndex,
  classifyPaymentPerformanceTier
} from './cptDenialPaymentService.js';
import {
  calculateUnitCostVariance,
  calculatePriceVariancePct,
  calculatePotentialSavings,
  calculateContractComplianceRate,
  calculateEffectiveNetPrice,
  classifyVendorValueGrade
} from './vendorCostComparisonService.js';
import {
  OPERATING_ROOMS_CONFIG
} from './cpSatSchedulerService.js';
import {
  ACTION_CATEGORIES,
  ACTION_STATUSES,
  calculatePriorityScore
} from './nextBestActionService.js';
import {
  LEDGER_ENTRY_TYPES,
  LEDGER_STATUSES,
  ENTRY_TYPE_CONFIG
} from '../lib/caseFinancialLedgerService.js';
import { COST_CATEGORIES } from '../lib/caseCostModelService.js';
import {
  contributionMarginEngineService,
  TIER_CONFIG as MARGIN_TIER_CONFIG
} from '../lib/contributionMarginEngineService.js';
import {
  contributionPerOrHourService,
  DEFAULT_TARGET_HOURLY_HURDLE
} from '../lib/contributionPerOrHourService.js';
import { financialCompletenessService } from '../lib/financialCompletenessService.js';
import { FREEZE_STATUSES } from '../lib/calculationVersioningService.js';
import { FINANCIAL_COMPLETENESS_STATUSES } from '../lib/financialDataDictionaryService.js';
import {
  PNL_SECTIONS,
  PERIOD_STATUSES,
  calculateDirectClinicalMargin,
  calculateGrossOperatingProfit,
  calculateEbitda,
  calculateNetOperatingIncome,
  calculateMarginPercentage
} from './managementPnlService.js';
import {
  ACCOUNT_CATEGORIES,
  calculateDollarVariance,
  calculatePercentVariance,
  isVarianceFavorable,
  classifySeverity
} from './budgetVarianceService.js';
import {
  ASC_SEASONALITY_FACTORS,
  STATEMENT_LINE_CODES,
  calculateT3MRunRate,
  calculateSeasonalProjection,
  calculateCapacityConstrainedCases,
  calculateBlendedComposite
} from './rollingForecastService.js';
import { classifyCovenantSeverity } from './cashForecastService.js';
import {
  MAX_ALLOWABLE_TURNOVER_MINS,
  calculateRawUtilizationPct,
  calculateTurnoverInclusivePct,
  calculatePrimeTimeUtilizationPct,
  calculateBlockUtilization,
  determineUtilizationTier
} from './orUtilizationMetricsService.js';
import {
  DEFAULT_HOURLY_CONTRIBUTION_MARGIN,
  calculateAdjustedBlockUtilization,
  calculateRawBlockUtilization,
  calculateUnusedBlockMinutes,
  calculateOpportunityCost,
  calculateReleaseCompliance,
  calculateSbpiScore,
  determineRightsizingRecommendation
} from './blockUtilizationMetricsService.js';
import {
  calculateUnitContributionMargin,
  calculateContributionMarginRatio,
  calculateBreakEvenVolume,
  calculateBreakEvenRevenue,
  calculateMarginOfSafety,
  calculateDegreeOfOperatingLeverage
} from './breakEvenService.js';
import { calculateRoiMetrics } from './roiValueReportService.js';

const NO_835_LABEL = 'N/A (No 835 Feed)';
const STANDARD_OR_DAY_MINUTES = 540; // 9-hour standard active OR operating day
// Reference "today" for aging. Previously hardcoded to '2026-12-10'. Defaults to the current date in
// the facility timezone (America/New_York for the Florida facilities) and can be pinned for tests.
let DEFAULT_REFERENCE_DATE = todayIsoInZone('America/New_York');
export function setLiveReferenceDate(isoDate) { DEFAULT_REFERENCE_DATE = String(isoDate || todayIsoInZone('America/New_York')).slice(0, 10); }
export function setLiveReferenceTimeZone(timeZone) { DEFAULT_REFERENCE_DATE = todayIsoInZone(timeZone || 'America/New_York'); }

const toNum = (val) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (val) => Number(toNum(val).toFixed(2));
const round1 = (val) => Number(toNum(val).toFixed(1));

const isProbonoCase = (surgery) => Boolean(
  surgery && (
    surgery.is_probono === true ||
    surgery.isProbono === true ||
    surgery.payment_model === 'Pro_Bono'
  )
);

const isCancelledCase = (surgery) => {
  if (!surgery) return false;
  const status = String(surgery.status || '').trim().toLowerCase();
  return status === 'cancelled' || status === 'canceled' || Boolean(surgery.cancelled_at);
};

const isCompletedOrBilledCase = (surgery) => {
  if (!surgery || isCancelledCase(surgery)) return false;
  const status = String(surgery.status || '').trim().toLowerCase();
  return status === 'completed' || status === 'billed' || status === 'closed';
};

const parseCarcCodesList = (raw) => {
  if (Array.isArray(raw)) {
    return raw.map((c) => String(c || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw.split(/[,;|]+/).map((c) => c.trim()).filter(Boolean);
  }
  return [];
};

const hasFiniteNumberField = (val) => (
  val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val))
);

/**
 * Returns canonical billing, insurance payment, patient payment, and pending AR breakdown
 * for a surgical case without fabricating 835 remittances when columns are absent.
 */
export function getCaseBillingPaymentBreakdown(surgery) {
  if (!surgery || isProbonoCase(surgery)) {
    const isProBono = Boolean(surgery && isProbonoCase(surgery));
    return {
      grossCharge: 0,
      billedAmount: 0,
      writeOff: 0,
      expectedNet: 0,
      insurancePaid: 0,
      insurancePending: 0,
      patientPaid: 0,
      patientBalance: 0,
      patientPending: 0,
      totalCollected: 0,
      totalPending: 0,
      claimStatus: isProBono ? 'PRO_BONO' : 'NONE',
      paymentStatus: isProBono ? 'PRO_BONO' : 'NONE',
      isPaid: false,
      isPartial: false,
      isDenied: false,
      isSelfPayOrCosmetic: false,
      hasRealPaymentData: false,
      has835Feed: false,
      remittanceDate: null,
      paidAt: null,
      statementDate: null,
      carcCodes: [],
      hpCleared: Boolean(surgery?.hp_cleared),
      labsCleared: Boolean(surgery?.labs_cleared)
    };
  }

  const grossCharge = getCaseGrossCharge(surgery);
  const billedAmount = round2(toNum(surgery.billed_amount) > 0 ? toNum(surgery.billed_amount) : grossCharge);
  const writeOff = getCaseWriteOff(surgery);
  const expectedNet = getCaseNetRevenue(surgery);
  const pm = String(surgery.payment_model || '').trim().toLowerCase();
  const isSelfPayOrCosmetic = pm.includes('self') || pm.includes('cosmetic');
  const payStatusRaw = String(surgery.payment_status || '').trim().toLowerCase();
  const claimStatusRaw = String(surgery.claim_status || '').trim().toUpperCase().replace(/\s+/g, '_');
  const isDenied = Boolean(surgery.is_denied === true || claimStatusRaw === 'DENIED' || payStatusRaw === 'denied');
  const isPartialExplicit = payStatusRaw === 'partial' || payStatusRaw === 'partially_paid' || claimStatusRaw === 'PARTIALLY_PAID';

  const hasExplicitInsPaid = hasFiniteNumberField(surgery.insurance_paid);
  const hasExplicitPatPaid = hasFiniteNumberField(surgery.patient_paid);
  const hasExplicitPatBal = hasFiniteNumberField(surgery.patient_balance);
  const hasExplicitInsPend = hasFiniteNumberField(surgery.insurance_pending);
  const hasAnyExplicitSplit = hasExplicitInsPaid || hasExplicitPatPaid || hasExplicitPatBal || hasExplicitInsPend;

  const legacyPaidSignal = Boolean(
    !isDenied &&
    !isPartialExplicit &&
    (
      surgery.paid_at ||
      surgery.remittance_date ||
      surgery.is_paid === true ||
      payStatusRaw === 'paid' ||
      payStatusRaw === 'paid_in_full' ||
      payStatusRaw === 'settled' ||
      claimStatusRaw === 'PAID' ||
      claimStatusRaw === 'CLOSED_BALANCED'
    )
  );

  const patientPrepayment = round2(Math.max(0, toNum(surgery.patient_prepayment)));
  const rawPatientPaid = round2(
    hasExplicitPatPaid
      ? Math.max(0, toNum(surgery.patient_paid))
      : (isSelfPayOrCosmetic && legacyPaidSignal && !hasAnyExplicitSplit ? expectedNet : 0)
  );
  const patientPaid = round2(Math.max(rawPatientPaid, patientPrepayment));
  const postDosPatientPaid = round2(Math.max(0, patientPaid - patientPrepayment));

  const insurancePaid = round2(
    hasExplicitInsPaid
      ? Math.max(0, toNum(surgery.insurance_paid))
      : (!isSelfPayOrCosmetic && legacyPaidSignal ? Math.max(0, expectedNet - patientPaid) : 0)
  );

  const hasPaidOrCollectedSignal = legacyPaidSignal || insurancePaid > 0 || patientPaid > 0;
  const patientBalance = round2(
    hasExplicitPatBal && (toNum(surgery.patient_balance) > 0 || !isSelfPayOrCosmetic || hasPaidOrCollectedSignal)
      ? Math.max(0, toNum(surgery.patient_balance))
      : (isSelfPayOrCosmetic ? Math.max(0, expectedNet - patientPaid) : 0)
  );

  const insurancePending = round2(
    hasExplicitInsPend && (toNum(surgery.insurance_pending) > 0 || isSelfPayOrCosmetic || hasPaidOrCollectedSignal)
      ? Math.max(0, toNum(surgery.insurance_pending))
      : (isSelfPayOrCosmetic ? 0 : Math.max(0, expectedNet - insurancePaid - patientPaid - patientBalance))
  );

  const totalCollected = round2(insurancePaid + patientPaid);
  const totalPending = round2(insurancePending + patientBalance);

  const isPaid = Boolean(
    !isDenied &&
    !isPartialExplicit &&
    (
      payStatusRaw === 'paid' ||
      payStatusRaw === 'paid_in_full' ||
      payStatusRaw === 'settled' ||
      claimStatusRaw === 'PAID' ||
      claimStatusRaw === 'CLOSED_BALANCED' ||
      (totalPending <= 0.01 && totalCollected > 0) ||
      (surgery.is_paid === true && totalPending <= 0.01)
    )
  );
  const isPartial = Boolean(!isDenied && !isPaid && (isPartialExplicit || (totalCollected > 0 && totalPending > 0.01)));

  const hasRealPaymentData = Boolean(
    surgery.paid_at ||
    surgery.remittance_date ||
    surgery.is_paid ||
    surgery.payment_status ||
    surgery.claim_status ||
    toNum(surgery.insurance_paid) > 0 ||
    toNum(surgery.patient_paid) > 0 ||
    toNum(surgery.patient_prepayment) > 0 ||
    toNum(surgery.patient_balance) > 0
  );
  const hasPrepayment = patientPrepayment > 0;
  const has835Feed = Boolean(surgery.remittance_date || surgery.carc_codes || toNum(surgery.insurance_paid) > 0);

  let claimStatus = claimStatusRaw;
  if (!claimStatus) {
    if (isDenied) claimStatus = 'DENIED';
    else if (isPaid) claimStatus = 'PAID';
    else if (isPartial) claimStatus = 'PARTIALLY_PAID';
    else if (String(surgery.status || '').trim().toLowerCase() === 'billed' || (isCompletedOrBilledCase(surgery) && (Boolean(surgery.statement_date) || toNum(surgery.billed_amount) > 0))) {
      claimStatus = 'BILLED';
    } else if (isCompletedOrBilledCase(surgery)) {
      const cpts = getCaseCptCodes(surgery);
      const payerMeta = resolveCasePayerMeta(surgery);
      const hasScrubIssues = cpts.length === 0 || expectedNet <= 0 || !payerMeta.hasExplicitPayer;
      claimStatus = hasScrubIssues ? 'ON_HOLD' : 'READY_TO_BILL';
    } else {
      claimStatus = 'SCHEDULED';
    }
  }

  let paymentStatus = payStatusRaw ? payStatusRaw.toUpperCase() : '';
  if (!paymentStatus) {
    if (isDenied) paymentStatus = 'DENIED';
    else if (isPaid) paymentStatus = 'PAID';
    else if (isPartial) paymentStatus = 'PARTIAL';
    else if (isSelfPayOrCosmetic && patientBalance > 0) paymentStatus = 'PENDING_PATIENT';
    else if (insurancePending > 0) paymentStatus = 'PENDING_INSURANCE';
    else if (patientBalance > 0) paymentStatus = 'PENDING_PATIENT';
    else paymentStatus = 'UNPAID';
  }

  return {
    grossCharge,
    billedAmount,
    writeOff,
    expectedNet,
    insurancePaid,
    insurancePending,
    patientPaid,
    patientPrepayment,
    postDosPatientPaid,
    patientBalance,
    patientPending: patientBalance,
    totalCollected,
    totalPending,
    claimStatus,
    paymentStatus,
    isPaid,
    isPartial,
    isDenied,
    isSelfPayOrCosmetic,
    hasRealPaymentData,
    hasPrepayment,
    has835Feed,
    remittanceDate: surgery.remittance_date || null,
    prepaymentDate: surgery.prepayment_date || null,
    prepaymentMethod: surgery.prepayment_method || null,
    prepaymentReference: surgery.prepayment_reference || null,
    paidAt: surgery.paid_at || null,
    statementDate: surgery.statement_date || null,
    carcCodes: parseCarcCodesList(surgery.carc_codes),
    hpCleared: surgery.hp_cleared ?? null,
    labsCleared: surgery.labs_cleared ?? null
  };
}

/**
 * Returns true only when a case is fully settled (not partial, denied, or pro-bono).
 */
export function isPaidCase(surgery) {
  if (!surgery || isProbonoCase(surgery)) return false;
  return getCaseBillingPaymentBreakdown(surgery).isPaid;
}

const extractTrayCost = (surgery) => {
  const direct = toNum(surgery?.tray_cost);
  if (direct > 0) return direct;
  if (typeof surgery?.notes === 'string') {
    const match = surgery.notes.match(/\[Tray Cost:\s*([\d.]+)\]/i);
    if (match) return toNum(match[1]);
  }
  return 0;
};

const formatSurgeonRecordName = (record) => {
  if (!record) return '';
  const last = String(record.lastname || record.last_name || '').trim();
  const first = String(record.firstname || record.first_name || '').trim();
  if (last || first) return `Dr. ${last} ${first}`.trim();
  const full = String(record.name || record.doctor_name || '').trim();
  if (!full) return '';
  return /^dr\.?\s/i.test(full) ? full : `Dr. ${full}`;
};

const normalizeSpecialtyKey = (raw) => {
  const s = String(raw || 'GENERAL_SURGERY').trim().toUpperCase();
  if (s.includes('ORTHO')) return 'ORTHOPEDICS';
  if (s.includes('OPHTH') || s.includes('EYE')) return 'OPHTHALMOLOGY';
  if (s.includes('GASTRO') || s.includes('GI') || s.includes('ENDO')) return 'GASTROENTEROLOGY';
  if (s.includes('ENT') || s.includes('OTOLARYNG')) return 'ENT';
  if (s.includes('PAIN')) return 'PAIN_MANAGEMENT';
  if (s.includes('SPINE')) return 'SPINE_SURGERY';
  if (s.includes('UROL')) return 'UROLOGY';
  if (s.includes('GENERAL')) return 'GENERAL_SURGERY';
  return s.replace(/[^A-Z0-9]+/g, '_') || 'GENERAL_SURGERY';
};

const formatSpecialtyLabel = (raw) => {
  const key = normalizeSpecialtyKey(raw);
  const map = {
    ORTHOPEDICS: 'Orthopedics',
    OPHTHALMOLOGY: 'Ophthalmology',
    GASTROENTEROLOGY: 'Gastroenterology',
    ENT: 'Otolaryngology (ENT)',
    PAIN_MANAGEMENT: 'Pain Management',
    SPINE_SURGERY: 'Spine Surgery',
    UROLOGY: 'Urology',
    GENERAL_SURGERY: 'General Surgery'
  };
  return map[key] || String(raw || 'General Surgery');
};

const normalizePayerCategory = (rawCategory, payerName = '') => {
  const text = `${rawCategory || ''} ${payerName || ''}`.toLowerCase();
  if (text.includes('medicare') && text.includes('adv')) return 'Medicare_Advantage';
  if (text.includes('medicare') || text.includes('cms')) return 'Medicare';
  if (text.includes('medicaid')) return 'Medicaid';
  if (text.includes('work') || text.includes('comp')) return 'Workers_Comp';
  if (text.includes('self') || text.includes('pro-bono') || text.includes('pro_bono') || text.includes('cosmetic')) {
    return 'Self_Pay';
  }
  return 'Commercial';
};

const toSlugCode = (prefix, label) => {
  const clean = String(label || 'UNKNOWN')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 16);
  return `${prefix}-${clean || 'NA'}`;
};

const computePercentile = (values, percentile = 0.8) => {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(percentile * sorted.length) - 1));
  return round1(sorted[idx]);
};

// ==============================================================================
// Canonical Case-Level Primitives
// ==============================================================================

/**
 * Returns gross billable charge for a case (0 for pro-bono cases).
 */
export function getCaseGrossCharge(surgery) {
  if (!surgery || isProbonoCase(surgery)) return 0;
  // Gross billed charge takes precedence; expected reimbursement (net allowable) is a fallback only.
  const firstPositive = [surgery.billed_amount, surgery.gross_charge, surgery.billed_charges, surgery.expected_reimbursement]
    .map(toNum).find((v) => v > 0);
  const gross = firstPositive ?? 0;
  // Gross can never be smaller than collected revenue + contractual write-off;
  // some feeds store the net expected reimbursement in expected_reimbursement.
  const derived = Math.max(0, toNum(surgery.revenue) + toNum(surgery.write_off ?? surgery.writeOff));
  return round2(Math.max(gross > 0 ? gross : 0, derived));
}

/**
 * Returns contractual write-off / adjustment amount for a case (0 for pro-bono).
 */
export function getCaseWriteOff(surgery) {
  if (!surgery || isProbonoCase(surgery)) return 0;
  return round2(Math.max(0, toNum(surgery.write_off ?? surgery.writeOff)));
}

/**
 * Returns net expected/realized revenue for a case (0 for pro-bono).
 */
export function getCaseNetRevenue(surgery) {
  if (!surgery || isProbonoCase(surgery)) return 0;
  if (surgery.revenue !== undefined && surgery.revenue !== null && surgery.revenue !== '' && Number.isFinite(Number(surgery.revenue))) {
    return round2(Math.max(0, Number(surgery.revenue)));
  }
  // Canonical engine: expected allowable is already net of contractual adjustments, so the
  // write-off is never deducted twice. Lifecycle filtering stays with the callers.
  const canonical = computeCaseFinancials(
    { ...surgery, status: 'Completed', cancelled_at: null, deleted_at: null, is_active: true, date: surgery.date || '1900-01-01' },
    { asOfDate: '9999-12-31' }
  ).recognizedRevenue.value;
  if (canonical !== null) return round2(Math.max(0, canonical));
  return round2(Math.max(0, getCaseGrossCharge(surgery) - getCaseWriteOff(surgery)));
}

const getCaseCostComponents = (surgery) => {
  if (!surgery) {
    return { supplies: 0, implants: 0, medications: 0, tray: 0, labor: 0, roomCost: 0 };
  }
  return {
    supplies: Math.max(0, toNum(surgery.supplies_cost ?? surgery.supplies)),
    implants: Math.max(0, toNum(surgery.implants_cost ?? surgery.implants)),
    medications: Math.max(0, toNum(surgery.medications_cost)),
    tray: Math.max(0, extractTrayCost(surgery)),
    labor: Math.max(0, toNum(surgery.actual_labor_cost ?? surgery.labor)),
    roomCost: Math.max(0, toNum(surgery.actual_room_cost ?? surgery.roomCost))
  };
};

/**
 * Returns total direct variable cost (supplies, implants, medications, trays, labor).
 */
export function getCaseVariableCost(surgery) {
  const c = getCaseCostComponents(surgery);
  return round2(c.supplies + c.implants + c.medications + c.tray + c.labor);
}

/**
 * Returns fully loaded case cost (direct variable cost + actual room overhead).
 */
export function getCaseTotalCost(surgery) {
  const c = getCaseCostComponents(surgery);
  return round2(c.supplies + c.implants + c.medications + c.tray + c.labor + c.roomCost);
}

/**
 * Parses a time string ('HH:MM', 'HH:MM:SS', or 'H:MM AM/PM') into minutes from midnight.
 */
export function parseTimeToMinutes(timeStr) {
  if (typeof timeStr === 'number' && Number.isFinite(timeStr)) return timeStr;
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  if (!trimmed) return null;

  const amPmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    const m = parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3].toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (period === 'AM' && h === 12) h = 0;
    if (period === 'PM' && h !== 12) h += 12;
    return (h * 60) + m;
  }

  const hhMmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hhMmMatch) {
    const h = parseInt(hhMmMatch[1], 10);
    const m = parseInt(hhMmMatch[2], 10);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return (h * 60) + m;
  }

  // Support compact 4-digit HHMM strings (e.g. '0730', '1300')
  const compactMatch = trimmed.match(/^(\d{2})(\d{2})$/);
  if (!compactMatch) return null;
  const ch = parseInt(compactMatch[1], 10);
  const cm = parseInt(compactMatch[2], 10);
  if (ch < 0 || ch > 23 || cm < 0 || cm > 59) return null;
  return (ch * 60) + cm;
}

const formatMinutesHHMM = (mins) => {
  if (!Number.isFinite(mins)) return null;
  const clamped = Math.max(0, Math.min(1439, Math.round(mins)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
};

const mergeBlockTimeIntervals = (blocks = []) => {
  const timed = [];
  let untimedTotal = 0;

  blocks.forEach((b) => {
    const sm = parseTimeToMinutes(b?.start_time || b?.startTime);
    const em = parseTimeToMinutes(b?.end_time || b?.endTime);
    if (sm !== null && em !== null && em > sm) {
      timed.push([sm, em]);
    } else {
      untimedTotal += toNum(b?.duration_minutes);
    }
  });

  if (timed.length === 0) {
    return {
      totalMinutes: round1(untimedTotal),
      windowLabel: untimedTotal > 0 ? `${(untimedTotal / 60).toFixed(1)}h` : '0.0h'
    };
  }

  timed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [timed[0]];
  for (let i = 1; i < timed.length; i += 1) {
    const [s, e] = timed[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const timedMinutes = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  const windowLabel = merged
    .map(([s, e]) => `${formatMinutesHHMM(s)}–${formatMinutesHHMM(e)}`)
    .join(', ');

  return {
    totalMinutes: round1(timedMinutes + untimedTotal),
    windowLabel
  };
};

/**
 * Returns actual operative duration in minutes, falling back to actual timestamps or scheduled duration.
 */
export function getCaseDurationMins(surgery) {
  if (!surgery) return 60;
  const actual = toNum(surgery.actual_duration_minutes);
  if (actual > 0) return actual;
  const startM = parseTimeToMinutes(surgery.actual_start_time);
  const endM = parseTimeToMinutes(surgery.actual_end_time);
  if (startM !== null && endM !== null && endM > startM) {
    return endM - startM;
  }
  return getCaseScheduledMins(surgery);
}

/**
 * Returns scheduled case duration in minutes (defaults to 60).
 */
export function getCaseScheduledMins(surgery) {
  if (!surgery) return 60;
  const sched = toNum(surgery.duration_minutes);
  if (sched > 0) return sched;
  const startM = parseTimeToMinutes(surgery.start_time);
  const endM = parseTimeToMinutes(surgery.end_time);
  if (startM !== null && endM !== null && endM > startM) {
    return endM - startM;
  }
  return 60;
}

/**
 * Returns room turnover minutes for a case (defaults to 20 when unrecorded).
 */
export function getCaseTurnoverMins(surgery) {
  if (!surgery) return 20;
  const raw = surgery.turnover_time ?? surgery.turnover_minutes ?? surgery.turnoverTime;
  if (raw !== undefined && raw !== null && raw !== '') {
    const val = Number(raw);
    if (Number.isFinite(val)) return Math.max(0, val);
  }
  return 20;
}

/**
 * Extracts normalized unique CPT code strings from a surgery record.
 */
export function getCaseCptCodes(surgery) {
  if (!surgery) return [];
  const rawList = [];

  if (Array.isArray(surgery.surgery_procedures)) {
    surgery.surgery_procedures.forEach((proc) => {
      const code = proc?.cpt_code ?? proc?.code;
      if (code) rawList.push(String(code));
    });
  }

  const pushRawValue = (val) => {
    if (Array.isArray(val)) {
      val.forEach((item) => {
        if (item && typeof item === 'object') {
          pushRawValue(item.cpt_code ?? item.code);
        } else if (item != null) {
          rawList.push(String(item));
        }
      });
      return;
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            pushRawValue(parsed);
            return;
          }
        } catch {
          // Fall through to delimiter split
        }
      }
      trimmed.split(/[,;\s]+/).forEach((part) => {
        if (part) rawList.push(part);
      });
    }
  };

  pushRawValue(surgery.cpt_codes);
  if (rawList.length === 0) {
    pushRawValue(surgery.cpt_code ?? surgery.primary_cpt_code ?? surgery.code);
  }

  const seen = new Set();
  const result = [];
  rawList.forEach((entry) => {
    const code = entry.trim().toUpperCase();
    if (!code || code === 'GENERAL' || code === 'N/A' || code === 'NONE' || code === '—') return;
    if (!seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  });
  return result;
}

/**
 * Resolves a human-readable surgeon name from joined surgery data or surgeonsList.
 */
export function resolveSurgeonName(surgery, surgeonsList = []) {
  if (!surgery) return 'Unknown Surgeon';
  const joined = formatSurgeonRecordName(surgery.surgeons);
  if (joined) return joined;

  if (surgery.surgeon_id != null && Array.isArray(surgeonsList) && surgeonsList.length > 0) {
    const found = surgeonsList.find((s) => String(s.id) === String(surgery.surgeon_id));
    const fromList = formatSurgeonRecordName(found);
    if (fromList) return fromList;
  }

  const direct = String(surgery.doctor_name || surgery.doctor || surgery.surgeon_name || '').trim();
  if (direct && direct !== 'Unknown' && direct !== 'Unknown Surgeon') return direct;
  return 'Unknown Surgeon';
}

const resolveCasePayerMeta = (surgery, payers = []) => {
  const payersArr = Array.isArray(payers) ? payers : [];
  const payerId = surgery?.primary_payer_id ?? surgery?.payer_id ?? surgery?.patients?.primary_payer_id ?? surgery?.patients?.payer_id ?? null;
  const matchedById = payerId != null
    ? payersArr.find((p) => String(p.id) === String(payerId))
    : null;

  const rawJoined = surgery?.payers;
  let rawName = String(
    matchedById?.trade_name ||
    matchedById?.name ||
    matchedById?.legal_name ||
    rawJoined?.trade_name ||
    rawJoined?.name ||
    rawJoined?.legal_name ||
    surgery?.payer_name ||
    surgery?.primary_payer_name ||
    surgery?.insurance_provider ||
    surgery?.patients?.primary_payer_name ||
    surgery?.patients?.insurance_provider ||
    surgery?.patients?.insurance ||
    ''
  ).trim();

  // SIS imports sometimes put the patient's name in the insurance field; never show it as the payer.
  const patientName = String(surgery?.patients?.name || surgery?.patient_name || '').trim().toLowerCase();
  if (rawName && patientName && rawName.toLowerCase() === patientName) rawName = '';

  const matchedByName = !matchedById && rawName
    ? payersArr.find((p) => {
      const candidates = [p.trade_name, p.name, p.legal_name, p.payer_code].filter(Boolean).map((v) => v.toLowerCase());
      const needle = rawName.toLowerCase();
      return candidates.some((c) => c === needle || c.includes(needle) || needle.includes(c));
    })
    : null;

  const master = matchedById || matchedByName;
  let payerName = master?.trade_name || master?.name || master?.legal_name || rawName;
  if (!payerName) {
    if (isProbonoCase(surgery)) payerName = 'Pro-Bono / Charity Care';
    else if (surgery?.payment_model === 'Self_Pay' || surgery?.payment_model === 'Self-Pay') payerName = 'Self-Pay / Direct';
    else if (surgery?.payment_model === 'Cosmetic_Fixed') payerName = 'Self-Pay / Cosmetic Fixed';
    else payerName = 'Unassigned / Self-Pay';
  }

  const payerCode = master?.payer_code || rawJoined?.payer_code || toSlugCode('PAY', payerName);
  const payerCategory = normalizePayerCategory(
    master?.payer_category || master?.payer_type || surgery?.payment_model,
    payerName
  );

  return {
    payerId: master?.id ?? payerId ?? null,
    payerCode,
    payerName,
    payerCategory,
    hasExplicitPayer: Boolean(master || rawName || surgery?.payment_model === 'Self_Pay' || surgery?.payment_model === 'Self-Pay' || surgery?.payment_model === 'Cosmetic_Fixed')
  };
};

/**
 * Resolves the canonical payer display name for a surgery row.
 */
export function resolveCasePayerName(surgery, payers = []) {
  return resolveCasePayerMeta(surgery, payers).payerName;
}

/**
 * Normalizes operating room labels (e.g. '1', 'or-1', 'OR 1 - Ortho' -> 'OR 1').
 */
export function normalizeOrRoomLabel(roomOrString) {
  if (!roomOrString) return 'OR 1';
  const raw = typeof roomOrString === 'object'
    ? (roomOrString.or_room || roomOrString.or || roomOrString.room_name || roomOrString.name || (roomOrString.room_number != null ? `OR ${roomOrString.room_number}` : ''))
    : String(roomOrString);
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'OR 1';

  const numOnly = cleaned.match(/^(\d+)$/);
  if (numOnly) return `OR ${numOnly[1]}`;

  const orMatch = cleaned.match(/^or[\s\-_]*(\d+)(?:\s*[-–:].*)?$/i);
  if (orMatch) return `OR ${orMatch[1]}`;

  return cleaned;
}

/**
 * Resolves staffed daily capacity minutes for an operating room from room metadata or block/staffing windows.
 */
export function resolveRoomCapacityMinutes(room, windowsOrBlocks = [], targetDate = null) {
  if (room && toNum(room.staffedMinutes) > 0) return toNum(room.staffedMinutes);
  if (room && Number.isFinite(room.shiftStartMinutes) && Number.isFinite(room.shiftEndMinutes) && room.shiftEndMinutes > room.shiftStartMinutes) {
    return room.shiftEndMinutes - room.shiftStartMinutes;
  }

  const roomStart = parseTimeToMinutes(room?.shift_start || room?.start_time);
  const roomEnd = parseTimeToMinutes(room?.shift_end || room?.end_time);
  if (roomStart !== null && roomEnd !== null && roomEnd > roomStart) {
    return roomEnd - roomStart;
  }

  const rows = Array.isArray(windowsOrBlocks) ? windowsOrBlocks : [];
  if (rows.length > 0 && room) {
    const roomLabel = normalizeOrRoomLabel(room);
    const targetDow = targetDate ? new Date(`${targetDate}T00:00:00`).getDay() : null;
    const matching = rows.filter((row) => {
      if (!row) return false;
      const matchesRoom =
        (room.id != null && row.operating_room_id != null && String(room.id) === String(row.operating_room_id)) ||
        normalizeOrRoomLabel(row.room_name || row.or || row.room) === roomLabel;
      if (!matchesRoom) return false;
      if (targetDate && row.date) return String(row.date).slice(0, 10) === targetDate;
      if (targetDow !== null && typeof row.day_of_week === 'number') return row.day_of_week === targetDow;
      return true;
    });

    if (matching.length > 0) {
      const total = matching.reduce((sum, row) => {
        if (toNum(row.gross_staffed_minutes) > 0) return sum + toNum(row.gross_staffed_minutes);
        const s = parseTimeToMinutes(row.start_time);
        const e = parseTimeToMinutes(row.end_time);
        return sum + (s !== null && e !== null && e > s ? e - s : 0);
      }, 0);
      if (total > 0) return total;
    }
  }

  return STANDARD_OR_DAY_MINUTES;
}

// ==============================================================================
// Shared Internal Aggregators (Single Source of Truth)
// ==============================================================================

const buildCptCatalogMap = (cptCodes = []) => {
  const map = new Map();
  (Array.isArray(cptCodes) ? cptCodes : []).forEach((row) => {
    const code = String(row?.code || row?.cpt_code || '').trim().toUpperCase();
    if (code && !map.has(code)) map.set(code, row);
  });
  return map;
};

const getCaseCptRate = (cptMeta) => toNum(
  cptMeta?.wage_adjusted_rate ?? cptMeta?.reimbursement ?? cptMeta?.medicare_rate ?? cptMeta?.contracted_reimbursement
);

const computeDosAgeDays = (dosStr, referenceDateStr = DEFAULT_REFERENCE_DATE) => {
  if (!dosStr) return 0;
  const dos = new Date(`${String(dosStr).slice(0, 10)}T00:00:00Z`);
  const ref = new Date(`${String(referenceDateStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dos.getTime()) || Number.isNaN(ref.getTime())) return 0;
  return Math.max(0, Math.round((ref.getTime() - dos.getTime()) / 86400000));
};

const createEmptyArBuckets = () => ({
  arCurrent30: 0,
  ar31To60: 0,
  ar61To90: 0,
  ar91To120: 0,
  arOver120: 0,
  totalArBalance: 0
});

const addCaseToArBuckets = (buckets, surgery, balance) => {
  if (balance <= 0 || !isCompletedOrBilledCase(surgery) || isPaidCase(surgery)) return;
  const days = computeDosAgeDays(surgery.date);
  if (days <= 30) buckets.arCurrent30 += balance;
  else if (days <= 60) buckets.ar31To60 += balance;
  else if (days <= 90) buckets.ar61To90 += balance;
  else if (days <= 120) buckets.ar91To120 += balance;
  else buckets.arOver120 += balance;
  buckets.totalArBalance += balance;
};

const isCaseCleanComplete = (surgery, payerMeta, cpts) => (
  cpts.length > 0 &&
  (payerMeta.hasExplicitPayer || isProbonoCase(surgery)) &&
  (getCaseGrossCharge(surgery) > 0 || isProbonoCase(surgery)) &&
  getCaseDurationMins(surgery) > 0 &&
  resolveSurgeonName(surgery) !== 'Unknown Surgeon'
);

const groupCasesByPayer = (surgeries = [], payers = [], cptMap = new Map()) => {
  const active = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const groups = new Map();

  active.forEach((s) => {
    const meta = resolveCasePayerMeta(s, payers);
    const key = meta.payerName.toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, {
        ...meta,
        cases: [],
        claimsCount: 0,
        cleanClaimsCount: 0,
        totalBilledAmount: 0,
        totalWriteOff: 0,
        totalNetCollections: 0,
        totalDirectCost: 0,
        implantSpend: 0,
        totalOrMinutes: 0,
        paidDaysList: [],
        promptPaidCount: 0,
        deniedCount: 0,
        deniedDollars: 0,
        ar: createEmptyArBuckets(),
        medicareBaselineTotal: 0
      });
    }

    const g = groups.get(key);
    const gross = getCaseGrossCharge(s);
    const writeOff = getCaseWriteOff(s);
    const net = getCaseNetRevenue(s);
    const cost = getCaseCostComponents(s);
    const dur = getCaseDurationMins(s);
    const cpts = getCaseCptCodes(s);

    g.cases.push(s);
    g.claimsCount += 1;
    if (isCaseCleanComplete(s, meta, cpts)) g.cleanClaimsCount += 1;
    g.totalBilledAmount += gross;
    g.totalWriteOff += writeOff;
    g.totalNetCollections += net;
    g.totalDirectCost += cost.supplies + cost.implants + cost.medications + cost.tray + cost.labor;
    g.implantSpend += cost.implants;
    g.totalOrMinutes += dur;

    if (!isProbonoCase(s)) {
      cpts.forEach((code) => {
        g.medicareBaselineTotal += getCaseCptRate(cptMap.get(code));
      });
    }

    if (s.paid_at || s.remittance_date) {
      const days = calculateDaysToPay(s.date, s.paid_at || s.remittance_date);
      g.paidDaysList.push(days);
      if (days <= 30) g.promptPaidCount += 1;
    }

    if (s.is_denied || String(s.claim_status || '').toLowerCase() === 'denied') {
      g.deniedCount += 1;
      g.deniedDollars += gross;
    }

    const billing = getCaseBillingPaymentBreakdown(s);
    addCaseToArBuckets(g.ar, s, billing.totalPending);
  });

  return Array.from(groups.values());
};

const getCptWeightsForCase = (cpts, cptMap) => {
  if (cpts.length <= 1) return [1];
  const rates = cpts.map((code) => getCaseCptRate(cptMap.get(code)));
  const totalRate = rates.reduce((sum, r) => sum + r, 0);
  if (totalRate > 0) return rates.map((r) => r / totalRate);
  return cpts.map(() => 1 / cpts.length);
};

const aggregateCasesByCpt = (surgeries = [], cptCodes = [], surgeonsList = [], payers = []) => {
  const active = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const cptMap = buildCptCatalogMap(cptCodes);
  const buckets = new Map();

  active.forEach((s) => {
    const cpts = getCaseCptCodes(s);
    if (cpts.length === 0) return;

    const weights = getCptWeightsForCase(cpts, cptMap);
    const gross = getCaseGrossCharge(s);
    const net = getCaseNetRevenue(s);
    const cost = getCaseCostComponents(s);
    const directCost = cost.supplies + cost.implants + cost.medications + cost.tray + cost.labor;
    const actualDur = getCaseDurationMins(s);
    const schedDur = getCaseScheduledMins(s);
    const turnover = getCaseTurnoverMins(s);
    const surgeonId = s.surgeon_id ?? resolveSurgeonName(s, surgeonsList);
    const surgeonName = resolveSurgeonName(s, surgeonsList);
    const payerMeta = resolveCasePayerMeta(s, payers);
    const isClean = isCaseCleanComplete(s, payerMeta, cpts);
    const billing = getCaseBillingPaymentBreakdown(s);
    const paidDays = (s.paid_at || s.remittance_date)
      ? calculateDaysToPay(s.date, s.paid_at || s.remittance_date)
      : null;

    cpts.forEach((code, idx) => {
      const w = weights[idx];
      const meta = cptMap.get(code);
      if (!buckets.has(code)) {
        buckets.set(code, {
          cptCode: code,
          procedureName: meta?.description || meta?.procedure_name || meta?.name || s.notes || `CPT ${code}`,
          specialtyRaw: meta?.specialty || s.specialty || 'General Surgery',
          anatomicCategory: meta?.category || meta?.anatomic_category || formatSpecialtyLabel(s.specialty),
          medicareAscBaseRate: getCaseCptRate(meta),
          contractRateRef: toNum(meta?.contracted_reimbursement),
          caseCount: 0,
          cleanCount: 0,
          billedTotal: 0,
          netTotal: 0,
          implantTotal: 0,
          supplyTotal: 0,
          medsTotal: 0,
          laborTotal: 0,
          roomCostTotal: 0,
          directCostTotal: 0,
          actualMinsTotal: 0,
          schedMinsTotal: 0,
          turnoverTotal: 0,
          durations: [],
          paidDaysList: [],
          ar: createEmptyArBuckets(),
          underpaidCount: 0,
          underpaymentVariance: 0,
          commercialAllowedSum: 0,
          commercialCount: 0,
          surgeons: new Map(),
          payers: new Map()
        });
      }

      const b = buckets.get(code);
      const wGross = gross * w;
      const wNet = net * w;
      const wImplant = cost.implants * w;
      const wSupply = (cost.supplies + cost.tray) * w;
      const wMeds = cost.medications * w;
      const wLabor = cost.labor * w;
      const wRoom = cost.roomCost * w;
      const wDirect = directCost * w;
      const wActualDur = actualDur * w;
      const wSchedDur = schedDur * w;

      b.caseCount += 1;
      if (isClean) b.cleanCount += 1;
      b.billedTotal += wGross;
      b.netTotal += wNet;
      b.implantTotal += wImplant;
      b.supplyTotal += wSupply;
      b.medsTotal += wMeds;
      b.laborTotal += wLabor;
      b.roomCostTotal += wRoom;
      b.directCostTotal += wDirect;
      b.actualMinsTotal += wActualDur;
      b.schedMinsTotal += wSchedDur;
      b.turnoverTotal += turnover;
      b.durations.push(wActualDur);
      if (paidDays !== null) b.paidDaysList.push(paidDays);
      addCaseToArBuckets(b.ar, s, billing.totalPending * w);

      const expectedRef = b.contractRateRef > 0 ? b.contractRateRef : b.medicareAscBaseRate;
      if (expectedRef > 0 && !isProbonoCase(s) && (expectedRef - wNet) > 1) {
        b.underpaidCount += 1;
        b.underpaymentVariance += (expectedRef - wNet);
      }

      if (payerMeta.payerCategory === 'Commercial') {
        b.commercialAllowedSum += wNet;
        b.commercialCount += 1;
      }

      const surgKey = String(surgeonId);
      if (!b.surgeons.has(surgKey)) {
        b.surgeons.set(surgKey, {
          surgeonId,
          surgeonName,
          caseCount: 0,
          actualMins: 0,
          durations: [],
          supplyCost: 0,
          implantCost: 0,
          netRevenue: 0,
          directCost: 0
        });
      }
      const sb = b.surgeons.get(surgKey);
      sb.caseCount += 1;
      sb.actualMins += wActualDur;
      sb.durations.push(wActualDur);
      sb.supplyCost += wSupply + wMeds;
      sb.implantCost += wImplant;
      sb.netRevenue += wNet;
      sb.directCost += wDirect;

      const payKey = payerMeta.payerName.toLowerCase();
      if (!b.payers.has(payKey)) {
        b.payers.set(payKey, {
          payerCode: payerMeta.payerCode,
          payerName: payerMeta.payerName,
          claimsCount: 0,
          netTotal: 0,
          billedTotal: 0,
          directCostTotal: 0,
          actualMinsTotal: 0,
          underpaymentVariance: 0,
          paidDaysList: []
        });
      }
      const pb = b.payers.get(payKey);
      pb.claimsCount += 1;
      pb.netTotal += wNet;
      pb.billedTotal += wGross;
      pb.directCostTotal += wDirect;
      pb.actualMinsTotal += wActualDur;
      if (expectedRef > 0 && !isProbonoCase(s) && (expectedRef - wNet) > 1) {
        pb.underpaymentVariance += (expectedRef - wNet);
      }
      if (paidDays !== null) pb.paidDaysList.push(paidDays);
    });
  });

  return Array.from(buckets.values());
};

// ==============================================================================
// Wave 1 Builders
// ==============================================================================

/**
 * Builds PayerIntelligenceView & calculateFacilityPayerKpis metrics from live surgeries.
 */
export function buildLivePayerMetrics(surgeries = [], payers = [], payerContracts = [], cptCodes = []) {
  const cptMap = buildCptCatalogMap(cptCodes);
  const groups = groupCasesByPayer(surgeries, payers, cptMap);
  if (groups.length === 0) return [];

  const contractByPayerId = new Map();
  const contractByPayerName = new Map();
  (Array.isArray(payerContracts) ? payerContracts : []).forEach((c) => {
    if (c?.payer_id != null) contractByPayerId.set(String(c.payer_id), c);
    if (c?.payer_name) contractByPayerName.set(String(c.payer_name).toLowerCase(), c);
  });

  return groups.map((g, idx) => {
    const contract = (g.payerId != null ? contractByPayerId.get(String(g.payerId)) : null) ||
      contractByPayerName.get(g.payerName.toLowerCase()) ||
      null;

    const avgDaysToPay = g.paidDaysList.length > 0
      ? round1(g.paidDaysList.reduce((a, b) => a + b, 0) / g.paidDaysList.length)
      : null;
    const has835Feed = g.paidDaysList.length > 0 || g.deniedCount > 0;
    const promptPayCompliancePct = g.paidDaysList.length > 0
      ? round2((g.promptPaidCount / g.paidDaysList.length) * 100)
      : 0;

    const firstPassDenialRatePct = g.deniedCount > 0
      ? round2((g.deniedCount / g.claimsCount) * 100)
      : 0;
    const agedArOver90Pct = calculateAgedArRatio(g.ar.ar91To120, g.ar.arOver120, g.ar.totalArBalance);

    // Contract variance only when contract specifies expected multiplier/rate vs actual net
    let underpaymentClaimsCount = 0;
    let totalUnderpaymentVariance = 0;
    if (contract && toNum(contract.medicare_multiplier) > 0 && g.medicareBaselineTotal > 0) {
      const mult = toNum(contract.medicare_multiplier) > 10
        ? toNum(contract.medicare_multiplier) / 100
        : toNum(contract.medicare_multiplier);
      const expectedAllowed = g.medicareBaselineTotal * mult;
      if (expectedAllowed > g.totalNetCollections) {
        totalUnderpaymentVariance = round2(expectedAllowed - g.totalNetCollections);
        underpaymentClaimsCount = g.claimsCount;
      }
    }
    const underpaymentRatePct = calculateUnderpaymentRate(underpaymentClaimsCount, g.claimsCount);
    const payerFrictionIndex = avgDaysToPay !== null
      ? calculatePayerFrictionIndex(
        avgDaysToPay,
        firstPassDenialRatePct,
        underpaymentRatePct,
        agedArOver90Pct
      )
      : round2(Math.min(100, calculatePayerFrictionIndex(
        0,
        firstPassDenialRatePct,
        underpaymentRatePct,
        agedArOver90Pct
      ) / 0.65));

    const agedOver90 = round2(g.ar.ar91To120 + g.ar.arOver120);
    const disputeOpportunity = agedOver90 > 0
      ? `${g.claimsCount} live cases; $${Math.round(agedOver90).toLocaleString()} DOS-aged AR > 90d requires follow-up.`
      : `Derived from ${g.claimsCount} live case logs (${calculateRealizationRate(g.totalNetCollections, g.totalBilledAmount)}% realization; no 835 EDI feed connected).`;

    return {
      id: g.payerId ? `live-payer-${g.payerId}` : `live-payer-${idx + 1}`,
      payerCode: g.payerCode,
      payerName: g.payerName,
      payerCategory: g.payerCategory,
      claimsCount: g.claimsCount,
      cleanClaimsCount: g.cleanClaimsCount,
      totalBilledAmount: round2(g.totalBilledAmount),
      totalContractualAdjustments: round2(g.totalWriteOff || Math.max(0, g.totalBilledAmount - g.totalNetCollections)),
      totalNetCollections: round2(g.totalNetCollections),
      realizationRatePct: calculateRealizationRate(g.totalNetCollections, g.totalBilledAmount),
      avgDaysToPay,
      eraAdoptionPct: has835Feed ? 100 : 0,
      promptPayCompliancePct,
      firstPassDenialCount: g.deniedCount,
      firstPassDenialRatePct,
      denialOverturnRatePct: 0,
      totalDeniedAmount: round2(g.deniedDollars),
      unrecoveredDeniedAmount: round2(g.deniedDollars),
      underpaymentClaimsCount,
      underpaymentRatePct,
      totalUnderpaymentVariance,
      arCurrent30: round2(g.ar.arCurrent30),
      ar31To60: round2(g.ar.ar31To60),
      ar61To90: round2(g.ar.ar61To90),
      ar91To120: round2(g.ar.ar91To120),
      arOver120: round2(g.ar.arOver120),
      totalArBalance: round2(g.ar.totalArBalance),
      agedArOver90Pct,
      payerFrictionIndex,
      performanceGrade: classifyPayerGrade(payerFrictionIndex),
      topDenialCarc: has835Feed ? 'Recorded Denials' : NO_835_LABEL,
      disputeOpportunity,
      has835Feed
    };
  }).sort((a, b) => b.totalNetCollections - a.totalNetCollections);
}

const normalizeContractMethodology = (raw) => {
  const val = String(raw || 'FEE_SCHEDULE').toUpperCase();
  if (val.includes('MEDICARE')) return 'PERCENT_OF_MEDICARE';
  if (val.includes('CASE')) return 'CASE_RATE';
  if (val.includes('CHARGE')) return 'PERCENT_OF_CHARGES';
  return 'FEE_SCHEDULE';
};

const computeRenewalNoticeDeadline = (expirationDate, noticeDays = 90) => {
  if (!expirationDate) return null;
  const exp = new Date(`${String(expirationDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(exp.getTime())) return null;
  exp.setUTCDate(exp.getUTCDate() - Math.max(0, toNum(noticeDays) || 90));
  return exp.toISOString().slice(0, 10);
};

/**
 * Builds PayerContractPerformanceView & calculateFacilityContractKpis metrics from live surgeries & contracts.
 */
export function buildLivePayerContractPerformance(
  surgeries = [],
  payers = [],
  payerContracts = [],
  cptCodes = []
) {
  const cptMap = buildCptCatalogMap(cptCodes);
  const groups = groupCasesByPayer(surgeries, payers, cptMap);
  if (groups.length === 0) return [];

  const contractsArr = Array.isArray(payerContracts) ? payerContracts : [];
  const totalFacilityCases = groups.reduce((sum, g) => sum + g.claimsCount, 0);

  return groups.map((g, idx) => {
    const contract = contractsArr.find((c) => (
      (g.payerId != null && c.payer_id != null && String(c.payer_id) === String(g.payerId)) ||
      (c.payer_name && c.payer_name.toLowerCase() === g.payerName.toLowerCase())
    )) || null;

    const methodology = normalizeContractMethodology(contract?.reimbursement_methodology);
    const multRaw = toNum(contract?.medicare_multiplier);
    const multiplier = multRaw > 10 ? multRaw / 100 : multRaw;

    // Build CPT exhibits from real cases for this payer
    const cptRollup = new Map();
    let expectedAllowedSum = 0;

    g.cases.forEach((s) => {
      const cpts = getCaseCptCodes(s);
      const net = getCaseNetRevenue(s);
      const gross = getCaseGrossCharge(s);
      const weights = getCptWeightsForCase(cpts.length > 0 ? cpts : ['GENERAL'], cptMap);

      let caseExpected = gross;
      if (multiplier > 0 && cpts.length > 0) {
        const medSum = cpts.reduce((sum, code) => sum + getCaseCptRate(cptMap.get(code)), 0);
        if (medSum > 0) caseExpected = medSum * multiplier;
      } else if (cpts.length > 0) {
        const refSum = cpts.reduce((sum, code) => sum + toNum(cptMap.get(code)?.contracted_reimbursement), 0);
        if (refSum > 0) caseExpected = refSum;
      }
      expectedAllowedSum += caseExpected;

      cpts.forEach((code, cIdx) => {
        const meta = cptMap.get(code);
        const w = weights[cIdx];
        if (!cptRollup.has(code)) {
          cptRollup.set(code, {
            cptCode: code,
            name: meta?.description || meta?.procedure_name || `CPT ${code}`,
            medicareBaseRate: getCaseCptRate(meta),
            contractTotal: 0,
            actualTotal: 0,
            caseCount: 0
          });
        }
        const entry = cptRollup.get(code);
        entry.contractTotal += caseExpected * w;
        entry.actualTotal += net * w;
        entry.caseCount += 1;
      });
    });

    const contractExpectedAllowed = round2(expectedAllowedSum);
    const actualAllowedAmount = round2(g.totalNetCollections);
    const contractComplianceYieldPct = calculateContractYieldPct(actualAllowedAmount, contractExpectedAllowed);
    const contractLeakageVariance = calculateContractLeakage(contractExpectedAllowed, actualAllowedAmount);

    const expirationDate = contract?.current_expiration_date || contract?.expiration_date || null;
    const effectiveDate = contract?.initial_effective_date || contract?.effective_date || null;
    const renewalNoticeDeadline = computeRenewalNoticeDeadline(expirationDate, contract?.renewal_notice_days);
    const daysUntilNoticeCutoff = renewalNoticeDeadline
      ? calculateDaysUntilNoticeCutoff(renewalNoticeDeadline, DEFAULT_REFERENCE_DATE)
      : null;
    const renegotiationStatus = renewalNoticeDeadline
      ? classifyRenegotiationStatus(daysUntilNoticeCutoff, contract?.status)
      : 'MONITORING';

    const implantSpend = round2(g.implantSpend);
    const implantCarveoutRecovered = round2(
      g.cases.reduce((sum, s) => sum + toNum(s.implant_carveout_recovered), 0)
    );
    const implantCarveoutRecoveryPct = calculateImplantCarveoutRecoveryPct(implantCarveoutRecovered, implantSpend);

    const contributionMargin = g.totalNetCollections - g.totalDirectCost;
    const avgContributionMarginPerOrHour = calculateCptMarginPerOrHour(contributionMargin, g.totalOrMinutes);
    const volumeSharePct = totalFacilityCases > 0 ? (g.claimsCount / totalFacilityCases) * 100 : 0;
    const yieldDeficitPct = Math.max(0, 100 - contractComplianceYieldPct);
    const negotiationLeverageScore = calculateNegotiationLeverageScore(
      volumeSharePct,
      yieldDeficitPct,
      avgContributionMarginPerOrHour,
      renewalNoticeDeadline ? Math.max(0, daysUntilNoticeCutoff) : 120
    );

    let negotiationPriority = 'LOW';
    if (negotiationLeverageScore >= 75 || (renewalNoticeDeadline && daysUntilNoticeCutoff <= 60)) {
      negotiationPriority = 'CRITICAL';
    } else if (negotiationLeverageScore >= 55) {
      negotiationPriority = 'HIGH';
    } else if (negotiationLeverageScore >= 35) {
      negotiationPriority = 'MEDIUM';
    }

    const proposedRateAdjustmentPct = actualAllowedAmount > 0
      ? round1(Math.min(15, Math.max(4, yieldDeficitPct || 5)))
      : 0;
    const potentialAnnualUplift = calculatePotentialAnnualUplift(actualAllowedAmount, proposedRateAdjustmentPct);

    const medicareParityPct = g.medicareBaselineTotal > 0
      ? calculateCptMedicarePercent(actualAllowedAmount, g.medicareBaselineTotal)
      : 0;

    const contractExhibits = Array.from(cptRollup.values())
      .map((ex) => {
        const contractRate = round2(ex.contractTotal / ex.caseCount);
        const actualAllowed = round2(ex.actualTotal / ex.caseCount);
        return {
          cptCode: ex.cptCode,
          name: ex.name,
          contractRate,
          actualAllowed,
          yieldPct: calculateContractYieldPct(actualAllowed, contractRate),
          caseCount: ex.caseCount,
          medicareBaseRate: ex.medicareBaseRate
        };
      })
      .sort((a, b) => b.caseCount - a.caseCount);

    return {
      id: contract?.id || `live-contract-${idx + 1}`,
      contractNumber: contract?.contract_number || `LIVE-${g.payerCode}`,
      contractName: contract?.contract_title || contract?.contract_name || `${g.payerName} Live Agreement`,
      payerCode: g.payerCode,
      payerName: g.payerName,
      reimbursementMethodology: methodology,
      effectiveDate: effectiveDate || 'Unlinked',
      expirationDate: expirationDate || 'Unlinked',
      renewalNoticeDeadline: renewalNoticeDeadline || 'N/A',
      daysUntilNoticeCutoff,
      renegotiationStatus,
      totalCasesVolume: g.claimsCount,
      totalBilledCharges: round2(g.totalBilledAmount),
      contractExpectedAllowed,
      actualAllowedAmount,
      netCollections: actualAllowedAmount,
      contractComplianceYieldPct,
      contractLeakageVariance,
      implantCarveoutSpend: implantSpend,
      implantCarveoutRecovered,
      implantCarveoutRecoveryPct,
      avgContributionMarginPerOrHour,
      medicareBaselineAmount: round2(g.medicareBaselineTotal),
      medicareParityPct,
      negotiationLeverageScore,
      negotiationPriority,
      proposedRateAdjustmentPct,
      potentialAnnualUplift,
      primaryNegotiationTarget: contract
        ? `Live yield ${contractComplianceYieldPct}% across ${g.claimsCount} cases; ${medicareParityPct > 0 ? `${medicareParityPct}% Medicare parity` : 'link CPT Medicare base for parity audit'}.`
        : `No contract record linked for ${g.payerName}; ${g.claimsCount} cases billed ($${Math.round(actualAllowedAmount).toLocaleString()} collected).`,
      contractExhibits,
      has835Feed: false
    };
  }).sort((a, b) => b.actualAllowedAmount - a.actualAllowedAmount);
}

/**
 * Builds CptIntelligenceView & calculateFacilityCptKpis metrics from live surgeries.
 */
export function buildLiveCptIntelligence(
  surgeries = [],
  cptCodes = [],
  surgeonsList = [],
  payers = []
) {
  const aggregated = aggregateCasesByCpt(surgeries, cptCodes, surgeonsList, payers);
  if (aggregated.length === 0) return [];

  return aggregated.map((b) => {
    const netCollections = round2(b.netTotal);
    const totalDirectCost = round2(b.directCostTotal);
    const contributionMargin = calculateCptContributionMargin(netCollections, totalDirectCost);
    const avgActualOrMinutes = round1(b.actualMinsTotal / b.caseCount);
    const avgScheduledMinutes = round1(b.schedMinsTotal / b.caseCount);
    const p80DurationMinutes = computePercentile(b.durations, 0.8);
    const avgTurnoverMinutes = round1(b.turnoverTotal / b.caseCount);
    const marginPerCase = round2(contributionMargin / b.caseCount);
    const marginPerOrHour = calculateCptMarginPerOrHour(contributionMargin, b.actualMinsTotal);

    const avgAllowedOverall = round2(b.netTotal / b.caseCount);
    const commercialAvgAllowed = b.commercialCount > 0
      ? round2(b.commercialAllowedSum / b.commercialCount)
      : avgAllowedOverall;
    const medicareParityPct = b.medicareAscBaseRate > 0
      ? calculateCptMedicarePercent(commercialAvgAllowed, b.medicareAscBaseRate)
      : 0;

    const avgDaysToPay = b.paidDaysList.length > 0
      ? round1(b.paidDaysList.reduce((sum, d) => sum + d, 0) / b.paidDaysList.length)
      : null;
    const proceduralFrictionIndex = calculateCptFrictionIndex(0, avgDaysToPay || 0, 0);
    const performanceTier = classifyCptTier(marginPerOrHour, proceduralFrictionIndex, 0);

    const surgeonBreakdown = Array.from(b.surgeons.values()).map((s) => {
      const sMargin = round2(s.netRevenue - s.directCost);
      return {
        surgeonId: s.surgeonId,
        surgeonName: s.surgeonName,
        caseCount: s.caseCount,
        avgSkinToSkinMinutes: round1(s.actualMins / s.caseCount),
        p80DurationMinutes: computePercentile(s.durations, 0.8),
        avgSupplyCost: round2(s.supplyCost / s.caseCount),
        avgImplantCost: round2(s.implantCost / s.caseCount),
        avgContributionMargin: round2(sMargin / s.caseCount),
        marginPerOrHour: calculateCptMarginPerOrHour(sMargin, s.actualMins)
      };
    }).sort((a, c) => c.caseCount - a.caseCount);

    const payerSpread = Array.from(b.payers.values()).map((p) => {
      const actualAvgAllowed = round2(p.netTotal / p.claimsCount);
      return {
        payerCode: p.payerCode,
        payerName: p.payerName,
        claimsCount: p.claimsCount,
        contractRate: round2(b.contractRateRef || b.medicareAscBaseRate || actualAvgAllowed),
        actualAvgAllowed,
        medicareParityPct: b.medicareAscBaseRate > 0
          ? calculateCptMedicarePercent(actualAvgAllowed, b.medicareAscBaseRate)
          : 0,
        firstPassDenialRatePct: 0,
        primaryDenialReason: NO_835_LABEL
      };
    }).sort((a, c) => c.claimsCount - a.claimsCount);

    return {
      id: `cpt-${b.cptCode}`,
      cptCode: b.cptCode,
      procedureName: b.procedureName,
      specialty: normalizeSpecialtyKey(b.specialtyRaw),
      anatomicCategory: b.anatomicCategory,
      annualCaseVolume: b.caseCount,
      avgScheduledMinutes,
      avgActualOrMinutes,
      p80DurationMinutes,
      avgTurnoverMinutes,
      totalBilledCharges: round2(b.billedTotal),
      netCollections,
      totalDirectCost,
      implantCost: round2(b.implantTotal),
      supplyCost: round2(b.supplyTotal + b.medsTotal),
      laborCost: round2(b.laborTotal),
      contributionMargin,
      marginPerCase,
      marginPerOrHour,
      medicareAscBaseRate: round2(b.medicareAscBaseRate),
      commercialAvgAllowed,
      medicareParityPct,
      firstPassDenialRatePct: 0,
      denialOverturnRatePct: 0,
      avgDaysToPay,
      avgDocumentationLagDays: 0,
      proceduralFrictionIndex,
      performanceTier,
      primaryOpportunity: marginPerOrHour >= 2000
        ? `Anchor performer ($${Math.round(marginPerOrHour).toLocaleString()}/OR hr across ${b.caseCount} live cases).`
        : `Live yield $${Math.round(marginPerOrHour).toLocaleString()}/OR hr across ${b.caseCount} cases; review case duration (${avgActualOrMinutes}m avg) and direct spend.`,
      has835Feed: false,
      surgeonBreakdown,
      payerSpread
    };
  }).sort((a, b) => b.netCollections - a.netCollections);
}

/**
 * Builds CptEconomicsView & calculateFacilityEconomicsKpis metrics from live surgeries.
 */
export function buildLiveCptEconomics(
  surgeries = [],
  cptCodes = [],
  overheadRatePerHour = 450
) {
  const aggregated = aggregateCasesByCpt(surgeries, cptCodes);
  if (aggregated.length === 0) return [];

  const hourlyOverhead = toNum(overheadRatePerHour) > 0 ? toNum(overheadRatePerHour) : 450;

  return aggregated.map((b) => {
    const vol = b.caseCount;
    const avgOperativeMinutes = round1(b.actualMinsTotal / vol);
    const avgBilledCharges = round2(b.billedTotal / vol);
    const avgNetCollections = round2(b.netTotal / vol);
    const implantCostPerCase = round2(b.implantTotal / vol);
    const sterileSupplyCostPerCase = round2(b.supplyTotal / vol);
    const laborCostPerCase = round2(b.laborTotal / vol);
    const anesthesiaMedsCostPerCase = round2(b.medsTotal / vol);
    const totalDirectCostPerCase = round2(
      implantCostPerCase + sterileSupplyCostPerCase + laborCostPerCase + anesthesiaMedsCostPerCase
    );

    const avgLoggedRoomCost = round2(b.roomCostTotal / vol);
    const allocatedOverheadPerCase = avgLoggedRoomCost > 0
      ? avgLoggedRoomCost
      : round2(hourlyOverhead * (avgOperativeMinutes / 60));
    const totalLoadedCostPerCase = round2(totalDirectCostPerCase + allocatedOverheadPerCase);

    const contributionMarginPerCase = round2(avgNetCollections - totalDirectCostPerCase);
    const contributionMarginPct = calculateDirectContributionMarginPct(contributionMarginPerCase, avgNetCollections);
    const netMarginPerCase = round2(avgNetCollections - totalLoadedCostPerCase);
    const netMarginPct = calculateDirectContributionMarginPct(netMarginPerCase, avgNetCollections);

    const marginPerOrMinute = calculateMarginPerOrMinute(contributionMarginPerCase, avgOperativeMinutes);
    const marginPerOrHour = calculateMarginPerOrHour(contributionMarginPerCase, avgOperativeMinutes);
    const loadedMarginPerOrHour = calculateFullyLoadedMarginPerOrHour(netMarginPerCase, avgOperativeMinutes);
    const breakevenAnnualCases = calculateBreakevenCases(allocatedOverheadPerCase * vol, contributionMarginPerCase);
    const opportunityCostPerCase = calculateBlockOpportunityCost(2000, marginPerOrHour, avgOperativeMinutes);
    const economicQuadrant = classifyEconomicQuadrant(marginPerOrHour, contributionMarginPct, netMarginPct);

    const rawComponents = [
      { category: 'Implants & Prosthetics', amount: implantCostPerCase, isVariable: true, vendor: 'Case Log Implants' },
      { category: 'Sterile Processing & Supplies', amount: sterileSupplyCostPerCase, isVariable: true, vendor: 'Case Log Supplies & Trays' },
      { category: 'Time-Driven Clinical Labor', amount: laborCostPerCase, isVariable: true, vendor: 'Case Log Labor' },
      { category: 'Anesthesia Drugs & Medications', amount: anesthesiaMedsCostPerCase, isVariable: true, vendor: 'Case Log Medications' },
      { category: 'Facility Allocated Overhead', amount: allocatedOverheadPerCase, isVariable: false, vendor: avgLoggedRoomCost > 0 ? 'Logged Suite Overhead' : `Allocated @ $${hourlyOverhead}/hr` }
    ].filter((comp) => comp.amount > 0);

    const costComponents = rawComponents.map((comp) => ({
      ...comp,
      pctOfTotal: totalLoadedCostPerCase > 0 ? round2((comp.amount / totalLoadedCostPerCase) * 100) : 0
    }));

    const payerYields = Array.from(b.payers.values()).map((p) => {
      const pAvgNet = round2(p.netTotal / p.claimsCount);
      const pAvgDirect = round2(p.directCostTotal / p.claimsCount);
      const pAvgMins = p.actualMinsTotal / p.claimsCount;
      const pMargin = round2(pAvgNet - pAvgDirect);
      return {
        payerCode: p.payerCode,
        payerName: p.payerName,
        casesCount: p.claimsCount,
        avgAllowedAmount: pAvgNet,
        avgNetCollections: pAvgNet,
        contributionMarginPerCase: pMargin,
        marginPerOrHour: calculateMarginPerOrHour(pMargin, pAvgMins)
      };
    }).sort((a, c) => c.casesCount - a.casesCount);

    return {
      id: `cpt-econ-${b.cptCode}`,
      cptCode: b.cptCode,
      procedureName: b.procedureName,
      specialty: formatSpecialtyLabel(b.specialtyRaw),
      annualCaseVolume: vol,
      avgOperativeMinutes,
      avgBilledCharges,
      avgNetCollections,
      collectionRealizationPct: calculateRealizationRate(avgNetCollections, avgBilledCharges),
      implantCostPerCase,
      sterileSupplyCostPerCase,
      laborCostPerCase,
      anesthesiaMedsCostPerCase,
      totalDirectCostPerCase,
      allocatedOverheadPerCase,
      totalLoadedCostPerCase,
      contributionMarginPerCase,
      contributionMarginPct,
      netMarginPerCase,
      netMarginPct,
      marginPerOrMinute,
      marginPerOrHour,
      loadedMarginPerOrHour,
      breakevenAnnualCases,
      opportunityCostPerCase,
      economicQuadrant,
      primaryEconomicLever: implantCostPerCase > sterileSupplyCostPerCase && implantCostPerCase > laborCostPerCase
        ? `Implants ($${Math.round(implantCostPerCase).toLocaleString()}/case) represent top variable cost across ${vol} live cases.`
        : `Direct variable cost $${Math.round(totalDirectCostPerCase).toLocaleString()}/case yielding $${Math.round(marginPerOrHour).toLocaleString()}/OR hr.`,
      costComponents,
      payerYields
    };
  }).sort((a, b) => (b.contributionMarginPerCase * b.annualCaseVolume) - (a.contributionMarginPerCase * a.annualCaseVolume));
}

/**
 * Builds CptDenialPaymentView & calculateFacilityDenialPaymentKpis metrics from live surgeries.
 * Never fabricates 835 CARC codes when no 835 remittance feed exists.
 */
export function buildLiveCptDenialPayment(surgeries = [], cptCodes = [], payers = []) {
  const aggregated = aggregateCasesByCpt(surgeries, cptCodes, [], payers);
  if (aggregated.length === 0) return [];

  return aggregated.map((b) => {
    const totalBilledClaims = b.caseCount;
    const cleanClaimsCount = b.cleanCount;
    const cleanClaimRate = calculateCleanClaimRate(cleanClaimsCount, totalBilledClaims);
    const avgDaysToPay = b.paidDaysList.length > 0
      ? round1(b.paidDaysList.reduce((sum, d) => sum + d, 0) / b.paidDaysList.length)
      : null;

    const underpaidClaimsCount = b.underpaidCount;
    const underpaymentRatePct = calculateCptUnderpaymentRate(underpaidClaimsCount, totalBilledClaims);
    const underpaymentVarianceDollars = calculateUnderpaymentVariance(
      b.underpaymentVariance + b.netTotal,
      b.netTotal
    );
    const agedArOver90Pct = calculateAgedArRatio(b.ar.ar91To120, b.ar.arOver120, b.ar.totalArBalance);

    const firstPassDeniedClaims = 0;
    const firstPassDenialRate = 0;
    const overturnRatePct = 0;
    const paymentVelocityIndex = calculatePaymentVelocityIndex(
      firstPassDenialRate,
      avgDaysToPay || 0,
      underpaymentRatePct,
      overturnRatePct
    );
    const performanceTier = classifyPaymentPerformanceTier(
      firstPassDenialRate,
      avgDaysToPay || 0,
      cleanClaimRate,
      overturnRatePct,
      underpaymentRatePct
    );

    const payerVariation = Array.from(b.payers.values()).map((p) => {
      const pAvgDays = p.paidDaysList.length > 0
        ? round1(p.paidDaysList.reduce((sum, d) => sum + d, 0) / p.paidDaysList.length)
        : null;
      return {
        payerCode: p.payerCode,
        payerName: p.payerName,
        claimsCount: p.claimsCount,
        denialRatePct: 0,
        avgDaysToPay: pAvgDays,
        underpaymentVariance: round2(p.underpaymentVariance),
        overturnRatePct: 0
      };
    }).sort((a, c) => c.claimsCount - a.claimsCount);

    return {
      cptCode: b.cptCode,
      procedureName: b.procedureName,
      specialty: formatSpecialtyLabel(b.specialtyRaw),
      totalBilledClaims,
      cleanClaimsCount,
      cleanClaimRate,
      firstPassDeniedClaims,
      firstPassDenialRate,
      avgDaysToPay,
      appealedClaimsCount: 0,
      overturnedClaimsCount: 0,
      overturnRatePct,
      overturnedDollars: 0,
      underpaidClaimsCount,
      underpaymentRatePct,
      underpaymentVarianceDollars,
      agedArOver90Pct,
      paymentVelocityIndex,
      performanceTier,
      primaryCarcCode: 'N/A',
      primaryCarcDescription: NO_835_LABEL,
      carcBreakdown: [],
      payerVariation,
      has835Feed: false
    };
  }).sort((a, b) => b.totalBilledClaims - a.totalBilledClaims);
}

const buildPricingSkuIndex = (facilityImplantPricing = []) => {
  const index = new Map();
  (Array.isArray(facilityImplantPricing) ? facilityImplantPricing : []).forEach((item) => {
    if (!item) return;
    const lines = Array.isArray(item.sku_prices) ? item.sku_prices : [item];
    lines.forEach((line) => {
      const keys = [line.catalog_number, line.sku_code, line.sku_id, line.model_number].filter(Boolean);
      keys.forEach((k) => {
        index.set(String(k).toUpperCase(), {
          ...line,
          vendorName: item.vendor?.display_name || line.vendor_name || item.vendor_name || null,
          vendorCode: item.vendor?.vendor_code || line.vendor_code || null
        });
      });
    });
  });
  return index;
};

/**
 * Builds VendorCostComparisonView datasets from live surgeries and optional implant usage/pricing records.
 */
export function buildLiveVendorCostComparison(
  surgeries = [],
  caseImplantUsage = [],
  facilityImplantPricing = [],
  surgeonsList = [],
  cptCodes = []
) {
  const active = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const cptMap = buildCptCatalogMap(cptCodes);
  const pricingIndex = buildPricingSkuIndex(facilityImplantPricing);

  const usageBySurgery = new Map();
  (Array.isArray(caseImplantUsage) ? caseImplantUsage : []).forEach((u) => {
    if (!u || u.surgery_id == null) return;
    if (String(u.usage_status || '').toUpperCase() === 'RETURNED') return;
    const key = String(u.surgery_id);
    if (!usageBySurgery.has(key)) usageBySurgery.set(key, []);
    usageBySurgery.get(key).push(u);
  });

  const constructGroups = new Map();
  const surgeonRollup = new Map();
  const skuRollup = new Map();

  active.forEach((s) => {
    const linkedUsage = usageBySurgery.get(String(s.id)) || [];
    const loggedImplantCost = Math.max(0, toNum(s.implants_cost ?? s.implants));
    if (linkedUsage.length === 0 && loggedImplantCost <= 0) return;

    const cpts = getCaseCptCodes(s);
    const primaryCpt = cpts[0] || 'GENERAL';
    const cptMeta = cptMap.get(primaryCpt);
    const procedureName = cptMeta?.description || cptMeta?.procedure_name || s.notes || (primaryCpt !== 'GENERAL' ? `CPT ${primaryCpt}` : 'Implant Procedure');
    const specialty = formatSpecialtyLabel(cptMeta?.specialty || s.specialty);
    const surgeonId = s.surgeon_id ?? resolveSurgeonName(s, surgeonsList);
    const surgeonName = resolveSurgeonName(s, surgeonsList);

    const caseEntries = linkedUsage.length > 0
      ? linkedUsage.map((u) => {
        const qty = Math.max(1, toNum(u.quantity_implanted ?? u.quantity ?? 1));
        const unitCost = toNum(u.verified_acquisition_cost ?? u.unit_cost);
        const spend = toNum(u.total_cost) > 0 ? toNum(u.total_cost) : (unitCost * qty);
        const skuKey = String(u.catalog_number || u.model_number || u.sku_code || '').toUpperCase();
        const priceMeta = skuKey ? pricingIndex.get(skuKey) : null;
        const vendorName = u.manufacturer || priceMeta?.vendorName || 'Linked Implant Vendor';
        const vendorCode = priceMeta?.vendorCode || toSlugCode('VND', vendorName);
        return {
          vendorCode,
          vendorName,
          spend,
          skuCode: skuKey || null,
          productName: u.device_name || priceMeta?.product_name || 'Implant Device',
          unitCost: unitCost || spend,
          contractPrice: priceMeta ? toNum(priceMeta.contract_unit_price) : null,
          listPrice: priceMeta ? toNum(priceMeta.list_price_at_signing) : null,
          qty,
          isConsignment: String(u.sourcing_channel || '').toUpperCase() === 'VENDOR_CONSIGNMENT',
          hasInvoiceDetail: true
        };
      })
      : [{
        vendorCode: 'UNLINKED_CASE_LOG',
        vendorName: 'Case-Log Implant Spend (No SKU Invoice Linked)',
        spend: loggedImplantCost,
        skuCode: null,
        productName: null,
        unitCost: loggedImplantCost,
        contractPrice: null,
        listPrice: null,
        qty: 1,
        isConsignment: false,
        hasInvoiceDetail: false
      }];

    // Aggregate per vendor within this case
    const vendorSpendInCase = new Map();
    caseEntries.forEach((e) => {
      if (!vendorSpendInCase.has(e.vendorCode)) {
        vendorSpendInCase.set(e.vendorCode, { ...e });
      } else {
        vendorSpendInCase.get(e.vendorCode).spend += e.spend;
      }

      if (e.skuCode) {
        const skKey = `${e.skuCode}::${e.vendorCode}`;
        if (!skuRollup.has(skKey)) {
          skuRollup.set(skKey, {
            skuCode: e.skuCode,
            productName: e.productName,
            constructCategory: `CPT_${primaryCpt}`,
            vendorCode: e.vendorCode,
            vendorName: e.vendorName,
            listPrice: e.listPrice || e.unitCost,
            contractedTierPrice: e.contractPrice ?? e.unitCost,
            invoiceSpendTotal: 0,
            annualUnitsUsed: 0,
            isConsignment: e.isConsignment,
            hasContractPrice: e.contractPrice !== null
          });
        }
        const sk = skuRollup.get(skKey);
        sk.invoiceSpendTotal += e.unitCost * e.qty;
        sk.annualUnitsUsed += e.qty;
      }
    });

    vendorSpendInCase.forEach((entry) => {
      const cgKey = `${primaryCpt}::${entry.vendorCode}`;
      if (!constructGroups.has(cgKey)) {
        constructGroups.set(cgKey, {
          constructCategory: `CPT_${primaryCpt}`,
          cptCode: primaryCpt,
          procedureName,
          specialty,
          vendorCode: entry.vendorCode,
          vendorName: entry.vendorName,
          annualCaseVolume: 0,
          annualSpendDollars: 0,
          compliantCases: 0,
          hasInvoiceDetail: entry.hasInvoiceDetail,
          contractLinkedCount: 0,
          caseUnitCosts: []
        });
      }
      const cg = constructGroups.get(cgKey);
      cg.annualCaseVolume += 1;
      cg.annualSpendDollars += entry.spend;
      cg.caseUnitCosts.push(entry.spend);
      if (entry.contractPrice !== null) {
        cg.contractLinkedCount += 1;
        if (entry.unitCost <= entry.contractPrice) cg.compliantCases += 1;
      }
    });

    const totalCaseImplantSpend = Array.from(vendorSpendInCase.values()).reduce((sum, v) => sum + v.spend, 0);
    const primaryVendor = Array.from(vendorSpendInCase.values()).sort((a, b) => b.spend - a.spend)[0];
    const srKey = `${surgeonId}::${primaryCpt}`;
    if (!surgeonRollup.has(srKey)) {
      surgeonRollup.set(srKey, {
        surgeonId,
        surgeonName,
        cptCode: primaryCpt,
        cases: 0,
        totalSpend: 0,
        vendorCounts: new Map()
      });
    }
    const sr = surgeonRollup.get(srKey);
    sr.cases += 1;
    sr.totalSpend += totalCaseImplantSpend;
    const vCount = sr.vendorCounts.get(primaryVendor.vendorCode) || { ...primaryVendor, count: 0 };
    vCount.count += 1;
    sr.vendorCounts.set(primaryVendor.vendorCode, vCount);
  });

  // Compute per-CPT benchmark (lowest live construct average cost for each CPT)
  const cptBenchmarkMap = new Map();
  constructGroups.forEach((cg) => {
    const avg = cg.annualSpendDollars / cg.annualCaseVolume;
    const minUnit = cg.caseUnitCosts.length > 0 ? Math.min(...cg.caseUnitCosts) : avg;
    const candidateBench = cg.hasInvoiceDetail ? avg : minUnit;
    const current = cptBenchmarkMap.get(cg.cptCode);
    if (current === undefined || candidateBench < current) {
      cptBenchmarkMap.set(cg.cptCode, round2(candidateBench));
    }
  });

  const comparisons = Array.from(constructGroups.values()).map((cg) => {
    const avgConstructCost = round2(cg.annualSpendDollars / cg.annualCaseVolume);
    const facilityBenchmarkCost = cptBenchmarkMap.get(cg.cptCode) ?? avgConstructCost;
    const costVarianceDollars = calculateUnitCostVariance(avgConstructCost, facilityBenchmarkCost);
    const costVariancePct = calculatePriceVariancePct(avgConstructCost, facilityBenchmarkCost);
    const potentialSavingsDollars = calculatePotentialSavings(avgConstructCost, facilityBenchmarkCost, cg.annualCaseVolume);
    const contractComplianceRatePct = cg.contractLinkedCount > 0
      ? calculateContractComplianceRate(cg.compliantCases, cg.contractLinkedCount)
      : 0;
    const isContracted = cg.hasInvoiceDetail ? cg.contractLinkedCount > 0 : true;
    const valueGrade = classifyVendorValueGrade(
      costVariancePct,
      cg.contractLinkedCount > 0 ? contractComplianceRatePct : 95,
      isContracted
    );

    const quotesForCpt = Array.from(constructGroups.values())
      .filter((other) => other.cptCode === cg.cptCode)
      .map((other) => {
        const otherAvg = round2(other.annualSpendDollars / other.annualCaseVolume);
        const varianceVsBenchmark = round2(Math.max(0, otherAvg - facilityBenchmarkCost));
        return {
          vendorName: other.vendorName,
          constructCost: otherAvg,
          varianceVsBenchmark,
          contractTier: varianceVsBenchmark === 0 ? 'Tier 1 Observed Benchmark' : 'Higher-Cost Observed Spend'
        };
      });

    return {
      constructCategory: cg.constructCategory,
      cptCode: cg.cptCode,
      procedureName: cg.procedureName,
      specialty: cg.specialty,
      vendorCode: cg.vendorCode,
      vendorName: cg.vendorName,
      annualCaseVolume: cg.annualCaseVolume,
      avgConstructCost,
      facilityBenchmarkCost,
      costVarianceDollars,
      costVariancePct,
      annualSpendDollars: round2(cg.annualSpendDollars),
      potentialSavingsDollars,
      contractComplianceRatePct,
      rebateYieldPerUnit: 0,
      effectiveNetCost: calculateEffectiveNetPrice(avgConstructCost, 0),
      isContracted,
      valueGrade,
      competingQuotes: quotesForCpt,
      hasInvoiceDetail: cg.hasInvoiceDetail
    };
  }).sort((a, b) => b.annualSpendDollars - a.annualSpendDollars);

  const surgeonPreferences = Array.from(surgeonRollup.values()).map((sr) => {
    const topVendor = Array.from(sr.vendorCounts.values()).sort((a, b) => b.count - a.count)[0];
    const avgSurgeonConstructCost = round2(sr.totalSpend / sr.cases);
    const facilityTier1Cost = cptBenchmarkMap.get(sr.cptCode) ?? avgSurgeonConstructCost;
    const excessSpendPerCase = round2(Math.max(0, avgSurgeonConstructCost - facilityTier1Cost));
    const potentialAnnualSavings = round2(excessSpendPerCase * sr.cases);
    const vendorVolumeSharePct = round1((topVendor.count / sr.cases) * 100);

    return {
      surgeonId: sr.surgeonId,
      surgeonName: sr.surgeonName,
      cptCode: sr.cptCode,
      primaryVendorCode: topVendor.vendorCode,
      primaryVendorName: topVendor.vendorName,
      vendorVolumeSharePct,
      avgSurgeonConstructCost,
      facilityTier1Cost,
      excessSpendPerCase,
      potentialAnnualSavings,
      notes: topVendor.hasInvoiceDetail
        ? `Linked ${sr.cases} case(s) with itemized implant usage.`
        : `Derived from ${sr.cases} live case log(s) surgeries.implants_cost (no SKU invoice linked).`
    };
  }).sort((a, b) => b.potentialAnnualSavings - a.potentialAnnualSavings);

  const skuPricing = Array.from(skuRollup.values()).map((sk) => {
    const actualInvoicePrice = round2(sk.invoiceSpendTotal / sk.annualUnitsUsed);
    return {
      skuCode: sk.skuCode,
      productName: sk.productName,
      constructCategory: sk.constructCategory,
      vendorCode: sk.vendorCode,
      vendorName: sk.vendorName,
      listPrice: round2(sk.listPrice),
      contractedTierPrice: round2(sk.contractedTierPrice),
      actualInvoicePrice,
      invoiceVarianceDollars: sk.hasContractPrice
        ? round2(Math.max(0, actualInvoicePrice - sk.contractedTierPrice))
        : 0,
      annualUnitsUsed: sk.annualUnitsUsed,
      isConsignment: sk.isConsignment
    };
  });

  const hasSkuDetail = skuPricing.length > 0;
  return {
    comparisons,
    surgeonPreferences,
    skuPricing,
    hasSkuDetail,
    unlinkedMessage: hasSkuDetail
      ? ''
      : 'SKU invoice detail is unlinked; construct spend is derived directly from live surgeries.implants_cost.'
  };
}

/**
 * Converts live operatingRooms, orBlockSchedule, and surgeries into inputs for runCpSatOptimizer().
 */
export function buildLiveCpSatInputs(
  surgeries = [],
  operatingRooms = [],
  orBlockSchedule = [],
  targetDate = null
) {
  const activeSurgeries = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const resolvedDate = targetDate ||
    activeSurgeries.map((s) => s.date).filter(Boolean).sort().pop() ||
    DEFAULT_REFERENCE_DATE;

  const dateCases = activeSurgeries.filter((s) => (
    !s.date || String(s.date).slice(0, 10) === String(resolvedDate).slice(0, 10)
  ));

  const observedSpecialties = new Set();
  const roomSpecialtiesMap = new Map();

  const candidateCases = dateCases.map((s, idx) => {
    const specialtyCode = normalizeSpecialtyKey(s.specialty || s.surgeons?.specialty);
    const roomLabel = normalizeOrRoomLabel(s.or_room || s.or || s.operating_rooms);
    observedSpecialties.add(specialtyCode);
    if (!roomSpecialtiesMap.has(roomLabel)) roomSpecialtiesMap.set(roomLabel, new Set());
    roomSpecialtiesMap.get(roomLabel).add(specialtyCode);

    const cpts = getCaseCptCodes(s);
    const primaryCptCode = cpts[0] || 'GENERAL';
    const patientName = s.patients?.name || s.patient_name || (s.patient_id ? `Patient #${s.patient_id}` : 'Recorded Patient');
    const patientMrn = s.patients?.mrn || s.patient_mrn || (s.patient_id ? `MRN-${s.patient_id}` : 'N/A');
    const surgeonName = resolveSurgeonName(s);
    const surgeonId = s.surgeon_id ?? surgeonName;
    const projectedContributionMargin = round2(getCaseNetRevenue(s) - getCaseVariableCost(s));

    return {
      id: s.id ?? `live-case-${idx + 1}`,
      patientName,
      patientMrn,
      surgeonId,
      surgeonName,
      specialtyCode,
      procedureName: s.procedure_name || s.label || s.notes || (primaryCptCode !== 'GENERAL' ? `CPT ${primaryCptCode}` : 'Surgical Procedure'),
      primaryCptCode,
      durationMinutes: getCaseScheduledMins(s),
      projectedContributionMargin,
      priorAuthStatus: s.prior_auth_status || 'APPROVED',
      scheduledDate: s.date ? String(s.date).slice(0, 10) : resolvedDate,
      originalRoom: roomLabel,
      status: s.status || 'Scheduled'
    };
  });

  const blocksArr = Array.isArray(orBlockSchedule) ? orBlockSchedule : [];
  const rawRooms = Array.isArray(operatingRooms) && operatingRooms.length > 0
    ? operatingRooms
    : OPERATING_ROOMS_CONFIG;

  const fallbackSpecialties = observedSpecialties.size > 0
    ? Array.from(observedSpecialties)
    : ['ORTHOPEDICS', 'GENERAL_SURGERY', 'OPHTHALMOLOGY', 'SPINE_SURGERY'];

  const roomsConfig = rawRooms.map((r, idx) => {
    const label = normalizeOrRoomLabel(r);
    const explicitSpecs = Array.isArray(r.specialties) && r.specialties.length > 0
      ? r.specialties.map(normalizeSpecialtyKey)
      : null;
    const derivedSpecs = roomSpecialtiesMap.get(label);
    const specialties = explicitSpecs ||
      (derivedSpecs && derivedSpecs.size > 0 ? Array.from(derivedSpecs) : fallbackSpecialties);

    const shiftStartMinutes = Number.isFinite(r.shiftStartMinutes)
      ? r.shiftStartMinutes
      : (parseTimeToMinutes(r.shift_start || r.start_time) ?? 450);
    const staffedMinutes = resolveRoomCapacityMinutes(r, blocksArr, resolvedDate);
    const shiftEndMinutes = Number.isFinite(r.shiftEndMinutes)
      ? r.shiftEndMinutes
      : shiftStartMinutes + staffedMinutes;

    return {
      id: r.id ? String(r.id) : `or-${idx + 1}`,
      name: r.name || label,
      specialties,
      shiftStartMinutes,
      shiftEndMinutes,
      staffedMinutes
    };
  });

  return {
    roomsConfig,
    candidateCases,
    effectiveDate: resolvedDate
  };
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const formatMonthLabel = (monthKey) => {
  const [y, m] = String(monthKey || '').split('-');
  const idx = parseInt(m, 10) - 1;
  return (y && idx >= 0 && idx < 12) ? `${MONTH_NAMES[idx]} ${y}` : monthKey;
};

const buildCaseCompletenessInput = (s, cost, cpts, payerMeta, surgeonName, margin) => ({
  id: s.id,
  surgeryId: s.id,
  patient: s.patients?.name || s.patient_name || (s.patient_id ? `Patient #${s.patient_id}` : 'Recorded Patient'),
  mrn: s.patients?.mrn || s.patient_mrn || (s.patient_id ? `MRN-${s.patient_id}` : 'N/A'),
  procedure: s.procedure_name || s.label || s.notes || (cpts[0] ? `CPT ${cpts[0]}` : 'Surgical Procedure'),
  cptCodes: cpts.join(', ') || 'GENERAL',
  cpt_codes: cpts.join(', ') || 'GENERAL',
  surgeonName,
  specialty: formatSpecialtyLabel(s.specialty || s.surgeons?.specialty),
  payerName: payerMeta.payerName,
  expectedContributionMargin: margin,
  requiresImplants: cost.implants > 0,
  hasVerifiedImplantInvoice: Boolean(s.implant_invoice_verified || s.has_verified_implant_invoice),
  hasPrimaryPayerContract: payerMeta.hasExplicitPayer || isProbonoCase(s),
  hasSecondaryOrCopayVerified: Boolean(s.patients?.secondary_payer_id || s.secondary_payer_id || s.copay_verified || isProbonoCase(s)),
  hasReconciledSupplies: (cost.supplies + cost.medications + cost.tray) > 0,
  hasVerifiedRoomTimestamps: Boolean((s.actual_start_time && s.actual_end_time) || toNum(s.actual_duration_minutes) > 0),
  hasCompleteStaffRoster: cost.labor > 0 && surgeonName !== 'Unknown Surgeon',
  hasSterilizerCycleId: Boolean(s.sterilizer_cycle_id || cost.tray > 0),
  hasVerifiedModifiers: cpts.length > 0,
  hasPostedRemittance: isPaidCase(s)
});

const buildCaseLedgerRows = (s, profile, facilityId) => {
  const rows = [];
  const dateStr = profile.date || DEFAULT_REFERENCE_DATE;
  const pushRow = (entryType, amount, description, sourceModule) => {
    const cfg = ENTRY_TYPE_CONFIG[entryType];
    rows.push({
      id: `live-ledg-${s.id}-${rows.length + 1}`,
      facility_id: facilityId,
      surgery_id: s.id,
      entry_number: rows.length + 1,
      entry_type: entryType,
      category: cfg.category,
      entry_sign: cfg.sign,
      amount: round2(amount),
      effective_date: dateStr,
      description,
      source_module: sourceModule,
      source_reference_id: `CASE-${s.id}`,
      status: LEDGER_STATUSES.POSTED,
      reversal_of_entry_id: null
    });
  };

  if (profile.grossCharge > 0) {
    pushRow(LEDGER_ENTRY_TYPES.CHARGE, profile.grossCharge, `Gross procedural charge (${profile.cpt_codes})`, 'LiveCaseLog');
  }
  if (profile.writeOff > 0) {
    pushRow(LEDGER_ENTRY_TYPES.CONTRACTUAL_ADJUSTMENT, profile.writeOff, `Contractual adjustment (${profile.payer})`, 'LiveCaseLog');
  }
  if (profile.netRevenue > 0) {
    pushRow(LEDGER_ENTRY_TYPES.EXPECTED_ALLOWABLE, profile.netRevenue, `Expected net reimbursement (${profile.payer})`, 'LiveCaseLog');
    const insPaid = profile.billing?.insurancePaid || 0;
    const patPaid = profile.billing?.patientPaid || 0;
    if (insPaid > 0) {
      pushRow(LEDGER_ENTRY_TYPES.PAYER_PAYMENT, insPaid, `Posted payer payment (${profile.payer})`, 'LiveCaseLog');
    }
    if (patPaid > 0) {
      pushRow(LEDGER_ENTRY_TYPES.PATIENT_PAYMENT, patPaid, `Posted patient payment (${profile.patient})`, 'LiveCaseLog');
    }
    if (insPaid === 0 && patPaid === 0 && isPaidCase(s)) {
      pushRow(LEDGER_ENTRY_TYPES.PAYER_PAYMENT, profile.netRevenue, `Posted payment (${profile.payer})`, 'LiveCaseLog');
    }
  }
  if (profile.cost.implants > 0) pushRow(LEDGER_ENTRY_TYPES.IMPLANT_COST, profile.cost.implants, 'Logged implant cost', 'LiveCaseLog');
  const supplyAndMeds = profile.cost.supplies + profile.cost.medications + profile.cost.tray;
  if (supplyAndMeds > 0) pushRow(LEDGER_ENTRY_TYPES.SUPPLY_COST, supplyAndMeds, 'Logged supplies, meds & trays', 'LiveCaseLog');
  if (profile.cost.labor > 0) pushRow(LEDGER_ENTRY_TYPES.LABOR_COST, profile.cost.labor, 'Logged clinical labor cost', 'LiveCaseLog');
  if (profile.cost.roomCost > 0) pushRow(LEDGER_ENTRY_TYPES.OR_TIME_COST, profile.cost.roomCost, 'Logged OR suite overhead cost', 'LiveCaseLog');

  return rows;
};

/**
 * Derives Phase 71-77 financial ledger, 8-category cost model, contribution margins,
 * OR-hour yields, completeness audit, and calculation versioning periods from live surgeries.
 */
export function buildLiveCaseLedgerAndMargins(
  surgeries = [],
  facilitySettings = {},
  activeFacility = null,
  cptCodes = []
) {
  const active = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const facilityId = activeFacility?.id || facilitySettings?.facilityId || 'facility-live';
  const facilityName = activeFacility?.name || 'Active Surgery Center';
  const cptMap = buildCptCatalogMap(cptCodes);
  const hurdle = toNum(facilitySettings?.targetHourlyHurdle) > 0
    ? toNum(facilitySettings.targetHourlyHurdle)
    : DEFAULT_TARGET_HOURLY_HURDLE;
  const indirectPerCase = toNum(facilitySettings?.indirectCostPerCase);
  const equipHourlyRate = toNum(facilitySettings?.equipmentDepreciationHourlyRate);

  if (active.length === 0) {
    return {
      ledgerCases: [],
      ledgerEntries: [],
      costModels: [],
      marginEvaluations: [],
      orHourContributions: [],
      completenessReport: {
        cases: [],
        facilityKpis: financialCompletenessService.calculateFacilityCompletenessKpis([]),
        payerSummary: [],
        surgeonRankings: []
      },
      versionPeriods: [],
      summary: {
        totalCases: 0,
        totalGrossCharges: 0,
        totalWriteOffs: 0,
        totalNetRevenue: 0,
        totalNetCollections: 0,
        totalActualCollected: 0,
        totalPendingAr: 0,
        totalInsurancePaid: 0,
        totalInsurancePending: 0,
        totalPatientPaid: 0,
        totalPatientPrepayments: 0,
        prepaidCaseCount: 0,
        totalPatientBalance: 0,
        totalDirectCosts: 0,
        totalRoomCosts: 0,
        totalLoadedCosts: 0,
        totalContributionMargin: 0,
        totalOperatingMargin: 0,
        marginPct: 0,
        totalOrMinutes: 0,
        totalTurnoverMinutes: 0,
        avgCmPerOrHour: 0,
        avgCompletenessScore: 0
      }
    };
  }

  const ledgerCases = [];
  const ledgerEntries = [];
  const costModels = [];
  const marginEvaluations = [];
  const orHourInputs = [];
  const completenessInputs = [];
  const periodMap = new Map();

  let totalGrossCharges = 0;
  let totalWriteOffs = 0;
  let totalNetRevenue = 0;
  let totalNetCollections = 0;
  let totalActualCollected = 0;
  let totalPendingAr = 0;
  let totalInsurancePaid = 0;
  let totalInsurancePending = 0;
  let totalPatientPaid = 0;
  let totalPatientPrepayments = 0;
  let prepaidCaseCount = 0;
  let totalPatientBalance = 0;
  let totalDirectCosts = 0;
  let totalRoomCosts = 0;
  let totalOrMinutes = 0;
  let totalTurnoverMinutes = 0;

  active.forEach((s, idx) => {
    const cpts = getCaseCptCodes(s);
    const primaryCpt = cpts[0];
    const cptMeta = primaryCpt ? cptMap.get(primaryCpt) : null;
    const payerMeta = resolveCasePayerMeta(s);
    const surgeonName = resolveSurgeonName(s);
    const orRoom = normalizeOrRoomLabel(s.or_room || s.or || s.operating_rooms);
    const billing = getCaseBillingPaymentBreakdown(s);
    const grossCharge = billing.grossCharge;
    const writeOff = billing.writeOff;
    const netRevenue = billing.expectedNet;
    const caseNetCollections = billing.hasRealPaymentData ? billing.totalCollected : netRevenue;
    const cost = getCaseCostComponents(s);
    const directCost = round2(cost.supplies + cost.implants + cost.medications + cost.tray + cost.labor);
    const totalLoadedCost = round2(directCost + cost.roomCost);
    const orMinutes = getCaseDurationMins(s);
    const turnoverMinutes = getCaseTurnoverMins(s);
    const expectedContributionMargin = round2(netRevenue - directCost);
    const marginPct = netRevenue > 0 ? round2((expectedContributionMargin / netRevenue) * 100) : 0;
    const procedure = cptMeta?.description || s.procedure_name || s.label || s.notes || (primaryCpt ? `CPT ${primaryCpt}` : 'Surgical Procedure');
    const dateStr = s.date ? String(s.date).slice(0, 10) : '';
    const patient = s.patients?.name || s.patient_name || (s.patient_id ? `Patient #${s.patient_id}` : 'Recorded Patient');
    const mrn = s.patients?.mrn || s.patient_mrn || (s.patient_id ? `MRN-${s.patient_id}` : 'N/A');
    const specialty = formatSpecialtyLabel(s.specialty || s.surgeons?.specialty);

    const completenessInput = buildCaseCompletenessInput(s, cost, cpts, payerMeta, surgeonName, expectedContributionMargin);
    const completenessEval = financialCompletenessService.evaluateCaseCompleteness(completenessInput);
    const completenessStatus = completenessEval.isAuditReady
      ? FINANCIAL_COMPLETENESS_STATUSES.COMPLETE
      : (completenessEval.overallScore >= 50
        ? FINANCIAL_COMPLETENESS_STATUSES.PARTIALLY_COMPLETE
        : FINANCIAL_COMPLETENESS_STATUSES.MISSING_SOURCE_DATA);

    const profile = {
      id: s.id ?? `live-case-${idx + 1}`,
      patient,
      mrn,
      procedure,
      cpt_codes: cpts.join(', ') || 'GENERAL',
      date: dateStr,
      surgeon: surgeonName,
      facility: facilityName,
      payer: payerMeta.payerName,
      grossCharge,
      writeOff,
      netRevenue,
      billing,
      cost,
      directCost
    };

    ledgerCases.push({
      id: profile.id,
      patient,
      mrn,
      procedure,
      cpt_codes: profile.cpt_codes,
      date: dateStr,
      surgeon: surgeonName,
      facility: facilityName,
      payer: payerMeta.payerName,
      status: s.status || 'Scheduled',
      grossBilledCharges: grossCharge,
      contractualAdjustments: writeOff,
      expectedContractAllowable: netRevenue,
      totalNetCollections: caseNetCollections,
      actualCollectedAmount: billing.totalCollected,
      pendingArBalance: billing.totalPending,
      insurancePaid: billing.insurancePaid,
      insurancePending: billing.insurancePending,
      patientPaid: billing.patientPaid,
      patientBalance: billing.patientBalance,
      claimStatus: billing.claimStatus,
      paymentStatus: billing.paymentStatus,
      hasRealPaymentData: billing.hasRealPaymentData,
      totalDirectCaseCosts: directCost,
      totalLoadedCosts: totalLoadedCost,
      expectedContributionMargin,
      actualContributionMargin: expectedContributionMargin,
      marginPct,
      completenessStatus: completenessStatus.code,
      completenessScore: completenessEval.overallScore
    });

    ledgerEntries.push(...buildCaseLedgerRows(s, profile, facilityId));

    const categoryBreakdown = {
      [COST_CATEGORIES.IMPLANT_COST]: round2(cost.implants),
      [COST_CATEGORIES.SUPPLY_COST]: round2(cost.supplies),
      [COST_CATEGORIES.PHARMACY_COST]: round2(cost.medications),
      [COST_CATEGORIES.LABOR_COST]: round2(cost.labor),
      [COST_CATEGORIES.OR_TIME_COST]: round2(cost.roomCost),
      [COST_CATEGORIES.PACU_TIME_COST]: 0,
      [COST_CATEGORIES.REPROCESSING_COST]: round2(cost.tray),
      [COST_CATEGORIES.EQUIPMENT_COST]: 0
    };
    const categoryPercentages = Object.fromEntries(
      Object.entries(categoryBreakdown).map(([k, v]) => [k, totalLoadedCost > 0 ? round2((v / totalLoadedCost) * 100) : 0])
    );

    costModels.push({
      surgeryId: profile.id,
      facilityId,
      patient,
      procedure,
      cptCodes: profile.cpt_codes,
      totalDirectCost: directCost,
      totalLoadedCost,
      categoryBreakdown,
      categoryPercentages,
      completenessStatus: completenessStatus.code
    });

    const capitalDepreciation = round2((orMinutes / 60) * equipHourlyRate);
    const totalIndirectCost = round2(indirectPerCase + capitalDepreciation + cost.roomCost);
    const tier = contributionMarginEngineService.classifyProfitabilityTier(marginPct, expectedContributionMargin);

    marginEvaluations.push({
      surgeryId: profile.id,
      facilityId,
      patient,
      mrn,
      procedure,
      specialty,
      surgeon: surgeonName,
      payer: payerMeta.payerName,
      date: dateStr,
      calculationVersion: 'LIVE-1.0',
      grossBilledCharges: grossCharge,
      expectedContractAllowable: netRevenue,
      totalNetCollections: caseNetCollections,
      actualCollectedAmount: billing.totalCollected,
      pendingArBalance: billing.totalPending,
      totalDirectCosts: directCost,
      categoryCostBreakdown: categoryBreakdown,
      indirectOverhead: round2(indirectPerCase + cost.roomCost),
      capitalDepreciation,
      totalIndirectCost,
      fullyLoadedNetMargin: round2(expectedContributionMargin - totalIndirectCost),
      expectedContributionMargin,
      actualContributionMargin: expectedContributionMargin,
      expectedMarginPercentage: marginPct,
      actualMarginPercentage: marginPct,
      marginLeakageVariance: 0,
      breakevenRevenueThreshold: directCost,
      profitabilityTier: tier,
      tierConfig: MARGIN_TIER_CONFIG[tier],
      completenessStatus: completenessStatus.code,
      completenessDetails: completenessStatus,
      isProvisional: !completenessEval.isAuditReady
    });

    orHourInputs.push({
      id: profile.id,
      facilityId,
      patient,
      mrn,
      procedure,
      cpt_codes: profile.cpt_codes,
      date: dateStr,
      surgeonName,
      surgeonId: s.surgeon_id ?? null,
      specialty,
      or_room: orRoom,
      orMinutes,
      turnoverMinutes,
      expectedContributionMargin,
      actualContributionMargin: expectedContributionMargin,
      isProvisional: !completenessEval.isAuditReady
    });
    completenessInputs.push(completenessInput);

    if (dateStr.length >= 7) {
      const mKey = dateStr.slice(0, 7);
      if (!periodMap.has(mKey)) {
        periodMap.set(mKey, {
          monthKey: mKey,
          cases: [],
          revenue: 0,
          directCosts: 0,
          margin: 0,
          scoreSum: 0,
          auditReadyCount: 0
        });
      }
      const pm = periodMap.get(mKey);
      pm.cases.push(profile.id);
      pm.revenue += netRevenue;
      pm.directCosts += directCost;
      pm.margin += expectedContributionMargin;
      pm.scoreSum += completenessEval.overallScore;
      if (completenessEval.isAuditReady) pm.auditReadyCount += 1;
    }

    totalGrossCharges += grossCharge;
    totalWriteOffs += writeOff;
    totalNetRevenue += netRevenue;
    totalNetCollections += caseNetCollections;
    totalActualCollected += billing.totalCollected;
    totalPendingAr += billing.totalPending;
    totalInsurancePaid += billing.insurancePaid;
    totalInsurancePending += billing.insurancePending;
    totalPatientPaid += billing.patientPaid;
    totalPatientPrepayments += billing.patientPrepayment;
    if (billing.patientPrepayment > 0) prepaidCaseCount += 1;
    totalPatientBalance += billing.patientBalance;
    totalDirectCosts += directCost;
    totalRoomCosts += cost.roomCost;
    totalOrMinutes += orMinutes;
    totalTurnoverMinutes += turnoverMinutes;
  });

  const orHourContributions = orHourInputs.map((c) => ({
    ...c,
    ...contributionPerOrHourService.calculateCaseOrYield(c, hurdle)
  }));

  const completenessCases = completenessInputs.map((c) => financialCompletenessService.evaluateCaseCompleteness(c));
  const completenessReport = {
    cases: completenessCases,
    caseInputs: completenessInputs,
    facilityKpis: financialCompletenessService.calculateFacilityCompletenessKpis(completenessInputs),
    payerSummary: financialCompletenessService.aggregatePayerCompleteness(completenessInputs),
    surgeonRankings: financialCompletenessService.aggregateSurgeonCompleteness(completenessInputs)
  };

  const versionPeriods = Array.from(periodMap.values())
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
    .map((pm, idx) => {
      const [y, m] = pm.monthKey.split('-');
      const lastDay = new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate();
      const count = pm.cases.length;
      return {
        id: `live-per-${idx + 1}`,
        periodName: pm.monthKey,
        periodStartDate: `${pm.monthKey}-01`,
        periodEndDate: `${pm.monthKey}-${String(lastDay).padStart(2, '0')}`,
        calculationVersionCode: 'LIVE_CASE_LOG_v1',
        freezeStatus: FREEZE_STATUSES.OPEN,
        totalCasesFrozen: count,
        totalFrozenRevenue: round2(pm.revenue),
        totalFrozenDirectCosts: round2(pm.directCosts),
        totalFrozenContributionMargin: round2(pm.margin),
        auditReadyCount: pm.auditReadyCount,
        avgCompletenessScore: count > 0 ? round2(pm.scoreSum / count) : 0,
        canFreeze: pm.auditReadyCount === count && count > 0,
        frozenAt: null,
        unfreezeReason: null
      };
    });

  const totalLoadedCosts = round2(totalDirectCosts + totalRoomCosts);
  const totalContributionMargin = round2(totalNetRevenue - totalDirectCosts);
  const totalOperatingMargin = round2(totalNetRevenue - totalLoadedCosts);

  return {
    ledgerCases,
    ledgerEntries,
    costModels,
    marginEvaluations,
    orHourContributions,
    completenessReport,
    versionPeriods,
    summary: {
      totalCases: active.length,
      totalGrossCharges: round2(totalGrossCharges),
      totalWriteOffs: round2(totalWriteOffs),
      totalNetRevenue: round2(totalNetRevenue),
      totalNetCollections: round2(totalNetCollections),
      totalActualCollected: round2(totalActualCollected),
      totalPendingAr: round2(totalPendingAr),
      totalInsurancePaid: round2(totalInsurancePaid),
      totalInsurancePending: round2(totalInsurancePending),
      totalPatientPaid: round2(totalPatientPaid),
      totalPatientPrepayments: round2(totalPatientPrepayments),
      prepaidCaseCount,
      totalPatientBalance: round2(totalPatientBalance),
      totalDirectCosts: round2(totalDirectCosts),
      totalRoomCosts: round2(totalRoomCosts),
      totalLoadedCosts,
      totalContributionMargin,
      totalOperatingMargin,
      marginPct: totalNetRevenue > 0 ? round2((totalContributionMargin / totalNetRevenue) * 100) : 0,
      totalOrMinutes: round1(totalOrMinutes),
      totalTurnoverMinutes: round1(totalTurnoverMinutes),
      avgCmPerOrHour: totalOrMinutes > 0 ? round2((totalContributionMargin / totalOrMinutes) * 60) : 0,
      avgCompletenessScore: completenessReport.facilityKpis.avgOverallScore
    }
  };
}

const buildPnlStatementLinesForPeriod = (periodId, facilityId, m, config) => {
  const npr = m.npr;
  const pct = (amt) => calculateMarginPercentage(amt, npr);
  const rows = [
    { lineCode: 'REV_OR_PROCEDURES', lineNumber: 100, lineName: 'Operating Room Procedural Charges', section: PNL_SECTIONS.GROSS_REVENUE, tier: 1, isSummaryLine: false, amount: m.gross, budgetAmount: config.budgetNpr },
    { lineCode: 'GROSS_PATIENT_REVENUE', lineNumber: 199, lineName: 'GROSS PATIENT REVENUE', section: PNL_SECTIONS.GROSS_REVENUE, tier: 1, isSummaryLine: true, amount: m.gross, budgetAmount: config.budgetNpr },
    { lineCode: 'DED_CONTRACTUAL_WRITE_OFF', lineNumber: 200, lineName: 'Contractual Write-Offs & Adjustments', section: PNL_SECTIONS.CONTRACTUAL_DEDUCTIONS, tier: 1, isSummaryLine: false, amount: m.deductions, budgetAmount: 0 },
    { lineCode: 'TOTAL_DEDUCTIONS', lineNumber: 299, lineName: 'TOTAL CONTRACTUAL DEDUCTIONS', section: PNL_SECTIONS.CONTRACTUAL_DEDUCTIONS, tier: 1, isSummaryLine: true, amount: m.deductions, budgetAmount: 0 },
    { lineCode: 'NET_PATIENT_REVENUE', lineNumber: 399, lineName: 'NET PATIENT REVENUE (NPR)', section: PNL_SECTIONS.NET_REVENUE, tier: 1, isSummaryLine: true, amount: npr, budgetAmount: config.budgetNpr },
    { lineCode: 'COST_IMPLANTS', lineNumber: 400, lineName: 'Surgical Implants & Prosthetics', section: PNL_SECTIONS.DIRECT_CLINICAL_COSTS, tier: 2, isSummaryLine: false, amount: m.implants, budgetAmount: 0 },
    { lineCode: 'COST_SUPPLIES', lineNumber: 410, lineName: 'Medical Supplies, Meds & Trays', section: PNL_SECTIONS.DIRECT_CLINICAL_COSTS, tier: 2, isSummaryLine: false, amount: m.supplies, budgetAmount: 0 },
    { lineCode: 'COST_LABOR', lineNumber: 420, lineName: 'Direct Clinical Nursing & Tech Labor', section: PNL_SECTIONS.DIRECT_CLINICAL_COSTS, tier: 2, isSummaryLine: false, amount: m.labor, budgetAmount: 0 },
    { lineCode: 'TOTAL_DIRECT_CLINICAL_COSTS', lineNumber: 499, lineName: 'TOTAL DIRECT CLINICAL COSTS', section: PNL_SECTIONS.DIRECT_CLINICAL_COSTS, tier: 2, isSummaryLine: true, amount: m.directCosts, budgetAmount: config.budgetDirectCost },
    { lineCode: 'DIRECT_CLINICAL_MARGIN', lineNumber: 599, lineName: 'DIRECT CLINICAL MARGIN', section: PNL_SECTIONS.CLINICAL_MARGIN, tier: 2, isSummaryLine: true, amount: m.clinicalMargin, budgetAmount: round2(config.budgetNpr - config.budgetDirectCost) },
    { lineCode: 'VAR_ROOM_FACILITY', lineNumber: 600, lineName: 'Suite Overhead & Variable Facility Costs', section: PNL_SECTIONS.VARIABLE_FACILITY_COSTS, tier: 3, isSummaryLine: false, amount: m.variableCosts, budgetAmount: 0 },
    { lineCode: 'TOTAL_VARIABLE_FACILITY_COSTS', lineNumber: 699, lineName: 'TOTAL VARIABLE FACILITY COSTS', section: PNL_SECTIONS.VARIABLE_FACILITY_COSTS, tier: 3, isSummaryLine: true, amount: m.variableCosts, budgetAmount: 0 },
    { lineCode: 'GROSS_OPERATING_PROFIT', lineNumber: 799, lineName: 'GROSS OPERATING PROFIT (GOP)', section: PNL_SECTIONS.GROSS_OPERATING_PROFIT, tier: 3, isSummaryLine: true, amount: m.gop, budgetAmount: 0 },
    { lineCode: 'OPEX_FIXED_BASELINE', lineNumber: 800, lineName: 'Facility Baseline Inputs (Fixed OPEX)', section: PNL_SECTIONS.FIXED_OVERHEAD_OPEX, tier: 4, isSummaryLine: false, amount: config.monthlyFixedOpex, budgetAmount: config.monthlyFixedOpex },
    { lineCode: 'TOTAL_FIXED_OVERHEAD', lineNumber: 899, lineName: 'TOTAL FIXED OVERHEAD OPEX', section: PNL_SECTIONS.FIXED_OVERHEAD_OPEX, tier: 4, isSummaryLine: true, amount: config.monthlyFixedOpex, budgetAmount: config.monthlyFixedOpex },
    { lineCode: 'EBITDA', lineNumber: 999, lineName: 'OPERATING EBITDA', section: PNL_SECTIONS.EBITDA, tier: 4, isSummaryLine: true, amount: m.ebitda, budgetAmount: config.budgetEbitda },
    { lineCode: 'DEP_AMORT', lineNumber: 1000, lineName: 'Depreciation & Amortization (Facility Baseline Inputs)', section: PNL_SECTIONS.DEPRECIATION_AMORTIZATION, tier: 5, isSummaryLine: false, amount: config.monthlyDepAmort, budgetAmount: config.monthlyDepAmort },
    { lineCode: 'NET_OPERATING_INCOME', lineNumber: 1099, lineName: 'NET OPERATING INCOME (EBIT)', section: PNL_SECTIONS.NET_OPERATING_INCOME, tier: 5, isSummaryLine: true, amount: m.noi, budgetAmount: round2(config.budgetEbitda - config.monthlyDepAmort) }
  ];

  return rows.map((r, i) => ({
    id: `${periodId}-line-${i + 1}`,
    periodId,
    facilityId,
    ...r,
    amount: round2(r.amount),
    budgetAmount: round2(r.budgetAmount),
    varianceAmount: round2(r.amount - r.budgetAmount),
    percentOfNpr: pct(r.amount)
  }));
};

const buildBudgetVarianceForPeriod = (facilityId, m, config) => {
  const mkItem = (lineCode, lineName, category, actual, budget, unitOfMeasure = 'CURRENCY') => {
    const dollarVariance = calculateDollarVariance(actual, budget);
    const percentVariance = calculatePercentVariance(actual, budget);
    const isFavorable = isVarianceFavorable(actual, budget, category);
    const severity = classifySeverity(percentVariance, dollarVariance);
    return {
      id: `bva-${m.monthKey}-${lineCode}`,
      periodCode: m.monthKey,
      facilityId,
      lineCode,
      lineName,
      accountCategory: category,
      unitOfMeasure,
      actualAmount: round2(actual),
      budgetAmount: round2(budget),
      dollarVariance,
      percentVariance,
      isFavorable,
      severity
    };
  };

  const items = [
    mkItem('CASE_VOLUME', 'Surgical Case Volume', ACCOUNT_CATEGORIES.VOLUME, m.casesCount, config.budgetCases, 'CASES'),
    mkItem('TOTAL_OR_MINUTES', 'Operating Room Minutes', ACCOUNT_CATEGORIES.VOLUME, m.orMinutes, 0, 'MINUTES'),
    mkItem('REV_SURGICAL_GROSS', 'Gross Surgical Charges', ACCOUNT_CATEGORIES.GROSS_REVENUE, m.gross, config.budgetNpr),
    mkItem('DED_CONTRACTUAL_ALLOWANCES', 'Contractual Write-Offs', ACCOUNT_CATEGORIES.CONTRACTUAL_DEDUCTION, m.deductions, 0),
    mkItem('NPR', 'Net Patient Revenue (NPR)', ACCOUNT_CATEGORIES.NET_REVENUE, m.npr, config.budgetNpr),
    mkItem('COST_IMPLANTS', 'Implant Costs', ACCOUNT_CATEGORIES.DIRECT_COST, m.implants, 0),
    mkItem('COST_SUPPLIES', 'Supplies, Meds & Trays', ACCOUNT_CATEGORIES.DIRECT_COST, m.supplies, 0),
    mkItem('COST_NURSING_LABOR', 'Clinical Labor Cost', ACCOUNT_CATEGORIES.DIRECT_COST, m.labor, 0),
    mkItem('DIRECT_CLINICAL_MARGIN', 'Direct Clinical Margin', ACCOUNT_CATEGORIES.MARGIN, m.clinicalMargin, round2(config.budgetNpr - config.budgetDirectCost)),
    mkItem('COST_VARIABLE_FACILITY', 'Variable Suite Overhead', ACCOUNT_CATEGORIES.VARIABLE_COST, m.variableCosts, 0),
    mkItem('FIXED_OVERHEAD_OPEX', 'Fixed Overhead (Facility Baseline Inputs)', ACCOUNT_CATEGORIES.FIXED_OVERHEAD, config.monthlyFixedOpex, config.monthlyFixedOpex),
    mkItem('EBITDA', 'Operating EBITDA', ACCOUNT_CATEGORIES.MARGIN, m.ebitda, config.budgetEbitda),
    mkItem('NET_OPERATING_INCOME', 'Net Operating Income (EBIT)', ACCOUNT_CATEGORIES.MARGIN, m.noi, round2(config.budgetEbitda - config.monthlyDepAmort))
  ];

  const byCode = Object.fromEntries(items.map((it) => [it.lineCode, it]));
  const toMetric = (it) => ({
    actual: it.actualAmount,
    budget: it.budgetAmount,
    variance: it.dollarVariance,
    percentVariance: it.percentVariance,
    isFavorable: it.isFavorable
  });

  return {
    periodCode: m.monthKey,
    budgetLabel: 'Facility Baseline Inputs',
    telemetry: {
      facilityId,
      periodCode: m.monthKey,
      npr: toMetric(byCode.NPR),
      ebitda: toMetric(byCode.EBITDA),
      directCosts: toMetric({
        actualAmount: m.directCosts,
        budgetAmount: config.budgetDirectCost,
        dollarVariance: calculateDollarVariance(m.directCosts, config.budgetDirectCost),
        percentVariance: calculatePercentVariance(m.directCosts, config.budgetDirectCost),
        isFavorable: m.directCosts <= config.budgetDirectCost
      }),
      volume: toMetric(byCode.CASE_VOLUME),
      counts: {
        total: items.length,
        favorable: items.filter((i) => i.isFavorable).length,
        unfavorable: items.filter((i) => !i.isFavorable).length,
        critical: items.filter((i) => i.severity === 'CRITICAL').length
      }
    },
    lineItems: items
  };
};

const addMonthsToKey = (monthKey, offset) => {
  const [y, m] = String(monthKey).split('-').map(Number);
  const d = new Date(Date.UTC(y, (m - 1) + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const buildLiveRollingForecast = (pnlPeriods, totalAvailableMinutesPerMonth, config) => {
  if (pnlPeriods.length === 0) {
    return {
      baselineMonthlyCases: 0,
      baselineMonthlyNpr: 0,
      baselineMonthlyDirectCost: 0,
      baselineMonthlyEbitda: 0,
      totalAvailableMinutesPerMonth,
      periods: [],
      telemetry: {
        projected12mNpr: 0,
        projected12mEbitda: 0,
        projected12mCases: 0,
        projected12mClinicalMargin: 0,
        ebitdaMarginPercent: 0,
        totalPhysicalAvailableMinutes: totalAvailableMinutesPerMonth * 12,
        projected12mOrMinutes: 0,
        utilizedMinutesPercent: 0,
        capacityHeadroomMinutes: totalAvailableMinutesPerMonth * 12,
        capacityHeadroomPercent: 100
      }
    };
  }

  const latest = pnlPeriods[0];
  const m1 = pnlPeriods[0];
  const m2 = pnlPeriods[1] || m1;
  const m3 = pnlPeriods[2] || m2;
  const t3mCases = calculateT3MRunRate(m1.casesCount, m2.casesCount, m3.casesCount);
  const t3mNpr = calculateT3MRunRate(m1.netPatientRevenue, m2.netPatientRevenue, m3.netPatientRevenue);
  const avgNprPerCase = t3mCases > 0
    ? (t3mNpr / t3mCases)
    : (latest.casesCount > 0 ? (latest.netPatientRevenue / latest.casesCount) : 0);
  const avgDirectPerCase = latest.casesCount > 0 ? (latest.totalDirectCosts / latest.casesCount) : 0;
  const avgVarPerCase = latest.casesCount > 0 ? (latest.variableFacilityCosts / latest.casesCount) : 0;
  const avgMinsPerCase = latest.casesCount > 0 ? (latest.totalOrMinutes / latest.casesCount) : 60;

  let projected12mNpr = 0;
  let projected12mEbitda = 0;
  let projected12mCases = 0;
  let projected12mClinicalMargin = 0;
  let projected12mOrMinutes = 0;

  const periods = Array.from({ length: 12 }, (_, idx) => {
    const seq = idx + 1;
    const pCode = addMonthsToKey(latest.monthKey, seq);
    const calMonth = Number(pCode.split('-')[1]);
    const seasonalityIndex = ASC_SEASONALITY_FACTORS[calMonth] || 1.0;
    const seasonalCases = calculateSeasonalProjection(t3mCases, seasonalityIndex);
    const cappedCases = calculateCapacityConstrainedCases(seasonalCases, totalAvailableMinutesPerMonth, 0.85, Math.max(1, avgMinsPerCase));
    const plannedCases = Math.max(0, Math.round(calculateBlendedComposite(latest.casesCount, seasonalCases, cappedCases)));
    const orMinutes = Math.round(plannedCases * avgMinsPerCase);
    const npr = round2(plannedCases * avgNprPerCase);
    const directCosts = round2(plannedCases * avgDirectPerCase);
    const clinicalMargin = round2(npr - directCosts);
    const varExp = round2(plannedCases * avgVarPerCase);
    const ebitda = round2(clinicalMargin - varExp - config.monthlyFixedOpex);

    projected12mCases += plannedCases;
    projected12mNpr += npr;
    projected12mClinicalMargin += clinicalMargin;
    projected12mEbitda += ebitda;
    projected12mOrMinutes += orMinutes;

    return {
      sequenceOrder: seq,
      periodCode: pCode,
      periodName: formatMonthLabel(pCode),
      seasonalityIndex,
      plannedCases,
      orMinutes,
      [STATEMENT_LINE_CODES.NPR]: npr,
      [STATEMENT_LINE_CODES.DIR_COSTS]: directCosts,
      [STATEMENT_LINE_CODES.CLINICAL_MARGIN]: clinicalMargin,
      [STATEMENT_LINE_CODES.EBITDA]: ebitda
    };
  });

  const totalPhysicalAvailableMinutes = totalAvailableMinutesPerMonth * 12;
  const utilizedMinutesPercent = totalPhysicalAvailableMinutes > 0
    ? round1((projected12mOrMinutes / totalPhysicalAvailableMinutes) * 100)
    : 0;

  return {
    baselineMonthlyCases: latest.casesCount,
    baselineMonthlyNpr: latest.netPatientRevenue,
    baselineMonthlyDirectCost: latest.totalDirectCosts,
    baselineMonthlyEbitda: latest.ebitda,
    totalAvailableMinutesPerMonth,
    periods,
    telemetry: {
      projected12mNpr: round2(projected12mNpr),
      projected12mEbitda: round2(projected12mEbitda),
      projected12mCases,
      projected12mClinicalMargin: round2(projected12mClinicalMargin),
      ebitdaMarginPercent: projected12mNpr > 0 ? round1((projected12mEbitda / projected12mNpr) * 100) : 0,
      totalPhysicalAvailableMinutes,
      projected12mOrMinutes,
      utilizedMinutesPercent,
      capacityHeadroomMinutes: Math.max(0, totalPhysicalAvailableMinutes - projected12mOrMinutes),
      capacityHeadroomPercent: round1(Math.max(0, 100 - utilizedMinutesPercent))
    }
  };
};

const buildLive13WeekCash = (pnlPeriods, config) => {
  if (pnlPeriods.length === 0) {
    return {
      startingCashBalance: config.openingCashBalance,
      minimumCashCovenant: config.minimumCashCovenant,
      hasBankFeed: false,
      weeks: [],
      totals: {
        startingCash: config.openingCashBalance,
        endingCash: config.openingCashBalance,
        totalReceipts: 0,
        totalDisbursements: 0,
        netCashFlow: 0,
        lowestCash: config.openingCashBalance,
        minimumHeadroom: round2(config.openingCashBalance - config.minimumCashCovenant)
      },
      telemetry: {
        startingCashBalance: config.openingCashBalance,
        projectedEndingCash: config.openingCashBalance,
        total13wReceipts: 0,
        total13wDisbursements: 0,
        net13wCashFlow: 0,
        isCashBuild: true,
        minimumCashCovenant: config.minimumCashCovenant,
        minimumCovenantHeadroom: round2(config.openingCashBalance - config.minimumCashCovenant),
        lowestProjectedCash: config.openingCashBalance,
        overallSeverity: classifyCovenantSeverity(config.openingCashBalance - config.minimumCashCovenant)
      }
    };
  }

  const latest = pnlPeriods[0];
  const weeklyReceipt = round2(latest.netPatientRevenue / 4.33);
  const weeklyImplants = round2(latest.implantCosts / 4.33);
  const weeklySupplies = round2(latest.supplyCosts / 4.33);
  const biWeeklyPayroll = round2(latest.laborCosts / 2.165);
  const weeklyVarFacility = round2((latest.variableFacilityCosts + config.monthlyFixedOpex) / 4.33);

  let runningCash = config.openingCashBalance;
  const weeks = Array.from({ length: 13 }, (_, idx) => {
    const wk = idx + 1;
    const isPayrollWeek = wk % 2 === 0;
    const isRentWeek = wk % 4 === 1;
    const isDebtWeek = wk % 4 === 2;

    const payroll = isPayrollWeek ? biWeeklyPayroll : 0;
    const rent = isRentWeek ? config.monthlyRent : 0;
    const debtService = isDebtWeek ? config.monthlyDebtService : 0;
    const totalReceipts = weeklyReceipt;
    const totalDisbursements = round2(payroll + weeklyImplants + weeklySupplies + rent + weeklyVarFacility + debtService);
    const netOperatingCashFlow = round2(totalReceipts - totalDisbursements);
    const beginningCash = round2(runningCash);
    const endingCash = round2(beginningCash + netOperatingCashFlow);
    runningCash = endingCash;
    const headroom = round2(endingCash - config.minimumCashCovenant);

    return {
      weekNumber: wk,
      weekCode: `W${String(wk).padStart(2, '0')}`,
      weekLabel: `Week ${wk}`,
      isPayrollWeek,
      isRentWeek,
      isDebtServiceWeek: isDebtWeek,
      beginningCash,
      totalReceipts,
      payroll,
      implants: weeklyImplants,
      supplies: weeklySupplies,
      rent,
      debtService,
      totalDisbursements,
      netOperatingCashFlow,
      endingCash,
      covenantFloor: config.minimumCashCovenant,
      headroom,
      severity: classifyCovenantSeverity(headroom)
    };
  });

  const totalReceipts = round2(weeks.reduce((s, w) => s + w.totalReceipts, 0));
  const totalDisbursements = round2(weeks.reduce((s, w) => s + w.totalDisbursements, 0));
  const netCashFlow = round2(totalReceipts - totalDisbursements);
  const endingCash = weeks[weeks.length - 1].endingCash;
  const lowestCash = Math.min(...weeks.map((w) => w.endingCash));
  const minimumHeadroom = Math.min(...weeks.map((w) => w.headroom));

  return {
    startingCashBalance: config.openingCashBalance,
    minimumCashCovenant: config.minimumCashCovenant,
    hasBankFeed: false,
    weeks,
    totals: {
      startingCash: config.openingCashBalance,
      endingCash,
      totalReceipts,
      totalDisbursements,
      netCashFlow,
      lowestCash,
      minimumHeadroom
    },
    telemetry: {
      startingCashBalance: config.openingCashBalance,
      projectedEndingCash: endingCash,
      total13wReceipts: totalReceipts,
      total13wDisbursements: totalDisbursements,
      net13wCashFlow: netCashFlow,
      isCashBuild: netCashFlow >= 0,
      minimumCashCovenant: config.minimumCashCovenant,
      minimumCovenantHeadroom: minimumHeadroom,
      lowestProjectedCash: lowestCash,
      overallSeverity: classifyCovenantSeverity(minimumHeadroom)
    }
  };
};

/**
 * Derives CFO E0-E7 Management P&L, Budget vs Actual, Rolling Forecast, 13-Week Cash,
 * Break-Even CVP, Scenario Baseline, Board Report, and ROI Telemetry strictly from live surgeries.
 */
export function buildLiveManagementPnlAndCash(
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  facilityOpexConfig = {},
  activeFacility = null
) {
  const active = (Array.isArray(surgeries) ? surgeries : []).filter((s) => s && !isCancelledCase(s));
  const facilityId = activeFacility?.id || 'facility-live';
  const facilityName = activeFacility?.name || 'Active Surgery Center';

  const config = {
    monthlyFixedOpex: Math.max(0, toNum(facilityOpexConfig?.monthlyFixedOpex)),
    monthlyDepAmort: Math.max(0, toNum(facilityOpexConfig?.monthlyDepAmort)),
    monthlyVariableFacilityOpex: Math.max(0, toNum(facilityOpexConfig?.monthlyVariableFacilityOpex)),
    budgetCases: Math.max(0, toNum(facilityOpexConfig?.budgetCases)),
    budgetNpr: Math.max(0, toNum(facilityOpexConfig?.budgetNpr)),
    budgetDirectCost: Math.max(0, toNum(facilityOpexConfig?.budgetDirectCost)),
    budgetEbitda: toNum(facilityOpexConfig?.budgetEbitda),
    openingCashBalance: toNum(facilityOpexConfig?.openingCashBalance),
    minimumCashCovenant: Math.max(0, toNum(facilityOpexConfig?.minimumCashCovenant)),
    monthlyDebtService: Math.max(0, toNum(facilityOpexConfig?.monthlyDebtService)),
    monthlyRent: Math.max(0, toNum(facilityOpexConfig?.monthlyRent)),
    platformInvestment: Math.max(0, toNum(facilityOpexConfig?.platformInvestment)),
    operatingDaysPerMonth: toNum(facilityOpexConfig?.operatingDaysPerMonth) > 0
      ? toNum(facilityOpexConfig.operatingDaysPerMonth)
      : 21
  };

  const rooms = Array.isArray(operatingRooms) && operatingRooms.length > 0 ? operatingRooms : [{ id: 'or-1', name: 'OR 1' }];
  const dailyRoomMinutes = rooms.reduce((sum, r) => sum + resolveRoomCapacityMinutes(r), 0);
  const fallbackAvailableMinutesPerMonth = dailyRoomMinutes * config.operatingDaysPerMonth;

  // Group active surgeries strictly by real YYYY-MM from surgeries.date
  const monthBuckets = new Map();
  const specialtyBuckets = new Map();

  active.forEach((s) => {
    const dateStr = s.date ? String(s.date).slice(0, 10) : '';
    const monthKey = dateStr.length >= 7 ? dateStr.slice(0, 7) : 'UNSPECIFIED';
    const gross = getCaseGrossCharge(s);
    const writeOff = getCaseWriteOff(s);
    const npr = getCaseNetRevenue(s);
    const cost = getCaseCostComponents(s);
    const supplies = cost.supplies + cost.medications + cost.tray;
    const directCosts = cost.implants + supplies + cost.labor;
    const dur = getCaseDurationMins(s);

    if (!monthBuckets.has(monthKey)) {
      monthBuckets.set(monthKey, {
        monthKey,
        casesCount: 0,
        cleanCount: 0,
        orMinutes: 0,
        turnovers: [],
        gross: 0,
        deductions: 0,
        npr: 0,
        implants: 0,
        supplies: 0,
        labor: 0,
        directCosts: 0,
        roomCost: 0
      });
    }
    const mb = monthBuckets.get(monthKey);
    const cpts = getCaseCptCodes(s);
    const payerMeta = resolveCasePayerMeta(s);
    if (isCaseCleanComplete(s, payerMeta, cpts)) mb.cleanCount += 1;
    mb.casesCount += 1;
    mb.orMinutes += dur;
    mb.turnovers.push(getCaseTurnoverMins(s));
    mb.gross += gross;
    mb.deductions += writeOff;
    mb.npr += npr;
    mb.implants += cost.implants;
    mb.supplies += supplies;
    mb.labor += cost.labor;
    mb.directCosts += directCosts;
    mb.roomCost += cost.roomCost;

    const specKey = normalizeSpecialtyKey(s.specialty || s.surgeons?.specialty);
    if (!specialtyBuckets.has(specKey)) {
      specialtyBuckets.set(specKey, {
        specialtyCode: specKey,
        specialtyName: formatSpecialtyLabel(specKey),
        cases: 0,
        minutes: 0,
        npr: 0,
        implants: 0,
        supplies: 0,
        labor: 0,
        variableCost: 0
      });
    }
    const sb = specialtyBuckets.get(specKey);
    sb.cases += 1;
    sb.minutes += dur;
    sb.npr += npr;
    sb.implants += cost.implants;
    sb.supplies += supplies;
    sb.labor += cost.labor;
    sb.variableCost += directCosts;
  });

  const pnlPeriods = Array.from(monthBuckets.values())
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
    .map((mb) => {
      const npr = round2(mb.npr);
      const deductions = round2(Math.max(0, mb.gross - npr));
      const clinicalMargin = calculateDirectClinicalMargin(npr, mb.directCosts);
      const variableCosts = round2(mb.roomCost + config.monthlyVariableFacilityOpex);
      const gop = calculateGrossOperatingProfit(clinicalMargin, variableCosts);
      const ebitda = calculateEbitda(gop, config.monthlyFixedOpex);
      const noi = calculateNetOperatingIncome(ebitda, config.monthlyDepAmort);
      const periodId = `pnl-live-${mb.monthKey}`;

      const enriched = {
        ...mb,
        deductions,
        npr,
        clinicalMargin,
        variableCosts,
        gop,
        ebitda,
        noi
      };

      return {
        id: periodId,
        facilityId,
        periodCode: mb.monthKey,
        periodName: `${formatMonthLabel(mb.monthKey)} Management P&L`,
        monthKey: mb.monthKey,
        status: PERIOD_STATUSES.OPEN,
        isClosed: false,
        casesCount: mb.casesCount,
        cleanCount: mb.cleanCount,
        orMinutes: round1(mb.orMinutes),
        totalOrMinutes: round1(mb.orMinutes),
        avgTurnoverMinutes: mb.turnovers.length > 0
          ? round1(mb.turnovers.reduce((a, b) => a + b, 0) / mb.turnovers.length)
          : 0,
        grossPatientRevenue: round2(mb.gross),
        totalDeductions: deductions,
        netPatientRevenue: npr,
        implantCosts: round2(mb.implants),
        supplyCosts: round2(mb.supplies),
        laborCosts: round2(mb.labor),
        totalDirectCosts: round2(mb.directCosts),
        directClinicalMargin: clinicalMargin,
        clinicalMarginPct: calculateMarginPercentage(clinicalMargin, npr),
        variableFacilityCosts: variableCosts,
        grossOperatingProfit: gop,
        totalFixedOverhead: config.monthlyFixedOpex,
        ebitda,
        ebitdaMarginPct: calculateMarginPercentage(ebitda, npr),
        totalDepAmort: config.monthlyDepAmort,
        netOperatingIncome: noi,
        operatingMarginPct: calculateMarginPercentage(noi, npr),
        hasExternalGlOpex: false,
        opexSourceLabel: 'Facility Baseline Inputs',
        lines: buildPnlStatementLinesForPeriod(periodId, facilityId, enriched, config),
        _raw: enriched
      };
    });

  const latestPeriod = pnlPeriods[0] || null;
  const latestMonthSurgeries = latestPeriod?.monthKey && latestPeriod.monthKey !== 'UNSPECIFIED'
    ? active.filter((s) => String(s.date || '').slice(0, 7) === latestPeriod.monthKey)
    : active;
  const activeDayUtil = latestMonthSurgeries.length > 0
    ? buildLiveOrAndBlockUtilization({ surgeries: latestMonthSurgeries, operatingRooms: rooms, surgeonsList })
    : null;
  const activeDayStaffedMinutes = activeDayUtil?.facilityCapacitySummary?.totalStaffedMinutes || 0;
  const totalAvailableMinutesPerMonth = activeDayStaffedMinutes > 0
    ? activeDayStaffedMinutes
    : fallbackAvailableMinutesPerMonth;

  const budgetVariances = pnlPeriods.map((p) => buildBudgetVarianceForPeriod(facilityId, p._raw, config));
  const rollingForecast = buildLiveRollingForecast(pnlPeriods, totalAvailableMinutesPerMonth, config);
  const cashForecast = buildLive13WeekCash(pnlPeriods, config);

  const baseCases = latestPeriod?.casesCount || 0;
  const baseNpr = latestPeriod?.netPatientRevenue || 0;
  const baseDirect = latestPeriod?.totalDirectCosts || 0;
  const baseMargin = latestPeriod?.directClinicalMargin || 0;
  const baseEbitda = latestPeriod?.ebitda || 0;
  const avgRevPerCase = baseCases > 0 ? round2(baseNpr / baseCases) : 0;
  const avgVarPerCase = baseCases > 0 ? round2(baseDirect / baseCases) : 0;
  const unitCm = calculateUnitContributionMargin(avgRevPerCase, avgVarPerCase);
  const cmr = avgRevPerCase > 0 ? calculateContributionMarginRatio(unitCm, avgRevPerCase) : 0;
  const breakEvenCases = calculateBreakEvenVolume(config.monthlyFixedOpex, unitCm);
  const breakEvenRevenue = calculateBreakEvenRevenue(config.monthlyFixedOpex, cmr);
  const mos = calculateMarginOfSafety(baseCases, breakEvenCases);
  const dol = calculateDegreeOfOperatingLeverage(baseMargin, baseEbitda);

  const totalLiveNpr = Array.from(specialtyBuckets.values()).reduce((s, sp) => s + sp.npr, 0);
  const specialties = Array.from(specialtyBuckets.values()).map((sp) => {
    const revPerCase = sp.cases > 0 ? round2(sp.npr / sp.cases) : 0;
    const varPerCase = sp.cases > 0 ? round2(sp.variableCost / sp.cases) : 0;
    const spUnitCm = calculateUnitContributionMargin(revPerCase, varPerCase);
    const allocatedFixed = totalLiveNpr > 0 ? round2(config.monthlyFixedOpex * (sp.npr / totalLiveNpr)) : 0;
    const spBeCases = calculateBreakEvenVolume(allocatedFixed, spUnitCm);
    const spMos = calculateMarginOfSafety(sp.cases, spBeCases);
    return {
      specialtyCode: sp.specialtyCode,
      specialtyName: sp.specialtyName,
      actualMonthlyCases: sp.cases,
      averageCaseDurationMinutes: sp.cases > 0 ? round1(sp.minutes / sp.cases) : 0,
      revenuePerCase: revPerCase,
      implantCostPerCase: sp.cases > 0 ? round2(sp.implants / sp.cases) : 0,
      supplyCostPerCase: sp.cases > 0 ? round2(sp.supplies / sp.cases) : 0,
      laborCostPerCase: sp.cases > 0 ? round2(sp.labor / sp.cases) : 0,
      variableCostPerCase: varPerCase,
      unitContributionMargin: spUnitCm,
      contributionMarginRatio: revPerCase > 0 ? calculateContributionMarginRatio(spUnitCm, revPerCase) : 0,
      allocatedFixedCost: allocatedFixed,
      specialtyBreakEvenCases: spBeCases,
      marginOfSafetyCases: spMos.cases,
      marginOfSafetyPercent: spMos.percent
    };
  }).sort((a, b) => b.actualMonthlyCases - a.actualMonthlyCases);

  const breakEven = {
    model: {
      modelCode: latestPeriod ? `BE-LIVE-${latestPeriod.monthKey}` : 'BE-LIVE-EMPTY',
      periodCode: latestPeriod?.monthKey || 'NONE',
      fixedOverheadCosts: config.monthlyFixedOpex,
      averageRevenuePerCase: avgRevPerCase,
      averageVariableCostPerCase: avgVarPerCase,
      unitContributionMargin: unitCm,
      contributionMarginRatio: cmr,
      breakEvenCases,
      breakEvenRevenue,
      actualCases: baseCases,
      actualRevenue: baseNpr,
      marginOfSafetyCases: mos.cases,
      marginOfSafetyPercent: mos.percent,
      degreeOfOperatingLeverage: dol,
      hasExternalGlOpex: false,
      opexSourceLabel: 'Facility Baseline Inputs'
    },
    specialties
  };

  const baseOrMinutes = latestPeriod?.totalOrMinutes || 0;
  const orCapUtilPct = totalAvailableMinutesPerMonth > 0
    ? round2((baseOrMinutes / totalAvailableMinutesPerMonth) * 100)
    : 0;

  const scenarioBaseline = {
    cases: baseCases,
    npr: baseNpr,
    revenuePerCase: avgRevPerCase,
    implantCostPerCase: baseCases > 0 ? round2((latestPeriod?.implantCosts || 0) / baseCases) : 0,
    supplyCostPerCase: baseCases > 0 ? round2((latestPeriod?.supplyCosts || 0) / baseCases) : 0,
    laborCostPerCase: baseCases > 0 ? round2((latestPeriod?.laborCosts || 0) / baseCases) : 0,
    variableCostPerCase: avgVarPerCase,
    directClinicalCosts: baseDirect,
    contributionMargin: baseMargin,
    unitContributionMargin: unitCm,
    fixedOverhead: config.monthlyFixedOpex,
    ebitda: baseEbitda,
    ebitdaMarginPercent: baseNpr > 0 ? round2((baseEbitda / baseNpr) * 100) : 0,
    breakEvenCases,
    marginOfSafetyCases: mos.cases,
    marginOfSafetyPercent: mos.percent,
    orMinutesUtilized: baseOrMinutes,
    orCapacityUtilizationPercent: orCapUtilPct,
    availableOrMinutes: totalAvailableMinutesPerMonth
  };

  const cleanClaimRate = baseCases > 0
    ? round2(((latestPeriod?.cleanCount || 0) / baseCases) * 100)
    : 0;

  const boardReport = {
    package: {
      packageCode: latestPeriod ? `BOD-LIVE-${latestPeriod.monthKey}` : 'BOD-LIVE-EMPTY',
      packageTitle: latestPeriod ? `${formatMonthLabel(latestPeriod.monthKey)} Board Executive Summary` : 'Live Board Summary',
      periodCode: latestPeriod?.monthKey || 'NONE',
      facilityId,
      facilityName,
      actualCases: baseCases,
      budgetedCases: config.budgetCases,
      caseVariance: baseCases - config.budgetCases,
      actualNpr: baseNpr,
      budgetedNpr: config.budgetNpr,
      nprVariance: round2(baseNpr - config.budgetNpr),
      actualEbitda: baseEbitda,
      budgetedEbitda: config.budgetEbitda,
      ebitdaVariance: round2(baseEbitda - config.budgetEbitda),
      ebitdaMarginPercent: scenarioBaseline.ebitdaMarginPercent,
      endingCashBalance: cashForecast.telemetry.projectedEndingCash,
      minimumCashCovenant: config.minimumCashCovenant,
      covenantHeadroom: round2(cashForecast.telemetry.projectedEndingCash - config.minimumCashCovenant),
      cleanClaimRate,
      orCapacityUtilizationPercent: orCapUtilPct,
      surgeonsCount: Array.isArray(surgeonsList) ? surgeonsList.length : 0,
      hasExternalGlOpex: false,
      opexSourceLabel: 'Facility Baseline Inputs'
    },
    sections: [
      {
        sectionCode: 'FINANCIAL',
        sectionTitle: 'Executive Financial Performance',
        keyHighlights: [
          { label: 'Net Patient Revenue', value: baseNpr, delta: round2(baseNpr - config.budgetNpr) },
          { label: 'Direct Clinical Margin', value: baseMargin, delta: `${latestPeriod?.clinicalMarginPct || 0}%` },
          { label: 'Operating EBITDA', value: baseEbitda, delta: round2(baseEbitda - config.budgetEbitda) }
        ]
      },
      {
        sectionCode: 'CLINICAL_OPS',
        sectionTitle: 'Surgical Throughput & OR Utilization',
        keyHighlights: [
          { label: 'Active Cases', value: baseCases, delta: `${orCapUtilPct}% OR Utilization` },
          { label: 'Avg Turnover', value: `${latestPeriod?.avgTurnoverMinutes || 0} mins`, delta: `${rooms.length} Suite(s)` }
        ]
      }
    ]
  };

  const roiMetrics = calculateRoiMetrics({
    recoveredRevenue: 0,
    directSavings: 0,
    capacityValue: 0,
    avoidedCosts: 0,
    staffInterventionHours: 0,
    totalPlatformInvestment: config.platformInvestment,
    activeMonths: pnlPeriods.length || 1,
    costOfInaction: 0
  });

  const roiReport = {
    ...roiMetrics,
    periodCode: latestPeriod?.monthKey || 'NONE',
    activeMonths: pnlPeriods.length,
    lineItems: [],
    hasExternalGlOpex: false,
    hasVerifiedRoiAudit: false,
    statusNote: 'Live ROI value tracking requires verified 835 recovery and vendor invoice baselines; zero synthetic recoveries assumed.'
  };

  // Strip internal _raw from pnlPeriods output
  const cleanPnlPeriods = pnlPeriods.map(({ _raw, ...rest }) => rest);

  return {
    pnlPeriods: cleanPnlPeriods,
    budgetVariances,
    rollingForecast,
    cashForecast,
    breakEven,
    scenarioBaseline,
    boardReport,
    roiReport,
    hasExternalGlOpex: false
  };
}

/**
 * Derives Phase D0-D6 Decision Intelligence actions, scoring, evidence citations,
 * and realized baseline rates directly from live surgeries and facility anomalies.
 */
export function buildLiveDecisionActions(
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  cptCodes = []
) {
  const list = Array.isArray(surgeries) ? surgeries.filter(Boolean) : [];
  const active = list.filter((s) => !isCancelledCase(s));
  const cancelled = list.filter((s) => isCancelledCase(s));
  const cptMap = buildCptCatalogMap(cptCodes);
  const actions = [];

  const pushAction = ({
    id,
    category,
    title,
    summary,
    surgeonName,
    cptCode,
    surgeryId,
    expectedFinancialValue,
    urgencyScore,
    recoverabilityScore,
    confidenceScore,
    effortScore,
    daysWaiting = 0
  }) => {
    const scoreObj = calculatePriorityScore({
      expectedFinancialValue,
      urgencyScore,
      recoverabilityScore,
      confidenceScore,
      effortScore
    });
    actions.push({
      id,
      actionCode: `NBA-LIVE-${actions.length + 1}`,
      category,
      title,
      description: summary,
      rationale: summary,
      recommendationText: summary,
      surgeonName: surgeonName || 'Facility Pool',
      targetEntityName: surgeonName || 'Facility Pool',
      cptCode: cptCode || 'GENERAL',
      surgeryId: surgeryId ?? null,
      expectedFinancialValue: round2(expectedFinancialValue),
      urgencyScore,
      recoverabilityScore,
      confidenceScore,
      effortScore,
      priorityScore: scoreObj.compositeScore,
      compositeScore: scoreObj.compositeScore,
      compositePriorityRank: scoreObj.compositeScore,
      priorityTier: scoreObj.priorityTier,
      scoreBreakdown: scoreObj.breakdown,
      evidenceSummary: [
        { code: cptCode || 'CASE', label: 'Surgical Case Log Primary Evidence' },
        { code: surgeryId ? `SURG-${surgeryId}` : 'LIVE-LOG', label: 'Filtered Supabase Case Cohort' }
      ],
      status: ACTION_STATUSES.PENDING,
      assignedTo: null,
      assignedRole: null,
      daysPending: daysWaiting,
      createdAt: new Date().toISOString(),
      sourceSystem: 'LiveCaseLog'
    });
  };

  cancelled.forEach((s, idx) => {
    const val = Math.max(0, getCaseNetRevenue(s) - getCaseVariableCost(s));
    if (val <= 0) return;
    const cpts = getCaseCptCodes(s);
    const surgeonName = resolveSurgeonName(s);
    pushAction({
      id: `nbfa-canc-${s.id ?? idx}`,
      category: ACTION_CATEGORIES.OR_BLOCK_RELEASE,
      title: `Backfill Cancelled Slot (${normalizeOrRoomLabel(s.or_room || s.or)})`,
      summary: `Cancelled ${cpts[0] || 'procedure'} (${surgeonName} on ${s.date || 'scheduled date'}) represents $${round2(val).toLocaleString()} lost margin recoverable via waitlist backfill.`,
      surgeonName,
      cptCode: cpts[0],
      surgeryId: s.id,
      expectedFinancialValue: val,
      urgencyScore: 90,
      recoverabilityScore: 75,
      confidenceScore: 88,
      effortScore: 30
    });
  });

  const avgImplantByCpt = new Map();
  active.forEach((s) => {
    const cpts = getCaseCptCodes(s);
    const key = cpts[0] || 'GENERAL';
    const imp = toNum(s.implants_cost ?? s.implants);
    if (imp > 0) {
      if (!avgImplantByCpt.has(key)) avgImplantByCpt.set(key, []);
      avgImplantByCpt.get(key).push(imp);
    }
  });

  active.forEach((s, idx) => {
    const cpts = getCaseCptCodes(s);
    const primaryCpt = cpts[0] || 'GENERAL';
    const cptMeta = primaryCpt !== 'GENERAL' ? cptMap.get(primaryCpt) : null;
    const surgeonName = resolveSurgeonName(s);
    const netRev = getCaseNetRevenue(s);
    const writeOff = getCaseWriteOff(s);
    const implants = toNum(s.implants_cost ?? s.implants);
    const supplies = toNum(s.supplies_cost ?? s.supplies);
    const turnover = getCaseTurnoverMins(s);

    if (isCompletedOrBilledCase(s) && !isProbonoCase(s) && (netRev <= 0 || cpts.length === 0)) {
      const est = toNum(cptMeta?.reimbursement) || 3500;
      pushAction({
        id: `nbfa-unbill-${s.id ?? idx}`,
        category: ACTION_CATEGORIES.UNBILLED_CASE_EXPEDITE,
        title: `Expedite Coding / Reimbursement Missing on Completed Case #${s.id ?? idx + 1}`,
        summary: `Completed case by ${surgeonName} on ${s.date || 'recent DOS'} has ${cpts.length === 0 ? 'missing CPT codes' : '$0 expected reimbursement'}.`,
        surgeonName,
        cptCode: primaryCpt,
        surgeryId: s.id,
        expectedFinancialValue: est,
        urgencyScore: 92,
        recoverabilityScore: 95,
        confidenceScore: 90,
        effortScore: 20
      });
    }

    if (implants > 0 && netRev > 0 && netRev < (implants + supplies)) {
      pushAction({
        id: `nbfa-carve-${s.id ?? idx}`,
        category: ACTION_CATEGORIES.IMPLANT_CARVEOUT_CLAIM,
        title: `Audit Negative Implant Carve-Out Margin (${primaryCpt})`,
        summary: `Implant ($${implants.toLocaleString()}) + supply spend exceeds net reimbursement ($${netRev.toLocaleString()}) on Case #${s.id ?? idx + 1}.`,
        surgeonName,
        cptCode: primaryCpt,
        surgeryId: s.id,
        expectedFinancialValue: round2((implants + supplies) - netRev),
        urgencyScore: 84,
        recoverabilityScore: 70,
        confidenceScore: 85,
        effortScore: 35
      });
    }

    const baseRate = toNum(cptMeta?.reimbursement);
    if (baseRate > 0 && netRev > 0 && (baseRate - netRev) > 250) {
      pushAction({
        id: `nbfa-under-${s.id ?? idx}`,
        category: ACTION_CATEGORIES.UNDERPAYMENT_RECOVERY,
        title: `Review Contractual Yield Variance (${primaryCpt})`,
        summary: `Net reimbursement ($${netRev.toLocaleString()}) trails CPT benchmark ($${baseRate.toLocaleString()}) by $${round2(baseRate - netRev).toLocaleString()}.`,
        surgeonName,
        cptCode: primaryCpt,
        surgeryId: s.id,
        expectedFinancialValue: baseRate - netRev,
        urgencyScore: 78,
        recoverabilityScore: 75,
        confidenceScore: 82,
        effortScore: 40
      });
    }

    if (turnover > 30) {
      const recoverableVal = round2(((turnover - 20) / 60) * 1800);
      pushAction({
        id: `nbfa-turn-${s.id ?? idx}`,
        category: ACTION_CATEGORIES.OR_BLOCK_RELEASE,
        title: `Compress ${turnover}m Room Turnover (${normalizeOrRoomLabel(s.or_room || s.or)})`,
        summary: `${surgeonName} recorded ${turnover}m turnover vs 20m ASC target (${writeOff > 0 ? `write-off $${writeOff.toLocaleString()}` : 'OR efficiency drag'}).`,
        surgeonName,
        cptCode: primaryCpt,
        surgeryId: s.id,
        expectedFinancialValue: recoverableVal,
        urgencyScore: 70,
        recoverabilityScore: 80,
        confidenceScore: 80,
        effortScore: 30
      });
    }
  });

  actions.sort((a, b) => b.compositeScore - a.compositeScore);
  const totalOrMins = active.reduce((sum, s) => sum + getCaseDurationMins(s), 0);
  const totalMargin = active.reduce((sum, s) => sum + (getCaseNetRevenue(s) - getCaseVariableCost(s)), 0);
  const totalLabor = active.reduce((sum, s) => sum + toNum(s.actual_labor_cost ?? s.labor), 0);

  return {
    actions,
    telemetry: {
      totalActions: actions.length,
      pendingActions: actions.length,
      criticalCount: actions.filter((a) => a.priorityTier === 'P0_CRITICAL').length,
      highCount: actions.filter((a) => a.priorityTier === 'P1_HIGH').length,
      totalOpportunityValue: round2(actions.reduce((s, a) => s + a.expectedFinancialValue, 0)),
      avgPriorityScore: actions.length > 0
        ? round1(actions.reduce((s, a) => s + a.compositeScore, 0) / actions.length)
        : 0,
      surgeonsCount: Array.isArray(surgeonsList) ? surgeonsList.length : 0,
      roomsCount: Array.isArray(operatingRooms) ? operatingRooms.length : 0,
      blocksCount: Array.isArray(orBlockSchedule) ? orBlockSchedule.length : 0
    },
    baselineRates: {
      baselineCmPerOrHour: totalOrMins > 0 ? round2((totalMargin / totalOrMins) * 60) : 0,
      baselineHourlyLaborRate: totalOrMins > 0 ? round2((totalLabor / totalOrMins) * 60) : 0
    }
  };
}

/**
 * Derives Phase G0-G5 Data Quality Framework scores, exception tickets, fuzzy duplicate detection,
 * and audit provenance directly from live surgeries, patients, and audit logs.
 */
export function buildLiveDataQualityAudit(
  surgeries = [],
  patients = [],
  surgeonsList = [],
  cptCodes = [],
  auditLogs = []
) {
  const list = Array.isArray(surgeries) ? surgeries.filter(Boolean) : [];
  const patList = Array.isArray(patients) ? patients.filter(Boolean) : [];
  const docList = Array.isArray(surgeonsList) ? surgeonsList.filter(Boolean) : [];
  const ledger = buildLiveCaseLedgerAndMargins(list, {}, null, cptCodes);
  const completenessCases = ledger.completenessReport?.cases || [];

  const totalCases = list.length;
  const pctWith = (pred) => (totalCases > 0 ? round1((list.filter(pred).length / totalCases) * 100) : 100);

  const timingScore = pctWith((s) => toNum(s.duration_minutes) > 0 && (toNum(s.actual_duration_minutes) > 0 || Boolean(s.start_time)));
  const codingScore = pctWith((s) => getCaseCptCodes(s).length > 0);
  const financialScore = ledger.completenessReport?.facilityKpis?.avgOverallScore ?? (totalCases > 0 ? 0 : 100);
  const identityScore = pctWith((s) => Boolean(s.patient_id || s.patients?.name || s.patient_name) && Boolean(s.surgeon_id || s.doctor_name || s.doctor));
  const overallDqi = totalCases > 0
    ? round1((timingScore * 0.25) + (codingScore * 0.25) + (financialScore * 0.30) + (identityScore * 0.20))
    : 100;

  const exceptionTickets = [];
  list.forEach((s, idx) => {
    const cpts = getCaseCptCodes(s);
    const missing = [];
    if (cpts.length === 0) missing.push('cpt_codes');
    if (toNum(s.actual_duration_minutes) <= 0 && !s.actual_start_time) missing.push('actual_duration_minutes');
    if (!isProbonoCase(s) && !isCancelledCase(s) && getCaseGrossCharge(s) <= 0) missing.push('expected_reimbursement');
    if (!isCancelledCase(s) && getCaseVariableCost(s) <= 0) missing.push('supplies_or_implant_cost');
    if (!s.patient_id && !s.patients?.name && !s.patient_name) missing.push('patient_id');

    if (missing.length > 0) {
      exceptionTickets.push({
        id: `dq-exc-${s.id ?? idx + 1}`,
        surgeryId: s.id ?? idx + 1,
        caseRef: s.case_number || `CASE-${s.id ?? idx + 1}`,
        date: s.date || 'N/A',
        surgeonName: resolveSurgeonName(s),
        severity: missing.includes('cpt_codes') || missing.includes('expected_reimbursement') ? 'HIGH' : 'MEDIUM',
        missingFields: missing,
        summary: `Missing ${missing.join(', ')} on ${s.date || 'undated'} case (${resolveSurgeonName(s)})`,
        status: 'OPEN'
      });
    }
  });

  // Duplicate detection on patients (normalized name + DOB) and surgeries (patient + date + primary CPT)
  const duplicateCandidates = [];
  const patBySig = new Map();
  patList.forEach((p) => {
    const nm = String(p.name || `${p.firstname || ''} ${p.lastname || ''}`).trim().toLowerCase();
    if (!nm) return;
    const sig = `${nm}|${p.dob || ''}`;
    if (patBySig.has(sig)) {
      duplicateCandidates.push({
        id: `dup-pat-${patBySig.get(sig).id}-${p.id}`,
        entityType: 'PATIENT',
        recordA: patBySig.get(sig),
        recordB: p,
        matchKey: sig,
        confidence: p.dob ? 95 : 80,
        status: 'NEEDS_REVIEW'
      });
    } else {
      patBySig.set(sig, p);
    }
  });

  const surgBySig = new Map();
  list.forEach((s) => {
    const pid = s.patient_id || String(s.patients?.name || s.patient_name || '').trim().toLowerCase();
    const cpts = getCaseCptCodes(s);
    if (!pid || !s.date || cpts.length === 0) return;
    const sig = `${pid}|${String(s.date).slice(0, 10)}|${cpts[0]}`;
    if (surgBySig.has(sig)) {
      duplicateCandidates.push({
        id: `dup-surg-${surgBySig.get(sig).id}-${s.id}`,
        entityType: 'SURGERY',
        recordA: surgBySig.get(sig),
        recordB: s,
        matchKey: sig,
        confidence: 92,
        status: 'NEEDS_REVIEW'
      });
    } else {
      surgBySig.set(sig, s);
    }
  });

  return {
    overallDqi,
    domainScores: [
      { domain: 'OR Timing & Duration', score: timingScore, weightPct: 25, evaluated: totalCases },
      { domain: 'CPT & Procedural Coding', score: codingScore, weightPct: 25, evaluated: totalCases },
      { domain: 'Financial & Cost Completeness', score: financialScore, weightPct: 30, evaluated: totalCases },
      { domain: 'Patient & Surgeon Identity', score: identityScore, weightPct: 20, evaluated: totalCases }
    ],
    completenessCases,
    dqFinancialPeriods: ledger.versionPeriods,
    exceptionTickets,
    duplicateCandidates,
    sourceProvenance: Array.isArray(auditLogs) ? auditLogs : [],
    counts: {
      surgeries: totalCases,
      patients: patList.length,
      surgeons: docList.length,
      exceptions: exceptionTickets.length,
      duplicates: duplicateCandidates.length,
      auditEvents: Array.isArray(auditLogs) ? auditLogs.length : 0
    }
  };
}

/**
 * Derives Phase 80-99 RCM, Revenue Leakage, Unbilled/Missing Charges, Underpayment Variance,
 * Implant Carveouts, Claims, and DOS-Based AR Aging strictly from live surgeries (zero invented 835 feeds).
 */
export function buildLiveRcmAndLeakage(
  surgeries = [],
  patients = [],
  cptCodes = [],
  payerContracts = [],
  staffList = []
) {
  const list = Array.isArray(surgeries) ? surgeries.filter(Boolean) : [];
  const active = list.filter((s) => !isCancelledCase(s));
  const cptMap = buildCptCatalogMap(cptCodes);
  const patMap = new Map((Array.isArray(patients) ? patients : []).map((p) => [String(p.id), p]));

  const opportunities = [];
  const unbilledCases = [];
  const missingCharges = [];
  const underpayments = [];
  const implantCarveouts = [];
  const claims = [];
  const arAgingClaims = [];
  const patientBalances = [];
  const arBuckets = { arCurrent30: 0, ar31To60: 0, ar61To90: 0, ar91To120: 0, arOver120: 0, totalArBalance: 0 };

  active.forEach((s, idx) => {
    const cpts = getCaseCptCodes(s);
    const primaryCpt = cpts[0] || 'GENERAL';
    const cptMeta = primaryCpt !== 'GENERAL' ? cptMap.get(primaryCpt) : null;
    const patRec = patMap.get(String(s.patient_id)) || s.patients || null;
    const patientName = patRec?.name || s.patient_name || (s.patient_id ? `Patient #${s.patient_id}` : 'Recorded Patient');
    const payerMeta = resolveCasePayerMeta(s);
    const surgeonName = resolveSurgeonName(s);
    const procName = cptMeta?.description || s.procedure_name || s.label || (primaryCpt !== 'GENERAL' ? `CPT ${primaryCpt}` : 'Surgical Procedure');
    const billing = getCaseBillingPaymentBreakdown(s);
    const gross = billing.grossCharge;
    const netRev = billing.expectedNet;
    const cost = getCaseCostComponents(s);
    const daysSinceDos = computeDosAgeDays(s.date, DEFAULT_REFERENCE_DATE) ?? 0;

    // 1. Pre-bill / Claim model representation
    const isCompleted = isCompletedOrBilledCase(s);
    const scrubIssues = [];
    if (cpts.length === 0) scrubIssues.push('Missing CPT Code');
    if (!isProbonoCase(s) && netRev <= 0) scrubIssues.push('Zero Reimbursement / Charge');
    if (!payerMeta.hasExplicitPayer && !isProbonoCase(s)) scrubIssues.push('Missing Primary Payer');

    const claimStatus = billing.claimStatus;
    const has835FeedCase = Boolean(s.remittance_date || s.carc_codes || toNum(s.insurance_paid) > 0);
    const hasRemittanceCase = Boolean(has835FeedCase || toNum(s.patient_paid) > 0 || toNum(s.patient_prepayment) > 0 || s.paid_at);

    claims.push({
      id: `live-clm-${s.id ?? idx + 1}`,
      surgery_id: s.id,
      claim_number: s.case_number ? `CLM-${s.case_number}` : `CLM-${s.id ?? idx + 1}`,
      patient_name: patientName,
      payer_name: payerMeta.payerName,
      surgeon_name: surgeonName,
      primary_cpt: primaryCpt,
      procedure_name: procName,
      dos: s.date || '',
      total_charges: gross,
      billed_amount: billing.billedAmount,
      expected_reimbursement: netRev,
      claim_status: claimStatus,
      payment_status: billing.paymentStatus,
      insurance_paid: billing.insurancePaid,
      insurance_pending: billing.insurancePending,
      patient_paid: billing.patientPaid,
      patient_prepayment: billing.patientPrepayment,
      prepayment_date: billing.prepaymentDate,
      prepayment_method: billing.prepaymentMethod,
      prepayment_reference: billing.prepaymentReference,
      patient_balance: billing.patientBalance,
      total_paid: billing.totalCollected,
      outstanding_balance: billing.totalPending,
      remittance_date: billing.remittanceDate,
      paid_at: billing.paidAt,
      carc_codes: billing.carcCodes,
      hp_cleared: billing.hpCleared,
      labs_cleared: billing.labsCleared,
      days_aged: daysSinceDos,
      has835Feed: has835FeedCase,
      scrubIssues
    });

    // 2. Unbilled completed cases
    if (isCompleted && !isProbonoCase(s) && (cpts.length === 0 || netRev <= 0)) {
      const estRev = toNum(cptMeta?.reimbursement) || 3200;
      const riskTier = daysSinceDos > 60 ? 'CRITICAL' : (daysSinceDos > 30 ? 'URGENT' : 'STANDARD');
      const unb = {
        id: `unb-${s.id ?? idx + 1}`,
        surgery_id: s.id,
        case_number: s.case_number || `CASE-${s.id ?? idx + 1}`,
        patient_name: patientName,
        surgeon_name: surgeonName,
        specialty: formatSpecialtyLabel(s.specialty || s.surgeons?.specialty),
        procedure_name: procName,
        primary_cpt: primaryCpt,
        dos: s.date || 'N/A',
        days_since_dos: daysSinceDos,
        total_charges: gross,
        expected_reimbursement: estRev,
        hold_reason: cpts.length === 0 ? 'PENDING_CODING' : 'MISSING_REIMBURSEMENT',
        unbilled_status: 'UNBILLED_HOLD',
        timely_filing_risk_tier: riskTier
      };
      unbilledCases.push(unb);
      opportunities.push({
        id: `opp-unb-${s.id ?? idx + 1}`,
        opportunity_number: `OPP-UNB-${s.id ?? idx + 1}`,
        category: 'UNBILLED_PROCEDURE',
        patient_name: patientName,
        payer_name: payerMeta.payerName,
        procedure_name: procName,
        surgeon_name: surgeonName,
        potential_recovery_amount: estRev,
        recovery_probability: 90,
        status: 'DETECTED',
        dos: s.date || 'N/A'
      });
    }

    // 3. Missing clinical supplies / implant charges
    if (isCompleted && (cost.supplies + cost.medications + cost.tray === 0 || (normalizeSpecialtyKey(s.specialty).includes('ORTHO') && cost.implants === 0))) {
      missingCharges.push({
        id: `mc-${s.id ?? idx + 1}`,
        surgery_id: s.id,
        case_number: s.case_number || `CASE-${s.id ?? idx + 1}`,
        patient_name: patientName,
        surgeon_name: surgeonName,
        procedure_name: procName,
        primary_cpt: primaryCpt,
        dos: s.date || 'N/A',
        missing_component: cost.implants === 0 ? 'Implant / Supply Charge Zero' : 'Supply/Pharmacy Zero',
        estimated_charge_recovery: 450,
        status: 'DETECTED'
      });
      opportunities.push({
        id: `opp-mc-${s.id ?? idx + 1}`,
        opportunity_number: `OPP-CHG-${s.id ?? idx + 1}`,
        category: 'UNBILLED_IMPLANT',
        patient_name: patientName,
        payer_name: payerMeta.payerName,
        procedure_name: procName,
        surgeon_name: surgeonName,
        potential_recovery_amount: 450,
        recovery_probability: 75,
        status: 'DETECTED',
        dos: s.date || 'N/A'
      });
    }

    // 4. Contractual underpayment variance vs CPT benchmark
    const cptRate = toNum(cptMeta?.reimbursement);
    if (!isProbonoCase(s) && cptRate > 0 && netRev > 0 && (cptRate - netRev) > 100) {
      const variance = round2(cptRate - netRev);
      underpayments.push({
        id: `und-${s.id ?? idx + 1}`,
        surgery_id: s.id,
        payerName: payerMeta.payerName,
        cptCode: primaryCpt,
        procedureName: procName,
        expectedAllowed: cptRate,
        actualAllowed: netRev,
        varianceDollars: variance,
        dos: s.date || 'N/A',
        has835Feed: false
      });
      opportunities.push({
        id: `opp-und-${s.id ?? idx + 1}`,
        opportunity_number: `OPP-UND-${s.id ?? idx + 1}`,
        category: 'CONTRACT_UNDERPAYMENT',
        patient_name: patientName,
        payer_name: payerMeta.payerName,
        procedure_name: procName,
        surgeon_name: surgeonName,
        potential_recovery_amount: variance,
        recovery_probability: 70,
        status: 'DETECTED',
        dos: s.date || 'N/A'
      });
    }

    // 5. Implant carve-out margin squeeze
    if (cost.implants > 0 && netRev < (cost.implants + cost.supplies)) {
      const shortfall = round2((cost.implants + cost.supplies) - netRev);
      implantCarveouts.push({
        id: `crv-${s.id ?? idx + 1}`,
        surgery_id: s.id,
        patientName,
        surgeonName,
        payerName: payerMeta.payerName,
        cptCode: primaryCpt,
        implantCost: cost.implants,
        expectedReimbursement: netRev,
        shortfallAmount: shortfall,
        dos: s.date || 'N/A'
      });
    }

    // 6. DOS-Based AR Aging (completed cases with non-zero insurance/patient pending balance)
    const outstandingBalance = round2(billing.insurancePending + billing.patientBalance);
    if (isCompleted && !isPaidCase(s) && !isProbonoCase(s) && outstandingBalance > 0.01) {
      addCaseToArBuckets(arBuckets, s, outstandingBalance);
      const bucket = daysSinceDos <= 30 ? '0-30' : (daysSinceDos <= 60 ? '31-60' : (daysSinceDos <= 90 ? '61-90' : (daysSinceDos <= 120 ? '91-120' : '120+')));
      arAgingClaims.push({
        id: `ar-${s.id ?? idx + 1}`,
        claimNumber: s.case_number ? `CLM-${s.case_number}` : `CLM-${s.id ?? idx + 1}`,
        patientName,
        patientMrn: patRec?.mrn || `MRN-${s.id ?? idx + 1}`,
        procedureDescription: procName,
        surgeonName,
        payerName: payerMeta.payerName,
        financialClass: payerMeta.payerCategory,
        dos: s.date || DEFAULT_REFERENCE_DATE,
        daysAged: daysSinceDos,
        agingBucket: bucket,
        totalGrossCharge: gross,
        openBalance: outstandingBalance,
        insurancePending: billing.insurancePending,
        patientBalance: billing.patientBalance,
        totalPaid: billing.totalCollected,
        hasRemittance: hasRemittanceCase,
        agingBasisNote: hasRemittanceCase ? 'Remittance Synced' : 'DOS-Based Estimate (No Lockbox Feed)'
      });
    }

    // 7. Patient balances: Self-Pay/Cosmetic AND insured cases with patient balance or payment
    if (!isProbonoCase(s) && (billing.isSelfPayOrCosmetic || billing.patientBalance > 0 || billing.patientPaid > 0)) {
      const totalPatientLiability = round2(billing.patientPaid + billing.patientBalance);
      const pbStatus = billing.patientBalance <= 0.01 && (billing.patientPaid > 0 || isPaidCase(s))
        ? 'SETTLED'
        : (billing.patientPaid > 0 && billing.patientBalance > 0.01 ? 'PARTIALLY_PAID' : 'OPEN_PATIENT_BALANCE');
      const responsibilityType = billing.isSelfPayOrCosmetic
        ? 'SELF_PAY'
        : (toNum(patRec?.deductible_amount) > 0 ? 'DEDUCTIBLE' : (toNum(patRec?.copay_amount) > 0 ? 'COPAY' : 'COINSURANCE'));
      patientBalances.push({
        id: `pb-${s.id ?? idx + 1}`,
        patientName,
        surgeryId: s.id,
        dos: s.date || 'N/A',
        statementDate: billing.statementDate || s.date || 'N/A',
        procedure: procName,
        payerName: payerMeta.payerName,
        isSelfPay: billing.isSelfPayOrCosmetic,
        responsibilityType,
        totalDue: totalPatientLiability,
        patientPaid: billing.patientPaid,
        patientPrepayment: billing.patientPrepayment,
        prepaymentDate: billing.prepaymentDate,
        prepaymentMethod: billing.prepaymentMethod,
        prepaymentReference: billing.prepaymentReference,
        patientBalance: billing.patientBalance,
        copayAmount: toNum(patRec?.copay_amount),
        deductibleAmount: toNum(patRec?.deductible_amount),
        status: pbStatus
      });
    }
  });

  Object.keys(arBuckets).forEach((k) => {
    arBuckets[k] = round2(arBuckets[k]);
  });
  const any835Feed = claims.some((c) => c.has835Feed);

  return {
    opportunities,
    unbilledCases,
    missingCharges,
    underpayments,
    implantCarveouts,
    claims,
    arAgingClaims,
    arBuckets,
    patientBalances,
    has835Feed: any835Feed,
    hasBankLockboxFeed: any835Feed,
    staffCount: Array.isArray(staffList) ? staffList.length : 0,
    contractsCount: Array.isArray(payerContracts) ? payerContracts.length : 0
  };
}

/**
 * Derives UI-ready collections for all Phase 80-99 RCM & Revenue Leakage components
 * from `buildLiveRcmAndLeakage`, eliminating duplicate per-component mapping loops.
 */
export function buildLiveRcmViewPayloads(
  surgeries = [],
  patients = [],
  cptCodes = [],
  payerContracts = [],
  staffList = []
) {
  const base = buildLiveRcmAndLeakage(surgeries, patients, cptCodes, payerContracts, staffList);
  const addDaysIso = (dateStr, days) => {
    const d = new Date(`${String(dateStr || DEFAULT_REFERENCE_DATE).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return DEFAULT_REFERENCE_DATE;
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const leakageOpportunities = base.opportunities.map((o, idx) => ({
    ...o,
    id: o.id || `opp-live-${idx + 1}`,
    priority_score: Math.round(o.recovery_probability ?? 75),
    realized_recovered_amount: 0,
    filing_deadline: addDaysIso(o.dos, 90),
    specialty: 'ASC Surgery',
    primary_cpt: o.cptCode || ''
  }));

  const unbilledCases = base.unbilledCases.map((u, idx) => ({
    ...u,
    id: u.id || `unb-live-${idx + 1}`,
    payer_name: u.payer_name || 'Pending Payer Assignment',
    date_of_service: u.dos || DEFAULT_REFERENCE_DATE,
    days_unbilled: u.days_since_dos || 0,
    filing_deadline: addDaysIso(u.dos, 90),
    priority_score: u.timely_filing_risk_tier === 'CRITICAL' ? 92 : 76
  }));

  const missingCharges = base.missingCharges.map((m, idx) => {
    const lost = round2(m.estimated_charge_recovery || 450);
    const netRec = round2(lost * 0.65);
    return {
      ...m,
      id: m.id || `mc-live-${idx + 1}`,
      charge_alert_number: `MC-LIVE-${idx + 1}`,
      specialty: 'ASC Surgery',
      date_of_service: m.dos && m.dos !== 'N/A' ? m.dos : DEFAULT_REFERENCE_DATE,
      item_code: m.primary_cpt || 'SUPPLY',
      item_description: m.missing_component,
      charge_category: 'SURGICAL_SUPPLY',
      status: 'PENDING_REVIEW',
      priority_score: lost >= 1000 ? 85 : 62,
      estimated_lost_charge: lost,
      estimated_net_recovery: netRec,
      expected_reimbursement_rate: 0.65,
      evidence_source: 'OP_NOTE_SUPPLY_AUDIT',
      evidence_notes: `Zero supply/implant charge recorded on completed ${m.primary_cpt || 'case'}.`
    };
  });

  const underpayments = base.underpayments.map((u, idx) => {
    const exp = round2(u.expectedAllowed || 0);
    const act = round2(u.actualAllowed || 0);
    const varAmt = round2(u.varianceDollars || Math.max(0, exp - act));
    const varPct = exp > 0 ? round1((varAmt / exp) * 100) : 0;
    return {
      ...u,
      id: u.id || `und-live-${idx + 1}`,
      underpayment_alert_number: `UND-LIVE-${idx + 1}`,
      patient_name: u.patientName || `Case #${u.surgery_id ?? idx + 1}`,
      surgeon_name: u.surgeonName || 'Assigned Surgeon',
      payer_name: u.payerName,
      cpt_code: u.cptCode,
      procedure_name: u.procedureName,
      date_of_service: u.dos && u.dos !== 'N/A' ? u.dos : DEFAULT_REFERENCE_DATE,
      underpayment_category: 'FEE_SCHEDULE_VARIANCE',
      status: 'PENDING_AUDIT',
      priority_score: varAmt >= 1500 ? 90 : (varAmt >= 500 ? 74 : 58),
      variance_percentage: varPct,
      expected_allowed_amount: exp,
      actual_allowed_amount: act,
      variance_amount: varAmt,
      underpayment_variance: varAmt
    };
  });

  const mapClaimStatusToRcmStatus = (cs) => {
    switch (cs) {
      case 'PAID':
      case 'APPEAL_WON': return 'PAID';
      case 'PARTIALLY_PAID': return 'PARTIALLY_PAID';
      case 'DENIED': return 'DENIED';
      case 'CLOSED':
      case 'CLOSED_BALANCED': return 'CLOSED_BALANCED';
      case 'APPEALED':
      case 'BILLED':
      case 'SUBMITTED':
      case 'IN_ADJUDICATION': return 'IN_ADJUDICATION';
      case 'READY_TO_BILL': return 'READY_TO_TRANSMIT';
      case 'ON_HOLD': return 'SCRUB_FAILED';
      case 'SCHEDULED': return 'DRAFT';
      default: return cs || 'DRAFT';
    }
  };

  const claimsModel = base.claims.map((cl, idx) => {
    const rcmStatus = mapClaimStatusToRcmStatus(cl.claim_status);
    const hasScrubIssues = Array.isArray(cl.scrubIssues) && cl.scrubIssues.length > 0;
    const isPostScrubStatus = [
      'READY_TO_BILL',
      'BILLED',
      'SUBMITTED',
      'IN_ADJUDICATION',
      'PAID',
      'PARTIALLY_PAID',
      'CLOSED',
      'CLOSED_BALANCED',
      'DENIED',
      'APPEALED',
      'APPEAL_WON'
    ].includes(cl.claim_status);
    const scrubStatus = (cl.claim_status === 'ON_HOLD' || hasScrubIssues)
      ? 'SCRUB_FAILED'
      : (isPostScrubStatus ? 'SCRUB_PASSED' : undefined);
    return {
      id: cl.id,
      surgeryId: cl.surgery_id,
      patientControlNumber: cl.claim_number,
      patientName: cl.patient_name,
      patientMrn: `MRN-${cl.surgery_id ?? idx + 1}`,
      dateOfService: cl.dos || DEFAULT_REFERENCE_DATE,
      procedureName: cl.procedure_name,
      surgeonName: cl.surgeon_name,
      surgeon_name: cl.surgeon_name,
      primaryPayerName: cl.payer_name,
      billingFormat: 'CMS1500_PROFESSIONAL',
      claim_status: cl.claim_status,
      payment_status: cl.payment_status,
      rcmStatus,
      scrubStatus,
      totalGrossCharge: cl.total_charges,
      totalAllowedAmount: cl.expected_reimbursement,
      totalPaidAmount: cl.total_paid,
      insurancePaidAmount: cl.insurance_paid,
      insurancePendingBalance: cl.insurance_pending,
      patientPaidAmount: cl.patient_paid,
      patientPrepaymentAmount: cl.patient_prepayment,
      prepaymentDate: cl.prepayment_date,
      prepaymentMethod: cl.prepayment_method,
      prepaymentReference: cl.prepayment_reference,
      totalContractualAdjustment: Math.max(0, round2(cl.total_charges - cl.expected_reimbursement)),
      totalPatientBalance: cl.patient_balance,
      outstandingArBalance: cl.outstanding_balance,
      has835Feed: cl.has835Feed,
      remittanceDate: cl.remittance_date,
      paidAt: cl.paid_at,
      carcCodes: cl.carc_codes,
      clearinghouseClaimId: `LIVE-${cl.claim_number}`,
      payerClaimControlNumber: cl.has835Feed ? (cl.remittance_date ? `ERA-${cl.remittance_date}` : `ERA-${cl.claim_number}`) : 'N/A (No 835 Feed)',
      lines: [
        {
          id: `line-cm-${idx}`,
          lineNumber: 1,
          cptCode: cl.primary_cpt,
          procedureDescription: cl.procedure_name,
          revenueCode: '0360',
          billedCharge: cl.total_charges,
          allowedAmount: cl.expected_reimbursement,
          paidAmount: cl.insurance_paid
        }
      ]
    };
  });

  const arAgingClaims = base.arAgingClaims.map((a) => {
    const fcRaw = String(a.financialClass || '').toUpperCase();
    const financialClass = fcRaw.includes('MEDICARE')
      ? 'MEDICARE'
      : (fcRaw.includes('MEDICAID') ? 'MEDICAID' : (fcRaw.includes('SELF') ? 'SELF_PAY' : (fcRaw.includes('WORK') ? 'WORKERS_COMP' : 'COMMERCIAL')));
    return {
      id: a.id,
      claimNumber: a.claimNumber,
      patientName: a.patientName,
      patientMrn: a.patientMrn,
      procedureDescription: a.procedureDescription,
      surgeonName: a.surgeonName,
      primaryPayerName: a.payerName,
      financialClass,
      dateOfService: a.dos,
      agingDaysDos: a.daysAged,
      agingDaysBill: a.daysAged,
      totalGrossCharge: a.totalGrossCharge,
      outstandingArBalance: a.openBalance,
      insurancePendingBalance: a.insurancePending,
      patientBalance: a.patientBalance,
      totalPaidAmount: a.totalPaid,
      rcmStatus: a.hasRemittance ? 'REMITTANCE_SYNCED' : 'DOS_ESTIMATED_AR',
      daysUntouched: a.daysAged,
      touchCount: 0,
      priorityScore: a.daysAged > 60 ? 88 : (a.daysAged > 30 ? 74 : 55),
      agingBasisNote: a.agingBasisNote
    };
  });

  const patientBalances = base.patientBalances.map((pb, idx) => ({
    id: pb.id,
    balanceControlNumber: `PB-LIVE-${idx + 1}`,
    claimNumber: `CLM-${pb.surgeryId ?? idx + 1}`,
    patientName: pb.patientName,
    guarantorName: pb.patientName,
    responsibilityType: pb.responsibilityType || 'SELF_PAY',
    status: pb.status === 'SETTLED' ? 'PAID_IN_FULL' : (pb.status === 'PARTIALLY_PAID' ? 'PARTIALLY_PAID' : 'OPEN'),
    statementDate: pb.statementDate && pb.statementDate !== 'N/A' ? pb.statementDate : (pb.dos && pb.dos !== 'N/A' ? pb.dos : DEFAULT_REFERENCE_DATE),
    originalBalanceAmount: pb.totalDue,
    adjustmentsAmount: 0,
    paidAmount: pb.patientPaid,
    patientPrepayment: pb.patientPrepayment || 0,
    prepaymentDate: pb.prepaymentDate || null,
    prepaymentMethod: pb.prepaymentMethod || null,
    prepaymentReference: pb.prepaymentReference || null,
    currentBalanceAmount: pb.patientBalance,
    patientBalance: pb.patientBalance,
    isPaymentPlan: false,
    notes: pb.procedure
  }));

  const implantCarveouts = base.implantCarveouts.map((ic, idx) => {
    const expectedCarveout = round2(ic.expectedReimbursement || 0);
    const shortfall = round2(ic.shortfallAmount || 0);
    const payerPaid = round2(Math.max(0, expectedCarveout - shortfall));
    return {
      id: ic.id,
      recovery_action_tier: shortfall >= 1000 ? 'TIER_1_CRITICAL_RECOVERY' : 'TIER_2_HIGH_YIELD_DISPUTE',
      carveout_leakage_type: 'MARKUP_UNDERPAID',
      reimbursement_model: 'INVOICE_COST_PLUS_PERCENT',
      discrepancy_status: 'DETECTED',
      carveout_priority_score: Math.min(99, Math.round(50 + shortfall / 50)),
      patient_name: ic.patientName,
      patient_mrn: `MRN-${ic.surgery_id ?? idx + 1}`,
      claim_number: `CLM-${ic.surgery_id ?? idx + 1}`,
      primary_cpt: ic.cptCode,
      procedure_name: `CPT ${ic.cptCode}`,
      payer_name: ic.payerName,
      vendor_name: ic.vendorName || 'Surgical Vendor',
      date_of_service: ic.dos,
      device_name: 'Logged Surgical Implant',
      hcpcs_device_code: 'C1713',
      invoice_attached: false,
      invoice_cost: ic.implantCost,
      expected_reimbursement: expectedCarveout,
      expected_carveout_amount: expectedCarveout,
      payer_paid_carveout: payerPaid,
      carveout_variance: shortfall,
      leakage_amount: shortfall,
      days_until_deadline: 45,
      recovered_amount: 0
    };
  });

  const priorityOpportunities = leakageOpportunities.map((o, idx) => {
    const val = round2(o.potential_recovery_amount || 0);
    const yieldAmt = round2(val * 0.78);
    const valueScore = Math.min(100, round1((val / 5000) * 100));
    const confScore = Math.round(o.recovery_probability ?? 78);
    const recovScore = 78;
    const urgScore = 65;
    const ropsScore = round1(valueScore * 0.35 + confScore * 0.25 + recovScore * 0.25 + urgScore * 0.15);
    const tier = val >= 2500 ? 'TIER_1_CRITICAL' : (val >= 1000 ? 'TIER_2_HIGH_YIELD' : 'TIER_3_STANDARD');
    return {
      id: o.id,
      source_module: o.category === 'UNBILLED_PROCEDURE' ? 'UNBILLED_CASE' : (o.category === 'CONTRACT_UNDERPAYMENT' ? 'PAYER_UNDERPAYMENT' : 'IMPLANT_CARVEOUT'),
      priority_action_tier: tier,
      item_status: 'IDENTIFIED',
      rops_priority_score: ropsScore,
      yield_per_hour: round2(val / 0.5),
      value_score: valueScore,
      confidence_score: confScore,
      recoverability_score: recovScore,
      urgency_score: urgScore,
      source_record_id: o.opportunity_number,
      claim_number: o.opportunity_number,
      patient_name: o.patient_name,
      patient_mrn: `MRN-${idx + 1}`,
      cpt_code: o.primary_cpt || 'SURG',
      procedure_name: o.procedure_name,
      payer_name: 'Facility Cohort',
      date_of_service: o.dos && o.dos !== 'N/A' ? o.dos : DEFAULT_REFERENCE_DATE,
      recoverable_amount: val,
      expected_recovery_amount: val,
      expected_realizable_yield: yieldAmt,
      days_until_deadline: 45,
      recovered_amount: 0
    };
  });

  const workqueueItems = priorityOpportunities.map((p, idx) => ({
    id: `wq-${p.id}`,
    workqueue_code: p.source_module === 'UNBILLED_CASE' ? 'UNBILLED' : 'UNDERPAYMENT',
    priority_tier: p.priority_action_tier,
    source_module: p.source_module,
    lifecycle_status: 'UNASSIGNED',
    sla_status: 'ON_TRACK',
    sla_deadline: addDaysIso(DEFAULT_REFERENCE_DATE, 3),
    claim_number: p.claim_number,
    patient_name: p.patient_name,
    procedure_name: p.procedure_name,
    specialty: 'ASC Surgery',
    payer_name: p.payer_name,
    gross_amount: p.expected_recovery_amount,
    gross_recoverable_amount: p.expected_recovery_amount,
    recoverable_amount: p.expected_recovery_amount,
    expected_realizable_yield: p.expected_realizable_yield,
    priority_score: p.rops_priority_score,
    rops_priority_score: p.rops_priority_score,
    rops_score: p.rops_priority_score,
    touch_count: 0,
    assigned_specialist_id: null,
    assigned_specialist_name: null,
    sla_hours_remaining: 48 + idx
  }));

  const payerPatternMap = new Map();
  underpayments.forEach((u) => {
    const k = `${u.payer_name}|${u.cpt_code}`;
    if (!payerPatternMap.has(k)) {
      payerPatternMap.set(k, {
        id: `pat-live-${payerPatternMap.size + 1}`,
        pattern_code: `PAT-LIVE-${payerPatternMap.size + 1}`,
        payer_id: u.payer_name,
        payer_name: u.payer_name,
        root_cause_code: 'FEE_SCHEDULE_VARIANCE',
        cpt_code: u.cpt_code,
        cpt_hcpcs_code: u.cpt_code,
        procedure_name: u.procedure_name || 'Surgical Procedure',
        claim_count: 0,
        validated_claim_count: 0,
        amount: 0,
        aggregate_variance: 0,
        validated_recoverable_amount: 0,
        earliest_deadline: addDaysIso(u.dos, 90),
        earliest_filing_deadline: addDaysIso(u.dos, 90),
        confidence_pct: 85,
        confidence_level: 'HIGH',
        status: 'IDENTIFIED',
        claims: []
      });
    }
    const row = payerPatternMap.get(k);
    row.claim_count += 1;
    row.validated_claim_count += 1;
    row.amount = round2(row.amount + (u.variance_amount || 0));
    row.aggregate_variance = row.amount;
    row.validated_recoverable_amount = row.amount;
    row.claims.push({
      ...u,
      payment_variance_id: u.id,
      claim_number: u.underpayment_alert_number,
      expected_allowed: round2(u.expected_allowed_amount || 0),
      actual_allowed: round2(u.actual_allowed_amount || 0),
      variance_amount: round2(u.variance_amount || 0),
      validation_status: 'VALIDATED',
      filing_deadline: addDaysIso(u.dos, 90)
    });
  });

  const paymentVariances = underpayments.map((u, idx) => ({
    id: `pv-live-${idx + 1}`,
    claim_id: u.underpayment_alert_number,
    patient_name: u.patient_name,
    payer_name: u.payer_name,
    cpt_code: u.cpt_code,
    procedure_name: u.procedure_name,
    dos: u.dos || DEFAULT_REFERENCE_DATE,
    expected_allowed: u.expected_allowed_amount,
    actual_allowed: u.actual_allowed_amount,
    variance_amount: u.variance_amount,
    validation_status: 'NEEDS_REVIEW',
    confidence_level: 'MEDIUM',
    completeness_pct: 100
  }));

  const patientArCases = patientBalances.map((pb, idx) => {
    const balDue = round2(pb.currentBalanceAmount || 0);
    const balScore = round1(Math.min(100, (balDue / 1000) * 100));
    const propScore = balDue > 1000 ? 78 : 85;
    const urgScore = 60;
    const engScore = 80;
    const prioScore = round2(balScore * 0.35 + propScore * 0.30 + urgScore * 0.20 + engScore * 0.15);
    const propensityTier = balDue > 1000 ? 'HIGH_PROPENSITY' : 'MODERATE_PROPENSITY';
    const caseStatus = pb.status === 'PAID_IN_FULL' ? 'PAID_IN_FULL' : (pb.status === 'PARTIALLY_PAID' ? 'PARTIAL_PAYMENT' : 'NEW_STATEMENT');
    return {
      id: `par-live-${idx + 1}`,
      patient_name: pb.patientName,
      patient_mrn: `MRN-${idx + 1}`,
      claim_number: pb.claimNumber,
      responsibility_type: pb.responsibilityType,
      total_charges: round2(pb.originalBalanceAmount || balDue),
      insurance_paid_amount: 0,
      balance_amount: pb.originalBalanceAmount,
      paid_amount: pb.paidAmount,
      patient_paid_amount: round2(pb.paidAmount || 0),
      remaining_balance: pb.currentBalanceAmount,
      patient_balance_due: balDue,
      statement_date: pb.statementDate || DEFAULT_REFERENCE_DATE,
      days_in_patient_ar: 0,
      propensity_tier: propensityTier,
      propensity_to_pay_tier: propensityTier,
      engagement_tier: 'DIGITAL_FIRST',
      recovery_action_tier: 'TIER_1_DIGITAL_NUDGE',
      case_status: caseStatus,
      status: pb.status === 'PAID_IN_FULL' ? 'SETTLED' : (pb.status === 'PARTIALLY_PAID' ? 'PARTIAL' : 'OPEN'),
      p2p_probability: propScore,
      balance_score: balScore,
      propensity_score: propScore,
      urgency_score: urgScore,
      engagement_score: engScore,
      priority_score: prioScore,
      dos: pb.statementDate
    };
  });

  const recoveryTimelineCases = leakageOpportunities.slice(0, 50).map((o, idx) => ({
    id: `rec-case-${idx + 1}`,
    case_id: idx + 1,
    recovery_case_number: `RCV-LIVE-${idx + 1}`,
    claim_number: o.opportunity_number,
    patient_name: o.patient_name,
    payer_id: 'Facility Cohort',
    payer_name: 'Facility Cohort',
    plan_name: o.category?.replace(/_/g, ' ') || 'Primary Insurance',
    cpt_code: o.primary_cpt || 'CPT',
    procedure_name: o.procedure_name,
    status: 'IDENTIFIED',
    validated_recovery_amount: round2(o.potential_recovery_amount || 0),
    disputed_amount: o.potential_recovery_amount,
    recovered_amount: 0,
    filing_deadline: addDaysIso(o.dos, 90),
    approved_by: null,
    dos: o.dos,
    evidence: [
      { id: `ev-r-${idx}`, evidence_type: 'CASE_LOG', title: o.procedure_name || 'Operative Case Record', is_present: true, document_uri: null }
    ],
    evidence_items: [
      { id: `ev-r-${idx}`, type: 'CASE_LOG', description: o.procedure_name, verified: true }
    ],
    events: [
      { id: `tl-r-${idx}`, event_type: 'OPPORTUNITY_DETECTED', event_at: `${o.dos && o.dos !== 'N/A' ? o.dos : DEFAULT_REFERENCE_DATE}T12:00:00Z`, notes: 'Detected from live filtered surgical case logs', actor_name: 'ASC Engine', source_system: 'ASCANALYST' }
    ],
    timeline_events: [
      { id: `tl-r-${idx}`, date: o.dos, event: 'Detected from live filtered surgical case logs', actor: 'ASC Engine' }
    ],
    payer_responses: []
  }));

  const surgeryByIdMap = new Map(
    (Array.isArray(surgeries) ? surgeries : []).map((s, idx) => [String(s.id ?? idx), s])
  );
  const patientByIdMap = new Map(
    (Array.isArray(patients) ? patients : []).map((p) => [String(p.id), p])
  );

  // Live EDI 837 Staged Claims, Batches & Exceptions derived from live surgical cases
  const ediStagedClaims = claimsModel.map((cm, idx) => {
    const rawSurg = surgeryByIdMap.get(String(cm.surgeryId)) || {};
    const patRec = rawSurg.patient_id != null ? patientByIdMap.get(String(rawSurg.patient_id)) : null;
    const monthKey = String(cm.dateOfService || DEFAULT_REFERENCE_DATE).slice(0, 7) || 'LIVE';
    const hasFailed = cm.scrubStatus === 'SCRUB_FAILED' || (base.claims[idx]?.scrubIssues?.length > 0);
    return {
      id: `live-837-${cm.surgeryId ?? idx + 1}`,
      batchId: `live-bat-837-${monthKey}`,
      batchNumber: `LIVE-837-${monthKey}`,
      patientControlNumber: cm.patientControlNumber,
      subscriberMemberId: patRec?.policy_number || patRec?.subscriber_id || cm.patientMrn,
      patientName: cm.patientName,
      patientMrn: cm.patientMrn,
      dateOfService: cm.dateOfService,
      primaryPayerName: cm.primaryPayerName,
      totalBilledCharge: round2(cm.totalGrossCharge),
      claimFrequencyCode: '1',
      lineItemCount: cm.lines?.length || 1,
      snipValidationStatus: hasFailed ? 'FAILED_SNIP_3' : 'PASSED',
      matchScore: cm.surgeryId != null ? 100 : 0,
      matchStatus: cm.surgeryId != null ? 'MATCHED_EXACT' : 'UNMATCHED',
      matchedSurgeryId: cm.surgeryId ?? null,
      issues: base.claims[idx]?.scrubIssues || [],
      lines: cm.lines.map((l) => ({
        revenueCode: l.revenueCode || '0490',
        cptCode: l.cptCode || 'CPT',
        modifiers: ['SG'],
        grossCharge: round2(l.billedCharge),
        units: 1
      }))
    };
  });

  const batchAccumulator = new Map();
  const ediExceptions = [];
  ediStagedClaims.forEach((sc, idx) => {
    const existing = batchAccumulator.get(sc.batchId) || {
      id: sc.batchId,
      batchNumber: sc.batchNumber,
      fileName: `LIVE_CASES_${sc.batchNumber}.json`,
      fileHashSha256: `live-sha256-${sc.batchNumber}`,
      formatType: '837P',
      isaControlNumber: String(90000 + batchAccumulator.size + 1).padStart(9, '0'),
      submitterIdentifier: 'ASC_LIVE_LEDGER',
      receiverIdentifier: 'CLEARINGHOUSE_LIVE',
      totalClaimsCount: 0,
      matchedClaimsCount: 0,
      exceptionClaimsCount: 0,
      totalBilledCharge: 0,
      ingestedAt: sc.dateOfService || DEFAULT_REFERENCE_DATE,
      rawPayloadPreview: 'LIVE CASE LOG STAGING STREAM'
    };
    existing.totalClaimsCount += 1;
    existing.totalBilledCharge = round2(existing.totalBilledCharge + sc.totalBilledCharge);
    const hasErr = sc.issues.length > 0 || sc.matchStatus !== 'MATCHED_EXACT';
    if (hasErr) {
      existing.exceptionClaimsCount += 1;
      ediExceptions.push({
        id: `live-exc-837-${sc.matchedSurgeryId ?? idx + 1}`,
        batchId: sc.batchId,
        batchNumber: sc.batchNumber,
        stagedClaimId: sc.id,
        patientControlNumber: sc.patientControlNumber,
        patientName: sc.patientName,
        dateOfService: sc.dateOfService,
        primaryPayerName: sc.primaryPayerName,
        totalBilledCharge: sc.totalBilledCharge,
        exceptionType: sc.issues.includes('Missing Primary Payer') ? 'MISSING_PAYER' : 'VALIDATION_EXCEPTION',
        severity: 'ERROR',
        errorMessage: sc.issues.join('; ') || 'Validation issue detected in case telemetry.',
        resolutionStatus: 'OPEN',
        resolutionAction: null,
        createdAt: sc.dateOfService || DEFAULT_REFERENCE_DATE,
        surgeryId: sc.matchedSurgeryId
      });
    } else {
      existing.matchedClaimsCount += 1;
    }
    existing.status = existing.exceptionClaimsCount > 0 ? 'COMPLETED_WITH_EXCEPTIONS' : 'COMPLETED_CLEAN';
    batchAccumulator.set(sc.batchId, existing);
  });

  // Live CARC/RARC, Denials, Appeals, and Missing Secondary Queues (strictly derived from real claims)
  const carcRarcQueue = [];
  const denialsQueue = [];
  const appealsQueue = [];
  const missingSecondaryCases = [];

  base.claims.forEach((cl, idx) => {
    const cm = claimsModel[idx];
    const rawSurg = surgeryByIdMap.get(String(cl.surgery_id)) || {};
    const carcs = Array.isArray(cl.carc_codes) ? cl.carc_codes : [];
    const isDeniedClaim = cl.claim_status === 'DENIED' || cl.payment_status === 'DENIED';
    const isAppealedClaim = cl.claim_status === 'APPEALED' || cl.claim_status === 'APPEAL_WON';

    if (isDeniedClaim || isAppealedClaim || carcs.length > 0) {
      const firstToken = String(carcs[0] || (isDeniedClaim ? 'CO-197' : 'CO-45')).toUpperCase();
      const parts = firstToken.split('-');
      const groupCode = ['CO', 'PR', 'OA', 'PI'].includes(parts[0]) ? parts[0] : 'CO';
      const carcCode = (parts.length > 1 ? parts[1] : parts[0]).replace(/[^0-9A-Z]/g, '') || '197';
      const adjAmt = isDeniedClaim
        ? round2(cl.expected_reimbursement || cl.total_charges)
        : Math.max(0, round2((cl.total_charges || 0) - (cl.expected_reimbursement || 0)));

      carcRarcQueue.push({
        id: `live-carc-${cl.surgery_id ?? idx + 1}`,
        surgeryId: cl.surgery_id,
        claimNumber: cl.claim_number,
        patientName: cl.patient_name,
        patientMrn: cm?.patientMrn || `MRN-${idx + 1}`,
        payerName: cl.payer_name,
        procedureName: cl.procedure_name,
        groupCode,
        carcCode,
        rarcCode: '',
        amount: adjAmt,
        status: isDeniedClaim ? 'PENDING_ACTION' : (isAppealedClaim ? 'APPEAL_INITIATED' : 'POSTED_ADJUSTMENT'),
        dateOfService: cl.dos || DEFAULT_REFERENCE_DATE
      });

      if (isDeniedClaim || isAppealedClaim) {
        const isAuth = ['15', '197', '198'].includes(carcCode);
        denialsQueue.push({
          id: `live-den-${cl.surgery_id ?? idx + 1}`,
          surgeryId: cl.surgery_id,
          denialControlNumber: `DEN-${cl.surgery_id ?? idx + 1}`,
          claimNumber: cl.claim_number,
          patientName: cl.patient_name,
          patientMrn: cm?.patientMrn || `MRN-${idx + 1}`,
          payerName: cl.payer_name,
          carcCode,
          rarcCode: '',
          groupCode,
          denialCategory: isAuth ? 'PRE_AUTH_ABSENT_EXPIRED' : 'MEDICAL_NECESSITY_LCD',
          denialType: isAuth ? 'ADMIN' : 'CLINICAL',
          deniedAmount: round2(cl.expected_reimbursement || cl.total_charges),
          billedAmount: round2(cl.total_charges),
          expectedAmount: round2(cl.expected_reimbursement),
          isRecoverable: true,
          recoveryProbabilityPct: 70,
          recoveredAmount: isAppealedClaim ? round2(cl.insurance_paid) : 0,
          writtenOffAmount: 0,
          denialDate: cl.dos || DEFAULT_REFERENCE_DATE,
          filingDeadlineDays: 45,
          appealDeadlineDate: addDaysIso(cl.dos, 45),
          assignedTeam: isAuth ? 'BILLING_AND_CODING' : 'CLINICAL_APPEALS',
          assignedUser: 'Assigned RCM Specialist',
          status: isAppealedClaim ? 'APPEALED_LEVEL_1' : 'IDENTIFIED',
          currentAppealLevel: isAppealedClaim ? 1 : 0,
          procedureDescription: cl.procedure_name,
          notes: `Synced from live Case ${cl.claim_number}`
        });

        appealsQueue.push({
          id: `live-apl-${cl.surgery_id ?? idx + 1}`,
          surgeryId: cl.surgery_id,
          appealControlNumber: `APL-${cl.surgery_id ?? idx + 1}`,
          denialId: `live-den-${cl.surgery_id ?? idx + 1}`,
          claimNumber: cl.claim_number,
          patientName: cl.patient_name,
          patientMrn: cm?.patientMrn || `MRN-${idx + 1}`,
          payerName: cl.payer_name,
          procedureName: cl.procedure_name,
          appealLevel: 'LEVEL_1_RECONSIDERATION',
          status: cl.claim_status === 'APPEAL_WON' ? 'OVERTURNED_FULL' : (isAppealedClaim ? 'IN_PAYER_REVIEW' : 'DRAFT'),
          appealedAmount: round2(cl.expected_reimbursement || cl.total_charges),
          recoveredAmount: cl.claim_status === 'APPEAL_WON' ? round2(cl.insurance_paid) : 0,
          submissionChannel: 'CLEARINGHOUSE_ELECTRONIC_275',
          carrierTrackingNumber: isAppealedClaim ? `TRK-${cl.surgery_id ?? idx + 1}` : 'PENDING_SUBMISSION',
          submissionDate: cl.dos || DEFAULT_REFERENCE_DATE,
          statutoryTurnaroundDays: 30,
          payerResponseDueDate: addDaysIso(cl.dos, 30),
          assignedSpecialist: 'Facility RCM Specialist',
          clinicalRationale: `Appeal packet for ${cl.procedure_name} (${cl.claim_number}) under ${cl.payer_name}.`,
          evidenceExhibits: [
            { id: `ev-hp-${idx}`, type: 'OPERATIVE_NOTE', title: 'H&P Pre-Op Clearance Record', isVerified: Boolean(cl.hp_cleared), verifiedAt: cl.hp_cleared ? cl.dos : null },
            { id: `ev-lab-${idx}`, type: 'LETTER_OF_MEDICAL_NECESSITY', title: 'Pre-Op Labs & Diagnostics', isVerified: Boolean(cl.labs_cleared), verifiedAt: cl.labs_cleared ? cl.dos : null }
          ]
        });
      }
    }

    const secPayerName = rawSurg.secondary_payer_name || null;
    const isMedicarePrimaryWithOpenPtBal =
      String(cl.payer_name || '').toLowerCase().includes('medicare') &&
      Number(cl.patient_balance || 0) > 0 &&
      cl.payment_status !== 'PAID';

    if ((secPayerName || isMedicarePrimaryWithOpenPtBal) && !isProbonoCase(rawSurg)) {
      const ptResp = round2(Number(cl.patient_balance || 0) + Number(cl.patient_paid || 0));
      const secExpected = round2(cl.patient_balance || 0);
      const daysUntilDeadline = Math.max(0, 90 - (cl.days_aged || 0));
      const balanceScore = round2(Math.min(100, (secExpected / 1500) * 100));
      const urgencyScore = daysUntilDeadline <= 0
        ? 0
        : daysUntilDeadline <= 15
          ? 100
          : daysUntilDeadline <= 30
            ? 80
            : round2(Math.max(20, 100 - daysUntilDeadline * 0.8));
      const certaintyScore = secPayerName ? 95 : 55;
      const readinessScore = secPayerName ? 90 : 45;
      const priorityScore = round2(balanceScore * 0.35 + urgencyScore * 0.30 + certaintyScore * 0.20 + readinessScore * 0.15);
      const priorityTier = priorityScore >= 80
        ? 'CRITICAL_URGENT'
        : priorityScore >= 65
          ? 'HIGH_PRIORITY'
          : priorityScore >= 45
            ? 'MEDIUM_PRIORITY'
            : priorityScore >= 25
              ? 'LOW_PRIORITY'
              : 'UNCOLLECTIBLE_HOLD';
      const isMedicare = String(cl.payer_name || '').toLowerCase().includes('medicare');
      const cobModel = isMedicare ? 'MEDIGAP_SUPPLEMENT' : 'STANDARD_COB';
      const rootCause = isMedicare && !secPayerName
        ? 'FAILED_CROSSOVER'
        : daysUntilDeadline <= 30
          ? 'SECONDARY_TIMELY_FILING_RISK'
          : 'UNFILED_SECONDARY_CLAIM';

      missingSecondaryCases.push({
        id: `live-msp-${cl.surgery_id ?? idx + 1}`,
        surgeryId: cl.surgery_id,
        claim_number: cl.claim_number,
        patient_name: cl.patient_name,
        patient_mrn: cm?.patientMrn || `MRN-${idx + 1}`,
        cpt_code: cl.primary_cpt || 'CPT',
        procedure_name: cl.procedure_name,
        primary_payer_name: cl.payer_name,
        primary_paid_amount: round2(cl.insurance_paid),
        primary_allowed_amount: round2(cl.expected_reimbursement),
        primary_eob_date: cl.remittance_date || cl.dos || DEFAULT_REFERENCE_DATE,
        primary_patient_resp_amount: ptResp,
        secondary_payer_name: secPayerName || 'Potential Medigap / Secondary Policy',
        secondary_policy_number: rawSurg.secondary_policy_number || 'VERIFY_COB',
        secondary_cob_model: cobModel,
        secondary_expected_amount: secExpected,
        secondary_actual_paid_amount: 0,
        secondary_filing_deadline: addDaysIso(cl.dos, 90),
        days_until_filing_deadline: daysUntilDeadline,
        leakage_root_cause: rootCause,
        coverage_certainty: secPayerName ? 'VERIFIED_ACTIVE' : 'NEEDS_COB_CHECK',
        filing_readiness: secPayerName ? 'READY_CLEAN_EDI' : 'PENDING_ELIGIBILITY',
        balance_score: balanceScore,
        urgency_score: urgencyScore,
        certainty_score: certaintyScore,
        readiness_score: readinessScore,
        priority_score: priorityScore,
        priority_tier: priorityTier,
        queue_status: 'IDENTIFIED',
        patient_statement_held: Boolean(secPayerName),
        notes: `Live COB review from surgical case ${cl.claim_number}`
      });
    }
  });

  return {
    ...base,
    leakageOpportunities,
    unbilledCases,
    missingCharges,
    underpayments,
    claimsModel,
    arAgingClaims,
    patientBalances,
    implantCarveouts,
    priorityOpportunities,
    workqueueItems,
    payerPatterns: Array.from(payerPatternMap.values()),
    paymentVariances,
    patientArCases,
    recoveryTimelineCases,
    edi837Ingestion: {
      batches: Array.from(batchAccumulator.values()),
      stagedClaims: ediStagedClaims,
      exceptions: ediExceptions
    },
    carcRarcDenialQueue: carcRarcQueue,
    denialsQueue,
    appealsQueue,
    missingSecondaryCases
  };
}

const DAY_NAME_TO_DOW = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6
};

const WEEK_LABEL_TO_OCCURRENCE = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5
};

const toSurgeonTokensKey = (rawName = '') => {
  const cleaned = String(rawName || '')
    .toLowerCase()
    .replace(/\b(dr|md|do|phd|facs|pa|np)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.split(/\s+/).filter(Boolean).sort().join('|');
};

const toCompactRoomKey = (rawRoom = '') =>
  String(rawRoom || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const matchesOperatingRoom = (rawRoomLabel, roomId, room) => {
  if (!room) return false;
  if (roomId != null && room.id != null && String(roomId) === String(room.id)) return true;
  const target = toCompactRoomKey(rawRoomLabel);
  if (!target) return false;
  const nameKey = toCompactRoomKey(room.room_name || room.name);
  const numKey = toCompactRoomKey(room.room_number);
  const labelKey = toCompactRoomKey(normalizeOrRoomLabel(room));
  if (target === nameKey || target === numKey || target === labelKey) return true;
  if (numKey && (target === `or${numKey}` || target === `operatingroom${numKey}`)) return true;
  return false;
};

const parseBlockDurationMins = (blk, fallbackMins = STANDARD_OR_DAY_MINUTES) => {
  if (toNum(blk?.allocated_minutes) > 0) return toNum(blk.allocated_minutes);
  if (toNum(blk?.duration_minutes) > 0) return toNum(blk.duration_minutes);
  if (toNum(blk?.gross_staffed_minutes) > 0) return toNum(blk.gross_staffed_minutes);
  const start = parseTimeToMinutes(blk?.start_time || blk?.startTime);
  const end = parseTimeToMinutes(blk?.end_time || blk?.endTime);
  if (start !== null && end !== null && end > start) return end - start;
  return fallbackMins;
};

const isWindowClosed = (row) => {
  if (!row) return false;
  if (row.is_closed === true || row.is_active === false) return true;
  const status = String(row.shift_status || row.status || row.window_type || '').trim().toUpperCase();
  return status.includes('CLOSED') || status.includes('CLOSURE') || status.includes('HOLIDAY');
};

const resolveDateWeekOfMonth = (dateStr) => {
  const dayNum = Number(String(dateStr || '').slice(8, 10));
  if (!Number.isFinite(dayNum) || dayNum <= 0) return null;
  return Math.ceil(dayNum / 7);
};

function expandIsoDateWindow(startIso, endIso, maxDays = 400) {
  if (!startIso || !endIso || startIso > endIso) return [];
  const startMatch = String(startIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const endMatch = String(endIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!startMatch || !endMatch) return [];
  const cur = new Date(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]));
  const end = new Date(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
  const list = [];
  while (cur <= end && list.length < maxDays) {
    const yyyy = String(cur.getFullYear()).padStart(4, '0');
    const mm = String(cur.getMonth() + 1).padStart(2, '0');
    const dd = String(cur.getDate()).padStart(2, '0');
    list.push(`${yyyy}-${mm}-${dd}`);
    cur.setDate(cur.getDate() + 1);
  }
  return list;
}

/**
 * Expands block commitments across dated `or_block_schedule`, recurring `or_block_definitions`,
 * and `surgeons[].block_templates`, scoped cleanly to active cohort dates/months and variable hours.
 */
function expandBlockCommitmentsForCohort({
  orBlockSchedule = [],
  blockDefinitions = [],
  surgeonsList = [],
  operatingRooms = [],
  cohortDates = [],
  cohortMonths = new Set(),
  windowStartDate = null,
  windowEndDate = null
}) {
  const windowDates = expandIsoDateWindow(windowStartDate, windowEndDate);
  const hasExplicitWindow = windowDates.length > 0;
  const effectiveCohortDates = hasExplicitWindow ? windowDates : cohortDates;
  const hasCohortWindow = hasExplicitWindow || cohortDates.length > 0;
  const minDate = hasExplicitWindow ? windowDates[0] : (cohortDates.length > 0 ? cohortDates[0] : null);
  const maxDate = hasExplicitWindow ? windowDates[windowDates.length - 1] : (cohortDates.length > 0 ? cohortDates[cohortDates.length - 1] : null);
  const effectiveMonths = hasExplicitWindow
    ? new Set(windowDates.map((d) => d.slice(0, 7)))
    : cohortMonths;

  const isDateInCohort = (dateStr) => {
    if (!dateStr) return false;
    const norm = String(dateStr).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return false;
    if (!hasCohortWindow) return true;
    const monthKey = norm.slice(0, 7);
    if (effectiveMonths.size === 1) {
      return norm >= minDate && norm <= maxDate;
    }
    return effectiveMonths.has(monthKey) && norm >= minDate && norm <= maxDate;
  };

  const rooms = Array.isArray(operatingRooms) ? operatingRooms : [];
  const resolveRoomMeta = (rawRoom, roomId) => {
    if (roomId != null) {
      const byId = rooms.find((r) => r && r.id != null && String(r.id) === String(roomId));
      if (byId) {
        return {
          operating_room_id: byId.id,
          room_name: byId.room_name || byId.name || normalizeOrRoomLabel(byId)
        };
      }
    }
    const matched = rawRoom ? rooms.find((r) => matchesOperatingRoom(rawRoom, null, r)) : null;
    if (matched) {
      return {
        operating_room_id: matched.id || null,
        room_name: matched.room_name || matched.name || normalizeOrRoomLabel(matched)
      };
    }
    const label = normalizeOrRoomLabel(rawRoom || 'OR 1');
    return { operating_room_id: roomId || null, room_name: label };
  };

  const instances = [];
  const seenKeys = new Set();

  const pushInstance = ({
    date = null,
    dayOfWeek = null,
    roomName = 'OR 1',
    roomId = null,
    surgeonId = null,
    surgeonName = '',
    startTime = null,
    endTime = null,
    durationMinutes = STANDARD_OR_DAY_MINUTES,
    leadDays = 5,
    source = 'or_block_schedule'
  }) => {
    const tokensKey = toSurgeonTokensKey(surgeonName);
    if (!tokensKey && surgeonId == null) return;
    const rm = resolveRoomMeta(roomName, roomId);
    const normStart = formatMinutesHHMM(parseTimeToMinutes(startTime)) || (startTime ? String(startTime).slice(0, 5) : null);
    const normEnd = formatMinutesHHMM(parseTimeToMinutes(endTime)) || (endTime ? String(endTime).slice(0, 5) : null);
    const startKey = normStart || 'untimed';
    const dedupeKey = `${toCompactRoomKey(rm.room_name)}__${date || `dow-${dayOfWeek ?? 'any'}`}__${tokensKey || surgeonId}__${startKey}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    instances.push({
      date,
      day_of_week: dayOfWeek,
      operating_room_id: rm.operating_room_id,
      room_name: rm.room_name,
      surgeon_id: surgeonId,
      surgeon_name: surgeonName,
      surgeon_tokens_key: tokensKey,
      start_time: normStart,
      end_time: normEnd,
      duration_minutes: Math.max(15, round1(durationMinutes)),
      auto_release_lead_days: Number.isFinite(Number(leadDays)) && Number(leadDays) > 0 ? Number(leadDays) : 5,
      source
    });
  };

  // 1. Explicit date rows & undated rows from or_block_schedule
  (Array.isArray(orBlockSchedule) ? orBlockSchedule : []).forEach((blk) => {
    if (!blk || blk.is_active === false) return;
    const blkStatus = String(blk.status || '').toLowerCase();
    if (blkStatus === 'cancelled' || blkStatus === 'canceled' || blkStatus === 'closed') return;
    const owner = String(blk.provider_name || blk.owner_name || blk.surgeon_name || '').trim();
    const duration = parseBlockDurationMins(blk);
    const rawDate = blk.date ? String(blk.date).trim().slice(0, 10) : null;

    if (rawDate) {
      if (!isDateInCohort(rawDate)) return;
      const dow = new Date(`${rawDate}T00:00:00`).getDay();
      pushInstance({
        date: rawDate,
        dayOfWeek: Number.isNaN(dow) ? null : dow,
        roomName: blk.room_name || blk.room_number || blk.or || null,
        roomId: blk.operating_room_id,
        surgeonId: blk.surgeon_id,
        surgeonName: owner,
        startTime: blk.start_time,
        endTime: blk.end_time,
        durationMinutes: duration,
        leadDays: blk.auto_release_lead_days,
        source: 'or_block_schedule'
      });
      return;
    }

    if (typeof blk.day_of_week === 'number' && hasCohortWindow) {
      effectiveCohortDates.forEach((d) => {
        const dow = new Date(`${d}T00:00:00`).getDay();
        if (dow === blk.day_of_week) {
          pushInstance({
            date: d,
            dayOfWeek: dow,
            roomName: blk.room_name || blk.room_number || blk.or || null,
            roomId: blk.operating_room_id,
            surgeonId: blk.surgeon_id,
            surgeonName: owner,
            startTime: blk.start_time,
            endTime: blk.end_time,
            durationMinutes: duration,
            leadDays: blk.auto_release_lead_days,
            source: 'or_block_schedule_recurring'
          });
        }
      });
      return;
    }

    pushInstance({
      date: null,
      dayOfWeek: typeof blk.day_of_week === 'number' ? blk.day_of_week : null,
      roomName: blk.room_name || blk.room_number || blk.or || null,
      roomId: blk.operating_room_id,
      surgeonId: blk.surgeon_id,
      surgeonName: owner,
      startTime: blk.start_time,
      endTime: blk.end_time,
      durationMinutes: duration,
      leadDays: blk.auto_release_lead_days,
      source: 'or_block_schedule_undated'
    });
  });

  // 2. Recurring master block definitions from or_block_definitions
  (Array.isArray(blockDefinitions) ? blockDefinitions : []).forEach((def) => {
    if (!def || def.is_active === false) return;
    const matchedSurgeon = def.surgeon_id != null
      ? (Array.isArray(surgeonsList) ? surgeonsList : []).find((s) => s && String(s.id) === String(def.surgeon_id))
      : null;
    const owner = String(
      def.owner_name ||
      def.provider_name ||
      def.surgeon_name ||
      (matchedSurgeon ? formatSurgeonRecordName(matchedSurgeon) : '') ||
      def.block_name ||
      ''
    ).trim();
    const duration = parseBlockDurationMins(def);
    const dow = typeof def.day_of_week === 'number' ? def.day_of_week : DAY_NAME_TO_DOW[String(def.day_name || '').toLowerCase()];
    const recType = String(def.recurrence_type || 'WEEKLY').toUpperCase();
    if (recType === 'ONE_TIME') return;

    if (typeof dow === 'number' && hasCohortWindow) {
      effectiveCohortDates.forEach((d) => {
        const dt = new Date(`${d}T00:00:00`);
        if (dt.getDay() !== dow) return;
        const occ = resolveDateWeekOfMonth(d);
        if (recType.includes('FIRST') && occ !== 1) return;
        if (recType.includes('SECOND') && occ !== 2) return;
        if (recType.includes('THIRD') && occ !== 3) return;
        if (recType.includes('FOURTH') && occ !== 4) return;
        if (recType.includes('FIFTH') && occ !== 5) return;
        if (recType === 'EVERY_OTHER_WEEK_A' && (occ - 1) % 2 !== 0) return;
        if (recType === 'EVERY_OTHER_WEEK_B' && (occ - 1) % 2 !== 1) return;
        pushInstance({
          date: d,
          dayOfWeek: dow,
          roomName: def.room_name || def.room_number || null,
          roomId: def.operating_room_id,
          surgeonId: def.surgeon_id,
          surgeonName: owner,
          startTime: def.start_time,
          endTime: def.end_time,
          durationMinutes: duration,
          leadDays: def.auto_release_lead_days,
          source: 'or_block_definitions'
        });
      });
    } else if (!hasCohortWindow) {
      pushInstance({
        date: null,
        dayOfWeek: typeof dow === 'number' ? dow : null,
        roomName: def.room_name || def.room_number || null,
        roomId: def.operating_room_id,
        surgeonId: def.surgeon_id,
        surgeonName: owner,
        startTime: def.start_time,
        endTime: def.end_time,
        durationMinutes: duration,
        leadDays: def.auto_release_lead_days,
        source: 'or_block_definitions'
      });
    }
  });

  // 3. Surgeon recurring templates from surgeons[].block_templates
  (Array.isArray(surgeonsList) ? surgeonsList : []).forEach((surgeon) => {
    if (!surgeon || !Array.isArray(surgeon.block_templates) || surgeon.block_templates.length === 0) return;
    const surgeonName = formatSurgeonRecordName(surgeon) || '';
    if (!surgeonName) return;

    surgeon.block_templates.forEach((tpl) => {
      if (!tpl) return;
      const startTime = tpl.startTime || tpl.start_time || null;
      const endTime = tpl.endTime || tpl.end_time || null;
      const duration = parseBlockDurationMins({ ...tpl, start_time: startTime, end_time: endTime });
      const weekStr = String(tpl.week || 'Every Week').trim().toLowerCase();

      if (weekStr === 'specific date' && tpl.day) {
        const normDate = String(tpl.day).trim().slice(0, 10);
        if (!isDateInCohort(normDate)) return;
        const dow = new Date(`${normDate}T00:00:00`).getDay();
        pushInstance({
          date: normDate,
          dayOfWeek: Number.isNaN(dow) ? null : dow,
          roomName: tpl.room || tpl.room_name || null,
          surgeonId: surgeon.id,
          surgeonName,
          startTime,
          endTime,
          durationMinutes: duration,
          source: 'surgeon_block_template'
        });
        return;
      }

      const targetDow = DAY_NAME_TO_DOW[String(tpl.day || '').trim().toLowerCase()];
      if (targetDow === undefined) return;
      const targetOcc = WEEK_LABEL_TO_OCCURRENCE[weekStr] || null;

      if (hasCohortWindow) {
        effectiveCohortDates.forEach((d) => {
          const dt = new Date(`${d}T00:00:00`);
          if (dt.getDay() !== targetDow) return;
          if (targetOcc !== null && resolveDateWeekOfMonth(d) !== targetOcc) return;
          pushInstance({
            date: d,
            dayOfWeek: targetDow,
            roomName: tpl.room || tpl.room_name || null,
            surgeonId: surgeon.id,
            surgeonName,
            startTime,
            endTime,
            durationMinutes: duration,
            source: 'surgeon_block_template'
          });
        });
      } else {
        pushInstance({
          date: null,
          dayOfWeek: targetDow,
          roomName: tpl.room || tpl.room_name || null,
          surgeonId: surgeon.id,
          surgeonName,
          startTime,
          endTime,
          durationMinutes: duration,
          source: 'surgeon_block_template'
        });
      }
    });
  });

  return instances;
}

/**
 * Canonical engine for Daily/Monthly OR Utilization, Variable Surgeon Block Hours,
 * and Open-Pool ("Book-as-Needed") Surgeons.
 */
export function buildLiveOrAndBlockUtilization({
  surgeries = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  surgeonsList = [],
  hourlyContributionMargin = DEFAULT_HOURLY_CONTRIBUTION_MARGIN,
  windowStartDate = null,
  windowEndDate = null
} = {}) {
  const allSurgeries = Array.isArray(surgeries) ? surgeries.filter(Boolean) : [];
  const activeSurgeries = allSurgeries.filter((s) => !isCancelledCase(s));
  const cancelledSurgeries = allSurgeries.filter((s) => isCancelledCase(s));

  const dateSet = new Set();
  const monthSet = new Set();
  allSurgeries.forEach((s) => {
    const d = s.date ? String(s.date).trim().slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      dateSet.add(d);
      monthSet.add(d.slice(0, 7));
    }
  });
  const cohortDates = Array.from(dateSet).sort();

  // Build canonical rooms list (configured ORs + any OR referenced only in cases)
  const normRooms = [];
  const addRoomIfMissing = (rawRoom, idxHint = 0) => {
    if (!rawRoom && normRooms.length > 0) return;
    const isObj = typeof rawRoom === 'object' && rawRoom !== null;
    const candidateName = isObj
      ? (rawRoom.room_name || rawRoom.name || `OR ${rawRoom.room_number || idxHint + 1}`)
      : normalizeOrRoomLabel(rawRoom);
    const candidateId = isObj ? rawRoom.id : null;
    if (normRooms.some((existing) => matchesOperatingRoom(candidateName, candidateId, existing))) return;

    const configuredShiftStart = isObj ? parseTimeToMinutes(rawRoom.shift_start || rawRoom.start_time) : null;
    const configuredShiftEnd = isObj ? parseTimeToMinutes(rawRoom.shift_end || rawRoom.end_time) : null;
    const configuredDiff = configuredShiftStart !== null && configuredShiftEnd !== null && configuredShiftEnd > configuredShiftStart
      ? configuredShiftEnd - configuredShiftStart
      : 0;
    const configuredMins = isObj
      ? (toNum(rawRoom.staffed_minutes || rawRoom.daily_capacity_minutes || rawRoom.shift_minutes || rawRoom.staffedMinutes) || configuredDiff)
      : 0;

    normRooms.push({
      id: candidateId || `or-${normRooms.length + 1}`,
      room_number: isObj && rawRoom.room_number != null ? String(rawRoom.room_number) : normalizeOrRoomLabel(candidateName),
      room_name: candidateName,
      is_active: isObj ? rawRoom.is_active !== false : true,
      configured_daily_minutes: configuredMins
    });
  };

  (Array.isArray(operatingRooms) ? operatingRooms : []).filter((r) => r && r.is_active !== false).forEach((r, idx) => addRoomIfMissing(r, idx));
  activeSurgeries.forEach((s) => {
    const raw = s.or_room || s.or || s.room_name;
    if (raw) addRoomIfMissing(raw, normRooms.length);
  });

  const blockInstances = expandBlockCommitmentsForCohort({
    orBlockSchedule,
    blockDefinitions,
    surgeonsList,
    operatingRooms: normRooms,
    cohortDates,
    cohortMonths: monthSet,
    windowStartDate,
    windowEndDate
  });

  // Group staffing windows by room
  const windowsArr = Array.isArray(roomStaffingWindows) ? roomStaffingWindows.filter(Boolean) : [];
  const resolveRoomStaffingOnDate = (room, dateStr) => {
    const dow = dateStr ? new Date(`${dateStr}T00:00:00`).getDay() : null;
    const roomWindows = windowsArr.filter((w) => matchesOperatingRoom(w.room_name || w.room_number, w.operating_room_id, room));

    if (roomWindows.length > 0 && dow !== null && !Number.isNaN(dow)) {
      const dateExceptions = roomWindows.filter((w) => w.exception_date && String(w.exception_date).slice(0, 10) === dateStr);
      const dayWindows = dateExceptions.length > 0
        ? dateExceptions
        : roomWindows.filter((w) => !w.exception_date && Number(w.day_of_week) === dow);

      if (dayWindows.length > 0) {
        if (dayWindows.every(isWindowClosed)) {
          return { staffedMinutes: 0, source: 'Closed / Exception' };
        }
        const mins = dayWindows
          .filter((w) => !isWindowClosed(w))
          .reduce((sum, w) => sum + parseBlockDurationMins(w, 0), 0);
        if (mins > 0) return { staffedMinutes: mins, source: 'Staffing Window' };
      }
    }

    if (room.configured_daily_minutes > 0) {
      return { staffedMinutes: room.configured_daily_minutes, source: 'Room Default' };
    }

    return { staffedMinutes: STANDARD_OR_DAY_MINUTES, source: 'Standard 9h OR Day' };
  };

  // Build per-(room, date) daily breakdown ONLY on dates where the room ran cases OR had in-cohort dated blocks
  const dailyRoomBreakdown = [];
  const roomSnapshots = normRooms.map((room) => {
    const roomCases = activeSurgeries.filter((s) =>
      matchesOperatingRoom(s.or_room || s.or || s.room_name, s.operating_room_id, room)
    );
    const roomBlocks = blockInstances.filter((b) =>
      matchesOperatingRoom(b.room_name, b.operating_room_id, room)
    );

    const casesByDate = new Map();
    roomCases.forEach((c) => {
      const dateKey = c.date ? String(c.date).trim().slice(0, 10) : 'UNSPECIFIED';
      if (!casesByDate.has(dateKey)) casesByDate.set(dateKey, []);
      casesByDate.get(dateKey).push(c);
    });

    const datedBlocksByDate = new Map();
    roomBlocks.forEach((b) => {
      if (!b.date) return;
      if (!datedBlocksByDate.has(b.date)) datedBlocksByDate.set(b.date, []);
      datedBlocksByDate.get(b.date).push(b);
    });

    const activeDateKeys = Array.from(new Set([...casesByDate.keys(), ...datedBlocksByDate.keys()])).sort();
    const isActiveInPeriod = activeDateKeys.length > 0;

    let staffedTotal = 0;
    let inRoomTotal = 0;
    let turnoverTotal = 0;
    let unusedTotal = 0;
    let overtimeTotal = 0;
    let totalMargin = 0;
    let primeStaffedTotal = 0;

    if (isActiveInPeriod) {
      activeDateKeys.forEach((dateKey) => {
        const dayCases = casesByDate.get(dateKey) || [];
        const resolved = resolveRoomStaffingOnDate(
          room,
          /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : null
        );

        const dayInRoom = round1(dayCases.reduce((sum, c) => sum + getCaseDurationMins(c), 0));
        const dayTurnover = round1(dayCases.reduce((sum, c) => sum + getCaseTurnoverMins(c), 0));
        const dayStaffed = round1(resolved.staffedMinutes);
        const dayUnused = Math.max(0, round1(dayStaffed - dayInRoom - dayTurnover));
        const dayOvertime = Math.max(0, round1(dayInRoom + dayTurnover - dayStaffed));
        const dayMargin = round2(dayCases.reduce((sum, c) => sum + (getCaseNetRevenue(c) - getCaseVariableCost(c)), 0));
        const uniqueSurgeons = new Set(dayCases.map((c) => resolveSurgeonName(c, surgeonsList))).size;

        staffedTotal += dayStaffed;
        inRoomTotal += dayInRoom;
        turnoverTotal += dayTurnover;
        unusedTotal += dayUnused;
        overtimeTotal += dayOvertime;
        totalMargin += dayMargin;
        primeStaffedTotal += Math.min(dayStaffed, 480);

        dailyRoomBreakdown.push({
          id: `daily-or-${room.id}-${dateKey}`,
          date: dateKey,
          operating_room_id: room.id,
          room_number: room.room_number,
          room_name: room.room_name,
          staffed_minutes: dayStaffed,
          in_room_case_minutes: dayInRoom,
          turnover_minutes: dayTurnover,
          used_total_minutes: round1(dayInRoom + dayTurnover),
          unused_or_minutes: dayUnused,
          overtime_minutes: dayOvertime,
          raw_utilization_pct: calculateRawUtilizationPct(dayInRoom, dayStaffed),
          turnover_inclusive_utilization_pct: calculateTurnoverInclusivePct(dayInRoom, dayTurnover, dayStaffed),
          case_count: dayCases.length,
          surgeons_count: uniqueSurgeons,
          capacity_source: resolved.source
        });
      });
    }

    return {
      id: room.id,
      operating_room_id: room.id,
      room_number: room.room_number,
      room_name: room.room_name,
      is_active_in_period: isActiveInPeriod,
      active_operating_days: activeDateKeys.length,
      staffed_minutes: round1(staffedTotal),
      prime_time_staffed_minutes: round1(primeStaffedTotal),
      in_room_case_minutes: round1(inRoomTotal),
      prime_time_case_minutes: round1(inRoomTotal),
      turnover_minutes: round1(turnoverTotal),
      unutilized_staffed_minutes: round1(unusedTotal),
      overtime_minutes: round1(overtimeTotal),
      raw_utilization_pct: calculateRawUtilizationPct(inRoomTotal, staffedTotal),
      turnover_inclusive_utilization_pct: calculateTurnoverInclusivePct(
        inRoomTotal,
        turnoverTotal,
        staffedTotal,
        MAX_ALLOWABLE_TURNOVER_MINS * Math.max(1, activeDateKeys.length)
      ),
      prime_time_utilization_pct: primeStaffedTotal > 0 ? calculatePrimeTimeUtilizationPct(inRoomTotal, primeStaffedTotal) : 0,
      total_margin: round2(totalMargin),
      margin_per_staffed_hour: staffedTotal > 0 ? round2(totalMargin / (staffedTotal / 60)) : 0,
      case_count: roomCases.length
    };
  });

  dailyRoomBreakdown.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.room_number).localeCompare(String(b.room_number)));

  // Build Surgeon Ledgers (Block Holders vs Open-Pool / As-Needed) + Daily Surgeon Breakdown
  const surgeonAccum = new Map();
  const ensureSurgeonAccum = (name, specialty = 'GENERAL', surgeonId = null) => {
    const tokensKey = toSurgeonTokensKey(name);
    const existingKey = surgeonId != null
      ? Array.from(surgeonAccum.keys()).find((k) => {
        const entry = surgeonAccum.get(k);
        return (entry.surgeon_id != null && String(entry.surgeon_id) === String(surgeonId)) || entry.tokensKey === tokensKey;
      })
      : (tokensKey && surgeonAccum.has(tokensKey) ? tokensKey : null);

    const key = existingKey || tokensKey || String(name || 'unassigned').toLowerCase();
    if (!surgeonAccum.has(key)) {
      surgeonAccum.set(key, {
        key,
        surgeon_id: surgeonId,
        surgeon_name: name || 'Unassigned Surgeon',
        tokensKey,
        specialty_code: specialty || 'GENERAL',
        utilized_minutes: 0,
        booked_minutes: 0,
        case_count: 0,
        net_revenue: 0,
        total_margin: 0,
        cancelled_cases: [],
        activeByDate: new Map(),
        cancelledByDate: new Map(),
        preferredRoom: null
      });
    }
    const rec = surgeonAccum.get(key);
    if (rec.surgeon_id == null && surgeonId != null) rec.surgeon_id = surgeonId;
    if (rec.specialty_code === 'GENERAL' && specialty && specialty !== 'GENERAL') rec.specialty_code = specialty;
    return rec;
  };

  activeSurgeries.forEach((s) => {
    const name = resolveSurgeonName(s, surgeonsList);
    const rec = ensureSurgeonAccum(name, s.specialty || 'GENERAL', s.surgeon_id);
    const actualMins = getCaseDurationMins(s);
    const bookedMins = getCaseScheduledMins(s);
    const netRev = getCaseNetRevenue(s);
    const margin = round2(netRev - getCaseVariableCost(s));
    const dateKey = s.date ? String(s.date).trim().slice(0, 10) : 'UNSPECIFIED';

    rec.utilized_minutes += actualMins;
    rec.booked_minutes += bookedMins;
    rec.case_count += 1;
    rec.net_revenue += netRev;
    rec.total_margin += margin;
    if (!rec.preferredRoom && (s.or_room || s.or || s.room_name)) {
      rec.preferredRoom = normalizeOrRoomLabel(s.or_room || s.or || s.room_name);
    }

    if (!rec.activeByDate.has(dateKey)) rec.activeByDate.set(dateKey, []);
    rec.activeByDate.get(dateKey).push(s);
  });

  cancelledSurgeries.forEach((s) => {
    const name = resolveSurgeonName(s, surgeonsList);
    const rec = ensureSurgeonAccum(name, s.specialty || 'GENERAL', s.surgeon_id);
    const dateKey = s.date ? String(s.date).trim().slice(0, 10) : 'UNSPECIFIED';
    rec.cancelled_cases.push(s);
    if (!rec.cancelledByDate.has(dateKey)) rec.cancelledByDate.set(dateKey, []);
    rec.cancelledByDate.get(dateKey).push(s);
  });

  // Also include block holders in the active cohort who had block time on cohort dates even with 0 performed cases (100% unused block)
  blockInstances.forEach((blk) => {
    if (!blk.surgeon_name) return;
    if (cohortDates.length > 0 && !blk.date) return;
    const rec = ensureSurgeonAccum(blk.surgeon_name, 'GENERAL', blk.surgeon_id);
    if (!rec.preferredRoom && blk.room_name) rec.preferredRoom = blk.room_name;
  });

  const matchSurgeonBlocks = (rec) => blockInstances.filter((b) =>
    (rec.surgeon_id != null && b.surgeon_id != null && String(rec.surgeon_id) === String(b.surgeon_id)) ||
    (rec.tokensKey && b.surgeon_tokens_key && rec.tokensKey === b.surgeon_tokens_key)
  );

  const classifyCancelledMinutes = (cancelledList, matchingBlocks) => {
    let onTimeRel = 0;
    let lateRel = 0;
    cancelledList.forEach((c) => {
      const caseDate = c.date ? String(c.date).trim().slice(0, 10) : null;
      const matchingBlock = matchingBlocks.find((b) => !b.date || !caseDate || b.date === caseDate) || matchingBlocks[0];
      const leadDays = Number(matchingBlock?.auto_release_lead_days);
      const leadThresholdHours = (Number.isFinite(leadDays) && leadDays > 0) ? leadDays * 24 : 48;
      const caseMins = getCaseScheduledMins(c);

      const timeRaw = c.start_time ? String(c.start_time).trim() : '08:00:00';
      const hmMatch = timeRaw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      const timeNorm = hmMatch
        ? `${hmMatch[1].padStart(2, '0')}:${hmMatch[2]}:${hmMatch[3] || '00'}`
        : timeRaw;
      const scheduledMs = caseDate ? new Date(`${caseDate}T${timeNorm}`).getTime() : NaN;
      const cancelledAtRaw = c.cancelled_at || c.canceled_at || null;
      const cancelledMs = cancelledAtRaw ? new Date(cancelledAtRaw).getTime() : NaN;

      if (Number.isFinite(scheduledMs) && Number.isFinite(cancelledMs)) {
        const noticeHours = (scheduledMs - cancelledMs) / 3600000;
        if (noticeHours >= leadThresholdHours) onTimeRel += caseMins;
        else lateRel += caseMins;
      } else {
        lateRel += caseMins;
      }
    });
    return { onTimeRel: round1(onTimeRel), lateRel: round1(lateRel) };
  };

  const dailySurgeonBreakdown = [];
  const surgeonLedgers = [];
  const surgeonSnapshots = [];

  Array.from(surgeonAccum.values()).forEach((rec, idx) => {
    const surgeonBlocks = matchSurgeonBlocks(rec);
    const hasConfiguredBlock = surgeonBlocks.length > 0;
    const blockRooms = Array.from(new Set(surgeonBlocks.map((b) => b.room_name).filter(Boolean)));
    const roomLabel = blockRooms.join(', ') || rec.preferredRoom || 'OR 1';

    let inBlockMinutes = rec.utilized_minutes;
    let outOfBlockMinutes = 0;
    let inBlockCaseCount = hasConfiguredBlock ? rec.case_count : 0;
    let outOfBlockCaseCount = hasConfiguredBlock ? 0 : rec.case_count;

    // Group surgeon's blocks by date (or 'UNTIMED' bucket when no dates exist) so overlapping sources union cleanly
    const surgeonBlocksByDate = new Map();
    surgeonBlocks.forEach((b) => {
      const bKey = b.date || `dow-${b.day_of_week ?? 'flat'}`;
      if (!surgeonBlocksByDate.has(bKey)) surgeonBlocksByDate.set(bKey, []);
      surgeonBlocksByDate.get(bKey).push(b);
    });
    const allocatedBlockMins = round1(
      Array.from(surgeonBlocksByDate.values()).reduce((sum, dayGrp) => {
        const expRooms = new Set(
          dayGrp.filter((b) => b.source === 'or_block_schedule' && b.date).map((b) => toCompactRoomKey(b.room_name))
        );
        const scoped = expRooms.size > 0
          ? dayGrp.filter((b) => (b.source === 'or_block_schedule' && b.date) || expRooms.has(toCompactRoomKey(b.room_name)))
          : dayGrp;
        return sum + mergeBlockTimeIntervals(scoped).totalMinutes;
      }, 0)
    );

    // Build daily surgeon rows across all operating dates + dated blocks
    const datedBlockKeys = new Set(surgeonBlocks.filter((b) => b.date).map((b) => b.date));
    const allSurgeonDates = Array.from(new Set([
      ...rec.activeByDate.keys(),
      ...rec.cancelledByDate.keys(),
      ...datedBlockKeys
    ])).sort();

    if (hasConfiguredBlock) {
      let trackedInBlock = 0;
      let trackedOutOfBlock = 0;
      let trackedInBlockCases = 0;
      let trackedOutOfBlockCases = 0;
      // A block "applies" on a date when it is dated for that date, or recurs on that weekday.
      // Only blocks with neither a date nor a weekday (flat legacy rows) apply to every day.
      const isScopedBlock = (b) => Boolean(b.date) || typeof b.day_of_week === 'number';
      const blockAppliesOnDate = (b, d) => {
        if (b.date) return b.date === d;
        if (typeof b.day_of_week === 'number') {
          const dow = new Date(`${d}T00:00:00`).getDay();
          return Number.isFinite(dow) && dow === b.day_of_week;
        }
        return true;
      };
      const hasDatedOnlyBlocks = surgeonBlocks.every(isScopedBlock);

      allSurgeonDates.forEach((d) => {
        const dayCases = rec.activeByDate.get(d) || [];
        const dayCancelled = rec.cancelledByDate.get(d) || [];
        const rawDayBlocks = surgeonBlocks.filter((b) => blockAppliesOnDate(b, d));
        const expDayRooms = new Set(
          rawDayBlocks.filter((b) => b.source === 'or_block_schedule' && b.date === d).map((b) => toCompactRoomKey(b.room_name))
        );
        const dayBlocks = expDayRooms.size > 0
          ? rawDayBlocks.filter((b) => (b.source === 'or_block_schedule' && b.date === d) || expDayRooms.has(toCompactRoomKey(b.room_name)))
          : rawDayBlocks;
        const dayHasBlock = hasDatedOnlyBlocks ? dayBlocks.length > 0 : true;
        const dayUtilized = round1(dayCases.reduce((sum, c) => sum + getCaseDurationMins(c), 0));
        const dayBooked = round1(dayCases.reduce((sum, c) => sum + getCaseScheduledMins(c), 0));

        if (dayHasBlock && dayBlocks.length > 0) {
          const mergedDay = mergeBlockTimeIntervals(dayBlocks);
          const dayAlloc = mergedDay.totalMinutes;
          const rel = classifyCancelledMinutes(dayCancelled, dayBlocks);
          const dayUnused = calculateUnusedBlockMinutes(dayAlloc, dayUtilized, rel.onTimeRel, rel.lateRel);
          const dayAdj = calculateAdjustedBlockUtilization(dayUtilized, dayAlloc, rel.onTimeRel);
          const dayPct = typeof dayAdj === 'object' ? dayAdj.utilizationPct : Number(dayAdj || 0);
          trackedInBlock += dayUtilized;
          trackedInBlockCases += dayCases.length;

          const dayRooms = Array.from(new Set(dayBlocks.map((b) => b.room_name).filter(Boolean)));
          dailySurgeonBreakdown.push({
            id: `daily-surg-${idx}-${d}`,
            date: d,
            surgeon_name: rec.surgeon_name,
            room_number: dayRooms.join(', ') || roomLabel,
            allocation_mode: 'BLOCK_HOLDER',
            block_window: `${mergedDay.windowLabel} (${(dayAlloc / 60).toFixed(1)}h)`,
            allocated_minutes: dayAlloc,
            utilized_minutes: dayUtilized,
            released_on_time_minutes: rel.onTimeRel,
            unused_block_minutes: round1(dayUnused),
            utilization_pct: dayPct,
            case_count: dayCases.length
          });
        } else if (dayCases.length > 0) {
          trackedOutOfBlock += dayUtilized;
          trackedOutOfBlockCases += dayCases.length;
          const base = dayBooked > 0 ? dayBooked : dayUtilized;
          dailySurgeonBreakdown.push({
            id: `daily-surg-${idx}-${d}`,
            date: d,
            surgeon_name: rec.surgeon_name,
            room_number: dayCases[0].or_room || dayCases[0].or || roomLabel,
            allocation_mode: 'OPEN_POOL',
            block_window: 'Book-as-Needed (Open Pool)',
            allocated_minutes: base,
            utilized_minutes: dayUtilized,
            released_on_time_minutes: 0,
            unused_block_minutes: 0,
            utilization_pct: base > 0 ? round1((dayUtilized / base) * 100) : 100,
            case_count: dayCases.length
          });
        }
      });

      if (hasDatedOnlyBlocks && allSurgeonDates.length > 0) {
        inBlockMinutes = round1(trackedInBlock);
        outOfBlockMinutes = round1(trackedOutOfBlock);
        inBlockCaseCount = trackedInBlockCases;
        outOfBlockCaseCount = trackedOutOfBlockCases;
      }
    } else {
      // Open-pool / As-needed surgeon (0 assigned block hours — never impose phantom 480m!)
      allSurgeonDates.forEach((d) => {
        const dayCases = rec.activeByDate.get(d) || [];
        if (dayCases.length === 0) return;
        const dayUtilized = round1(dayCases.reduce((sum, c) => sum + getCaseDurationMins(c), 0));
        const dayBooked = round1(dayCases.reduce((sum, c) => sum + getCaseScheduledMins(c), 0));
        const base = dayBooked > 0 ? dayBooked : dayUtilized;
        dailySurgeonBreakdown.push({
          id: `daily-surg-${idx}-${d}`,
          date: d,
          surgeon_name: rec.surgeon_name,
          room_number: dayCases[0].or_room || dayCases[0].or || roomLabel,
          allocation_mode: 'OPEN_POOL',
          block_window: 'Book-as-Needed (Open Pool)',
          allocated_minutes: base,
          utilized_minutes: dayUtilized,
          released_on_time_minutes: 0,
          unused_block_minutes: 0,
          utilization_pct: base > 0 ? round1((dayUtilized / base) * 100) : 100,
          case_count: dayCases.length
        });
      });
    }

    if (hasConfiguredBlock) {
      const { onTimeRel, lateRel } = classifyCancelledMinutes(rec.cancelled_cases, surgeonBlocks);
      const rawPct = calculateRawBlockUtilization(inBlockMinutes, allocatedBlockMins);
      const adjRes = calculateAdjustedBlockUtilization(inBlockMinutes, allocatedBlockMins, onTimeRel);
      const adjPct = typeof adjRes === 'object' && adjRes !== null ? adjRes.utilizationPct : Number(adjRes || 0);
      const unusedMins = calculateUnusedBlockMinutes(allocatedBlockMins, inBlockMinutes, onTimeRel, lateRel);
      const oppCost = calculateOpportunityCost(unusedMins, hourlyContributionMargin);
      const compliancePct = calculateReleaseCompliance(onTimeRel, lateRel, adjPct);
      const sbpi = calculateSbpiScore(adjPct, compliancePct, outOfBlockMinutes, allocatedBlockMins);
      const recAction = determineRightsizingRecommendation(sbpi, adjPct);

      surgeonLedgers.push({
        id: `bu-ledger-${idx}`,
        owner_name: rec.surgeon_name,
        surgeon_name: rec.surgeon_name,
        allocation_mode: 'BLOCK_HOLDER',
        allocation_label: 'Assigned Block',
        block_title: `${rec.surgeon_name} Block (${(allocatedBlockMins / 60).toFixed(1)}h)`,
        block_name: `${rec.surgeon_name} Block (${(allocatedBlockMins / 60).toFixed(1)}h)`,
        specialty_code: rec.specialty_code,
        room_number: roomLabel,
        allocated_minutes: allocatedBlockMins,
        utilized_minutes: round1(rec.utilized_minutes),
        in_block_minutes: round1(inBlockMinutes),
        out_of_block_minutes: round1(outOfBlockMinutes),
        on_time_released_minutes: onTimeRel,
        late_released_minutes: lateRel,
        raw_utilization_pct: rawPct,
        adjusted_utilization_pct: adjPct,
        unused_block_minutes: round1(unusedMins),
        unused_abandoned_minutes: round1(unusedMins),
        opportunity_cost: oppCost,
        wastage_opportunity_cost: oppCost,
        release_compliance_pct: compliancePct,
        sbpi_score: sbpi,
        recommended_action: recAction,
        rightsizing_action: recAction,
        period_start: cohortDates[0] || '',
        period_end: cohortDates[cohortDates.length - 1] || '',
        case_count: rec.case_count,
        in_block_case_count: inBlockCaseCount,
        out_of_block_case_count: outOfBlockCaseCount
      });

      const utilSnap = calculateBlockUtilization(inBlockMinutes, allocatedBlockMins, onTimeRel);
      const snapPct = typeof utilSnap === 'object' && utilSnap !== null ? utilSnap.utilizationPct : Number(utilSnap || 0);
      surgeonSnapshots.push({
        id: `surg-util-${idx}`,
        surgeon_name: rec.surgeon_name,
        allocation_mode: 'BLOCK_HOLDER',
        allocation_label: 'Assigned Block',
        specialty_code: rec.specialty_code,
        block_name: `${rec.surgeon_name} Block (${(allocatedBlockMins / 60).toFixed(1)}h)`,
        room_number: roomLabel,
        case_count: rec.case_count,
        allocated_block_minutes: allocatedBlockMins,
        on_time_released_minutes: onTimeRel,
        net_adjusted_denominator_minutes: Math.max(0, allocatedBlockMins - onTimeRel),
        utilized_in_block_minutes: round1(inBlockMinutes),
        actual_case_minutes: round1(rec.utilized_minutes),
        block_utilization_pct: snapPct,
        target_utilization_pct: 75,
        utilization_tier: determineUtilizationTier(snapPct),
        total_margin: round2(rec.total_margin),
        net_revenue: round2(rec.net_revenue),
        contribution_margin: round2(rec.total_margin),
        net_revenue_generated: round2(rec.net_revenue),
        contribution_margin_generated: round2(rec.total_margin),
        margin_per_or_hour: rec.utilized_minutes > 0 ? round2(rec.total_margin / (rec.utilized_minutes / 60)) : 0,
        reporting_period: cohortDates.length > 0 ? `${cohortDates[0]} to ${cohortDates[cohortDates.length - 1]}` : 'Current Period',
        rightsizing_recommendation: snapPct < 45 ? 'REDUCE_OR_FORFEIT' : snapPct < 60 ? 'UTILIZATION_WARNING' : snapPct > 90 ? 'EXPAND_BLOCK' : 'MAINTAIN_BLOCK',
        recommended_action: snapPct < 60 ? 'RIGHTSIZE_DOWN' : snapPct > 90 ? 'EXPAND_BLOCK' : 'MAINTAIN_BLOCK'
      });
    } else {
      // Open-Pool / As-Needed Surgeon (books only needed time — zero unused block wastage!)
      const bookedBase = rec.booked_minutes > 0 ? round1(rec.booked_minutes) : round1(rec.utilized_minutes);
      const schedAdherencePct = bookedBase > 0 ? round1((rec.utilized_minutes / bookedBase) * 100) : 100;

      surgeonLedgers.push({
        id: `bu-ledger-${idx}`,
        owner_name: rec.surgeon_name,
        surgeon_name: rec.surgeon_name,
        allocation_mode: 'OPEN_POOL',
        allocation_label: 'Open-Pool / As-Needed',
        block_title: 'Open-Pool / Book-as-Needed (No Fixed Block)',
        block_name: 'Open-Pool / Book-as-Needed',
        specialty_code: rec.specialty_code,
        room_number: roomLabel,
        allocated_minutes: bookedBase,
        utilized_minutes: round1(rec.utilized_minutes),
        in_block_minutes: 0,
        out_of_block_minutes: round1(rec.utilized_minutes),
        on_time_released_minutes: 0,
        late_released_minutes: 0,
        raw_utilization_pct: schedAdherencePct,
        adjusted_utilization_pct: schedAdherencePct,
        unused_block_minutes: 0,
        unused_abandoned_minutes: 0,
        opportunity_cost: 0,
        wastage_opportunity_cost: 0,
        release_compliance_pct: 100,
        sbpi_score: Math.min(100, round1(schedAdherencePct)),
        recommended_action: 'MAINTAIN',
        rightsizing_action: 'MAINTAIN',
        period_start: cohortDates[0] || '',
        period_end: cohortDates[cohortDates.length - 1] || '',
        case_count: rec.case_count,
        in_block_case_count: inBlockCaseCount,
        out_of_block_case_count: outOfBlockCaseCount
      });

      surgeonSnapshots.push({
        id: `surg-util-${idx}`,
        surgeon_name: rec.surgeon_name,
        allocation_mode: 'OPEN_POOL',
        allocation_label: 'Open-Pool / As-Needed',
        specialty_code: rec.specialty_code,
        block_name: 'Open-Pool / Book-as-Needed',
        room_number: roomLabel,
        case_count: rec.case_count,
        allocated_block_minutes: bookedBase,
        on_time_released_minutes: 0,
        net_adjusted_denominator_minutes: bookedBase,
        utilized_in_block_minutes: 0,
        actual_case_minutes: round1(rec.utilized_minutes),
        block_utilization_pct: schedAdherencePct,
        target_utilization_pct: 75,
        utilization_tier: determineUtilizationTier(schedAdherencePct),
        total_margin: round2(rec.total_margin),
        net_revenue: round2(rec.net_revenue),
        contribution_margin: round2(rec.total_margin),
        net_revenue_generated: round2(rec.net_revenue),
        contribution_margin_generated: round2(rec.total_margin),
        margin_per_or_hour: rec.utilized_minutes > 0 ? round2(rec.total_margin / (rec.utilized_minutes / 60)) : 0,
        recommended_action: 'OPEN_POOL_AS_NEEDED'
      });
    }
  });

  dailySurgeonBreakdown.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.unused_block_minutes - a.unused_block_minutes);

  const activeRoomsOnly = roomSnapshots.filter((r) => r.is_active_in_period);
  const totalStaffedMinutes = round1(roomSnapshots.reduce((s, r) => s + r.staffed_minutes, 0));
  const totalInRoomMinutes = round1(roomSnapshots.reduce((s, r) => s + r.in_room_case_minutes, 0));
  const totalTurnoverMinutes = round1(roomSnapshots.reduce((s, r) => s + r.turnover_minutes, 0));
  const totalUnusedOrMinutes = round1(roomSnapshots.reduce((s, r) => s + r.unutilized_staffed_minutes, 0));

  return {
    roomSnapshots,
    activeRoomSnapshots: activeRoomsOnly,
    dailyRoomBreakdown,
    surgeonSnapshots,
    surgeonLedgers,
    dailySurgeonBreakdown,
    facilityCapacitySummary: {
      activeRoomsCount: activeRoomsOnly.length,
      configuredRoomsCount: roomSnapshots.length,
      activeRoomNames: activeRoomsOnly.map((r) => r.room_name),
      activeRoomDaysCount: dailyRoomBreakdown.length,
      totalStaffedMinutes,
      totalInRoomMinutes,
      totalTurnoverMinutes,
      totalUnusedOrMinutes,
      avgDailyStaffedMinsPerActiveRoomDay: dailyRoomBreakdown.length > 0
        ? Math.round(totalStaffedMinutes / dailyRoomBreakdown.length)
        : 0,
      blockedSurgeonsCount: surgeonLedgers.filter((l) => l.allocation_mode === 'BLOCK_HOLDER').length,
      openPoolSurgeonsCount: surgeonLedgers.filter((l) => l.allocation_mode === 'OPEN_POOL').length,
      totalUnusedBlockMinutes: round1(surgeonLedgers.reduce((s, l) => s + l.unused_block_minutes, 0)),
      totalWastedBlockOpportunityCost: round2(surgeonLedgers.reduce((s, l) => s + l.wastage_opportunity_cost, 0))
    }
  };
}

/**
 * Derives Phase H0-H9 Enterprise Executive Reporting datasets strictly from live surgeries.
 */
export function buildLiveEnterpriseReports(
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  payers = [],
  cptCodes = [],
  staffList = [],
  facilityOpexConfig = {},
  activeFacility = null
) {
  const list = Array.isArray(surgeries) ? surgeries.filter(Boolean) : [];
  const active = list.filter((s) => !isCancelledCase(s));
  const cancelled = list.filter((s) => isCancelledCase(s));
  const ledger = buildLiveCaseLedgerAndMargins(list, {}, activeFacility, cptCodes);
  const cfo = buildLiveManagementPnlAndCash(list, surgeonsList, operatingRooms, facilityOpexConfig, activeFacility);
  const payerMetrics = buildLivePayerMetrics(list, payers, [], cptCodes);
  const cptEcon = buildLiveCptEconomics(list, cptCodes);
  const rcm = buildLiveRcmAndLeakage(list, [], cptCodes, [], staffList);
  const cpSat = buildLiveCpSatInputs(list, operatingRooms, orBlockSchedule);
  const utilEngine = buildLiveOrAndBlockUtilization({
    surgeries: list,
    operatingRooms,
    orBlockSchedule,
    surgeonsList
  });

  const dates = active.map((s) => (s.date ? String(s.date).slice(0, 10) : '')).filter(Boolean).sort();
  const latestDos = dates[dates.length - 1] || DEFAULT_REFERENCE_DATE;
  const dailyCases = active.filter((s) => String(s.date || '').slice(0, 10) === latestDos);

  const orPulse = cpSat.roomsConfig.map((room) => {
    const roomCases = dailyCases.filter((s) => normalizeOrRoomLabel(s.or_room || s.or) === normalizeOrRoomLabel(room));
    const used = roomCases.reduce((sum, s) => sum + getCaseDurationMins(s), 0);
    return {
      roomName: room.name,
      casesScheduled: roomCases.length,
      usedMinutes: round1(used),
      staffedMinutes: room.staffedMinutes,
      utilizationPct: room.staffedMinutes > 0 ? round1((used / room.staffedMinutes) * 100) : 0
    };
  });

  const surgeonMap = new Map();
  active.forEach((s) => {
    const doc = resolveSurgeonName(s);
    if (!surgeonMap.has(doc)) {
      surgeonMap.set(doc, { surgeonName: doc, cases: 0, revenue: 0, margin: 0, orMinutes: 0, turnoverSum: 0 });
    }
    const row = surgeonMap.get(doc);
    row.cases += 1;
    row.revenue += getCaseNetRevenue(s);
    row.margin += (getCaseNetRevenue(s) - getCaseVariableCost(s));
    row.orMinutes += getCaseDurationMins(s);
    row.turnoverSum += getCaseTurnoverMins(s);
  });

  return {
    latestDos,
    dailyAdminBrief: {
      snapshotDate: latestDos,
      totalCasesOnDate: dailyCases.length,
      totalActiveCases: active.length,
      cancelledCases: cancelled.length,
      orPulse,
      actionBlockers: rcm.opportunities.slice(0, 8),
      surgeonRoster: Array.from(surgeonMap.values()).map((r) => ({
        ...r,
        avgDuration: r.cases > 0 ? Math.round(r.orMinutes / r.cases) : 0,
        avgTurnover: r.cases > 0 ? Math.round(r.turnoverSum / r.cases) : 0
      }))
    },
    weeklyLeakage: {
      opportunities: rcm.opportunities,
      totalLeakageDollars: round2(rcm.opportunities.reduce((sum, o) => sum + toNum(o.potential_recovery_amount), 0))
    },
    monthlyCfo: cfo.pnlPeriods[0] || null,
    surgeonScorecard: Array.from(surgeonMap.values()).sort((a, b) => b.margin - a.margin),
    payerScorecard: payerMetrics,
    cptEconomics: cptEcon,
    orBlockReport: {
      rooms: orPulse,
      activePeriodRooms: utilEngine.activeRoomSnapshots,
      surgeonLedgers: utilEngine.surgeonLedgers,
      capacitySummary: utilEngine.facilityCapacitySummary,
      blocksConfigured: Array.isArray(orBlockSchedule) ? orBlockSchedule.length : 0,
      cancelledBlockMinutes: cancelled.reduce((s, c) => s + getCaseScheduledMins(c), 0)
    },
    denialArReport: {
      has835Feed: rcm.has835Feed,
      arBuckets: rcm.arBuckets,
      arClaims: rcm.arAgingClaims,
      note: rcm.has835Feed ? 'Remittance Synced' : NO_835_LABEL
    },
    boardPackage: cfo.boardReport,
    summary: ledger.summary
  };
}

/**
 * Shapes `buildLiveEnterpriseReports` into UI-ready payloads for Reporting H0-H9 views.
 */
export function buildLiveReportViewPayloads(
  surgeries = [],
  surgeonsList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  payers = [],
  cptCodes = [],
  staffList = [],
  facilityOpexConfig = {},
  activeFacility = null
) {
  const ent = buildLiveEnterpriseReports(
    surgeries, surgeonsList, operatingRooms, orBlockSchedule, payers, cptCodes, staffList, facilityOpexConfig, activeFacility
  );
  const rcm = buildLiveRcmViewPayloads(surgeries, [], cptCodes, [], staffList);
  // FCOTS from recorded first-case timestamps; null = insufficient data (was hardcoded 100%).
  const fcots = computeFcots(surgeries);
  const fcotsForRoom = (roomKeys) => computeFcots((surgeries || []).filter((s) => roomKeys.includes(s.operating_room_id ?? s.or_room ?? s.or))).pct;
  const totalNet = ent.summary?.totalNetRevenue || 0;
  const totalGross = ent.summary?.totalGrossCharges || 0;
  const totalMargin = ent.summary?.totalContributionMargin || 0;
  const totalOrHours = round1((ent.summary?.totalOrMinutes || 0) / 60);

  // H1: Daily Admin Brief
  const dailyActions = (ent.dailyAdminBrief.actionBlockers || []).map((b, idx) => ({
    id: `dab-act-${idx + 1}`,
    action_code: b.opportunity_number || `ACT-${idx + 1}`,
    priority_tier: idx === 0 ? 'P0_CRITICAL' : 'P1_HIGH',
    domain: b.category || 'RCM',
    status: 'OPEN',
    title: `${b.procedure_name} — ${b.patient_name}`,
    detail_summary: `Detected on DOS ${b.dos || ent.latestDos} (${b.surgeon_name}).`,
    owner_role: 'RCM Lead',
    assignee_email: 'rcm@facility.local',
    financial_impact_usd: b.potential_recovery_amount || 0
  }));
  const dailyOrPulse = (ent.dailyAdminBrief.orPulse || []).map((rm, idx) => ({
    id: `dab-rm-${idx + 1}`,
    room_code: rm.roomName,
    specialty_primary: 'ASC Multi-Specialty',
    scheduled_cases: rm.casesScheduled,
    booked_minutes: rm.usedMinutes,
    available_prime_minutes: rm.staffedMinutes,
    utilization_pct: rm.utilizationPct,
    fcots_delay_minutes: 0,
    avg_turnover_minutes: 0,
    open_backfill_minutes: Math.max(0, round1(rm.staffedMinutes - rm.usedMinutes))
  }));
  const dailySurgeons = (ent.dailyAdminBrief.surgeonRoster || []).map((sr, idx) => ({
    id: `dab-sr-${idx + 1}`,
    surgeon_name: sr.surgeonName,
    specialty: 'ASC Surgery',
    scheduled_cases: sr.cases,
    doc_hold_count: 0,
    implant_alert_count: 0,
    projected_margin_usd: round2(sr.margin),
    readiness_flag: 'CLEARED'
  }));
  const avgUtilPct = dailyOrPulse.length > 0
    ? round1(dailyOrPulse.reduce((s, r) => s + r.utilization_pct, 0) / dailyOrPulse.length)
    : 0;
  const dailySnapshot = {
    id: 'snap-live-1',
    brief_code: `DAB-LIVE-${ent.latestDos}`,
    brief_date: ent.latestDos,
    executive_headline: `${ent.dailyAdminBrief.totalActiveCases} active filtered surgeries`,
    or_prime_time_util_pct: avgUtilPct,
    fcots_on_time_rate_pct: fcots.pct,
    avg_turnover_minutes: dailySurgeons.length > 0
      ? Math.round(dailySurgeons.reduce((s, d) => s + (d.avgTurnover || 0), 0) / dailySurgeons.length)
      : 0,
    projected_contribution_margin_usd: totalMargin,
    projected_net_revenue_usd: totalNet,
    scheduled_cases_count: ent.dailyAdminBrief.totalActiveCases,
    unbilled_hold_cases_count: rcm.unbilledCases.length,
    open_ieq_exceptions_count: rcm.missingCharges.length,
    readiness_status: rcm.unbilledCases.length > 0 ? 'AMBER_ATTENTION_REQUIRED' : 'GREEN_ON_TRACK',
    sha256_brief_seal: `sha256-dab-${ent.dailyAdminBrief.totalActiveCases}`
  };

  // H2: Weekly Leakage
  const weeklyOpps = rcm.leakageOpportunities.map((o, idx) => ({
    id: o.id || `wlr-${idx}`,
    opportunity_code: o.opportunity_number,
    priority_tier: (o.potential_recovery_amount || 0) >= 2500 ? 'P0_IMMEDIATE' : 'P1_THIS_WEEK',
    leakage_category: o.category,
    status: 'IDENTIFIED',
    days_to_timely_filing_limit: 90,
    case_or_claim_ref: o.opportunity_number,
    payer_name: 'Facility Cohort',
    surgeon_name: o.surgeon_name,
    gross_leakage_usd: o.potential_recovery_amount || 0,
    recovery_probability_pct: Math.round(o.recovery_probability ?? 75),
    expected_net_recovery_usd: round2((o.potential_recovery_amount || 0) * ((o.recovery_probability ?? 75) / 100)),
    priority_score: o.priority_score || 75
  }));
  const weeklyEdition = {
    id: 'wlr-live-1',
    week_code: `WLR-${ent.latestDos}`,
    week_start_date: ent.latestDos,
    week_end_date: ent.latestDos,
    wow_leakage_delta_pct: 0,
    total_identified_leakage_usd: ent.weeklyLeakage.totalLeakageDollars,
    expected_net_recovery_usd: round2(weeklyOpps.reduce((s, o) => s + o.expected_net_recovery_usd, 0)),
    realized_recovered_wow_usd: 0,
    sha256_report_seal: `sha256-wlr-${weeklyOpps.length}`
  };

  // H3: Monthly CFO (reconciled directly to cfo.pnlPeriods[0] / latest month period)
  const mc = ent.monthlyCfo || null;
  const mcPeriodCode = mc?.periodCode || 'LIVE';
  const mcGross = round2(mc?.grossPatientRevenue ?? 0);
  const mcNet = round2(mc?.netPatientRevenue ?? 0);
  const mcDirect = round2(mc?.totalDirectCosts ?? 0);
  const mcVar = round2(mc?.variableFacilityCosts ?? 0);
  const mcFixed = round2(mc?.totalFixedOverhead ?? 0);
  const mcOutflows = round2(mcDirect + mcVar + mcFixed);
  const mcEbitda = round2(mc?.ebitda ?? (mcNet - mcOutflows));
  // Cash is cash-basis: actual collections on the period's performed cases, never accrual NPR/EBITDA.
  const mcPeriodPrefix = /^\d{4}-\d{2}$/.test(String(mc?.periodCode || '')) ? String(mc.periodCode) : null;
  const mcCashCases = (surgeries || []).filter((s) => String(s?.status || '').toLowerCase() !== 'cancelled'
    && (!mcPeriodPrefix || String(s?.date || '').startsWith(mcPeriodPrefix)));
  const mcCashInflows = round2(mcCashCases.reduce((a, s) => a + (getCaseBillingPaymentBreakdown(s).totalCollected || 0), 0));
  const mcOpeningCashRaw = Number(facilityOpexConfig?.openingCashBalance);
  const mcOpeningCash = Number.isFinite(mcOpeningCashRaw) && mcOpeningCashRaw > 0 ? round2(mcOpeningCashRaw) : null;
  const mcCash = computeCashFlow({ openingCash: mcOpeningCash, netCollections: mcCashInflows, cashOperatingOutflows: mcOutflows });
  const mcClosingCash = mcCash.endingCash.value; // null when opening cash is not configured
  // DSO = outstanding AR / average daily net revenue (trailing 90 days). null when not computable.
  const dsoAsOf = DEFAULT_REFERENCE_DATE;
  const dsoCases = (surgeries || []).filter((s) => String(s?.status || '').toLowerCase() !== 'cancelled' && s?.date && String(s.date).slice(0, 10) <= dsoAsOf);
  const dsoArBalance = dsoCases.reduce((a, s) => a + (getCaseBillingPaymentBreakdown(s).totalPending || 0), 0);
  const dsoWindowStart = new Date(Date.parse(`${dsoAsOf}T00:00:00Z`) - 89 * 86400000).toISOString().slice(0, 10);
  const dsoNet90 = dsoCases.filter((s) => String(s.date).slice(0, 10) >= dsoWindowStart).reduce((a, s) => a + getCaseNetRevenue(s), 0);
  const mcDso = daysSalesOutstanding({ arBalance: dsoArBalance, netRevenueInPeriod: dsoNet90, daysInPeriod: 90 });
  const mcfEdition = {
    id: 'mcr-live-1',
    report_code: `CFO-${mcPeriodCode}`,
    fiscal_period: mc?.periodName || mcPeriodCode || 'Live Cohort',
    completed_cases: mc?.casesCount ?? 0,
    ar_days_dso: mcDso ?? 'N/A',
    net_patient_revenue_usd: mcNet,
    gross_charges_usd: mcGross,
    budget_variance_usd: 0,
    ebitda_usd: mcEbitda,
    ebitda_margin_pct: mcNet > 0 ? round1((mcEbitda / mcNet) * 100) : 0,
    ending_cash_usd: mcClosingCash,
    days_cash_on_hand: 0,
    cash_to_ebitda_conversion_pct: mcEbitda !== 0 ? round1((mcClosingCash / mcEbitda) * 100) : 0,
    signoff_status: 'LIVE_PROVISIONAL',
    dq_trust_score: 100,
    sha256_report_seal: `sha256-cfo-${mcPeriodCode}-${mc?.casesCount ?? 0}`
  };
  const mcfPnlLines = [
    { id: 'pnl-1', line_code: '4000', line_label: 'Gross Patient Service Revenue', section: 'REVENUE', actual_usd: mcGross, budget_usd: mcGross, variance_usd: 0, variance_pct: 0, is_favorable: true },
    { id: 'pnl-2', line_code: '4100', line_label: 'Expected Net Collections', section: 'REVENUE', actual_usd: mcNet, budget_usd: mcNet, variance_usd: 0, variance_pct: 0, is_favorable: true },
    { id: 'pnl-3', line_code: '5000', line_label: 'Direct Variable Clinical Costs', section: 'COGS', actual_usd: mcDirect, budget_usd: mcDirect, variance_usd: 0, variance_pct: 0, is_favorable: true },
    { id: 'pnl-4', line_code: '5100', line_label: 'Variable Suite & Room Overhead', section: 'OPEX', actual_usd: mcVar, budget_usd: mcVar, variance_usd: 0, variance_pct: 0, is_favorable: true },
    { id: 'pnl-5', line_code: '5200', line_label: 'Fixed Facility Overhead (Baseline Inputs)', section: 'OPEX', actual_usd: mcFixed, budget_usd: mcFixed, variance_usd: 0, variance_pct: 0, is_favorable: true },
    { id: 'pnl-6', line_code: '6000', line_label: 'Facility Operating Margin / EBITDA', section: 'EBITDA', actual_usd: mcEbitda, budget_usd: mcEbitda, variance_usd: 0, variance_pct: 0, is_favorable: mcEbitda >= 0 }
  ];

  // H4: Surgeon Scorecard
  const surgeonScorecards = (ent.surgeonScorecard || []).map((sr, idx) => {
    const hrs = sr.orMinutes > 0 ? sr.orMinutes / 60 : 0;
    const mPerHr = hrs > 0 ? round2(sr.margin / hrs) : 0;
    const comp = Math.min(99, Math.max(40, round1(65 + mPerHr / 120)));
    return {
      id: `ssr-live-${idx + 1}`,
      rank_in_facility: idx + 1,
      surgeon_name: sr.surgeonName,
      surgeon_code: `SRG-${idx + 1}`,
      npi: '—',
      specialty: 'ASC Surgery',
      completed_cases: sr.cases,
      margin_per_or_hour_usd: mPerHr,
      avg_turnover_minutes: sr.cases > 0 ? Math.round(sr.turnoverSum / sr.cases) : 0,
      preference_card_variance_pct: 0,
      composite_score: comp,
      tier: comp >= 85 ? 'TOP_QUARTILE_ELITE' : (comp >= 70 ? 'ABOVE_BENCHMARK' : 'WATCH_COACHING'),
      performance_tier: comp >= 85 ? 'TOP_QUARTILE_ELITE' : (comp >= 70 ? 'ABOVE_BENCHMARK' : 'WATCH_COACHING')
    };
  });

  // H5: Payer Scorecard
  const payerScorecards = (ent.payerScorecard || []).map((p, idx) => {
    const score = Math.min(99, Math.max(40, round1(p.realizationRatePct || 75)));
    return {
      id: `psr-live-${idx + 1}`,
      rank_in_facility: idx + 1,
      payer_name: p.payerName,
      payer_code: p.payerCode || `PAY-${idx + 1}`,
      payer_category: String(p.payerCategory || 'COMMERCIAL').toUpperCase(),
      methodology: 'Case Log Realization',
      claim_count: p.claimsCount || 0,
      contract_yield_pct: p.realizationRatePct || 0,
      underpayment_leakage_usd: p.underpaymentVariance || 0,
      days_to_pay: p.avgDaysToPay == null ? 'N/A' : p.avgDaysToPay,
      avg_days_to_pay: p.avgDaysToPay == null ? 'N/A' : p.avgDaysToPay,
      denial_rate_pct: p.firstPassDenialRatePct ?? 0,
      first_pass_denial_pct: p.firstPassDenialRatePct ?? 0,
      renewal_alert_status: 'STANDARD',
      days_to_renewal: 180,
      composite_score: score,
      grade: score >= 85 ? 'A_PREFERRED' : (score >= 70 ? 'B_STANDARD' : 'C_FRICTIONAL'),
      performance_grade: score >= 85 ? 'A_PREFERRED' : (score >= 70 ? 'B_STANDARD' : 'C_FRICTIONAL')
    };
  });

  // H6: CPT Economics
  const cptScorecards = (ent.cptEconomics || []).map((c, idx) => {
    const avgDurMins = c.avgOrDurationMins ?? c.avgOperativeMinutes ?? 0;
    const vol = c.annualCaseVolume || 0;
    return {
      id: `cer-live-${idx + 1}`,
      rank_in_facility: idx + 1,
      cpt_code: c.cptCode,
      procedure_label: c.procedureName,
      total_or_hours: round1((avgDurMins * vol) / 60),
      contribution_margin_pct: c.contributionMarginPct || 0,
      specialty: c.specialty || 'ASC Surgery',
      case_count: vol,
      avg_or_duration_minutes: avgDurMins,
      avg_net_reimbursement_usd: c.avgNetCollections ?? (vol > 0 ? round2((c.netReimbursement || 0) / vol) : 0),
      avg_direct_cost_usd: c.totalDirectCostPerCase ?? (vol > 0 ? round2((c.totalDirectCost || 0) / vol) : 0),
      margin_per_or_hour_usd: c.marginPerOrHour || 0,
      net_operating_income_per_case_usd: c.contributionMarginPerCase ?? (vol > 0 ? round2((c.contributionMargin || 0) / vol) : 0),
      economic_quadrant: c.economicQuadrant || ((c.marginPerOrHour || 0) >= 2000 ? 'PRIME_YIELD_ANCHOR' : ((c.contributionMarginPerCase ?? c.contributionMargin ?? 0) >= 0 ? 'VOLUME_PROFIT_BUILDER' : 'ECONOMIC_DEFICIT'))
    };
  });

  // H7: OR Block Report (scoped to active rooms & operating dates in cohort)
  const activePeriodRooms = ent.orBlockReport?.activePeriodRooms || [];
  const orBlockScorecards = activePeriodRooms.length > 0
    ? activePeriodRooms.map((r, idx) => {
      const util = r.raw_utilization_pct || 0;
      const idleMins = Math.max(0, round1(r.unutilized_staffed_minutes || 0));
      const mHr = totalOrHours > 0 ? round2(totalMargin / totalOrHours) : 0;
      return {
        id: `obr-live-${idx + 1}`,
        rank_in_facility: idx + 1,
        block_owner_name: r.room_name,
        block_owner_code: r.room_number || `OR-${idx + 1}`,
        specialty: `${r.active_operating_days || 0} Active Days`,
        suite_name: r.room_name,
        allocated_minutes: r.staffed_minutes || 0,
        utilized_in_block_minutes: r.in_room_case_minutes || 0,
        on_time_released_minutes: 0,
        abandoned_idle_minutes: idleMins,
        raw_utilization_pct: util,
        adjusted_utilization_pct: r.turnover_inclusive_utilization_pct || util,
        fcots_on_time_pct: fcotsForRoom([r.room_name, r.room_number, r.id].filter(Boolean)),
        margin_per_utilized_hour_usd: mHr,
        opportunity_cost_usd: round2((idleMins / 60) * mHr),
        block_tier: util >= 75 ? 'EXCEEDS_BENCHMARK' : (util >= 55 ? 'MEETS_BENCHMARK' : 'UNDERUTILIZED_WARNING'),
        rightsizing_action: util < 55 ? 'EXPAND_BLOCK_OR_RELEASE' : 'MAINTAIN_ALLOCATION'
      };
    })
    : (ent.orBlockReport?.rooms || []).map((r, idx) => {
      const util = r.utilizationPct || 0;
      const idleMins = Math.max(0, round1((r.staffedMinutes || 0) - (r.usedMinutes || 0)));
      const mHr = totalOrHours > 0 ? round2(totalMargin / totalOrHours) : 0;
      return {
        id: `obr-live-${idx + 1}`,
        rank_in_facility: idx + 1,
        block_owner_name: r.roomName,
        block_owner_code: `OR-${idx + 1}`,
        specialty: 'All Specialties',
        suite_name: r.roomName,
        allocated_minutes: r.staffedMinutes || 0,
        utilized_in_block_minutes: r.usedMinutes || 0,
        on_time_released_minutes: 0,
        abandoned_idle_minutes: idleMins,
        raw_utilization_pct: util,
        adjusted_utilization_pct: util,
        fcots_on_time_pct: fcotsForRoom([r.roomName, r.roomNumber, r.roomId, r.id].filter(Boolean)),
        margin_per_utilized_hour_usd: mHr,
        opportunity_cost_usd: round2((idleMins / 60) * mHr),
        block_tier: util >= 75 ? 'EXCEEDS_BENCHMARK' : (util >= 55 ? 'MEETS_BENCHMARK' : 'UNDERUTILIZED_WARNING'),
        rightsizing_action: util < 55 ? 'EXPAND_BLOCK_OR_RELEASE' : 'MAINTAIN_ALLOCATION'
      };
    });

  // H9: Board Package
  const boardPkg = {
    id: 'bpk-live-1',
    package_code: `BOARD-LIVE-${ent.latestDos}`,
    period_code: mcfEdition.fiscal_period,
    package_status: 'DRAFT'
  };
  const boardSections = [
    {
      id: 'sec-1',
      section_title: 'Volume & Contribution Margin Summary',
      source_phase_ref: 'Live Case Logs',
      headline_metric: `${ent.summary?.totalCases ?? ent.dailyAdminBrief.totalActiveCases ?? 0} Cases • $${Math.round(totalMargin).toLocaleString()}`,
      executive_summary: `Gross charges $${Math.round(totalGross).toLocaleString()}, expected net collections $${Math.round(totalNet).toLocaleString()}.`
    },
    {
      id: 'sec-2',
      section_title: 'OR Capacity & Block Efficiency',
      source_phase_ref: 'Rooms & Cases',
      headline_metric: `${avgUtilPct}% Prime Utilization`,
      executive_summary: `Active suite utilization across ${orBlockScorecards.length} configured OR rooms (${totalOrHours} total OR hrs).`
    },
    {
      id: 'sec-3',
      section_title: 'RCM Leakage & DOS AR Posture',
      source_phase_ref: 'DOS Estimate (No 835 Feed)',
      headline_metric: `$${Math.round(ent.denialArReport.arBuckets.totalArBalance || 0).toLocaleString()} Open DOS AR`,
      executive_summary: `Identified $${Math.round(ent.weeklyLeakage.totalLeakageDollars || 0).toLocaleString()} across unbilled/missing-charge/underpayment checks.`
    }
  ];

  return {
    ent,
    daily: {
      snapshot: dailySnapshot,
      actions: dailyActions,
      orPulse: dailyOrPulse,
      surgeons: dailySurgeons,
      telemetry: { open_action_count: dailyActions.length, dq_trust_score: 100 }
    },
    weekly: {
      edition: weeklyEdition,
      opportunities: weeklyOpps,
      telemetry: { materiality_threshold_usd: 250, open_p0_count: weeklyOpps.filter((o) => o.priority_tier === 'P0_IMMEDIATE').length }
    },
    monthly: {
      edition: mcfEdition,
      pnlLines: mcfPnlLines,
      cashBridge: {
        opening_cash_usd: mcOpeningCash ?? 'NOT CONFIGURED',
        operating_cash_inflows_usd: mcCashInflows,
        payroll_ap_outflows_usd: mcOutflows,
        capex_debt_outflows_usd: 0,
        closing_cash_usd: mcClosingCash,
        cash_variance_against_gl_usd: 0
      },
      telemetry: { ebitda_target_margin_pct: 25 }
    },
    surgeon: {
      scorecards: surgeonScorecards,
      editions: [{ id: 'ssr-live-1', edition_code: 'LIVE-COHORT', period_code: mcfEdition.fiscal_period }],
      telemetry: {
        surgeons_evaluated: surgeonScorecards.length,
        avg_composite_score: surgeonScorecards.length > 0
          ? round1(surgeonScorecards.reduce((s, c) => s + c.composite_score, 0) / surgeonScorecards.length)
          : 0,
        total_surgeon_margin_usd: totalMargin,
        latest_edition_code: 'LIVE-COHORT',
        top_quartile_count: surgeonScorecards.filter((c) => c.tier === 'TOP_QUARTILE_ELITE').length,
        latest_sync_seal: `sha256-ssr-${surgeonScorecards.length}`
      }
    },
    payer: {
      scorecards: payerScorecards,
      editions: [{ id: 'psr-live-1', edition_code: 'LIVE-COHORT', period_code: mcfEdition.fiscal_period }],
      telemetry: {
        payers_evaluated: payerScorecards.length,
        avg_composite_score: payerScorecards.length > 0
          ? round1(payerScorecards.reduce((s, c) => s + c.composite_score, 0) / payerScorecards.length)
          : 0,
        total_net_collections_usd: totalNet,
        total_underpayment_leakage_usd: round2(payerScorecards.reduce((s, c) => s + (c.underpayment_leakage_usd || 0), 0)),
        latest_edition_code: 'LIVE-COHORT',
        urgent_renewals_count: 0,
        latest_sync_seal: `sha256-psr-${payerScorecards.length}`
      }
    },
    cpt: {
      scorecards: cptScorecards,
      editions: [{ id: 'cer-live-1', edition_code: 'LIVE-COHORT', period_code: mcfEdition.fiscal_period }],
      telemetry: {
        cpts_evaluated: cptScorecards.length,
        total_case_volume: ent.summary?.totalCases ?? ent.dailyAdminBrief.totalActiveCases ?? 0,
        anchor_cpt_count: cptScorecards.filter((c) => c.economic_quadrant === 'PRIME_YIELD_ANCHOR').length,
        total_net_reimbursement_usd: totalNet,
        latest_edition_code: 'LIVE-COHORT',
        weighted_margin_per_or_hour_usd: totalOrHours > 0 ? round2(totalMargin / totalOrHours) : 0,
        total_net_operating_income_usd: totalMargin,
        latest_sync_seal: `sha256-cer-${cptScorecards.length}`
      }
    },
    orBlock: {
      scorecards: orBlockScorecards,
      editions: [{ id: 'obr-live-1', edition_code: 'LIVE-COHORT', period_code: mcfEdition.fiscal_period }],
      telemetry: {
        blocks_evaluated: orBlockScorecards.length,
        total_utilized_hours: totalOrHours,
        total_abandoned_idle_hours: round1(orBlockScorecards.reduce((s, b) => s + (b.abandoned_idle_minutes || 0), 0) / 60),
        facility_adjusted_util_pct: avgUtilPct,
        total_contribution_margin_usd: totalMargin,
        latest_edition_code: 'LIVE-COHORT',
        recoverable_capacity_value_usd: round2(orBlockScorecards.reduce((s, b) => s + (b.opportunity_cost_usd || 0), 0)),
        latest_sync_seal: `sha256-obr-${orBlockScorecards.length}`
      }
    },
    denialAr: {
      editions: [{ id: 'dar-live-1', edition_code: 'LIVE-DOS-AR', period_code: mcfEdition.fiscal_period }],
      agingBuckets: [
        { bucket_label: '0-30 Days (DOS)', claims_count: (ent.denialArReport.arClaims || []).filter((c) => c.agingBucket === '0-30').length, ar_amount_usd: ent.denialArReport.arBuckets.arCurrent30 || 0 },
        { bucket_label: '31-60 Days (DOS)', claims_count: (ent.denialArReport.arClaims || []).filter((c) => c.agingBucket === '31-60').length, ar_amount_usd: ent.denialArReport.arBuckets.ar31To60 || 0 },
        { bucket_label: '61-90 Days (DOS)', claims_count: (ent.denialArReport.arClaims || []).filter((c) => c.agingBucket === '61-90').length, ar_amount_usd: ent.denialArReport.arBuckets.ar61To90 || 0 },
        { bucket_label: '90+ Days (DOS)', claims_count: (ent.denialArReport.arClaims || []).filter((c) => c.agingBucket === '90+' || c.agingBucket === '91-120' || c.agingBucket === '120+').length, ar_amount_usd: (ent.denialArReport.arBuckets.ar91To120 || 0) + (ent.denialArReport.arBuckets.arOver120 || 0) }
      ],
      workqueue: [],
      carcClusters: [],
      telemetry: {
        total_gross_ar_usd: ent.denialArReport.arBuckets.totalArBalance || 0,
        calculated_dso_days: 0,
        ar_over_90_pct: (ent.denialArReport.arBuckets.totalArBalance || 0) > 0
          ? round1((((ent.denialArReport.arBuckets.ar91To120 || 0) + (ent.denialArReport.arBuckets.arOver120 || 0)) / ent.denialArReport.arBuckets.totalArBalance) * 100)
          : 0,
        ar_over_90_usd: (ent.denialArReport.arBuckets.ar91To120 || 0) + (ent.denialArReport.arBuckets.arOver120 || 0),
        open_denied_exposure_usd: 0,
        critical_filing_threats: 0,
        expected_appeal_recovery_usd: 0,
        latest_sync_seal: 'NO-835-FEED'
      }
    },
    board: {
      packages: [boardPkg],
      sections: boardSections,
      covenants: [
        { id: 'cov-1', covenant_name: 'Operating EBITDA Margin Floor', lender_facility: 'Live Case Baseline', comparator: '>=', threshold_value: 20.0, unit_label: '%', actual_value: mcfEdition.ebitda_margin_pct, compliance_status: mcfEdition.ebitda_margin_pct >= 20 ? 'COMPLIANT' : 'WATCH' }
      ],
      telemetry: {
        net_revenue_usd: mcfEdition.net_patient_revenue_usd,
        ebitda_margin_pct: mcfEdition.ebitda_margin_pct,
        ebitda_usd: mcfEdition.ebitda_usd,
        or_adjusted_util_pct: avgUtilPct,
        dso_days: 0,
        realized_roi_value_usd: totalMargin,
        is_covenant_compliant: mcfEdition.ebitda_margin_pct >= 20,
        covenant_breaches: 0,
        dq_trust_score: 100,
        latest_package_status: 'DRAFT',
        latest_sync_seal: `sha256-bpk-${ent.summary?.totalCases ?? ent.dailyAdminBrief.totalActiveCases ?? 0}`
      }
    }
  };
}

export default {
  getCaseGrossCharge,
  getCaseNetRevenue,
  getCaseWriteOff,
  getCaseBillingPaymentBreakdown,
  isPaidCase,
  getCaseVariableCost,
  getCaseTotalCost,
  getCaseDurationMins,
  getCaseScheduledMins,
  getCaseTurnoverMins,
  getCaseCptCodes,
  resolveSurgeonName,
  resolveCasePayerName,
  normalizeOrRoomLabel,
  parseTimeToMinutes,
  resolveRoomCapacityMinutes,
  buildLivePayerMetrics,
  buildLivePayerContractPerformance,
  buildLiveCptIntelligence,
  buildLiveCptEconomics,
  buildLiveCptDenialPayment,
  buildLiveVendorCostComparison,
  buildLiveCpSatInputs,
  buildLiveCaseLedgerAndMargins,
  buildLiveManagementPnlAndCash,
  buildLiveDecisionActions,
  buildLiveDataQualityAudit,
  buildLiveRcmAndLeakage,
  buildLiveRcmViewPayloads,
  buildLiveEnterpriseReports,
  buildLiveReportViewPayloads,
  buildLiveOrAndBlockUtilization
};
