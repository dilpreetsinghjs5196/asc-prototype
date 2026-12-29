/**
 * Role-specific landing experience definitions aligned with RBAC in navigationConfig.js.
 * Security is strictly enforced at Supabase RLS / server RPC layers; this matrix controls
 * presentation defaults and executive prioritization only.
 */
import { normalizeNavRole } from '../data/navigationConfig.js';

export const ROLE_EXPERIENCES = Object.freeze({
  owner_board: {
    roleKeys: ['super_admin', 'org_admin'],
    displayTitle: 'Owner / Board Executive',
    defaultTabId: 'dashboard',
    summary: 'Prioritizes profitability, growth, enterprise valuation, cash position, and strategic risks.',
    primaryKpis: ['Net Revenue', 'Contribution Margin', 'Actual Cash Collections', 'OR Utilization', 'Revenue at Risk'],
    quickActions: [
      { label: 'Quarterly Board Report', tabId: 'board_package_report' },
      { label: 'Profit & Loss', tabId: 'management_pnl' },
      { label: 'Five-Year Forecast', tabId: 'rolling_forecast' },
      { label: 'Scenario Planning', tabId: 'scenario_modeling' }
    ]
  },
  facility_admin: {
    roleKeys: ['facility_admin'],
    displayTitle: 'ASC Administrator',
    defaultTabId: 'dashboard',
    summary: 'Prioritizes surgery volume, OR utilization, staffing, cancellations, documentation, and daily priorities.',
    primaryKpis: ['Completed Surgical Cases', 'OR Utilization', 'Contribution Margin', 'Average Turnover Time', 'Revenue at Risk'],
    quickActions: [
      { label: 'Daily Administrator Brief', tabId: 'daily_admin_brief' },
      { label: 'Surgical Case Logs', tabId: 'scheduler' },
      { label: 'OR Block Scheduling', tabId: 'or_block_schedule' },
      { label: 'Management Priorities', tabId: 'next_best_financial_action' }
    ]
  },
  cfo: {
    roleKeys: ['cfo'],
    displayTitle: 'Chief Financial Officer (CFO)',
    defaultTabId: 'management_pnl',
    summary: 'Prioritizes revenue, expenses, contribution margin, cash flow, accounts receivable, budget, and forecasts.',
    primaryKpis: ['Net Revenue', 'Contribution Margin', 'Actual Cash Collections', 'Outstanding A/R', 'Revenue at Risk'],
    quickActions: [
      { label: 'Monthly Financial Report', tabId: 'monthly_cfo_report' },
      { label: 'Cash Flow Forecast', tabId: 'cash_forecast' },
      { label: 'Budget vs. Actual', tabId: 'budget_variance' },
      { label: 'Revenue Recovery Worklist', tabId: 'revenue_leakage' }
    ]
  },
  scheduler: {
    roleKeys: ['scheduler'],
    displayTitle: 'OR Scheduler',
    defaultTabId: 'or_block_schedule',
    summary: 'Prioritizes upcoming surgeries, room availability, surgeon blocks, cancellations, and open slots.',
    primaryKpis: ['Scheduled Cases', 'OR Utilization', 'Available OR Time', 'Cancellations', 'Turnover Time'],
    quickActions: [
      { label: 'Surgery Calendar', tabId: 'or_block_schedule' },
      { label: 'Surgical Case Logs', tabId: 'scheduler' },
      { label: 'Find Cases for Open Slots', tabId: 'next_best_case' },
      { label: 'Cancellations', tabId: 'cancellations' }
    ]
  },
  biller: {
    roleKeys: ['biller', 'coder'],
    displayTitle: 'Billing & RCM Manager',
    defaultTabId: 'claims_model',
    summary: 'Prioritizes unbilled cases, claims, denials, underpayments, collections, and filing deadlines.',
    primaryKpis: ['Unbilled Cases', 'Claims Pending', 'Denial Exposure', 'Underpayments', 'Actual Cash Collections'],
    quickActions: [
      { label: 'Unbilled Cases', tabId: 'unbilled_cases' },
      { label: 'Denials & Appeals', tabId: 'denials_model' },
      { label: 'Accounts Receivable', tabId: 'ar_aging' },
      { label: 'Weekly Recovery Report', tabId: 'weekly_revenue_leakage_report' }
    ]
  },
  surgeon: {
    roleKeys: ['surgeon'],
    displayTitle: 'Surgeon',
    defaultTabId: 'surgeon_intelligence',
    summary: 'Prioritizes authorized individual case activity, operating time, scheduling, and performance.',
    primaryKpis: ['My Cases', 'Block Utilization', 'Average Duration', 'On-Time Start Rate'],
    quickActions: [
      { label: 'My Surgery Schedule', tabId: 'or_block_schedule' },
      { label: 'Surgeon Financial Scorecard', tabId: 'surgeon_financial_scorecard' },
      { label: 'Preference Cards', tabId: 'surgeon_preference_cards' },
      { label: 'Surgeon Performance Report', tabId: 'surgeon_scorecard_report' }
    ]
  },
  clinical_manager: {
    roleKeys: ['clinical_manager'],
    displayTitle: 'Clinical Manager',
    defaultTabId: 'or_utilization',
    summary: 'Prioritizes staffing coverage, documentation completeness, case readiness, and operational delays.',
    primaryKpis: ['Completed Cases', 'First-Case On-Time Start', 'Average Turnover Time', 'Staffing Coverage', 'Data Readiness'],
    quickActions: [
      { label: 'Clinical Workforce', tabId: 'staff_manage' },
      { label: 'OR Staffing Schedules', tabId: 'room_staffing' },
      { label: 'Turnover & Delays', tabId: 'turnover_metrics' },
      { label: 'Surgical Case Logs', tabId: 'scheduler' }
    ]
  }
});

export function getRoleExperience(role) {
  const norm = normalizeNavRole(role);
  for (const exp of Object.values(ROLE_EXPERIENCES)) {
    if (exp.roleKeys.includes(norm)) return exp;
  }
  return ROLE_EXPERIENCES.facility_admin;
}
