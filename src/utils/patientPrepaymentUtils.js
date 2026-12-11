/**
 * Deterministic patient prepayment / upfront deposit helpers shared across
 * SurgeryScheduler, supabase.js schema-resilient writes, liveCaseLogAnalyticsService,
 * and RCM views. Guarantees zero double-counting between `patient_prepayment`
 * and cumulative `patient_paid`.
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const PREPAYMENT_METHOD_OPTIONS = [
  { value: 'CARD', label: 'Credit / Debit Card' },
  { value: 'HSA_FSA', label: 'HSA / FSA Card' },
  { value: 'ACH', label: 'ACH / Patient Portal' },
  { value: 'CHECK', label: 'Check' },
  { value: 'CASH', label: 'Cash' },
  { value: 'FINANCING', label: 'CareCredit / Financing' },
  { value: 'SIS_SYNC', label: 'SIS / POS Sync' },
  { value: 'OTHER', label: 'Other' }
];

export const VALID_PREPAYMENT_METHODS = new Set(PREPAYMENT_METHOD_OPTIONS.map((o) => o.value));

const METHOD_ALIAS_MAP = new Map([
  ['CREDIT', 'CARD'],
  ['DEBIT', 'CARD'],
  ['CREDIT_CARD', 'CARD'],
  ['DEBIT_CARD', 'CARD'],
  ['CC', 'CARD'],
  ['POS_CARD', 'CARD'],
  ['HSA', 'HSA_FSA'],
  ['FSA', 'HSA_FSA'],
  ['HSA_CARD', 'HSA_FSA'],
  ['FSA_CARD', 'HSA_FSA'],
  ['ECHECK', 'ACH'],
  ['PORTAL', 'ACH'],
  ['ONLINE', 'ACH'],
  ['WIRE', 'ACH'],
  ['CARECREDIT', 'FINANCING'],
  ['CARE_CREDIT', 'FINANCING'],
  ['PAYMENT_PLAN', 'FINANCING'],
  ['SIS', 'SIS_SYNC'],
  ['POS', 'SIS_SYNC'],
  ['PREPAY', 'OTHER']
]);

/**
 * Normalizes a free-text or SIS prepayment payment method into a canonical Migration 175 enum value.
 */
export function normalizePrepaymentMethod(raw) {
  if (raw === undefined || raw === null) return null;
  const normalized = String(raw).trim().toUpperCase().replace(/[\s/-]+/g, '_');
  if (!normalized) return null;
  if (VALID_PREPAYMENT_METHODS.has(normalized)) return normalized;
  if (METHOD_ALIAS_MAP.has(normalized)) return METHOD_ALIAS_MAP.get(normalized);
  if (normalized.includes('CARD') || normalized.includes('VISA') || normalized.includes('MASTER') || normalized.includes('AMEX')) {
    return 'CARD';
  }
  if (normalized.includes('HSA') || normalized.includes('FSA')) return 'HSA_FSA';
  if (normalized.includes('ACH') || normalized.includes('PORTAL')) return 'ACH';
  if (normalized.includes('CHECK') || normalized.includes('CHQ')) return 'CHECK';
  if (normalized.includes('CASH')) return 'CASH';
  if (normalized.includes('FINANC') || normalized.includes('CARE')) return 'FINANCING';
  if (normalized.includes('SIS')) return 'SIS_SYNC';
  return 'OTHER';
}

/**
 * Formats canonical prepayment_method enum codes for display in UI tables/modals.
 */
export function formatPrepaymentMethodLabel(method) {
  const norm = normalizePrepaymentMethod(method);
  const match = PREPAYMENT_METHOD_OPTIONS.find((o) => o.value === norm);
  return match ? match.label : (method ? String(method) : 'Card / POS');
}

/**
 * Reconciles changes in upfront `patient_prepayment` with cumulative `patient_paid`,
 * remaining `patient_balance`, and `payment_status` without double-counting.
 */
export function reconcilePrepaymentWithBilling({
  previousPrepayment = 0,
  nextPrepayment = 0,
  previousPatientPaid = 0,
  previousPatientBalance = null,
  expectedNet = 0,
  insurancePaid = 0,
  insurancePending = 0,
  isSelfPayOrCosmetic = false,
  isProbono = false,
  claimStatus = null
} = {}) {
  const prevPrepay = Math.max(0, round2(previousPrepayment));
  const nextPrepay = Math.max(0, round2(nextPrepayment));
  const prevPaid = Math.max(prevPrepay, Math.max(0, round2(previousPatientPaid)));
  const postDosPaid = Math.max(0, round2(prevPaid - prevPrepay));
  const nextPatientPaid = round2(nextPrepay + postDosPaid);
  const deltaPrepay = round2(nextPrepay - prevPrepay);
  const expectedNetSafe = Math.max(0, round2(expectedNet));

  let nextPatientBalance = null;
  if (previousPatientBalance !== null && previousPatientBalance !== undefined && previousPatientBalance !== '') {
    nextPatientBalance = Math.max(0, round2(Math.max(0, Number(previousPatientBalance) || 0) - deltaPrepay));
  } else if (isSelfPayOrCosmetic && expectedNetSafe > 0) {
    nextPatientBalance = Math.max(0, round2(expectedNetSafe - nextPatientPaid));
  }

  let derivedPaymentStatus = null;
  const effectivePendingIns = Math.max(0, round2(insurancePending));
  const effectivePendingPt = Math.max(0, round2(nextPatientBalance ?? 0));
  const totalCollected = round2(Math.max(0, round2(insurancePaid)) + nextPatientPaid);
  const totalRemaining = round2(effectivePendingIns + effectivePendingPt);

  if (isProbono) {
    derivedPaymentStatus = 'WRITEOFF';
  } else if (String(claimStatus || '').toUpperCase() === 'DENIED') {
    derivedPaymentStatus = 'DENIED';
  } else if (nextPrepay > 0 && expectedNetSafe > 0 && totalCollected >= expectedNetSafe && totalRemaining <= 0.01) {
    derivedPaymentStatus = 'PAID';
  } else if (nextPatientPaid > 0 && (totalRemaining > 0.01 || (!isSelfPayOrCosmetic && expectedNetSafe > nextPatientPaid))) {
    derivedPaymentStatus = 'PARTIAL';
  } else if (nextPatientPaid > 0 && totalRemaining <= 0.01 && nextPatientBalance !== null) {
    derivedPaymentStatus = 'PAID';
  } else if (effectivePendingIns > 0) {
    derivedPaymentStatus = 'PENDING_INSURANCE';
  } else if (effectivePendingPt > 0) {
    derivedPaymentStatus = 'PENDING_PATIENT';
  }

  return {
    patient_prepayment: nextPrepay,
    patient_paid: nextPatientPaid,
    post_dos_patient_paid: postDosPaid,
    ...(nextPatientBalance !== null ? { patient_balance: nextPatientBalance } : {}),
    ...(derivedPaymentStatus ? { payment_status: derivedPaymentStatus } : {})
  };
}
