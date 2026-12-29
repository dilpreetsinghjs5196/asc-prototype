import { getCaseBillingPaymentBreakdown } from './liveCaseLogAnalyticsService.js';

export const NOTIFICATION_CATEGORIES = {
  ALL: 'ALL',
  BILLING_AR: 'BILLING_AR',
  CLAIMS_835: 'CLAIMS_835',
  PATIENT_BALANCES: 'PATIENT_BALANCES',
  SURGEON_SCHEDULE: 'SURGEON_SCHEDULE',
  DATA_QUALITY: 'DATA_QUALITY',
  SYSTEM_SYNC: 'SYSTEM_SYNC'
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const fmtMoney = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);

const hasMigration174Values = (surgeries = []) =>
  surgeries.some((s) =>
    Boolean(
      s.claim_status ||
      s.payment_status ||
      Number(s.insurance_paid || 0) > 0 ||
      Number(s.patient_paid || 0) > 0 ||
      Number(s.patient_prepayment || 0) > 0 ||
      Number(s.patient_balance || 0) > 0 ||
      s.remittance_date ||
      s.statement_date ||
      s.carc_codes
    )
  );

const formatCasePreview = (list = []) => {
  const tokens = list.slice(0, 3).map((item) => {
    const idLabel = item.mrn ? `MRN ${item.mrn}` : (item.caseNumber || `#${item.id}`);
    return idLabel;
  });
  return list.length > 3 ? `${tokens.join(', ')} +${list.length - 3} more` : tokens.join(', ');
};

const SEVERITY_PRIORITY = {
  critical: 0,
  warning: 1,
  info: 2,
  success: 3
};

const VALID_CATEGORIES = new Set(Object.values(NOTIFICATION_CATEGORIES));

/**
 * Deterministically builds live, non-fabricated operational and billing notifications
 * from the active facility's surgery/case logs and Migration 174 / SIS sync status.
 */
export function buildLiveSystemNotifications({
  surgeries = [],
  facility = null,
  lastSyncReceipt = null,
  realtimeAgentAlerts = []
} = {}) {
  const cases = Array.isArray(surgeries) ? surgeries : [];
  const activeCases = cases.filter((s) => {
    const st = String(s?.status || '').toLowerCase();
    return st !== 'cancelled' && st !== 'canceled';
  });
  const cancelledCases = cases.filter((s) => {
    const st = String(s?.status || '').toLowerCase();
    return st === 'cancelled' || st === 'canceled';
  });

  const denied = [];
  const readyToBill = [];
  const awaitingRemit = [];
  const patientBalCases = [];
  const writeOffAnomalies = [];
  const missingPayerCases = [];

  for (const s of activeCases) {
    const b = getCaseBillingPaymentBreakdown(s);
    const mrn = s.patients?.mrn || s.patient_mrn || null;
    const caseNumber = s.case_number || null;
    const itemRef = { id: s.id, mrn, caseNumber, breakdown: b };

    if (b.claimStatus === 'DENIED' || b.paymentStatus === 'DENIED') {
      denied.push(itemRef);
    } else if (b.claimStatus === 'READY_TO_BILL' || b.claimStatus === 'ON_HOLD') {
      readyToBill.push(itemRef);
    } else if (!b.isPaid && b.insurancePending > 0 && (b.claimStatus === 'SUBMITTED' || b.claimStatus === 'IN_ADJUDICATION' || b.claimStatus === 'PARTIALLY_PAID' || b.claimStatus === 'APPEALED')) {
      awaitingRemit.push(itemRef);
    }

    if (b.patientBalance > 0) {
      patientBalCases.push(itemRef);
    }

    if (b.billedAmount > 0 && b.writeOff > b.billedAmount) {
      writeOffAnomalies.push(itemRef);
    }

    const isCosmeticOrSelfPay = Boolean(s.notes && String(s.notes).includes('Fixed Facility Fee Case')) || b.paymentStatus === 'SELF_PAY';
    const hasCpts = Boolean(s.cpt_codes && String(s.cpt_codes).replace(/[[\]"'\s,]/g, '').length > 0);
    if (hasCpts && !isCosmeticOrSelfPay && !s.primary_payer_id && !s.payers?.name && !s.is_probono) {
      missingPayerCases.push(itemRef);
    }
  }

  const notifications = [];
  const facName = facility?.name || 'Active Facility';
  const migrationSynced = hasMigration174Values(activeCases);

  if (lastSyncReceipt && (lastSyncReceipt.inserted > 0 || lastSyncReceipt.updated > 0)) {
    notifications.push({
      id: `sis-sync-${lastSyncReceipt.provenanceSeal || lastSyncReceipt.updated}`,
      category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
      severity: 'success',
      title: 'SIS Sync Committed Cleanly',
      message: `${lastSyncReceipt.inserted || 0} inserted, ${lastSyncReceipt.updated || 0} updated on ${facName}. Zero existing cases removed.`,
      count: (lastSyncReceipt.inserted || 0) + (lastSyncReceipt.updated || 0),
      amount: 0,
      targetTab: 'sis_integration',
      actionLabel: 'Inspect Extractor Staging'
    });
  }

  if (activeCases.length > 0 && !migrationSynced) {
    notifications.push({
      id: `schema-174-pending-${facility?.id || 'default'}`,
      category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
      severity: 'warning',
      title: 'Migration 174 Pending on Remote DB',
      message: `No persisted claim/remittance fields detected across ${activeCases.length} cases on ${facName}. Apply Migration 174 in Supabase or import a SIS Billing/835 batch.`,
      count: activeCases.length,
      amount: 0,
      targetTab: 'sis_integration',
      actionLabel: 'Open SIS Extractor'
    });
  }

  if (denied.length > 0) {
    const deniedAmt = round2(denied.reduce((sum, x) => sum + x.breakdown.expectedNet, 0));
    notifications.push({
      id: 'claims-denied-queue',
      category: NOTIFICATION_CATEGORIES.CLAIMS_835,
      severity: 'critical',
      title: `${denied.length} Denied Claim${denied.length === 1 ? '' : 's'} Requiring Appeal`,
      message: `${fmtMoney(deniedAmt)} at risk (${formatCasePreview(denied)}). Review CARC codes and submit appeal documentation.`,
      count: denied.length,
      amount: deniedAmt,
      targetTab: 'denials_model',
      actionLabel: 'Open Denials & Appeals'
    });
  }

  if (readyToBill.length > 0) {
    const readyAmt = round2(readyToBill.reduce((sum, x) => sum + x.breakdown.totalPending, 0));
    notifications.push({
      id: 'claims-ready-to-bill',
      category: NOTIFICATION_CATEGORIES.BILLING_AR,
      severity: 'warning',
      title: `${readyToBill.length} Pre-Bill / Ready-to-Bill Case${readyToBill.length === 1 ? '' : 's'}`,
      message: `${fmtMoney(readyAmt)} pending claim submission (${formatCasePreview(readyToBill)}). Submit clean claims or sync SIS Insurance Billing.`,
      count: readyToBill.length,
      amount: readyAmt,
      targetTab: 'claims_model',
      actionLabel: 'Review Claims Queue'
    });
  }

  if (awaitingRemit.length > 0) {
    const remitAmt = round2(awaitingRemit.reduce((sum, x) => sum + x.breakdown.insurancePending, 0));
    notifications.push({
      id: 'era-835-awaiting-remit',
      category: NOTIFICATION_CATEGORIES.CLAIMS_835,
      severity: 'info',
      title: `${awaitingRemit.length} Claim${awaitingRemit.length === 1 ? '' : 's'} Awaiting 835 Remittance`,
      message: `${fmtMoney(remitAmt)} in open insurance pending balance (${formatCasePreview(awaitingRemit)}). Import 835 ERA or post payer payment.`,
      count: awaitingRemit.length,
      amount: remitAmt,
      targetTab: 'edi_835_remittance',
      actionLabel: 'Open 835 Remittance'
    });
  }

  if (patientBalCases.length > 0) {
    const patAmt = round2(patientBalCases.reduce((sum, x) => sum + x.breakdown.patientBalance, 0));
    notifications.push({
      id: 'patient-ar-outstanding',
      category: NOTIFICATION_CATEGORIES.PATIENT_BALANCES,
      severity: 'warning',
      title: `${patientBalCases.length} Patient Balance${patientBalCases.length === 1 ? '' : 's'} Due`,
      message: `${fmtMoney(patAmt)} across Self-Pay and copay/deductible balances (${formatCasePreview(patientBalCases)}).`,
      count: patientBalCases.length,
      amount: patAmt,
      targetTab: 'patient_balances',
      actionLabel: 'Manage Patient Balances'
    });
  }

  if (writeOffAnomalies.length > 0) {
    notifications.push({
      id: 'dq-writeoff-exceeds-gross',
      category: NOTIFICATION_CATEGORIES.DATA_QUALITY,
      severity: 'warning',
      title: `${writeOffAnomalies.length} Case${writeOffAnomalies.length === 1 ? '' : 's'}: Write-off Exceeds Gross Charge`,
      message: `Contractual adjustment is higher than gross charge on ${formatCasePreview(writeOffAnomalies)}, forcing $0.00 Contract Allowable.`,
      count: writeOffAnomalies.length,
      amount: 0,
      targetTab: 'case_ledger',
      actionLabel: 'Inspect Case Ledger'
    });
  }

  if (missingPayerCases.length > 0) {
    notifications.push({
      id: 'dq-missing-primary-payer',
      category: NOTIFICATION_CATEGORIES.DATA_QUALITY,
      severity: 'info',
      title: `${missingPayerCases.length} Case${missingPayerCases.length === 1 ? '' : 's'} Missing Primary Payer Link`,
      message: `Insured CPT cases (${formatCasePreview(missingPayerCases)}) have no primary_payer_id assigned in Supabase.`,
      count: missingPayerCases.length,
      amount: 0,
      targetTab: 'payer_master',
      actionLabel: 'Review Payer Mapping'
    });
  }

  if (cancelledCases.length > 0) {
    notifications.push({
      id: 'ops-cancelled-backfill',
      category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
      severity: 'info',
      title: `${cancelledCases.length} Cancelled Case Slot${cancelledCases.length === 1 ? '' : 's'} for Backfill`,
      message: `Review standby waitlist candidates to backfill cancelled OR time on ${facName}.`,
      count: cancelledCases.length,
      amount: 0,
      targetTab: 'cancellations',
      actionLabel: 'Open Cancellations'
    });
  }

  if (Array.isArray(realtimeAgentAlerts) && realtimeAgentAlerts.length > 0) {
    const mergedById = new Map();
    for (const item of notifications) {
      if (item && item.id) {
        mergedById.set(item.id, item);
      }
    }
    for (const rawAlert of realtimeAgentAlerts) {
      if (!rawAlert || !rawAlert.id) continue;
      const severity = SEVERITY_PRIORITY[rawAlert.severity] !== undefined ? rawAlert.severity : 'info';
      const category = VALID_CATEGORIES.has(rawAlert.category) ? rawAlert.category : NOTIFICATION_CATEGORIES.SYSTEM_SYNC;
      mergedById.set(rawAlert.id, {
        ...rawAlert,
        category,
        severity
      });
    }
    return Array.from(mergedById.values()).sort(
      (a, b) => (SEVERITY_PRIORITY[a.severity] ?? 9) - (SEVERITY_PRIORITY[b.severity] ?? 9)
    );
  }

  return notifications;
}

export function filterNotifications(notifications = [], category = NOTIFICATION_CATEGORIES.ALL, dismissedIds = new Set()) {
  const list = Array.isArray(notifications) ? notifications : [];
  return list.filter((n) => {
    if (dismissedIds.has(n.id)) return false;
    if (category && category !== NOTIFICATION_CATEGORIES.ALL && n.category !== category) return false;
    return true;
  });
}

export function countUnreadNotifications(notifications = [], readIds = new Set(), dismissedIds = new Set()) {
  const visible = filterNotifications(notifications, NOTIFICATION_CATEGORIES.ALL, dismissedIds);
  return visible.filter((n) => !readIds.has(n.id)).length;
}
