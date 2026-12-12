export { FacilityBaselineInputsBar } from '../components/FacilityBaselineInputsBar.jsx';

export const DEFAULT_FACILITY_OPEX_CONFIG = {
  monthlyFixedOpex: 0,
  monthlyDepAmort: 0,
  monthlyVariableFacilityOpex: 0,
  budgetCases: 0,
  budgetNpr: 0,
  budgetDirectCost: 0,
  budgetEbitda: 0,
  openingCashBalance: 0,
  minimumCashCovenant: 0,
  monthlyDebtService: 0,
  monthlyRent: 0,
  platformInvestment: 0,
  // 13-week cash forecast assumptions (0 / null = not set; never defaulted to a fictional value)
  biweeklyPayroll: 0,
  nextPayrollDate: null,
  monthlyVendorPayments: 0,
  plannedCapex13w: 0,
  plannedCapexDate: null,
  insuranceCollectionRatePct: 0,
  patientCollectionRatePct: 0,
  patientCollectionLagDays: 0,
  operatingDaysPerMonth: 21
};

const storageKey = (facilityId) => `asc_facility_opex_config_${facilityId || 'default'}`;

/**
 * Loads client-side Facility Baseline Inputs (zero DB writes; defaults to 0 so GL costs are never fabricated).
 */
export function loadFacilityOpexConfig(facilityId) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_FACILITY_OPEX_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(storageKey(facilityId));
    if (!raw) return { ...DEFAULT_FACILITY_OPEX_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_FACILITY_OPEX_CONFIG, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_FACILITY_OPEX_CONFIG };
  }
}

export function saveFacilityOpexConfig(facilityId, nextConfig) {
  const merged = { ...DEFAULT_FACILITY_OPEX_CONFIG, ...(nextConfig || {}) };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(storageKey(facilityId), JSON.stringify(merged));
    } catch {
      // Ignore storage quota errors
    }
  }
  return merged;
}
