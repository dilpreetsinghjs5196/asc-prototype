/**
 * Tenant-scoped persistent store for operational inputs that do not come from
 * surgical case logs alone: Management Targets, Clinical Quality / CMS ASCQR,
 * Verified Cash / Debt / Covenants, Credentialing, Procurement, and Admin QA.
 *
 * Strictly Zero-PHI: stores facility-level aggregates, benchmarks, and dates only.
 */

const STORAGE_PREFIX = 'asc_ops_inputs_v1:';
const memoryFallback = new Map();

export const DEFAULT_OPERATIONAL_INPUTS = Object.freeze({
  targets: {
    monthlyCaseVolume: '',
    monthlyNetRevenue: '',
    ebitdaMarginPct: 22,
    orUtilizationPct: 75,
    turnoverBenchmarkMins: 25,
    denialRatePct: 5,
    monthlyLaborBudget: ''
  },
  clinicalQuality: {
    unplannedHospitalTransfers: '',
    patientSafetyIncidents: '',
    unresolvedIncidents: '',
    surgicalSiteInfections: '',
    postopComplications: '',
    incompleteSafetyDocs: '',
    patientSatisfactionPct: '',
    cmsAscqrStatus: 'Not Reviewed'
  },
  cashAndDebt: {
    verifiedCashBalance: '',
    outstandingDebt: '',
    monthlyDebtPayment: '',
    minDscrCovenant: 1.25,
    monthlyFixedOpexOverride: '',
    lastBankReconciledDate: ''
  },
  governance: {
    pendingCredentialingCount: '',
    expiringCredentialsCount: '',
    restrictedSurgeonsCount: '',
    expiringStaffLicensesCount: '',
    openPurchaseOrdersCount: '',
    lastBackupRestoreTestDate: '',
    backupRestoreStatus: 'Not Verified',
    lastAccessReviewDate: '',
    unresolvedSecurityIncidents: ''
  },
  updatedAt: null
});

const normalizeFac = (facilityId) => {
  const raw = String(facilityId || '').trim();
  return raw ? raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_') : 'default';
};

const hasLocalStorage = () => {
  try {
    return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
  } catch {
    return false;
  }
};

const mergeWithDefaults = (raw = {}) => ({
  targets: { ...DEFAULT_OPERATIONAL_INPUTS.targets, ...(raw?.targets || {}) },
  clinicalQuality: { ...DEFAULT_OPERATIONAL_INPUTS.clinicalQuality, ...(raw?.clinicalQuality || {}) },
  cashAndDebt: { ...DEFAULT_OPERATIONAL_INPUTS.cashAndDebt, ...(raw?.cashAndDebt || {}) },
  governance: { ...DEFAULT_OPERATIONAL_INPUTS.governance, ...(raw?.governance || {}) },
  updatedAt: raw?.updatedAt || null
});

export function getAscOperationsInputs(facilityId = null) {
  const key = `${STORAGE_PREFIX}${normalizeFac(facilityId)}`;
  try {
    const raw = hasLocalStorage() ? localStorage.getItem(key) : memoryFallback.get(key);
    if (raw) return mergeWithDefaults(JSON.parse(raw));
  } catch {
    // ignore corrupt storage
  }
  return mergeWithDefaults({});
}

export function saveAscOperationsInputs(facilityId = null, nextValues = {}) {
  const key = `${STORAGE_PREFIX}${normalizeFac(facilityId)}`;
  const payload = {
    ...mergeWithDefaults(nextValues),
    updatedAt: new Date().toISOString()
  };
  const serialized = JSON.stringify(payload);
  try {
    if (hasLocalStorage()) localStorage.setItem(key, serialized);
    else memoryFallback.set(key, serialized);
  } catch {
    memoryFallback.set(key, serialized);
  }
  return payload;
}

export function resetAscOperationsInputs(facilityId = null) {
  const key = `${STORAGE_PREFIX}${normalizeFac(facilityId)}`;
  try {
    if (hasLocalStorage()) localStorage.removeItem(key);
    memoryFallback.delete(key);
  } catch {
    memoryFallback.delete(key);
  }
  return mergeWithDefaults({});
}
