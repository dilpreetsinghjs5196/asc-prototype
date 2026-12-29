// Facility financial input catalogue (Phase 3). Mirrors public.fin_input_catalog (migration 183);
// a test asserts the two are identical. Each input is a versioned, approved record — never a default.
//
// period: MONTH (one calendar month), YEAR (fiscal/calendar year), POINT (balance on effective date),
//         FORECAST_YEAR (forecast year 1..5), NONE (single parameter effective from its date)
// value:  NUMBER (value_numeric) or SCHEDULE (value_json)
// assumptionOnly: forward-looking inputs can never be classified ACTUAL.
import { normalizeReportRole } from '../reportAccess.js';

export const INPUT_GROUPS = [
  ['OPERATING_EXPENSE', 'Operating expenses'],
  ['BUDGET', 'Budgets'],
  ['CASH', 'Cash and bank balances'],
  ['DEBT', 'Debt and financing'],
  ['CAPEX', 'Capital expenditure'],
  ['TAX', 'Tax assumptions'],
  ['VOLUME', 'Volume, payer mix and reimbursement'],
  ['COLLECTIONS', 'Collection timing'],
  ['FORECAST', 'Five-year forecast assumptions'],
  ['VALUATION', 'Valuation parameters'],
  ['OPERATIONS', 'Operational planning assumptions'],
];

const I = (key, group, unit, period, label, extra = {}) => ({ key, group, unit, period, value: 'NUMBER', assumptionOnly: false, domain: 'FINANCIAL', ...extra, label });
// Operational planning assumptions (migration 184). Actual schedules are NOT stored here: they live in
// operating_rooms, room_staffing_windows, room_closure_events and or_block_definitions.
const O = (key, unit, label) => I(key, 'OPERATIONS', unit, 'NONE', label, { assumptionOnly: true, domain: 'OPERATIONAL' });

export const INPUT_CATALOG = [
  I('OPEX_PAYROLL', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Payroll (non-case staff)'),
  I('OPEX_RENT', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Rent and occupancy'),
  I('OPEX_UTILITIES', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Utilities'),
  I('OPEX_INSURANCE', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Insurance'),
  I('OPEX_ADMINISTRATIVE', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Administrative expenses'),
  I('OPEX_EQUIPMENT', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Equipment (leases, maintenance, depreciation)'),
  I('OPEX_OTHER', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Other fixed operating expenses (GL account required)'),
  I('OPEX_CLINICAL_SUPPLIES_UNALLOCATED', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Clinical supplies not recorded on cases'),
  I('OPEX_IMPLANTS_UNALLOCATED', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'Implants not recorded on cases'),
  I('OPEX_VARIABLE_PCT_OF_REVENUE', 'OPERATING_EXPENSE', 'PERCENT', 'NONE', 'Variable expense % of recognized revenue', { assumptionOnly: true }),
  I('BUDGET_RECOGNIZED_REVENUE', 'BUDGET', 'USD', 'MONTH', 'Monthly budget: recognized revenue'),
  I('BUDGET_DIRECT_CLINICAL_COST', 'BUDGET', 'USD', 'MONTH', 'Monthly budget: direct clinical cost'),
  I('BUDGET_OPERATING_EXPENSES', 'BUDGET', 'USD', 'MONTH', 'Monthly budget: operating expenses'),
  I('BUDGET_ANNUAL_RECOGNIZED_REVENUE', 'BUDGET', 'USD', 'YEAR', 'Annual budget: recognized revenue'),
  I('BUDGET_ANNUAL_OPERATING_EXPENSES', 'BUDGET', 'USD', 'YEAR', 'Annual budget: operating expenses'),
  I('CASH_OPENING_BALANCE', 'CASH', 'USD', 'POINT', 'Opening cash balance (all operating accounts)'),
  I('CASH_BANK_BALANCE', 'CASH', 'USD', 'POINT', 'Bank account balance (one row per account; label = account)'),
  I('CASH_WEEKLY_DISBURSEMENTS', 'CASH', 'USD', 'NONE', 'Expected weekly cash disbursements', { assumptionOnly: true }),
  I('DEBT_OUTSTANDING', 'DEBT', 'USD', 'POINT', 'Debt outstanding (one row per facility; label = lender)'),
  I('DEBT_SCHEDULE', 'DEBT', 'SCHEDULE', 'NONE', 'Debt schedule {principal, ratePct, maturity, payments[]}', { value: 'SCHEDULE' }),
  I('DEBT_INTEREST_EXPENSE', 'DEBT', 'USD', 'MONTH', 'Interest expense'),
  I('CAPEX_PLANNED', 'CAPEX', 'USD', 'FORECAST_YEAR', 'Planned capital expenditure', { assumptionOnly: true }),
  I('CAPEX_ACTUAL', 'CAPEX', 'USD', 'MONTH', 'Capital expenditure incurred'),
  I('TAX_RATE_PCT', 'TAX', 'PERCENT', 'NONE', 'Cash tax rate % of EBITDA', { assumptionOnly: true }),
  I('VOLUME_SURGEON_CASES', 'VOLUME', 'CASES', 'MONTH', 'Surgeon case-volume assumption (label = surgeon)', { assumptionOnly: true }),
  I('VOLUME_PAYER_MIX_PCT', 'VOLUME', 'PERCENT', 'NONE', 'Payer mix % (label = payer)', { assumptionOnly: true }),
  I('REIMBURSEMENT_CHANGE_PCT', 'VOLUME', 'PERCENT', 'FORECAST_YEAR', 'Reimbursement rate change % (label = payer or blank)', { assumptionOnly: true }),
  I('COLLECTION_INSURANCE_CURVE', 'COLLECTIONS', 'SCHEDULE', 'NONE', 'Insurance collection curve (13 weekly fractions)', { value: 'SCHEDULE', assumptionOnly: true }),
  I('COLLECTION_PATIENT_CURVE', 'COLLECTIONS', 'SCHEDULE', 'NONE', 'Patient collection curve (13 weekly fractions)', { value: 'SCHEDULE', assumptionOnly: true }),
  I('COLLECTION_SCHEDULED_CASE_LAG_WEEKS', 'COLLECTIONS', 'WEEKS', 'NONE', 'Weeks from service to first insurance cash', { assumptionOnly: true }),
  I('FORECAST_REVENUE_GROWTH_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'Revenue growth %', { assumptionOnly: true }),
  I('FORECAST_OPEX_GROWTH_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'Operating expense growth %', { assumptionOnly: true }),
  I('FORECAST_DIRECT_COST_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'Direct clinical cost % of revenue', { assumptionOnly: true }),
  I('FORECAST_WORKING_CAPITAL_PCT', 'FORECAST', 'PERCENT', 'NONE', 'Net working capital % of revenue', { assumptionOnly: true }),
  I('VALUATION_DISCOUNT_RATE_PCT', 'VALUATION', 'PERCENT', 'NONE', 'Discount rate % (one row per scenario rate)', { assumptionOnly: true }),
  I('VALUATION_TERMINAL_GROWTH_PCT', 'VALUATION', 'PERCENT', 'NONE', 'Terminal (perpetual) growth %', { assumptionOnly: true }),
  I('VALUATION_EXIT_MULTIPLE', 'VALUATION', 'MULTIPLE', 'NONE', 'Exit EV/EBITDA multiple (one row per multiple)', { assumptionOnly: true }),
  I('VALUATION_SCENARIO_ADJUSTMENT_PCT', 'VALUATION', 'PERCENT', 'NONE', 'Scenario revenue-growth adjustment, points (label = CONSERVATIVE or OPTIMISTIC)', { assumptionOnly: true }),
  O('OPS_PLANNED_ROOM_HOURS_PER_DAY', 'HOURS', 'Planned staffed hours per room per operating day (planning only)'),
  O('OPS_PLANNED_OPERATING_DAYS_PER_WEEK', 'DAYS', 'Planned operating days per week (planning only)'),
  O('OPS_PRIME_TIME_START_HOUR', 'HOURS', 'Prime-time window start (hour of day, 0-24)'),
  O('OPS_PRIME_TIME_END_HOUR', 'HOURS', 'Prime-time window end (hour of day, 0-24)'),
  O('OPS_TURNOVER_MINUTES', 'MINUTES', 'Planned turnover minutes between cases (label = room or blank)'),
  O('OPS_MAX_CASES_PER_ROOM_DAY', 'CASES', 'Maximum surgical cases per room per day'),
  O('OPS_STAFFED_FTE', 'FTE', 'Available clinical staff FTE (label = role)'),
];

export const INPUT_BY_KEY = Object.fromEntries(INPUT_CATALOG.map((i) => [i.key, i]));

export const INPUT_SOURCES = ['MANUAL_ENTRY', 'GENERAL_LEDGER', 'BANK_STATEMENT', 'BUDGET_MODULE', 'LOAN_AGREEMENT', 'BOARD_APPROVED_PLAN', 'IMPORTED_FILE', 'BROWSER_LOCAL_REVIEWED'];
export const INPUT_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED'];
export const EDITOR_ROLES = ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance'];
export const APPROVER_ROLES = ['super_admin', 'org_admin', 'facility_admin', 'cfo'];
export const OPS_EDITOR_ROLES = ['super_admin', 'org_admin', 'facility_admin', 'clinical_director', 'clinical_manager', 'scheduler'];
export const OPS_APPROVER_ROLES = ['super_admin', 'org_admin', 'facility_admin', 'clinical_director'];
export const canEditDomain = (role, domain) => (domain === 'OPERATIONAL' ? OPS_EDITOR_ROLES : EDITOR_ROLES).includes(normalizeReportRole(role));
export const canApproveDomain = (role, domain) => (domain === 'OPERATIONAL' ? OPS_APPROVER_ROLES : APPROVER_ROLES).includes(normalizeReportRole(role));

/**
 * Operating-expense keys counted as facility OpEx in reports. Clinical supplies and implants
 * recorded on cases are already direct clinical cost; only explicitly "not recorded on cases"
 * amounts are added, so nothing is counted twice.
 */
export const OPEX_KEYS = INPUT_CATALOG.filter((i) => i.group === 'OPERATING_EXPENSE' && i.unit === 'USD').map((i) => i.key);
