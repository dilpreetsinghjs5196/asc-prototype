// Report Center categories and the mapping from the 188-report audit inventory (A–J) to them.

export const REPORT_CATEGORIES = Object.freeze([
  { id: 'executive_board', label: 'Executive & Board' },
  { id: 'financial_performance', label: 'Financial Performance' },
  { id: 'revenue_cycle', label: 'Revenue Cycle Management' },
  { id: 'surgical_cases', label: 'Surgical Cases' },
  { id: 'operating_rooms', label: 'Operating Rooms' },
  { id: 'surgeon_performance', label: 'Surgeon Performance' },
  { id: 'insurance_payers', label: 'Insurance & Payers' },
  { id: 'cpt_economics', label: 'CPT Economics' },
  { id: 'inventory_implants', label: 'Inventory & Implants' },
  { id: 'forecasting', label: 'Forecasting' },
  { id: 'data_integrity', label: 'Data Integrity' },
  { id: 'clinical_quality', label: 'Clinical Quality' },
]);

const BY_LETTER = {
  A: 'financial_performance', B: 'revenue_cycle', C: 'surgical_cases', D: 'operating_rooms', E: 'surgeon_performance',
  F: 'insurance_payers', G: 'inventory_implants', H: 'executive_board', I: 'clinical_quality', J: 'data_integrity',
};

// Inventory reports that belong to a more specific Report Center category than their audit letter.
const OVERRIDES = {
  A9: 'cpt_economics', B21: 'cpt_economics', F5: 'cpt_economics', G4: 'cpt_economics',
  A30: 'forecasting', D17: 'forecasting', E15: 'forecasting', H12: 'forecasting', H13: 'forecasting',
  H14: 'forecasting', H15: 'forecasting', H18: 'forecasting', H19: 'forecasting', H20: 'forecasting',
};

export function categoryForInventoryId(inventoryId) {
  if (OVERRIDES[inventoryId]) return OVERRIDES[inventoryId];
  return BY_LETTER[String(inventoryId).charAt(0)] || 'data_integrity';
}

// Access levels enforced by fn_authorize_report (migration 181). Mirrored here for UI gating only;
// the database decision is authoritative.
export const ACCESS_LEVELS = Object.freeze({
  OPERATIONAL: 'OPERATIONAL', // case counts, OR, schedule, data integrity
  FINANCIAL: 'FINANCIAL', // money: finance, billing, administrators, executives
  EXECUTIVE: 'EXECUTIVE', // P&L, board, forecast, valuation
});

export const ACCESS_LEVEL_FOR_CATEGORY = {
  executive_board: 'EXECUTIVE', financial_performance: 'FINANCIAL', revenue_cycle: 'FINANCIAL',
  surgical_cases: 'OPERATIONAL', operating_rooms: 'OPERATIONAL', surgeon_performance: 'FINANCIAL',
  insurance_payers: 'FINANCIAL', cpt_economics: 'FINANCIAL', inventory_implants: 'FINANCIAL',
  forecasting: 'EXECUTIVE', data_integrity: 'OPERATIONAL', clinical_quality: 'OPERATIONAL',
};

// Role → access levels. Must match fn_authorize_report in migration 181 (a test asserts parity).
export const ROLE_ACCESS = Object.freeze({
  super_admin: ['OPERATIONAL', 'FINANCIAL', 'EXECUTIVE'],
  org_admin: ['OPERATIONAL', 'FINANCIAL', 'EXECUTIVE'],
  facility_admin: ['OPERATIONAL', 'FINANCIAL', 'EXECUTIVE'],
  cfo: ['OPERATIONAL', 'FINANCIAL', 'EXECUTIVE'],
  finance: ['OPERATIONAL', 'FINANCIAL'],
  billing_rcm: ['OPERATIONAL', 'FINANCIAL'],
  biller: ['OPERATIONAL', 'FINANCIAL'],
  clinical_director: ['OPERATIONAL'],
  clinical_manager: ['OPERATIONAL'],
  scheduler: ['OPERATIONAL'],
  coder: ['OPERATIONAL'],
  surgeon: ['OPERATIONAL'],
  viewer: ['OPERATIONAL'],
  read_only: ['OPERATIONAL'],
});
