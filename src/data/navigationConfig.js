/**
 * Business-oriented 11-group navigation configuration, backward-compatible tab aliases,
 * breadcrumb resolution, and role-based visibility helpers.
 *
 * Specification: docs/platform-audit/ASCANALYST_SIDEBAR_RESTRUCTURING_PLAN.md
 */

export const TAB_ALIASES = {
  ai_agent: 'ai_ops_analyst',
  dq_financial_completeness: 'financial_completeness',
  reports: 'report_center'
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
    id: 'executive_command_center',
    label: 'Executive Command Center',
    icon: 'LayoutDashboard',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'viewer'],
    items: [
      { tabId: 'dashboard', label: 'Executive Overview' },
      { tabId: 'overview', label: 'Financial Performance' },
      { tabId: 'business_analysis', label: 'Operational Performance' },
      {
        tabId: 'next_best_financial_action',
        label: 'Alerts & Action Center',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager']
      }
    ]
  },
  {
    id: 'surgery_scheduling',
    label: 'Surgery & Scheduling',
    icon: 'CalendarDays',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager', 'surgeon'],
    items: [
      { tabId: 'scheduler', label: 'Surgical Case Log' },
      { tabId: 'or_block_schedule', label: 'OR Schedule' },
      { tabId: 'block_schedule', label: 'Block Schedule' },
      {
        tabId: 'caselog_scheduling',
        label: 'Scheduling Optimization',
        subTabs: ['cp_sat_optimizer', 'next_best_case'],
        roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager']
      },
      {
        tabId: 'cancellations',
        label: 'Cancellations & Open Capacity',
        subTabs: ['recoverable_capacity']
      }
    ]
  },
  {
    id: 'surgeons_workforce',
    label: 'Surgeons & Workforce',
    icon: 'Users',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager'],
    items: [
      { tabId: 'surgeons_manage', label: 'Surgeon Directory' },
      { tabId: 'surgeon_intelligence', label: 'Surgeon Performance', subTabs: ['surgeons'] },
      {
        tabId: 'surgeon_financial_scorecard',
        label: 'Surgeon Financial Intelligence',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      },
      {
        tabId: 'surgeon_implant_variance',
        label: 'Implant & Supply Variance',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager']
      },
      { tabId: 'staff_manage', label: 'Clinical Workforce' }
    ]
  },
  {
    id: 'or_operations',
    label: 'OR Operations',
    icon: 'Activity',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'scheduler', 'clinical_manager'],
    items: [
      { tabId: 'or_model', label: 'Operating Rooms', subTabs: ['room_staffing', 'or'] },
      { tabId: 'or_utilization', label: 'Room Utilization' },
      { tabId: 'block_utilization', label: 'Block Utilization', subTabs: ['block_releases'] },
      { tabId: 'turnover_metrics', label: 'Turnover & Delays', subTabs: ['booking_accuracy'] },
      { tabId: 'duration_prediction', label: 'Duration Prediction' },
      {
        tabId: 'ot_cost_manage',
        label: 'Capacity Optimization',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager']
      }
    ]
  },
  {
    id: 'financial_intelligence',
    label: 'Financial Intelligence',
    icon: 'DollarSign',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo'],
    items: [
      { tabId: 'management_pnl', label: 'Revenue & Profitability' },
      { tabId: 'case_ledger', label: 'Case Economics', subTabs: ['case_cost_model'] },
      { tabId: 'cpt_economics', label: 'CPT Economics', subTabs: ['cpt_intelligence', 'cpt_denial_payment'] },
      {
        tabId: 'contribution_margin_engine',
        label: 'Contribution Margin',
        subTabs: ['contribution_per_or_hour']
      },
      { tabId: 'facility_financial_settings', label: 'Cost Management', subTabs: ['break_even'] },
      {
        tabId: 'budget_variance',
        label: 'Budget & Forecasting',
        subTabs: ['rolling_forecast', 'cash_forecast', 'scenario_modeling']
      }
    ]
  },
  {
    id: 'revenue_cycle_management',
    label: 'Revenue Cycle Management',
    icon: 'Receipt',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller', 'coder'],
    items: [
      {
        tabId: 'claims_model',
        label: 'Claims & Payments',
        subTabs: ['edi_837_ingestion', 'edi_835_remittance', 'payment_adjustments']
      },
      {
        tabId: 'denials_model',
        label: 'Denials & Appeals',
        subTabs: ['appeals_workflow', 'carc_rarc_model', 'denial_prioritization']
      },
      {
        tabId: 'ar_aging',
        label: 'Accounts Receivable',
        subTabs: ['patient_balances', 'reconciliation_engine', 'patient_ar_recovery']
      },
      {
        tabId: 'revenue_leakage',
        label: 'Revenue Leakage',
        subTabs: ['unbilled_cases', 'missing_charges', 'missing_secondary']
      },
      {
        tabId: 'underpayments',
        label: 'Underpayment Recovery',
        subTabs: ['recovery_workqueue']
      },
      {
        tabId: 'payer_intelligence',
        label: 'Payer Performance',
        subTabs: ['payer_contract_performance', 'payer_patterns']
      }
    ]
  },
  {
    id: 'contracts_procurement',
    label: 'Contracts & Procurement',
    icon: 'FileSpreadsheet',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller'],
    items: [
      { tabId: 'payer_master', label: 'Payer Contracts', subTabs: ['payer'] },
      { tabId: 'cpt_manage', label: 'Fee Schedules', subTabs: ['medicare_rates', 'claim_scrubber'] },
      {
        tabId: 'implant_taxonomy',
        label: 'Implant & Supply Costs',
        subTabs: ['cpt_implant_matrix', 'case_implant_usage', 'vendor_cost_comparison', 'implant_carveout']
      },
      {
        tabId: 'implant_vendors',
        label: 'Vendor Contracts',
        subTabs: ['implant_skus', 'vendor_component_mappings', 'facility_vendor_contracts']
      },
      {
        tabId: 'facility_implant_pricing',
        label: 'Purchase Orders & Invoices',
        subTabs: ['surgeon_preference_cards', 'vendor_invoice_import']
      }
    ]
  },
  {
    id: 'ai_intelligence',
    label: 'AI Intelligence',
    icon: 'Sparkles',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager'],
    items: [
      { tabId: 'ai_analyst', label: 'Ask ASCANALYST', subTabs: ['ai_ops_analyst', 'ai_tool_gateway'] },
      { tabId: 'ai_benchmark_evaluation', label: 'Predictive Analysis' },
      {
        tabId: 'recommendation_priority_model',
        label: 'Recommendations',
        subTabs: ['recommendation_approvals', 'opportunity_priority']
      },
      { tabId: 'roi_value_report', label: 'Scenario Planning' },
      { tabId: 'decision_ledger', label: 'Opportunity Management', subTabs: ['realized_value'] }
    ]
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: 'FileBarChart',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'biller', 'scheduler'],
    items: [
      { tabId: 'report_center', label: 'Report Center' },
      { tabId: 'daily_admin_brief', label: 'Daily Brief' },
      {
        tabId: 'weekly_revenue_leakage_report',
        label: 'Weekly Revenue Leakage',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller']
      },
      {
        tabId: 'monthly_cfo_report',
        label: 'Monthly CFO',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      },
      {
        tabId: 'surgeon_scorecard_report',
        label: 'Surgeon Scorecards',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager']
      },
      {
        tabId: 'board_package_report',
        label: 'Board Package',
        roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo']
      }
    ]
  },
  {
    id: 'data_integrations',
    label: 'Data & Integrations',
    icon: 'Database',
    roles: ['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller'],
    items: [
      { tabId: 'sis_integration', label: 'SIS Integration', subTabs: ['hst_integration'] },
      {
        tabId: 'excel_csv_import',
        label: 'Data Imports',
        subTabs: ['import_validation', 'upload_code_files']
      },
      {
        tabId: 'data_quality_framework',
        label: 'Data Quality',
        subTabs: ['financial_completeness', 'case_completeness_score']
      },
      {
        tabId: 'import_exception_queue',
        label: 'Import Exceptions',
        subTabs: ['duplicate_matching_rules']
      },
      { tabId: 'source_provenance', label: 'Source Provenance' },
      {
        tabId: 'integration_framework',
        label: 'Integration Health',
        subTabs: ['clearinghouse_integration', 'accounting_integration', 'inventory_integration', 'payroll_integration']
      }
    ]
  },
  {
    id: 'administration',
    label: 'Administration',
    icon: 'Settings',
    roles: ['super_admin', 'org_admin', 'facility_admin'],
    items: [
      {
        tabId: 'facility_management',
        label: 'Facility Configuration',
        subTabs: ['settings', 'facility_configuration']
      },
      { tabId: 'user_management', label: 'Users & Permissions', subTabs: ['role_management'] },
      { tabId: 'audit_logs', label: 'Security & Audit Logs', subTabs: ['rls_tenant_isolation'] },
      {
        tabId: 'master_qa_plan',
        label: 'QA & Release Management',
        subTabs: ['golden_dataset', 'financial_test_cases', 'import_test_cases', 'payer_contract_test_cases', 'performance_test_plan']
      },
      {
        tabId: 'customer_onboarding',
        label: 'Support & Settings',
        subTabs: ['customer_success_roi', 'instruction', 'financial_dictionary']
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
