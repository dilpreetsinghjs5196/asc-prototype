/**
 * Business-oriented 11-group navigation configuration, backward-compatible tab aliases,
 * breadcrumb resolution, and role-based visibility helpers.
 *
 * Specification: docs/platform-audit/ASCANALYST_SIDEBAR_RESTRUCTURING_PLAN.md
 */

export const TAB_ALIASES = {
  ai_agent: 'ai_ops_analyst',
  dq_financial_completeness: 'financial_completeness',
  reports: 'report_center',
  surgeon_management: 'surgeons_manage',
  financial: 'management_pnl',
  cpt: 'cpt_economics',
  supply: 'case_implant_usage',
  data: 'data_quality_framework',
  board_reporting: 'board_package_report',
  case_financial_ledger: 'case_ledger',
  block_metrics: 'block_utilization',
  cases: 'scheduler',
  profitability: 'cpt_economics',
  or_util_metrics: 'or_utilization',
  financial_reconcile: 'reconciliation_engine',
  surgeon_scorecards: 'surgeon_financial_scorecard',
  voice_command: 'voice_commands',
  assistant_commands: 'voice_commands',
  sha_commands: 'voice_commands',
  targets_hub: 'targets_governance',
  management_targets: 'targets_governance',
  clinical_quality_log: 'targets_governance'
};

const ROLE_ALIASES = {
  clinical_director: 'clinical_manager',
  director: 'clinical_manager',
  billing_rcm: 'biller',
  finance: 'cfo',
  financial_analyst: 'cfo',
  read_only: 'viewer',
  admin: 'facility_admin'
};

export function normalizeNavRole(role) {
  if (!role) return 'viewer';
  const slug = String(role).trim().toLowerCase();
  return ROLE_ALIASES[slug] || slug;
}

export const NAVIGATION_GROUPS = [
  {
    id: 'executive_overview',
    label: 'Executive Overview',
    icon: 'LayoutDashboard',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler', 'biller', 'surgeon', 'viewer'],
    items: [
      { tabId: 'dashboard', label: 'Executive Dashboard' },
      {
        tabId: 'overview',
        label: 'Financial Overview',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'viewer']
      },
      {
        tabId: 'business_analysis',
        label: 'Operational Performance',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler']
      },
      {
        tabId: 'targets_governance',
        label: 'Performance Targets',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager']
      },
      {
        tabId: 'next_best_financial_action',
        label: 'Management Priorities',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller']
      },
      {
        tabId: 'ai_analyst',
        label: 'Ask Assistant SHA',
        subTabs: ['ai_ops_analyst', 'recommendation_priority_model', 'recommendation_approvals', 'decision_ledger'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller', 'scheduler']
      },
      {
        tabId: 'voice_commands',
        label: 'Voice Commands',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler', 'biller', 'surgeon', 'viewer']
      }
    ]
  },
  {
    id: 'surgical_operations',
    label: 'Surgical Operations',
    icon: 'CalendarDays',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager', 'surgeon'],
    items: [
      { tabId: 'scheduler', label: 'Surgical Case Logs' },
      { tabId: 'or_block_schedule', label: 'Surgery Calendar', subTabs: ['block_schedule'] },
      { tabId: 'or_model', label: 'Operating Room Scheduling', subTabs: ['room_staffing', 'or'] },
      { tabId: 'or_utilization', label: 'OR Utilization' },
      {
        tabId: 'block_utilization',
        label: 'Surgeon Block Scheduling',
        subTabs: ['block_releases'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'recoverable_capacity',
        label: 'Available OR Capacity',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'cfo', 'clinical_manager']
      },
      {
        tabId: 'cancellations',
        label: 'Cancellations',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'turnover_metrics',
        label: 'Turnover & Delays',
        subTabs: ['booking_accuracy'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'duration_prediction',
        label: 'Surgery Duration Estimates',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'caselog_scheduling',
        label: 'Smart Scheduling',
        subTabs: ['cp_sat_optimizer', 'next_best_case'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'patients',
        label: 'Patients',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager', 'biller']
      }
    ]
  },
  {
    id: 'surgeons_workforce',
    label: 'Surgeons & Workforce',
    icon: 'Users',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'surgeon'],
    items: [
      {
        tabId: 'surgeons_manage',
        label: 'Surgeon Directory',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager']
      },
      { tabId: 'surgeon_intelligence', label: 'Surgeon Intelligence', subTabs: ['surgeons'] },
      {
        tabId: 'surgeon_financial_scorecard',
        label: 'Surgeon Financial Scorecards',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'surgeon']
      },
      {
        tabId: 'surgeon_implant_variance',
        label: 'Implant & Supply Variance',
        subTabs: ['surgeon_preference_cards'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'surgeon']
      },
      {
        tabId: 'staff_manage',
        label: 'Clinical Workforce',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager']
      }
    ]
  },
  {
    id: 'financial_intelligence',
    label: 'Financial Intelligence',
    icon: 'DollarSign',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo'],
    items: [
      { tabId: 'management_pnl', label: 'Profit & Loss', subTabs: ['budget_variance'] },
      {
        tabId: 'case_ledger',
        label: 'Case Profitability',
        subTabs: ['case_cost_model', 'contribution_margin_engine', 'contribution_per_or_hour']
      },
      {
        tabId: 'cpt_economics',
        label: 'Procedure Profitability',
        subTabs: ['cpt_intelligence', 'cpt_denial_payment']
      },
      { tabId: 'rolling_forecast', label: 'Financial Forecasting', subTabs: ['cash_forecast'] },
      { tabId: 'scenario_modeling', label: 'Scenario Planning', subTabs: ['break_even'] },
      { tabId: 'facility_financial_settings', label: 'Financial Settings', subTabs: ['calculation_versioning', 'ot_cost_manage'] }
    ]
  },
  {
    id: 'billing_collections',
    label: 'Billing & Collections',
    icon: 'Receipt',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller', 'coder'],
    items: [
      { tabId: 'claims_model', label: 'Claims', subTabs: ['claim_scrubber', 'edi_837_ingestion'] },
      { tabId: 'edi_835_remittance', label: 'Insurance & Patient Payments', subTabs: ['payment_adjustments', 'reconciliation_engine'] },
      {
        tabId: 'denials_model',
        label: 'Denials & Appeals',
        subTabs: ['appeals_workflow', 'carc_rarc_model', 'denial_prioritization']
      },
      {
        tabId: 'ar_aging',
        label: 'Accounts Receivable',
        subTabs: ['patient_balances', 'patient_ar_recovery']
      },
      {
        tabId: 'revenue_leakage',
        label: 'Revenue Recovery Worklist',
        subTabs: ['unbilled_cases', 'missing_charges', 'missing_secondary', 'underpayments', 'recovery_workqueue', 'variance_validation', 'recovery_cases']
      },
      {
        tabId: 'payer_intelligence',
        label: 'Payer Performance',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      }
    ]
  },
  {
    id: 'contracts_supplies',
    label: 'Contracts & Supplies',
    icon: 'FileSpreadsheet',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller'],
    items: [
      { tabId: 'payer_contract_performance', label: 'Insurance Contracts', subTabs: ['payer_master', 'payer'] },
      { tabId: 'medicare_rates', label: 'Reimbursement Rates', subTabs: ['cpt_manage', 'payer_patterns'] },
      {
        tabId: 'case_implant_usage',
        label: 'Implants & Surgical Supplies',
        subTabs: ['implant_taxonomy', 'implant_skus', 'cpt_implant_matrix', 'vendor_cost_comparison', 'implant_carveout']
      },
      { tabId: 'facility_vendor_contracts', label: 'Vendor Contracts', subTabs: ['implant_vendors', 'vendor_component_mappings'] },
      { tabId: 'vendor_invoice_import', label: 'Purchase Orders & Invoices', subTabs: ['facility_implant_pricing'] }
    ]
  },
  {
    id: 'reports_analytics',
    label: 'Reports & Analytics',
    icon: 'FileBarChart',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller', 'scheduler', 'surgeon'],
    items: [
      {
        tabId: 'report_center',
        label: 'Complete Report Library',
        subTabs: ['payer_scorecard_report', 'cpt_economics_report', 'or_block_report', 'denial_ar_report']
      },
      { tabId: 'daily_admin_brief', label: 'Daily Administrator Brief' },
      {
        tabId: 'weekly_revenue_leakage_report',
        label: 'Revenue Recovery Report',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'monthly_cfo_report',
        label: 'Executive Monthly Report',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      },
      {
        tabId: 'surgeon_scorecard_report',
        label: 'Surgeon Performance Report',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'surgeon']
      },
      {
        tabId: 'denial_ar_report',
        label: 'Denials & A/R Report',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'board_package_report',
        label: 'Quarterly Board Package',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      }
    ]
  },
  {
    id: 'data_settings',
    label: 'Data & Settings',
    icon: 'Database',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler', 'biller', 'surgeon', 'viewer'],
    items: [
      {
        tabId: 'sis_integration',
        label: 'Connected Systems',
        subTabs: ['hst_integration', 'clearinghouse_integration', 'accounting_integration', 'inventory_integration', 'payroll_integration', 'integration_framework'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'excel_csv_import',
        label: 'Import Data',
        subTabs: ['import_validation', 'upload_code_files'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'data_quality_framework',
        label: 'Data Quality & Readiness',
        subTabs: ['financial_completeness', 'case_completeness_score', 'duplicate_matching_rules'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'import_exception_queue',
        label: 'Data Issues',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'source_provenance',
        label: 'Data Source & History',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'settings',
        label: 'Facility Configuration',
        subTabs: ['facility_configuration'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      },
      { tabId: 'help', label: 'Help & Support', subTabs: ['instruction', 'financial_dictionary'] },
      { tabId: 'profile', label: 'My Profile' }
    ]
  },
  {
    id: 'platform_administration',
    label: 'Platform Administration',
    icon: 'Settings',
    roles: ['super_admin'],
    items: [
      { tabId: 'facility_management', label: 'Multi-Facility Management' },
      { tabId: 'user_management', label: 'Users & Permissions', subTabs: ['role_management'] },
      { tabId: 'audit_logs', label: 'Security & Audit Logs', subTabs: ['rls_tenant_isolation'] },
      {
        tabId: 'master_qa_plan',
        label: 'QA & Release Management',
        subTabs: [
          'golden_dataset',
          'financial_test_cases',
          'import_test_cases',
          'payer_contract_test_cases',
          'performance_test_plan',
          'reporting_architecture',
          'rcm_test_cases',
          'ai_test_cases',
          'scheduling_optimizer_tests',
          'uat_plan',
          'security_test_plan',
          'release_checklist',
          'data_migration_checklist',
          'user_and_role_setup',
          'support_incident_process',
          'backup_disaster_recovery',
          'change_management'
        ]
      },
      {
        tabId: 'ai_tool_gateway',
        label: 'AI Governance & Testing',
        subTabs: ['ai_permissions', 'ai_tool_definitions', 'ai_evidence_citations', 'ai_hallucination_rules', 'ai_human_approval', 'ai_voice_architecture', 'ai_benchmark_evaluation', 'roi_value_report', 'customer_onboarding', 'customer_success_roi', 'opportunity_priority', 'recommendation_evidence', 'recommendation_outcomes', 'realized_value']
      }
    ]
  }
];

export function resolveTabId(tabId) {
  if (!tabId) return tabId;
  const key = String(tabId).trim();
  return TAB_ALIASES[key] || key;
}

export function getBreadcrumbForTab(tabId) {
  const resolved = resolveTabId(tabId);
  if (!resolved) return null;

  for (const group of NAVIGATION_GROUPS) {
    for (const item of group.items) {
      if (item.tabId === resolved || (Array.isArray(item.subTabs) && item.subTabs.includes(resolved))) {
        return {
          groupId: group.id,
          groupLabel: group.label,
          tabId: resolved,
          primaryTabId: item.tabId,
          itemLabel: item.label
        };
      }
    }
  }
  return null;
}

export function canRoleSeeNavItem(role, item, group) {
  const normalizedRole = normalizeNavRole(role);
  if (normalizedRole === 'super_admin') return true;

  if (Array.isArray(group?.roles) && group.roles.length > 0 && !group.roles.includes(normalizedRole)) {
    return false;
  }

  if (Array.isArray(item?.roles) && item.roles.length > 0) {
    return item.roles.includes(normalizedRole);
  }

  return true;
}

/**
 * 15 Consolidated Business Workspaces (Phase 3 Architecture).
 * Connects related routes into task-oriented tab bars while preserving
 * the 11-group sidebar and all backward-compatible route aliases.
 */
export const WORKSPACES = [
  {
    id: 'executive_dashboard',
    title: 'Executive Dashboard',
    description: 'Real-time facility revenue, case volume, margin, and priority recovery opportunities.',
    whyItMatters: 'Gives administrators and CFOs a single trustworthy daily view of ASC financial and operational health.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange'],
    tabs: [
      { tabId: 'dashboard', label: 'Overview' },
      { tabId: 'overview', label: 'Financial Summary' },
      { tabId: 'business_analysis', label: 'Operational Trends' },
      { tabId: 'next_best_financial_action', label: 'Priority Actions' }
    ]
  },
  {
    id: 'surgeon_intelligence',
    title: 'Surgeon Intelligence',
    description: 'Surgeon case volume, net revenue, implant cost variance, preference cards, and retention risk.',
    whyItMatters: 'Aligns surgeon recruitment, block allocation, and preference-card cost control with ASC profitability.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'specialty'],
    tabs: [
      { tabId: 'surgeon_intelligence', label: 'Overview & Retention' },
      { tabId: 'surgeons', label: 'Case Performance' },
      { tabId: 'surgeons_manage', label: 'Surgeon Directory' },
      { tabId: 'surgeon_financial_scorecard', label: 'Financial Scorecard' },
      { tabId: 'surgeon_implant_variance', label: 'Implant & Supply Variance' },
      { tabId: 'surgeon_preference_cards', label: 'Preference Cards' },
      { tabId: 'surgeon_scorecard_report', label: 'Formal Scorecard' }
    ]
  },
  {
    id: 'clinical_workforce',
    title: 'Clinical Workforce',
    description: 'Clinical staff roster, credentials, and operating room staffing coverage windows.',
    whyItMatters: 'Prevents overtime spikes and room delays by matching clinical staffing windows to surgical demand.',
    relevantFilters: ['facilityId', 'dateRange', 'operatingRoomId'],
    tabs: [
      { tabId: 'staff_manage', label: 'Staff Directory' },
      { tabId: 'room_staffing', label: 'OR Staffing Windows' }
    ]
  },
  {
    id: 'surgical_case_management',
    title: 'Surgical Case Management',
    description: 'Complete surgical case log, daily OR schedule, patient directory, and cancellation tracking.',
    whyItMatters: 'Ensures every scheduled and completed case has accurate codes, timestamps, and billing readiness.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'operatingRoomId', 'payerId'],
    tabs: [
      { tabId: 'scheduler', label: 'Surgical Case Log' },
      { tabId: 'or_block_schedule', label: 'OR Schedule' },
      { tabId: 'cancellations', label: 'Cancellations & Reasons' },
      { tabId: 'patients', label: 'Patients' }
    ]
  },
  {
    id: 'or_capacity_utilization',
    title: 'OR Capacity & Utilization',
    description: 'Operating room utilization (9-hour / 540-minute active-OR-day rule), room config, and recoverable capacity.',
    whyItMatters: 'Identifies unused staffed OR minutes and high-margin backfill opportunities.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'operatingRoomId'],
    tabs: [
      { tabId: 'or_utilization', label: 'Room Utilization' },
      { tabId: 'or_model', label: 'Operating Rooms' },
      { tabId: 'recoverable_capacity', label: 'Recoverable Capacity' },
      { tabId: 'or', label: 'OR Performance' },
      { tabId: 'ot_cost_manage', label: 'Capacity & OT Settings' },
      { tabId: 'or_block_report', label: 'Utilization Brief' }
    ]
  },
  {
    id: 'block_management',
    title: 'Block Management',
    description: 'Surgeon block calendar, block utilization rules, and auto-release open-pool workflows.',
    whyItMatters: 'Reclaims underutilized surgeon blocks early enough for other high-value cases to book.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'operatingRoomId'],
    tabs: [
      { tabId: 'block_utilization', label: 'Block Utilization' },
      { tabId: 'or_block_schedule', label: 'Block Calendar' },
      { tabId: 'block_schedule', label: 'Block Rules' },
      { tabId: 'block_releases', label: 'Releases & Open Pool' }
    ]
  },
  {
    id: 'scheduling_intelligence',
    title: 'Scheduling Intelligence',
    description: 'Template optimizer, CP-SAT solver, P50–P90 duration predictions, booking accuracy, and turnover delays.',
    whyItMatters: 'Reduces day-of-surgery overruns, idle gaps, and room turnover bottlenecks.',
    relevantFilters: ['facilityId', 'dateRange', 'surgeonId', 'cptCode', 'operatingRoomId'],
    tabs: [
      { tabId: 'caselog_scheduling', label: 'Smart Scheduling' },
      { tabId: 'cp_sat_optimizer', label: 'Optimization Engine' },
      { tabId: 'next_best_case', label: 'Find Cases for Open Slots' },
      { tabId: 'duration_prediction', label: 'Surgery Duration Estimates' },
      { tabId: 'booking_accuracy', label: 'Surgery Duration Accuracy' },
      { tabId: 'turnover_metrics', label: 'Turnover & Delays' }
    ]
  },
  {
    id: 'financial_intelligence',
    title: 'Financial Intelligence',
    description: 'Management P&L, case financial ledger, contribution margin, budgets, 13-week cash forecast, and break-even.',
    whyItMatters: 'Separates billed charges, expected reimbursement, accrual revenue, and collected cash with full auditability.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'cptCode', 'payerId'],
    tabs: [
      { tabId: 'management_pnl', label: 'Management P&L' },
      { tabId: 'case_ledger', label: 'Case Ledger' },
      { tabId: 'case_cost_model', label: 'Case Cost Model' },
      { tabId: 'contribution_margin_engine', label: 'Contribution Margin' },
      { tabId: 'contribution_per_or_hour', label: 'Margin / OR Hour' },
      { tabId: 'budget_variance', label: 'Budget vs Actual' },
      { tabId: 'rolling_forecast', label: 'Rolling Forecast' },
      { tabId: 'cash_forecast', label: 'Cash Forecast' },
      { tabId: 'break_even', label: 'Break-Even' },
      { tabId: 'scenario_modeling', label: 'Scenarios' },
      { tabId: 'facility_financial_settings', label: 'Cost & Financial Settings' }
    ]
  },
  {
    id: 'revenue_cycle_management',
    title: 'Revenue Cycle Management',
    description: 'Claims scrubbing, EDI 837/835 adjudication, denials & appeals, AR aging, and underpayment recovery.',
    whyItMatters: 'Protects net collections by catching unbilled cases, coding errors, denials, and payer underpayments.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'payerId', 'surgeonId'],
    tabs: [
      { tabId: 'claims_model', label: 'Claims Lifecycle' },
      { tabId: 'claim_scrubber', label: 'Claim Scrubber' },
      { tabId: 'edi_837_ingestion', label: 'EDI 837' },
      { tabId: 'edi_835_remittance', label: 'EDI 835' },
      { tabId: 'payment_adjustments', label: 'Payments' },
      { tabId: 'denials_model', label: 'Denials' },
      { tabId: 'appeals_workflow', label: 'Appeals' },
      { tabId: 'carc_rarc_model', label: 'CARC / RARC' },
      { tabId: 'denial_prioritization', label: 'Denial Priority' },
      { tabId: 'ar_aging', label: 'AR Aging' },
      { tabId: 'patient_balances', label: 'Patient Balances' },
      { tabId: 'patient_ar_recovery', label: 'Patient AR' },
      { tabId: 'reconciliation_engine', label: 'Reconciliation' },
      { tabId: 'revenue_leakage', label: 'Revenue Leakage' },
      { tabId: 'unbilled_cases', label: 'Unbilled Cases' },
      { tabId: 'missing_charges', label: 'Missing Charges' },
      { tabId: 'missing_secondary', label: 'Missing Secondary' },
      { tabId: 'underpayments', label: 'Underpayments' },
      { tabId: 'recovery_workqueue', label: 'Recovery Queue' },
      { tabId: 'variance_validation', label: 'Variance Audit' },
      { tabId: 'recovery_cases', label: 'Recovery Timeline' }
    ]
  },
  {
    id: 'payer_intelligence',
    title: 'Payer Intelligence',
    description: 'Payer mix, contract performance, underpayment patterns, payer master, and Medicare ASC rates.',
    whyItMatters: 'Equips managed-care teams with contract-level evidence for payer renegotiations.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'payerId', 'cptCode'],
    tabs: [
      { tabId: 'payer_intelligence', label: 'Payer Overview' },
      { tabId: 'payer_contract_performance', label: 'Contract Performance' },
      { tabId: 'payer_patterns', label: 'Underpayment Patterns' },
      { tabId: 'payer_master', label: 'Payer Directory' },
      { tabId: 'medicare_rates', label: 'Medicare Base Rates' },
      { tabId: 'payer_scorecard_report', label: 'Formal Scorecard' }
    ]
  },
  {
    id: 'cpt_intelligence',
    title: 'CPT Intelligence',
    description: 'Procedure mix, CPT profitability, denial/payment rates, and fee schedule management.',
    whyItMatters: 'Highlights high-margin vs underwater CPT codes and coding-driven denial risks.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'cptCode', 'specialty', 'payerId'],
    tabs: [
      { tabId: 'cpt_economics', label: 'Procedure Profitability' },
      { tabId: 'cpt_intelligence', label: 'Procedure Insights' },
      { tabId: 'cpt_denial_payment', label: 'Denial & Payment' },
      { tabId: 'cpt_manage', label: 'CPT Master' },
      { tabId: 'cpt_economics_report', label: 'Formal Report' }
    ]
  },
  {
    id: 'supply_implant_intelligence',
    title: 'Supply & Implant Intelligence',
    description: 'Case implant usage, carve-outs, vendor price comparisons, contracts, SKUs, and invoices.',
    whyItMatters: 'Controls the largest variable surgical expense and captures contractual implant carve-outs.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'cptCode'],
    tabs: [
      { tabId: 'case_implant_usage', label: 'Case Usage' },
      { tabId: 'implant_carveout', label: 'Carve-Outs' },
      { tabId: 'vendor_cost_comparison', label: 'Vendor Comparison' },
      { tabId: 'facility_implant_pricing', label: 'Facility Pricing' },
      { tabId: 'implant_vendors', label: 'Vendors' },
      { tabId: 'implant_skus', label: 'SKU Master' },
      { tabId: 'implant_taxonomy', label: 'Taxonomy' },
      { tabId: 'cpt_implant_matrix', label: 'CPT-Implant Matrix' },
      { tabId: 'vendor_component_mappings', label: 'Supplier Matrix' },
      { tabId: 'facility_vendor_contracts', label: 'Vendor Contracts' },
      { tabId: 'vendor_invoice_import', label: 'Invoice Import' }
    ]
  },
  {
    id: 'data_quality_integration',
    title: 'Data Quality & Integration',
    description: 'SIS/HST connectors, Excel/CSV imports, completeness scores, duplicate matching, and provenance.',
    whyItMatters: 'Guarantees every executive and financial KPI is backed by complete, deduplicated, auditable source data.',
    relevantFilters: ['facilityId', 'reportingMonth'],
    tabs: [
      { tabId: 'data_quality_framework', label: 'DQI Overview' },
      { tabId: 'financial_completeness', label: 'Financial Data Readiness' },
      { tabId: 'case_completeness_score', label: 'Case Completeness' },
      { tabId: 'import_exception_queue', label: 'Data Issues' },
      { tabId: 'duplicate_matching_rules', label: 'Duplicate Matching' },
      { tabId: 'source_provenance', label: 'Data Source & History' },
      { tabId: 'sis_integration', label: 'SIS Gateway' },
      { tabId: 'hst_integration', label: 'HST Gateway' },
      { tabId: 'excel_csv_import', label: 'Excel / CSV Import' },
      { tabId: 'import_validation', label: 'Import Validation' },
      { tabId: 'upload_code_files', label: 'Upload Code Files' },
      { tabId: 'integration_framework', label: 'Integration Health' },
      { tabId: 'clearinghouse_integration', label: 'Clearinghouse' },
      { tabId: 'accounting_integration', label: 'Accounting GL' },
      { tabId: 'inventory_integration', label: 'Inventory' },
      { tabId: 'payroll_integration', label: 'Payroll' }
    ]
  },
  {
    id: 'report_center',
    title: 'Report Center',
    description: '188 catalogued ASC reports (172 ready templates), Data Readiness Center, executive briefs, financial statements, and Board packages.',
    whyItMatters: 'Delivers audit-ready PDF, Excel, CSV, and print packages with explicit data-completeness status.',
    relevantFilters: ['facilityId', 'reportingMonth', 'dateRange', 'surgeonId', 'payerId'],
    tabs: [
      { tabId: 'report_center', label: 'All Reports & Readiness' },
      { tabId: 'daily_admin_brief', label: 'Daily Brief' },
      { tabId: 'weekly_revenue_leakage_report', label: 'Weekly Recovery' },
      { tabId: 'monthly_cfo_report', label: 'Monthly CFO' },
      { tabId: 'board_package_report', label: 'Board Package' },
      { tabId: 'denial_ar_report', label: 'Denial & AR Report' }
    ]
  },
  {
    id: 'administration',
    title: 'Administration & AI Governance',
    description: 'Facilities, users, roles, audit logs, AI governance & tool gateway, QA plans, and support.',
    whyItMatters: 'Enforces HIPAA/RLS tenant isolation, role boundaries, calculation versioning, and release readiness.',
    relevantFilters: ['facilityId'],
    tabs: [
      { tabId: 'facility_management', label: 'Facilities' },
      { tabId: 'calculation_versioning', label: 'Calculation Versions' },
      { tabId: 'user_management', label: 'Users' },
      { tabId: 'role_management', label: 'Roles & RBAC' },
      { tabId: 'audit_logs', label: 'Audit Logs' },
      { tabId: 'rls_tenant_isolation', label: 'Tenant Isolation' },
      { tabId: 'settings', label: 'System Settings' },
      { tabId: 'ai_analyst', label: 'Ask Assistant SHA' },
      { tabId: 'ai_ops_analyst', label: 'AI Ops Analyst' },
      { tabId: 'ai_tool_gateway', label: 'AI Tool Gateway' },
      { tabId: 'ai_permissions', label: 'AI Permissions' },
      { tabId: 'ai_human_approval', label: 'AI Approvals' },
      { tabId: 'master_qa_plan', label: 'QA & Release' },
      { tabId: 'customer_onboarding', label: 'Support & Onboarding' }
    ]
  }
];

export function getWorkspaceForTab(tabId) {
  const resolved = resolveTabId(tabId);
  if (!resolved) return null;
  return WORKSPACES.find((ws) => ws.tabs.some((t) => t.tabId === resolved)) || null;
}

export const CLEAN_MODE_NAV = [
  {
    id: 'clean_overview',
    tabId: 'dashboard',
    label: 'Center Overview',
    icon: 'layout',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler', 'biller', 'surgeon', 'viewer'],
    subTabs: ['overview', 'business_analysis', 'next_best_financial_action']
  },
  {
    id: 'clean_or_schedule',
    tabId: 'scheduler',
    label: 'OR & Case Schedule',
    icon: 'calendar',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager', 'surgeon'],
    subTabs: ['or_block_schedule', 'block_schedule', 'caselog_scheduling', 'cancellations', 'or_utilization', 'or_model', 'block_utilization', 'block_releases', 'turnover_metrics', 'recoverable_capacity', 'duration_prediction']
  },
  {
    id: 'clean_surgeons',
    tabId: 'surgeon_intelligence',
    label: 'Surgeons & Care Team',
    icon: 'users',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'surgeon'],
    subTabs: ['surgeons_manage', 'surgeons', 'surgeon_financial_scorecard', 'surgeon_implant_variance', 'surgeon_preference_cards', 'staff_manage', 'patients']
  },
  {
    id: 'clean_procedures',
    tabId: 'cpt_economics',
    label: 'Procedures & Supply Costs',
    icon: 'sliders',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller'],
    subTabs: ['cpt_manage', 'cpt_intelligence', 'case_implant_usage', 'implant_taxonomy', 'implant_vendors', 'facility_vendor_contracts', 'facility_implant_pricing', 'vendor_invoice_import', 'payer_contract_performance', 'payer_master', 'medicare_rates', 'claim_scrubber']
  },
  {
    id: 'clean_billing',
    tabId: 'claims_model',
    label: 'Billing & Revenue Recovery',
    icon: 'dollar',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller', 'coder'],
    subTabs: ['denials_model', 'appeals_workflow', 'ar_aging', 'patient_balances', 'revenue_leakage', 'underpayments', 'payer_intelligence', 'management_pnl', 'rolling_forecast', 'scenario_modeling', 'edi_835_remittance', 'edi_837_ingestion', 'unbilled_cases']
  },
  {
    id: 'clean_ai_settings',
    tabId: 'ai_analyst',
    label: 'AI Assistant & Settings',
    icon: 'bot',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'scheduler', 'biller', 'surgeon', 'viewer'],
    subTabs: ['ai_ops_analyst', 'facility_management', 'user_management', 'settings', 'help', 'instruction', 'audit_logs', 'master_qa_plan']
  }
];

export const CLEAN_MODE_QUICK_TOOLS = [
  { tabId: 'daily_admin_brief', label: 'Daily Admin Brief', icon: 'file' },
  { tabId: 'caselog_scheduling', label: 'Open Slot Filler', icon: 'clock' },
  { tabId: 'revenue_leakage', label: 'Recovery Worklist', icon: 'shield' },
  { tabId: 'report_center', label: 'Report Center', icon: 'bar' }
];
