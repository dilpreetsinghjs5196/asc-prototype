/**
 * src/services/assistantControlRegistry.js
 * Central Gemini function-calling declaration registry, fuzzy page resolver,
 * RBAC-enforced tool executor, and in-memory audit log for Assistant SHA.
 */
import {
  NAVIGATION_GROUPS,
  TAB_ALIASES,
  resolveTabId,
  canRoleSeeNavItem
} from '../data/navigationConfig.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import {
  buildOptimizationRecommendations,
  formatOptimizationRecommendationsSummary,
  buildSystemWideAnalysis,
  formatSystemWideAnalysisSummary
} from './assistantOptimizationService.js';
import { answerDomainQuestion } from './assistantDomainQueryService.js';
import {
  getDomScreenSnapshot,
  getRecentRuntimeDiagnostics,
  getActiveModalSnapshot,
  clickAndInspectKpiCard
} from '../utils/runtimeTelemetry.js';
import { createFixProposal } from './assistantFixProposalService.js';
import { buildZeroPhiEmailDraft } from './assistantEmailService.js';
import {
  highlightActiveModal,
  highlightTimeframeControl,
  clearAssistantHighlights
} from '../utils/assistantHighlight.js';
import {
  MAX_INTERACTIVE_SIS_DAYS,
  MAX_SAFE_VISUAL_REF_ID,
  FORBIDDEN_SIS_CLICK_PATTERN,
  VALID_SIS_TRACKERS,
  normalizeSisTrackerKey,
  normalizeSisDateRange,
  normalizeSisBlockDateRange,
  validateIsoDate,
  buildDeidentifiedSisDiffSummary,
  sanitizeVisualSnapshot
} from './sisLiveAgentBridge.js';
import {
  VALID_MEMORY_CATEGORIES,
  getAssistantMemories,
  saveAssistantMemory,
  deleteAssistantMemory,
  resetAssistantMemoryDefaults
} from './assistantMemoryService.js';

const MAX_AUDIT_ENTRIES = 100;
let auditLog = [];

const PHRASE_ALIASES = {
  'command center': 'dashboard',
  'center overview': 'dashboard',
  'home': 'dashboard',
  'dashboard': 'dashboard',
  'financial summary': 'overview',
  'executive summary': 'overview',
  'operational summary': 'business_analysis',
  'business analysis': 'business_analysis',
  'priority actions': 'next_best_financial_action',
  'next best action': 'next_best_financial_action',
  'ask assistant sha': 'ai_analyst',
  'ask ascanalyst': 'ai_analyst',
  'ai analyst': 'ai_analyst',
  'ai ops analyst': 'ai_ops_analyst',
  'surgical cases': 'scheduler',
  'case log': 'scheduler',
  'case scheduler': 'scheduler',
  'scheduler': 'scheduler',
  'calendar': 'or_block_schedule',
  'surgery calendar': 'or_block_schedule',
  'or calendar': 'or_block_schedule',
  'or block schedule': 'or_block_schedule',
  'block calendar': 'or_block_schedule',
  'block schedule': 'or_block_schedule',
  'sis block schedule': 'or_block_schedule',
  'schedule analysis': 'caselog_scheduling',
  'schedule optimizer': 'caselog_scheduling',
  'ai schedule optimizer': 'caselog_scheduling',
  'optimizer': 'caselog_scheduling',
  'cp sat': 'cp_sat_optimizer',
  'cancellations': 'cancellations',
  'patients': 'patients',
  'operating rooms': 'or_model',
  'or management': 'or_model',
  'room utilization': 'or_utilization',
  'or utilization': 'or_utilization',
  'block management': 'block_utilization',
  'block utilization': 'block_utilization',
  'blocks': 'block_utilization',
  'turnover': 'turnover_metrics',
  'turnover and delays': 'turnover_metrics',
  'delays': 'turnover_metrics',
  'available capacity': 'recoverable_capacity',
  'recoverable capacity': 'recoverable_capacity',
  'duration estimates': 'duration_prediction',
  'duration prediction': 'duration_prediction',
  'surgeon directory': 'surgeons_manage',
  'surgeons': 'surgeon_intelligence',
  'surgeon performance': 'surgeon_intelligence',
  'surgeon intelligence': 'surgeon_intelligence',
  'surgeon financials': 'surgeon_financial_scorecard',
  'surgeon scorecard': 'surgeon_financial_scorecard',
  'implant variance': 'surgeon_implant_variance',
  'clinical staff': 'staff_manage',
  'staff': 'staff_manage',
  'profit & loss': 'management_pnl',
  'profit and loss': 'management_pnl',
  'pnl': 'management_pnl',
  'p&l': 'management_pnl',
  'management pnl': 'management_pnl',
  'case profitability': 'case_ledger',
  'case ledger': 'case_ledger',
  'procedure profitability': 'cpt_economics',
  'cpt economics': 'cpt_economics',
  'cpt intelligence': 'cpt_intelligence',
  'forecasting': 'rolling_forecast',
  'rolling forecast': 'rolling_forecast',
  'cash forecast': 'cash_forecast',
  'scenario planning': 'scenario_modeling',
  'scenarios': 'scenario_modeling',
  'financial settings': 'facility_financial_settings',
  'claims': 'claims_model',
  'claim scrubber': 'claim_scrubber',
  'payments': 'edi_835_remittance',
  'remittances': 'edi_835_remittance',
  'edi 835': 'edi_835_remittance',
  'edi 837': 'edi_837_ingestion',
  'denials': 'denials_model',
  'denials and appeals': 'denials_model',
  'appeals': 'appeals_workflow',
  'ar aging': 'ar_aging',
  'outstanding balances': 'ar_aging',
  'revenue recovery': 'revenue_leakage',
  'revenue leakage': 'revenue_leakage',
  'underpayments': 'underpayments',
  'insurance performance': 'payer_intelligence',
  'payer intelligence': 'payer_intelligence',
  'insurance contracts': 'payer_contract_performance',
  'payer contracts': 'payer_contract_performance',
  'reimbursement rates': 'medicare_rates',
  'medicare rates': 'medicare_rates',
  'implants': 'case_implant_usage',
  'supply spending': 'case_implant_usage',
  'supplier contracts': 'facility_vendor_contracts',
  'vendor contracts': 'facility_vendor_contracts',
  'invoices': 'vendor_invoice_import',
  'purchase orders': 'vendor_invoice_import',
  'report center': 'report_center',
  'reports': 'report_center',
  'all reports': 'report_center',
  'daily brief': 'daily_admin_brief',
  'daily admin brief': 'daily_admin_brief',
  'weekly revenue recovery': 'weekly_revenue_leakage_report',
  'monthly financial report': 'monthly_cfo_report',
  'monthly cfo report': 'monthly_cfo_report',
  'cfo report': 'monthly_cfo_report',
  'board report': 'board_package_report',
  'quarterly board report': 'board_package_report',
  'denials report': 'denial_ar_report',
  'connected systems': 'sis_integration',
  'sis integration': 'sis_integration',
  'import data': 'excel_csv_import',
  'excel import': 'excel_csv_import',
  'data health': 'data_quality_framework',
  'data quality': 'data_quality_framework',
  'data issues': 'import_exception_queue',
  'data history': 'source_provenance',
  'settings': 'settings',
  'facility settings': 'settings',
  'help': 'help',
  'support': 'help',
  'profile': 'profile',
  'my profile': 'profile',
  'facilities': 'facility_management',
  'multi-facility': 'facility_management',
  'users': 'user_management',
  'user management': 'user_management',
  'permissions': 'role_management',
  'audit logs': 'audit_logs',
  'security logs': 'audit_logs',
  'qa plan': 'master_qa_plan',
  'ai governance': 'ai_tool_gateway'
};

/**
 * Gemini OpenAPI-compatible function declarations for both
 * @google/generative-ai and Gemini Live BidiGenerateContent.
 */
export function estimateAssistantToolEta(toolName, args = {}) {
  const name = String(toolName || '').trim();
  const safeArgs = args && typeof args === 'object' ? args : {};

  const countDays = () => {
    const start = String(safeArgs.startDate || safeArgs.date || '').slice(0, 10);
    const end = String(safeArgs.endDate || safeArgs.date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
      const diff = Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000) + 1;
      if (diff > 0) return diff;
    }
    const p = String(safeArgs.period || '').toLowerCase();
    if (p === 'month') return 30;
    if (p === 'week') return 7;
    return 1;
  };

  switch (name) {
    case 'navigate_to_page':
    case 'set_timeframe_filter':
    case 'switch_facility':
    case 'open_surgeon_profile':
    case 'close_surgeon_profile':
    case 'set_ui_preferences':
    case 'get_current_screen_state':
    case 'manage_hidden_surgeons':
    case 'inspect_kpi_card':
    case 'save_assistant_memory':
    case 'manage_assistant_memory':
    case 'trigger_app_action':
    case 'diagnose_and_propose_fix':
      return { minSeconds: 1, maxSeconds: 3, label: '1–3 seconds' };

    case 'get_optimization_recommendations':
      return { minSeconds: 2, maxSeconds: 4, label: '2–4 seconds' };

    case 'analyze_entire_system':
      return { minSeconds: 3, maxSeconds: 6, label: '3–6 seconds' };

    case 'answer_domain_question':
      return { minSeconds: 2, maxSeconds: 5, label: '2–5 seconds' };

    case 'open_sis_portal_for_date':
    case 'inspect_sis_screen_visual':
    case 'click_sis_safe_element':
    case 'capture_sis_tracker':
    case 'get_sis_extraction_status':
      return { minSeconds: 5, maxSeconds: 15, label: '5–15 seconds' };

    case 'check_sis_date_data':
    case 'compare_sis_vs_asc_date':
    case 'extract_sis_block_schedule':
    case 'verify_surgical_cases_against_sis': {
      const days = countDays();
      if (days <= 1) return { minSeconds: 10, maxSeconds: 15, label: '10–15 seconds' };
      if (days <= 7) return { minSeconds: 20, maxSeconds: 45, label: '20–45 seconds' };
      return { minSeconds: 60, maxSeconds: 120, label: '1–2 minutes' };
    }

    case 'extract_sis_case_ledgers':
      return { minSeconds: 60, maxSeconds: 180, label: '1–3 minutes' };

    default:
      return { minSeconds: 2, maxSeconds: 5, label: '2–5 seconds' };
  }
}

/**
 * Resolve respectful honorific ("sir" or "ma'am") for the currently logged-in user.
 * Returns "" when gender/salutation is not explicitly set so Assistant SHA never guesses
 * incorrectly and never falls back to "boss".
 */
export function resolveUserHonorific(user = null) {
  if (!user || typeof user !== 'object') return '';
  const candidates = [
    user.salutation,
    user.honorific,
    user.prefix,
    user.gender,
    user.sex,
    user.surgeonData?.salutation,
    user.surgeonData?.gender,
    user.user_metadata?.salutation,
    user.user_metadata?.honorific,
    user.user_metadata?.gender
  ];
  for (const raw of candidates) {
    const val = String(raw || '').trim().toLowerCase().replace(/\.+$/, '');
    if (!val) continue;
    if (['female', 'f', 'woman', 'ms', 'mrs', 'miss', 'madam', 'maam', "ma'am", 'mam'].includes(val)) {
      return "ma'am";
    }
    if (['male', 'm', 'man', 'mr', 'sir'].includes(val)) {
      return 'sir';
    }
  }
  const fullName = String(user.name || '').trim().toLowerCase();
  if (/^(mrs|ms|miss)\b/.test(fullName)) return "ma'am";
  if (/^mr\b/.test(fullName)) return 'sir';
  return '';
}

export function buildCommandAckMessage(toolName, args = {}, user = null) {
  const eta = estimateAssistantToolEta(toolName, args);
  const honorific = resolveUserHonorific(user);
  const salutation = honorific ? ` ${honorific}` : '';
  return `Okay${salutation}, I am working on it! This should take about ${eta.label}.`;
}

export const ASSISTANT_CONTROL_TOOL_DECLARATIONS = [
  {
    name: 'get_current_screen_state',
    description: 'Inspect the currently visible application page, active filters, facility, visible KPIs, tables, alerts, and recent runtime errors.',
    parameters: {
      type: 'OBJECT',
      properties: {}
    }
  },
  {
    name: 'navigate_to_page',
    description: 'Navigate the user to a specific page or module inside ASC Command Center (respecting role-based access control).',
    parameters: {
      type: 'OBJECT',
      properties: {
        page: {
          type: 'STRING',
          description: 'Target tabId or friendly page name (e.g., "dashboard", "block management", "surgery calendar", "report center", "profit & loss", "claims").'
        }
      },
      required: ['page']
    }
  },
  {
    name: 'set_timeframe_filter',
    description: 'Update the active global reporting timeframe filter.',
    parameters: {
      type: 'OBJECT',
      properties: {
        timeFilter: {
          type: 'STRING',
          enum: ['Day', 'Week', 'Month', 'Year', 'All'],
          description: 'Reporting timeframe granularity.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year (e.g., 2026).'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number 1-12.'
        },
        day: {
          type: 'INTEGER',
          description: 'Optional day of month 1-31.'
        },
        week: {
          type: 'INTEGER',
          description: 'Optional week number 1-53.'
        }
      },
      required: ['timeFilter']
    }
  },
  {
    name: 'switch_facility',
    description: 'Switch the active surgery center facility (restricted to the user\'s assigned facilities).',
    parameters: {
      type: 'OBJECT',
      properties: {
        facility: {
          type: 'STRING',
          description: 'Facility name or ID to switch to.'
        }
      },
      required: ['facility']
    }
  },
  {
    name: 'open_surgeon_profile',
    description: 'Open a surgeon\'s detail profile drawer/modal by name.',
    parameters: {
      type: 'OBJECT',
      properties: {
        surgeonName: {
          type: 'STRING',
          description: 'Full or partial name of the surgeon.'
        }
      },
      required: ['surgeonName']
    }
  },
  {
    name: 'close_surgeon_profile',
    description: 'Close the currently open surgeon profile drawer/modal.',
    parameters: {
      type: 'OBJECT',
      properties: {}
    }
  },
  {
    name: 'set_ui_preferences',
    description: 'Update UI display preferences such as theme, clean mode, font scale, brightness, or assistant drawer state.',
    parameters: {
      type: 'OBJECT',
      properties: {
        theme: {
          type: 'STRING',
          enum: ['light', 'dark'],
          description: 'Application color theme.'
        },
        cleanMode: {
          type: 'BOOLEAN',
          description: 'Enable or disable simplified Clean Mode navigation.'
        },
        fontScale: {
          type: 'NUMBER',
          description: 'Display font scale multiplier (e.g., 0.85 to 1.3).'
        },
        brightness: {
          type: 'NUMBER',
          description: 'Display brightness multiplier (e.g., 0.7 to 1.2).'
        },
        assistantOpen: {
          type: 'BOOLEAN',
          description: 'Whether the Assistant SHA drawer should be open.'
        }
      }
    }
  },
  {
    name: 'trigger_app_action',
    description: 'Trigger a supported application action or diagnostic inspection.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: [
            'open_ai_schedule_optimizer',
            'open_report_center',
            'reset_filters',
            'print_page',
            'inspect_runtime_errors'
          ],
          description: 'Action identifier to execute.'
        }
      },
      required: ['action']
    }
  },
  {
    name: 'diagnose_and_propose_fix',
    description: 'Create a structured, zero-PHI code fix proposal based on the current screen state and captured runtime errors for user approval.',
    parameters: {
      type: 'OBJECT',
      properties: {
        issueSummary: {
          type: 'STRING',
          description: 'Clear summary of the observed bug, error, or anomaly.'
        },
        suspectedArea: {
          type: 'STRING',
          description: 'Suspected component, page, service, or module.'
        },
        proposedFix: {
          type: 'STRING',
          description: 'Concrete recommended code or configuration fix.'
        },
        severity: {
          type: 'STRING',
          enum: ['low', 'medium', 'high', 'critical'],
          description: 'Estimated issue severity.'
        }
      },
      required: ['issueSummary', 'suspectedArea', 'proposedFix']
    }
  },
  {
    name: 'open_sis_portal_for_date',
    description: 'Open or focus the bound SIS Complete Schedule Grid tab (via the v6.5 Chrome Extension or local Playwright Chrome agent) and align it to a specific YYYY-MM-DD date. Does not bypass login/MFA and does not modify facility data.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: {
          type: 'STRING',
          description: 'Target surgery date in YYYY-MM-DD format.'
        }
      },
      required: ['date']
    }
  },
  {
    name: 'check_sis_date_data',
    description: 'Check date-wise schedule data from SIS Complete (day, week, full month up to 31 days, or explicit range) via the Chrome Extension bridge, local Playwright agent, or cloud-staged fallback. Returns only a Zero-PHI summary of row counts and day status.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: {
          type: 'STRING',
          enum: ['day', 'week', 'month'],
          description: 'Optional convenience window: "day", "week" (Mon-Sun), or "month" (full calendar month up to 31 days).'
        },
        date: {
          type: 'STRING',
          description: 'Optional anchor date (YYYY-MM-DD) for day/week period.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year for period="month".'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number (1-12) for period="month".'
        },
        startDate: {
          type: 'STRING',
          description: 'Start date in YYYY-MM-DD format (optional if period/year/month given).'
        },
        endDate: {
          type: 'STRING',
          description: 'Optional end date in YYYY-MM-DD format (max 31 days inclusive).'
        }
      }
    }
  },
  {
    name: 'compare_sis_vs_asc_date',
    description: 'Extract date-wise surgical cases and times from SIS Complete (day, week, full month up to 31 days, or explicit range), match locally against the active ASC database, stage for 1-click human review inside Surgical Cases / SIS Integration, and return a Zero-PHI diff summary. Never auto-commits DB changes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: {
          type: 'STRING',
          enum: ['day', 'week', 'month'],
          description: 'Optional convenience window: "day", "week" (Mon-Sun), or "month" (full calendar month up to 31 days).'
        },
        date: {
          type: 'STRING',
          description: 'Optional anchor date (YYYY-MM-DD) for day/week period.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year for period="month".'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number (1-12) for period="month".'
        },
        startDate: {
          type: 'STRING',
          description: 'Start date in YYYY-MM-DD format (optional if period/year/month given).'
        },
        endDate: {
          type: 'STRING',
          description: 'Optional end date in YYYY-MM-DD format (max 31 days inclusive).'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If true (default), opens the Surgical Cases 1-click SIS review card so a human can review diffs and load.'
        }
      }
    }
  },
  {
    name: 'capture_sis_tracker',
    description: 'Automatically click an allowlisted read-only SIS Complete left-sidebar tracker (Financial Clearance, Cases to Code, Charge Entry, Insurance Billing, Patient Statements, Balance/Reconciliation, Inventory Reconciliation, Revenue Cycle Management, Remittance Posting, Case Requests, RFI, Block Schedule), paginate across tables, stage rows locally for human review, and return a Zero-PHI count summary.',
    parameters: {
      type: 'OBJECT',
      properties: {
        tracker: {
          type: 'STRING',
          description: 'Tracker name or key (e.g., "financial_clearance", "Insurance Billing", "Cases to Code", "Charge Entry", "Remittance Posting", "RCM", "RFI", "Block Schedule").'
        },
        maxPages: {
          type: 'INTEGER',
          description: 'Optional max pages to paginate through (1-15, default 5).'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If true (default), opens the SIS Integration staging preview for human review.'
        }
      },
      required: ['tracker']
    }
  },
  {
    name: 'extract_sis_case_ledgers',
    description: 'Start the automated read-only SIS case details + Patient Ledger PDF click-through extraction (Facesheet -> Print -> Patient Ledger -> Preview) for a single YYYY-MM-DD date or a multi-day range/month (up to 31 days) in the bound v6.5 Chrome extension tab. Never commits to canonical DB tables.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: {
          type: 'STRING',
          description: 'Target surgery date in YYYY-MM-DD format (single-day extraction or anchor date for period).'
        },
        startDate: {
          type: 'STRING',
          description: 'Optional range start date in YYYY-MM-DD format (multi-day extraction, max 31 days).'
        },
        endDate: {
          type: 'STRING',
          description: 'Optional range end date in YYYY-MM-DD format (multi-day extraction, max 31 days).'
        },
        period: {
          type: 'STRING',
          description: 'Optional period convenience string: "day", "week", "month", or "YYYY-MM" (e.g., "2026-12").'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year when period="month".'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number (1-12) when period="month".'
        }
      }
    }
  },
  {
    name: 'get_sis_extraction_status',
    description: 'Check progress, stop, or stage completed results of an active SIS case & patient ledger batch extraction (Zero-PHI counts only).',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['status', 'stop', 'stage_completed'],
          description: 'Whether to inspect status (default), request stop, or stage the completed batch into SIS Integration for human review.'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If action is stage_completed and true (default), opens SIS Integration.'
        }
      }
    }
  },
  {
    name: 'verify_surgical_cases_against_sis',
    description: 'Run a comprehensive Zero-PHI field-by-field verification of Surgical Cases against SIS Complete (day, week, full month up to 31 days, or explicit range; Schedule Grid + any completed Case Ledger batch + optional tracker). Stages matches inside Surgical Cases for 1-click human review. Never transmits PHI to AI and never auto-commits DB changes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: {
          type: 'STRING',
          enum: ['day', 'week', 'month'],
          description: 'Optional convenience window: "day", "week" (Mon-Sun), or "month" (full calendar month up to 31 days).'
        },
        date: {
          type: 'STRING',
          description: 'Optional anchor date (YYYY-MM-DD) for day/week period.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year for period="month".'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number (1-12) for period="month".'
        },
        startDate: {
          type: 'STRING',
          description: 'Start date in YYYY-MM-DD format (optional if period/year/month given).'
        },
        endDate: {
          type: 'STRING',
          description: 'Optional end date in YYYY-MM-DD format (max 31 days inclusive).'
        },
        includeTracker: {
          type: 'STRING',
          description: 'Optional SIS tracker to also capture and verify (e.g., "financial_clearance", "insurance_billing", "coding_queue", "charge_queue", "remittance", "block_schedule").'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If true (default), opens the Surgical Cases 1-click SIS review card for human approval.'
        }
      }
    }
  },
  {
    name: 'inspect_sis_screen_visual',
    description: 'Inspect the active SIS Complete screen visually with Zero-PHI redaction (patient/PHI boxes and surgery cards are blacked out locally before AI sees the layout) plus a numbered map of safe read-only controls (refId 1-60: sidebar items like Schedule Grid, Previous/Next Day arrows, Zero-PHI Surgery Card slots, Open Facesheet, tabs, pagination), scheduleGridSummary, open Case Details summary, and table column headers/row counts. Set extractVisibleData=true to extract the visible Schedule Grid, open Case Details popup, or tracker table locally into ASC Staging Preview.',
    parameters: {
      type: 'OBJECT',
      properties: {
        includeRedactedScreenshot: {
          type: 'BOOLEAN',
          description: 'If true (default), attach the locally PHI-redacted, teal-annotated layout screenshot for visual inspection.'
        },
        extractVisibleData: {
          type: 'BOOLEAN',
          description: 'If true, also extract the currently visible Schedule Grid, open Case Details popup, or tracker table locally into ASC Staging Preview (returns Zero-PHI summary + diff).'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If extractVisibleData is true and openStagingPanel is true (default), opens SIS Integration staging preview.'
        }
      }
    }
  },
  {
    name: 'click_sis_safe_element',
    description: 'Safely click an allowlisted read-only SIS Complete UI control by its numbered refId from inspect_sis_screen_visual: left-sidebar items (e.g. Schedule Grid, Block Schedule, trackers), Previous/Next Day arrows, numbered Surgery Card slots (e.g. "Surgery Card #1 (OR 1)" — opens Case Details popup & extracts full operational/payer/OR details locally with Zero-PHI summary), Open Facesheet (Read-Only), tabs, pagination, and close buttons. Hard-blocks any create/save/delete/submit/post/edit/logout control. Auto-extracts data locally on surgery cards, date arrows, and Schedule Grid unless extractAfterClick is false.',
    parameters: {
      type: 'OBJECT',
      properties: {
        refId: {
          type: 'INTEGER',
          description: 'Numbered control refId (1-60) returned by inspect_sis_screen_visual.'
        },
        labelHint: {
          type: 'STRING',
          description: 'Optional expected label of the control for read-only safety validation.'
        },
        extractAfterClick: {
          type: 'BOOLEAN',
          description: 'Optional override: true forces extracting visible Case Details, Schedule Grid, or tracker table into ASC Staging Preview; false skips extraction. Defaults to auto-extract for surgery cards, date arrows, and Schedule Grid.'
        },
        openStagingPanel: {
          type: 'BOOLEAN',
          description: 'If data is extracted and openStagingPanel is true (default), opens SIS Integration staging preview.'
        }
      },
      required: ['refId']
    }
  },
  {
    name: 'save_assistant_memory',
    description: 'Persist a reusable Zero-PHI procedure, SIS extraction playbook, facility rule, or workflow preference into Assistant SHA long-term memory for this facility so it is remembered across sessions in both Text Chat and Live AI Voice. Never store patient names, MRNs, DOBs, SSNs, or contact info.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: {
          type: 'STRING',
          description: 'Short descriptive title for this playbook or rule (e.g., "SIS Coding Tab & Op Note Extraction").'
        },
        category: {
          type: 'STRING',
          enum: ['sis_extraction', 'workflow', 'facility_rule', 'preference', 'general'],
          description: 'Category of the saved memory (default: workflow).'
        },
        steps: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Ordered step-by-step instructions to remember.'
        },
        notes: {
          type: 'STRING',
          description: 'Optional extra guidance or Zero-PHI reminders.'
        },
        tags: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Optional search tags.'
        },
        memoryKey: {
          type: 'STRING',
          description: 'Optional stable key to update an existing playbook instead of creating a duplicate.'
        }
      },
      required: ['title']
    }
  },
  {
    name: 'manage_assistant_memory',
    description: 'List, search, delete, or restore default SIS extraction playbooks in Assistant SHA persistent Zero-PHI memory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['list', 'search', 'delete', 'reset_defaults'],
          description: 'Action to perform on persistent memory.'
        },
        query: {
          type: 'STRING',
          description: 'Search query (used when action is "search").'
        },
        category: {
          type: 'STRING',
          enum: ['sis_extraction', 'workflow', 'facility_rule', 'preference', 'general'],
          description: 'Optional category filter for list/search.'
        },
        memoryId: {
          type: 'STRING',
          description: 'Memory id or memoryKey to delete (used when action is "delete").'
        }
      },
      required: ['action']
    }
  },
  {
    name: 'extract_sis_block_schedule',
    description: 'Extract surgeon OR block schedules (surgeon name, OR room, exact start time & end time) from SIS Complete Block Schedule (/BlockSchedule) for a single day, a full week (Mon-Sun), or a full calendar month (up to 31 days). Matches SIS surgeon surnames against ASC surgeons, stages all extracted blocks locally, and opens the Block Calendar page so the user can load them with 1 click. Zero-PHI (surgeon names, rooms, and times only). Never auto-commits without the user clicking Load.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: {
          type: 'STRING',
          enum: ['day', 'week', 'month'],
          description: 'Extraction window: "day" (1 date), "week" (Mon-Sun 7 days), or "month" (full calendar month, up to 31 days).'
        },
        date: {
          type: 'STRING',
          description: 'Anchor date in YYYY-MM-DD format (used for day/week/month when startDate is omitted).'
        },
        year: {
          type: 'INTEGER',
          description: 'Four-digit year for month extraction (e.g., 2026).'
        },
        month: {
          type: 'INTEGER',
          description: 'Month number 1-12 for month extraction (e.g., 12 for December).'
        },
        startDate: {
          type: 'STRING',
          description: 'Optional explicit range start YYYY-MM-DD (max 31 days).'
        },
        endDate: {
          type: 'STRING',
          description: 'Optional explicit range end YYYY-MM-DD (max 31 days).'
        },
        openBlockCalendar: {
          type: 'BOOLEAN',
          description: 'When true (default), automatically opens the OR Block Schedule (Block Calendar) page so the user can click Load into Block Calendar.'
        }
      }
    }
  },
  {
    name: 'manage_hidden_surgeons',
    description: 'Non-destructively hide/exclude or unhide one or more surgeons across the live dashboard and analytics (UI filter only — never modifies database records), or recalculate block time hours used/unused, total surgery time, OR utilization, total revenue, and revenue per surgery with the active hidden-surgeon filter applied.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['hide', 'unhide', 'clear_all', 'list', 'recalculate'],
          description: '"hide" excludes surgeon(s), "unhide" restores surgeon(s), "clear_all" shows all surgeons, "list" shows currently hidden surgeons, "recalculate" computes block/surgery/revenue metrics under current filter.'
        },
        surgeonNames: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'One or more surgeon full names or surnames to hide or unhide (e.g., ["Dr. Mark Prysi", "Dr. Andrea Basile"]).'
        },
        surgeonName: {
          type: 'STRING',
          description: 'Optional single surgeon name convenience parameter.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year to scope the calculation to a specific month.'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number 1-12 to scope the calculation to a specific month.'
        }
      },
      required: ['action']
    }
  },
  {
    name: 'inspect_kpi_card',
    description: 'Click any visible KPI card or Operating Room row on the current page to open its calculation breakdown modal, and read the full Zero-PHI modal values (title, headline value, formula, step-by-step math, breakdown rows, and assumptions). IMPORTANT: If the user mentions a specific month, year, day, or week (e.g. "November"), ALWAYS pass `timeFilter`, `year`, and `month` directly to this tool so the app switches period BEFORE opening the modal and verifies the modal matches.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['click_and_read', 'read_open_modal', 'list_cards', 'close_modal'],
          description: 'Default "click_and_read" clicks the matching KPI card and reads the opened modal. Use "read_open_modal" to inspect a modal already open on screen, "list_cards" to list visible KPI cards, or "close_modal" to close it.'
        },
        cardQuery: {
          type: 'STRING',
          description: 'KPI card name or phrase to click (e.g., "OR Utilization", "Avg Revenue / Case", "Avg Contribution Margin", "Average Turnover Time", "Net Revenue", "Operating Margin", "Insurance Pending", "OR 1").'
        },
        timeFilter: {
          type: 'STRING',
          enum: ['Day', 'Week', 'Month', 'Year', 'All'],
          description: 'Optional timeframe mode to apply before opening the modal (defaults to "Month" when month is provided).'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year (e.g., 2026) to switch to before opening the modal.'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month 1-12 (e.g., 11 for November) to switch to before opening the modal.'
        },
        day: {
          type: 'INTEGER',
          description: 'Optional day 1-31 (only used when timeFilter is "Day").'
        },
        week: {
          type: 'INTEGER',
          description: 'Optional week-of-month 1-5 (only used when timeFilter is "Week").'
        },
        keepOpen: {
          type: 'BOOLEAN',
          description: 'When true (default), leaves the calculation modal open so the user can see it.'
        }
      }
    }
  },
  {
    name: 'get_optimization_recommendations',
    description: 'Generate a ranked, dollar-backed, Zero-PHI optimization plan to improve OR utilization, rightsize surgeon blocks, reduce turnover overruns (>25m), recover past-date revenue leakage (future scheduled dates excluded), and increase revenue/margin per OR hour. Respects active hidden-surgeon filters and optional month/year scope.',
    parameters: {
      type: 'OBJECT',
      properties: {
        focus: {
          type: 'STRING',
          enum: ['all', 'or_utilization', 'revenue', 'blocks', 'turnover'],
          description: 'Optimization lens to focus on. Default "all" returns the highest-impact mix across OR utilization, blocks, turnover, and revenue.'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year to scope the analysis (e.g., 2026).'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number 1-12 to scope the analysis (e.g., 12 for December).'
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum number of ranked recommendations to return (1-15, default 8).'
        }
      }
    }
  },
  {
    name: 'analyze_entire_system',
    description: 'Run a comprehensive Zero-PHI whole-system AI analysis across all 7 ASC domains (Command/OR/Block Scheduling, Clinical & Providers, Payers & CPT Economics, CFO & Financials, RCM & Revenue Leakage, AI Governance, and Data Quality / SIS Integrations) — plus an optional deep dive into any of the 160 catalogued modules by moduleId. Returns an overall 0-100 health score, domain scorecards, top root causes, prioritized cross-domain playbooks, quantified upside, and data blind spots (excluding future scheduled dates from missing revenue).',
    parameters: {
      type: 'OBJECT',
      properties: {
        moduleId: {
          type: 'STRING',
          description: 'Optional tab/module ID for a deep dive alongside the 7-domain system audit (e.g., "or_utilization", "block_utilization", "management_pnl", "revenue_leakage", "payer_intelligence", "cpt_economics", "surgeons_manage", "data_quality_framework", "sis_integration", "ai_ops_analyst").'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year to scope the analysis (e.g., 2026).'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number 1-12 to scope the analysis (e.g., 12 for December).'
        },
        includeRecommendations: {
          type: 'BOOLEAN',
          description: 'When true (default), also attaches quantified optimization upside across OR utilization, blocks, turnover, and past-date leakage.'
        }
      }
    }
  },
  {
    name: 'answer_domain_question',
    description: 'Answer any of the 400 catalogued ASC executive, operational, scheduling, OR utilization, block/non-block, turnover, duration prediction, surgeon scorecard, workforce, CFO/P&L, case-mix, cash flow, break-even, 5-year forecast (2027-2031), what-if scenario (53%/60%/65%/72% util, $9.5M target, -20% vol, -10% rev, +10% implant cost), DCF valuation, RCM/pre-billing/claims/denials/AR/leakage, payer contract, CPT economics, implant/vendor, clinical quality (with honest CMS ASCQR caveats), data quality/SIS, reporting, or governance questions using live Zero-PHI facility data.',
    parameters: {
      type: 'OBJECT',
      properties: {
        question: {
          type: 'STRING',
          description: 'The exact question asked by the user.'
        },
        domainKey: {
          type: 'STRING',
          description: 'Optional category domainKey from the Voice Commands catalog (auto-detected if omitted).'
        },
        year: {
          type: 'INTEGER',
          description: 'Optional 4-digit year scope.'
        },
        month: {
          type: 'INTEGER',
          description: 'Optional month number 1-12 scope.'
        }
      },
      required: ['question']
    }
  },
  {
    name: 'draft_assistant_email',
    description: 'Prepare a Zero-PHI email draft summarizing the current Assistant SHA conversation or discussed metrics for human review BEFORE sending. NEVER claims the email was already sent — always opens a preview card with Send Email and Open Mail App (mailto:) buttons.',
    parameters: {
      type: 'OBJECT',
      properties: {
        to: {
          type: 'STRING',
          description: 'Optional recipient email address(es), comma-separated (max 5). Leave blank if the user has not given an email address yet.'
        },
        subject: {
          type: 'STRING',
          description: 'Optional concise subject line (de-identified, Zero-PHI).'
        },
        summary: {
          type: 'STRING',
          description: 'Concise Zero-PHI executive summary of what was discussed (never include patient names, MRNs, DOBs, SSNs, or phone numbers).'
        },
        includeTranscript: {
          type: 'BOOLEAN',
          description: 'When true (default), includes the last few de-identified conversation exchanges below the executive summary.'
        }
      }
    }
  }
];

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNavIndex() {
  const entries = [];
  for (const group of NAVIGATION_GROUPS) {
    for (const item of group.items) {
      entries.push({
        tabId: item.tabId,
        label: item.label,
        groupLabel: group.label,
        item,
        group,
        isSubTab: false
      });
      if (Array.isArray(item.subTabs)) {
        for (const subId of item.subTabs) {
          entries.push({
            tabId: subId,
            label: subId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
            groupLabel: group.label,
            item,
            group,
            isSubTab: true
          });
        }
      }
    }
  }
  return entries;
}

const NAV_INDEX = buildNavIndex();

function findNavEntry(tabId) {
  const resolved = resolveTabId(tabId);
  return NAV_INDEX.find((e) => e.tabId === resolved) || null;
}

/**
 * Resolve a tabId, alias, or fuzzy natural-language page query to `{ tabId, label, groupLabel }`.
 */
export function resolvePageTarget(query) {
  if (!query || typeof query !== 'string') return null;
  const rawTrimmed = query.trim();
  if (!rawTrimmed) return null;

  const lower = rawTrimmed.toLowerCase();
  const normalized = normalizeText(rawTrimmed);

  // 1. Exact tabId or TAB_ALIASES match
  const aliasResolved = TAB_ALIASES[lower] || lower;
  const exactEntry = NAV_INDEX.find((e) => e.tabId.toLowerCase() === aliasResolved);
  if (exactEntry) {
    return { tabId: exactEntry.tabId, label: exactEntry.label, groupLabel: exactEntry.groupLabel };
  }

  // 2. Common natural-language phrase alias match
  const phraseId = PHRASE_ALIASES[lower] || PHRASE_ALIASES[normalized];
  if (phraseId) {
    const entry = findNavEntry(phraseId);
    if (entry) {
      return { tabId: entry.tabId, label: entry.label, groupLabel: entry.groupLabel };
    }
  }

  // 3. Exact label match (case-insensitive)
  const labelMatch = NAV_INDEX.find(
    (e) => normalizeText(e.label) === normalized || normalizeText(e.tabId.replace(/_/g, ' ')) === normalized
  );
  if (labelMatch) {
    return { tabId: labelMatch.tabId, label: labelMatch.label, groupLabel: labelMatch.groupLabel };
  }

  // 4. Token / substring fuzzy scoring
  const queryTokens = normalized.split(' ').filter((t) => t.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const [phrase, targetId] of Object.entries(PHRASE_ALIASES)) {
    const normPhrase = normalizeText(phrase);
    if (normalized.includes(normPhrase) || normPhrase.includes(normalized)) {
      const score = normPhrase.length === normalized.length ? 100 : Math.min(normPhrase.length, normalized.length) + 20;
      if (score > bestScore) {
        const entry = findNavEntry(targetId);
        if (entry) {
          bestScore = score;
          best = entry;
        }
      }
    }
  }

  for (const entry of NAV_INDEX) {
    const labelNorm = normalizeText(entry.label);
    const idNorm = normalizeText(entry.tabId.replace(/_/g, ' '));
    let score = 0;

    if (labelNorm.includes(normalized) || normalized.includes(labelNorm)) {
      score = Math.max(score, (entry.isSubTab ? 45 : 60) + Math.min(normalized.length, labelNorm.length));
    }
    if (idNorm.includes(normalized)) {
      score = Math.max(score, 40 + normalized.length);
    }

    if (queryTokens.length > 0) {
      let matched = 0;
      for (const tok of queryTokens) {
        if (labelNorm.includes(tok) || idNorm.includes(tok)) matched += 1;
      }
      if (matched > 0) {
        const tokenScore = (matched / queryTokens.length) * (entry.isSubTab ? 40 : 50) + matched * 2;
        score = Math.max(score, tokenScore);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  if (best && bestScore >= 25) {
    return { tabId: best.tabId, label: best.label, groupLabel: best.groupLabel };
  }
  return null;
}

function recordAudit({ toolName, args, result, sessionContext }) {
  const safeArgs = {};
  if (args && typeof args === 'object') {
    for (const [k, v] of Object.entries(args)) {
      if (typeof v === 'string') {
        safeArgs[k] = deidentifyTextForAI(v).slice(0, 160);
      } else if (typeof v === 'number' || typeof v === 'boolean' || v == null) {
        safeArgs[k] = v;
      } else {
        safeArgs[k] = deidentifyTextForAI(JSON.stringify(v)).slice(0, 160);
      }
    }
  }

  auditLog.push({
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    toolName: String(toolName || 'unknown'),
    userRole: String(sessionContext?.userRole || 'unknown'),
    ok: Boolean(result?.ok),
    actionBadge: result?.actionBadge || '',
    summary: deidentifyTextForAI(String(result?.summary || '')).slice(0, 240),
    args: safeArgs
  });

  if (auditLog.length > MAX_AUDIT_ENTRIES) {
    auditLog = auditLog.slice(auditLog.length - MAX_AUDIT_ENTRIES);
  }
}

/**
 * Retrieve newest in-memory Assistant SHA control tool executions.
 */
export function getAssistantControlAuditLog(limit = 30) {
  const safeLimit = Math.max(0, Math.min(Number(limit) || 30, MAX_AUDIT_ENTRIES));
  return safeLimit === 0 ? [] : auditLog.slice(-safeLimit).reverse();
}

function checkTabRbac(tabId, userRole) {
  const entry = findNavEntry(tabId);
  if (!entry) return { allowed: false, entry: null };
  const allowed = canRoleSeeNavItem(userRole, entry.item, entry.group);
  return { allowed, entry };
}

function matchAssignedFacility(query, facilities) {
  if (!Array.isArray(facilities) || facilities.length === 0) return null;
  const raw = String(query || '').trim();
  const lower = raw.toLowerCase();
  const norm = normalizeText(raw);

  // Exact ID match
  let match = facilities.find((f) => String(f?.id ?? '').toLowerCase() === lower);
  if (match) return match;

  // Exact name or code match
  match = facilities.find((f) => {
    const name = normalizeText(f?.name || f?.facility_name || '');
    const code = normalizeText(f?.code || '');
    return (name && name === norm) || (code && code === norm);
  });
  if (match) return match;

  // Partial substring match
  match = facilities.find((f) => {
    const name = normalizeText(f?.name || f?.facility_name || '');
    return name && (name.includes(norm) || norm.includes(name));
  });
  return match || null;
}

/**
 * Execute an Assistant SHA control tool call with RBAC and audit logging.
 * Always returns `{ ok, summary, data, actionBadge, proposal? }`.
 */
export async function executeAssistantControlTool(
  toolName,
  args = {},
  controlBridge = {},
  sessionContext = {}
) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  const userRole = sessionContext?.userRole || 'viewer';
  const rawBridge = controlBridge && typeof controlBridge === 'object' ? controlBridge : {};
  const bridge = typeof rawBridge.logSisAuditEvent === 'function'
    ? {
      ...rawBridge,
      logSisAuditEvent: async (payload) => {
        let timer = null;
        try {
          await Promise.race([
            Promise.resolve().then(() => rawBridge.logSisAuditEvent(payload)),
            new Promise((resolve) => { timer = setTimeout(resolve, 3000); })
          ]);
        } catch {
          // Non-blocking audit logging must never hang tool execution
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }
    : rawBridge;

  let result;

  try {
    switch (toolName) {
      case 'get_current_screen_state': {
        const appViewState = typeof bridge.getAppViewState === 'function'
          ? (bridge.getAppViewState() || {})
          : {};
        const screenSnapshot = getDomScreenSnapshot();
        const recentErrors = getRecentRuntimeDiagnostics(5);
        const safeTab = deidentifyTextForAI(String(appViewState.activeTab || 'unknown'));
        const safeFacility = deidentifyTextForAI(String(appViewState.facilityName || 'Active Facility'));
        const safePeriod = deidentifyTextForAI(String(appViewState.periodLabel || 'Current Period'));
        result = {
          ok: true,
          summary: `Current screen: ${safeTab} | Facility: ${safeFacility} | Period: ${safePeriod} | Recent errors: ${recentErrors.length}`,
          data: {
            appViewState: {
              ...appViewState,
              activeTab: safeTab,
              facilityName: safeFacility,
              periodLabel: safePeriod
            },
            screenSnapshot,
            recentErrors
          },
          actionBadge: 'Inspected Screen'
        };
        break;
      }

      case 'navigate_to_page': {
        const rawPage = String(safeArgs.page || '').trim();
        const target = resolvePageTarget(rawPage);
        if (!target) {
          result = {
            ok: false,
            summary: `Could not find a matching page for "${deidentifyTextForAI(rawPage)}".`,
            data: { requestedPage: deidentifyTextForAI(rawPage) },
            actionBadge: 'Navigation Failed'
          };
          break;
        }

        const { allowed } = checkTabRbac(target.tabId, userRole);
        if (!allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to view ${target.label}.`,
            data: { tabId: target.tabId, label: target.label, userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }

        if (typeof bridge.navigateToTab !== 'function') {
          result = {
            ok: false,
            summary: 'Navigation control is not currently connected.',
            data: target,
            actionBadge: 'Unavailable'
          };
          break;
        }

        await bridge.navigateToTab(target.tabId, target);
        result = {
          ok: true,
          summary: `Navigated to ${target.label} (${target.groupLabel}).`,
          data: target,
          actionBadge: `Opened ${target.label}`
        };
        break;
      }

      case 'set_timeframe_filter': {
        const allowedFilters = ['Day', 'Week', 'Month', 'Year', 'All'];
        const requested = String(safeArgs.timeFilter || '').trim();
        const normalizedFilter = allowedFilters.find((f) => f.toLowerCase() === requested.toLowerCase());
        if (!normalizedFilter) {
          result = {
            ok: false,
            summary: `Invalid timeFilter "${deidentifyTextForAI(requested)}". Use Day, Week, Month, Year, or All.`,
            data: { requested },
            actionBadge: 'Invalid Filter'
          };
          break;
        }

        const params = { timeFilter: normalizedFilter };
        if (Number.isInteger(safeArgs.year) && safeArgs.year >= 2000 && safeArgs.year <= 2100) {
          params.year = safeArgs.year;
        }
        if (Number.isInteger(safeArgs.month) && safeArgs.month >= 1 && safeArgs.month <= 12) {
          params.month = safeArgs.month;
        }
        if (Number.isInteger(safeArgs.day) && safeArgs.day >= 1 && safeArgs.day <= 31) {
          params.day = safeArgs.day;
        }
        if (Number.isInteger(safeArgs.week) && safeArgs.week >= 1 && safeArgs.week <= 53) {
          params.week = safeArgs.week;
        }

        if (typeof bridge.setTimeframe !== 'function') {
          result = {
            ok: false,
            summary: 'Timeframe filter control is not currently connected.',
            data: params,
            actionBadge: 'Unavailable'
          };
          break;
        }

        await bridge.setTimeframe(params);
        const detail = [
          params.year ? `Year ${params.year}` : '',
          params.month ? `Month ${params.month}` : '',
          params.week ? `Week ${params.week}` : '',
          params.day ? `Day ${params.day}` : ''
        ].filter(Boolean).join(', ');
        result = {
          ok: true,
          summary: `Updated timeframe filter to ${normalizedFilter}${detail ? ` (${detail})` : ''}.`,
          data: params,
          actionBadge: `Filter: ${normalizedFilter}`
        };
        break;
      }

      case 'switch_facility': {
        const rawFacility = String(safeArgs.facility || '').trim();
        if (!rawFacility) {
          result = {
            ok: false,
            summary: 'Facility name or ID is required.',
            data: null,
            actionBadge: 'Invalid Facility'
          };
          break;
        }

        const facilities = sessionContext?.facilities;
        if (!Array.isArray(facilities) || facilities.length === 0) {
          result = {
            ok: false,
            summary: 'No assigned facilities are available in this session.',
            data: { requestedFacility: deidentifyTextForAI(rawFacility) },
            actionBadge: 'Access Denied'
          };
          break;
        }

        const matched = matchAssignedFacility(rawFacility, facilities);
        if (!matched) {
          const available = facilities
            .map((f) => deidentifyTextForAI(String(f?.name || f?.facility_name || f?.id || '')))
            .filter(Boolean)
            .slice(0, 6)
            .join(', ');
          result = {
            ok: false,
            summary: `Facility "${deidentifyTextForAI(rawFacility)}" is not assigned to your account. Available: ${available || 'none'}.`,
            data: { requestedFacility: deidentifyTextForAI(rawFacility) },
            actionBadge: 'Access Denied'
          };
          break;
        }

        if (typeof bridge.switchFacility !== 'function') {
          result = {
            ok: false,
            summary: 'Facility switching control is not currently connected.',
            data: { facilityId: matched.id, name: matched.name || matched.facility_name },
            actionBadge: 'Unavailable'
          };
          break;
        }

        const label = deidentifyTextForAI(String(matched.name || matched.facility_name || matched.id));
        await bridge.switchFacility(matched.id, matched);
        result = {
          ok: true,
          summary: `Switched active facility to ${label}.`,
          data: { facilityId: matched.id, facilityName: label },
          actionBadge: `Facility: ${label}`
        };
        break;
      }

      case 'open_surgeon_profile': {
        const { allowed: canViewSurgeon } = checkTabRbac('surgeon_intelligence', userRole);
        if (!canViewSurgeon) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to open surgeon profiles.`,
            data: { userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const name = deidentifyTextForAI(String(safeArgs.surgeonName || '').trim());
        if (!name) {
          result = {
            ok: false,
            summary: 'A surgeon name is required.',
            data: null,
            actionBadge: 'Missing Name'
          };
          break;
        }
        if (typeof bridge.openSurgeonProfile !== 'function') {
          result = {
            ok: false,
            summary: 'Surgeon profile control is not currently connected.',
            data: { surgeonName: name },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const outcome = await bridge.openSurgeonProfile(name);
        if (outcome && outcome.ok === false) {
          result = {
            ok: false,
            summary: deidentifyTextForAI(outcome.message || `Could not find surgeon "${name}".`),
            data: { surgeonName: name },
            actionBadge: 'Surgeon Not Found'
          };
        } else {
          const finalName = deidentifyTextForAI(outcome?.resolvedName || outcome?.name || name);
          result = {
            ok: true,
            summary: `Opened surgeon profile for ${finalName}.`,
            data: { surgeonName: finalName },
            actionBadge: 'Opened Surgeon'
          };
        }
        break;
      }

      case 'close_surgeon_profile': {
        if (typeof bridge.closeSurgeonProfile !== 'function') {
          result = {
            ok: false,
            summary: 'Surgeon profile control is not currently connected.',
            data: null,
            actionBadge: 'Unavailable'
          };
          break;
        }
        await bridge.closeSurgeonProfile();
        result = {
          ok: true,
          summary: 'Closed the surgeon profile.',
          data: { closed: true },
          actionBadge: 'Closed Profile'
        };
        break;
      }

      case 'set_ui_preferences': {
        const prefs = {};
        if (safeArgs.theme === 'light' || safeArgs.theme === 'dark') {
          prefs.theme = safeArgs.theme;
        }
        if (typeof safeArgs.cleanMode === 'boolean') {
          prefs.cleanMode = safeArgs.cleanMode;
        }
        if (typeof safeArgs.fontScale === 'number' && Number.isFinite(safeArgs.fontScale)) {
          prefs.fontScale = Math.max(0.75, Math.min(1.5, safeArgs.fontScale));
        }
        if (typeof safeArgs.brightness === 'number' && Number.isFinite(safeArgs.brightness)) {
          prefs.brightness = Math.max(0.5, Math.min(1.4, safeArgs.brightness));
        }
        if (typeof safeArgs.assistantOpen === 'boolean') {
          prefs.assistantOpen = safeArgs.assistantOpen;
        }

        if (Object.keys(prefs).length === 0) {
          result = {
            ok: false,
            summary: 'No valid UI preference fields were provided.',
            data: null,
            actionBadge: 'No Change'
          };
          break;
        }
        if (typeof bridge.setUiPreferences !== 'function') {
          result = {
            ok: false,
            summary: 'UI preferences control is not currently connected.',
            data: prefs,
            actionBadge: 'Unavailable'
          };
          break;
        }
        await bridge.setUiPreferences(prefs);
        const applied = Object.entries(prefs).map(([k, v]) => `${k}=${v}`).join(', ');
        result = {
          ok: true,
          summary: `Updated UI preferences: ${applied}.`,
          data: prefs,
          actionBadge: 'Updated UI'
        };
        break;
      }

      case 'trigger_app_action': {
        const action = String(safeArgs.action || '').trim();
        const validActions = new Set([
          'open_ai_schedule_optimizer',
          'open_report_center',
          'reset_filters',
          'print_page',
          'inspect_runtime_errors'
        ]);
        if (!validActions.has(action)) {
          result = {
            ok: false,
            summary: `Unsupported app action "${deidentifyTextForAI(action)}".`,
            data: { action: deidentifyTextForAI(action) },
            actionBadge: 'Invalid Action'
          };
          break;
        }

        if (action === 'inspect_runtime_errors') {
          const errors = getRecentRuntimeDiagnostics(10);
          result = {
            ok: true,
            summary: errors.length > 0
              ? `Found ${errors.length} recent runtime error(s). Latest: ${errors[0].message}`
              : 'No recent runtime errors detected.',
            data: { count: errors.length, errors },
            actionBadge: `Errors: ${errors.length}`
          };
          break;
        }

        if (action === 'open_report_center' || action === 'open_ai_schedule_optimizer') {
          const requiredTab = action === 'open_report_center' ? 'report_center' : 'caselog_scheduling';
          const { allowed } = checkTabRbac(requiredTab, userRole);
          if (!allowed) {
            result = {
              ok: false,
              summary: `Access denied: role "${userRole}" does not have permission to run "${action}".`,
              data: { action, requiredTab, userRole },
              actionBadge: 'Access Denied'
            };
            break;
          }
        }

        if (typeof bridge.triggerAction !== 'function') {
          result = {
            ok: false,
            summary: `Action "${action}" is not currently connected.`,
            data: { action },
            actionBadge: 'Unavailable'
          };
          break;
        }

        await bridge.triggerAction(action);
        const labelMap = {
          open_ai_schedule_optimizer: 'Opened Schedule Optimizer',
          open_report_center: 'Opened Report Center',
          reset_filters: 'Reset Filters',
          print_page: 'Triggered Print'
        };
        result = {
          ok: true,
          summary: `${labelMap[action] || action} completed.`,
          data: { action },
          actionBadge: labelMap[action] || action
        };
        break;
      }

      case 'diagnose_and_propose_fix': {
        const appViewState = typeof bridge.getAppViewState === 'function'
          ? (bridge.getAppViewState() || {})
          : {};
        const diagnostics = getRecentRuntimeDiagnostics(10);
        const screenSnapshot = getDomScreenSnapshot();
        const proposal = createFixProposal({
          issueSummary: safeArgs.issueSummary,
          suspectedArea: safeArgs.suspectedArea,
          proposedFix: safeArgs.proposedFix,
          severity: safeArgs.severity,
          appViewState,
          diagnostics,
          screenSnapshot
        });
        result = {
          ok: true,
          summary: `Prepared ${proposal.severity.toUpperCase()} fix proposal "${proposal.title}" (pending user approval).`,
          data: {
            proposalId: proposal.id,
            severity: proposal.severity,
            title: proposal.title
          },
          actionBadge: 'Fix Proposed',
          proposal
        };
        break;
      }

      case 'open_sis_portal_for_date': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const date = validateIsoDate(safeArgs.date);
        if (!date) {
          result = {
            ok: false,
            summary: 'Please provide a valid date in YYYY-MM-DD format.',
            data: null,
            actionBadge: 'Invalid Date'
          };
          break;
        }
        if (typeof bridge.openSisPortalForDate !== 'function') {
          result = {
            ok: false,
            summary: 'Live SIS portal control is not currently connected in this session.',
            data: { date },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const res = await bridge.openSisPortalForDate(date);
        const safeData = buildDeidentifiedSisDiffSummary(null, {
          startDate: date,
          endDate: date,
          dateCount: 1,
          source: res?.source || 'unknown',
          status: res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          message: res?.error || res?.data?.message || (res?.ok ? `Opened SIS Schedule Grid for ${date}.` : 'Unable to open SIS portal.')
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_OPEN_SIS_DATE',
          details: safeData
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message || (res?.ok ? `Opened SIS for ${date}.` : `Could not open SIS for ${date}.`),
          data: safeData,
          actionBadge: res?.authRequired ? 'SIS Login Needed' : (res?.ok ? 'SIS Opened' : 'SIS Unavailable')
        };
        break;
      }

      case 'check_sis_date_data': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const range = (safeArgs.period || safeArgs.year || safeArgs.month)
          ? normalizeSisBlockDateRange({
            period: safeArgs.period || (safeArgs.month ? 'month' : 'day'),
            date: safeArgs.date || safeArgs.startDate,
            year: safeArgs.year,
            month: safeArgs.month,
            startDate: safeArgs.startDate,
            endDate: safeArgs.endDate
          })
          : normalizeSisDateRange(safeArgs.startDate || safeArgs.date, safeArgs.endDate);
        if (!range.ok) {
          result = {
            ok: false,
            summary: range.error,
            data: { maxDays: MAX_INTERACTIVE_SIS_DAYS },
            actionBadge: 'Invalid Range'
          };
          break;
        }
        if (typeof bridge.checkSisDateData !== 'function') {
          result = {
            ok: false,
            summary: 'Live SIS date check is not currently connected in this session.',
            data: { startDate: range.startDate, endDate: range.endDate },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const res = await bridge.checkSisDateData(range.startDate, range.endDate);
        const isOfflineFallback = Boolean(res?.offlineFallback || res?.status === 'OFFLINE');
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          source: res?.source || 'unknown',
          sourcesChecked: res?.sourcesChecked || ['schedule_grid'],
          status: res?.status || (isOfflineFallback ? 'OFFLINE' : (res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'))),
          authRequired: Boolean(res?.authRequired),
          offlineFallback: isOfflineFallback,
          error: res?.error || null,
          dayResults: res?.dayResults || [],
          stagedBatchesCount: res?.stagedBatchesCount,
          message: res?.error || res?.message || (
            res?.ok
              ? `Checked SIS (${range.startDate} to ${range.endDate}) via ${res?.source}: ${res?.dayResults?.reduce((s, d) => s + Number(d.rowCount || 0), 0) || 0} row(s) detected (Zero-PHI summary).`
              : 'SIS check did not complete.'
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_CHECK_SIS_DATE',
          details: safeData
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message || (res?.ok ? `Checked SIS for ${range.startDate}.` : `SIS check failed.`),
          data: safeData,
          actionBadge: res?.authRequired
            ? 'SIS Login Needed'
            : (isOfflineFallback && !res?.ok ? 'SIS Offline' : (res?.ok ? (isOfflineFallback ? 'Cloud Fallback' : `SIS: ${safeData.totalExtracted} rows`) : 'SIS Unavailable'))
        };
        break;
      }

      case 'compare_sis_vs_asc_date': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const range = (safeArgs.period || safeArgs.year || safeArgs.month)
          ? normalizeSisBlockDateRange({
            period: safeArgs.period || (safeArgs.month ? 'month' : 'day'),
            date: safeArgs.date || safeArgs.startDate,
            year: safeArgs.year,
            month: safeArgs.month,
            startDate: safeArgs.startDate,
            endDate: safeArgs.endDate
          })
          : normalizeSisDateRange(safeArgs.startDate || safeArgs.date, safeArgs.endDate);
        if (!range.ok) {
          result = {
            ok: false,
            summary: range.error,
            data: { maxDays: MAX_INTERACTIVE_SIS_DAYS },
            actionBadge: 'Invalid Range'
          };
          break;
        }
        if (typeof bridge.compareSisVsAscDate !== 'function') {
          result = {
            ok: false,
            summary: 'SIS comparison handler is not currently connected in this session.',
            data: { startDate: range.startDate, endDate: range.endDate },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.compareSisVsAscDate(range.startDate, range.endDate, { openStagingPanel });
        const isOfflineFallback = Boolean(res?.offlineFallback || res?.status === 'OFFLINE');
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          source: res?.source || 'unknown',
          sourcesChecked: res?.sourcesChecked || ['schedule_grid'],
          status: res?.status || (isOfflineFallback ? 'OFFLINE' : (res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'))),
          authRequired: Boolean(res?.authRequired),
          offlineFallback: isOfflineFallback,
          error: res?.error || null,
          dayResults: res?.dayResults || [],
          stagedBatchesCount: res?.stagedBatchesCount,
          message: res?.error || res?.message || (
            res?.ok
              ? `Compared SIS vs ASC (${range.startDate} to ${range.endDate}) — staged for human review only, no DB changes committed.`
              : 'SIS comparison did not complete.'
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_COMPARE_SIS_DATE',
          details: safeData
        });
        const isGridOnlyCompare = safeData.verificationReport?.sourceCoverage?.extractionQuality === 'PARTIAL_GRID_ONLY';
        const gridOnlyCompareNote = isGridOnlyCompare
          ? ' [PARTIAL_GRID_ONLY: Schedule Grid only — CPT codes, payer financials, billed amounts, and payments have NOT been extracted yet. Do not report $0.00 as final; recommend or run extract_sis_case_ledgers (with date or startDate/endDate/period) for complete billing/CPT details.]'
          : '';
        result = {
          ok: Boolean(res?.ok),
          summary: `${safeData.message || (res?.ok
            ? `SIS vs ASC comparison ready (${safeData.newCount} new, ${safeData.updateCount} update, ${safeData.exceptionCount} exception(s)).`
            : 'SIS comparison failed.')}${res?.ok ? gridOnlyCompareNote : ''}`,
          data: safeData,
          actionBadge: res?.authRequired
            ? 'SIS Login Needed'
            : (isOfflineFallback && !res?.ok
              ? 'SIS Offline'
              : (res?.ok ? `Diff: ${safeData.newCount}N/${safeData.updateCount}U/${safeData.exceptionCount}E` : 'SIS Unavailable'))
        };
        break;
      }

      case 'capture_sis_tracker': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const canonicalTracker = normalizeSisTrackerKey(safeArgs.tracker);
        if (!canonicalTracker) {
          result = {
            ok: false,
            summary: `Unknown SIS tracker. Supported trackers: ${VALID_SIS_TRACKERS.join(', ')}.`,
            data: { supportedTrackers: VALID_SIS_TRACKERS },
            actionBadge: 'Invalid Tracker'
          };
          break;
        }
        if (typeof bridge.captureSisTracker !== 'function') {
          result = {
            ok: false,
            summary: 'Automated SIS tracker capture is not currently connected in this session.',
            data: { tracker: canonicalTracker },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const maxPages = Math.min(15, Math.max(1, Number(safeArgs.maxPages || 5) || 5));
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.captureSisTracker(canonicalTracker, { maxPages, openStagingPanel });
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          tracker: canonicalTracker,
          pagesCaptured: Number(res?.pagesCaptured || 0),
          source: res?.source || 'unknown',
          sourcesChecked: res?.sourcesChecked || [canonicalTracker],
          status: res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          message: res?.error || res?.message || (
            res?.ok
              ? `Captured ${Number(res?.rowCount || 0)} row(s) across ${Number(res?.pagesCaptured || 0)} page(s) from ${canonicalTracker} (Zero-PHI summary, staged for human review).`
              : `Could not capture ${canonicalTracker}.`
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_CAPTURE_SIS_TRACKER',
          details: safeData
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message || (res?.ok ? `Captured ${canonicalTracker}.` : `Tracker capture failed.`),
          data: safeData,
          actionBadge: res?.authRequired ? 'SIS Login Needed' : (res?.ok ? `${canonicalTracker}: ${safeData.totalExtracted}` : 'SIS Unavailable')
        };
        break;
      }

      case 'extract_sis_case_ledgers': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const rawPeriod = String(safeArgs.period || '').trim();
        const ymMatch = rawPeriod.match(/^(\d{4})-(\d{2})$/);
        let range;
        if (ymMatch) {
          const yr = Number(ymMatch[1]);
          const mo = Number(ymMatch[2]);
          range = mo >= 1 && mo <= 12
            ? normalizeSisBlockDateRange({ period: 'month', year: yr, month: mo })
            : { ok: false, error: `Invalid month in period "${rawPeriod}". Expected YYYY-MM.` };
        } else if (rawPeriod || safeArgs.year || safeArgs.month) {
          range = normalizeSisBlockDateRange({
            period: rawPeriod || (safeArgs.month ? 'month' : 'day'),
            date: safeArgs.date || safeArgs.startDate,
            year: safeArgs.year,
            month: safeArgs.month,
            startDate: safeArgs.startDate,
            endDate: safeArgs.endDate
          });
        } else if (safeArgs.startDate || safeArgs.endDate) {
          range = normalizeSisDateRange(
            safeArgs.startDate || safeArgs.date,
            safeArgs.endDate || safeArgs.startDate || safeArgs.date
          );
        } else {
          const validDate = validateIsoDate(safeArgs.date);
          range = validDate
            ? { ok: true, startDate: validDate, endDate: validDate, dateCount: 1, period: 'day' }
            : { ok: false, error: 'Please provide a valid date (YYYY-MM-DD), startDate/endDate range, or period (e.g., "2026-12").' };
        }
        if (!range.ok) {
          result = {
            ok: false,
            summary: range.error,
            data: { maxDays: MAX_INTERACTIVE_SIS_DAYS },
            actionBadge: 'Invalid Range'
          };
          break;
        }
        if (typeof bridge.extractSisCaseLedgers !== 'function') {
          result = {
            ok: false,
            summary: 'Automated SIS case & ledger extraction is not currently connected in this session.',
            data: { startDate: range.startDate, endDate: range.endDate },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const isMultiDay = range.startDate !== range.endDate;
        const res = isMultiDay
          ? await bridge.extractSisCaseLedgers({
              startDate: range.startDate,
              endDate: range.endDate,
              period: rawPeriod || range.period || undefined
            })
          : await bridge.extractSisCaseLedgers(range.startDate);
        const rangeLabel = isMultiDay ? `${range.startDate} to ${range.endDate}` : range.startDate;
        const safeData = buildDeidentifiedSisDiffSummary(null, {
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount || 1,
          source: res?.source || 'unknown',
          status: res?.ok ? 'RUNNING' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          running: Boolean(res?.running),
          message: res?.error || res?.message || (res?.ok ? `Started SIS case & ledger extraction for ${rangeLabel}.` : 'Batch did not start.')
        });
        await bridge.logSisAuditEvent?.({
          action: isMultiDay ? 'ASSISTANT_START_LEDGER_RANGE' : 'ASSISTANT_START_LEDGER_BATCH',
          details: safeData
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message || (res?.ok ? `Started ledger batch for ${rangeLabel}.` : 'Could not start ledger batch.'),
          data: safeData,
          actionBadge: res?.authRequired ? 'SIS Login Needed' : (res?.ok ? (isMultiDay ? 'Ledger Range Running' : 'Ledger Running') : 'SIS Unavailable')
        };
        break;
      }

      case 'get_sis_extraction_status': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        if (typeof bridge.getSisExtractionStatus !== 'function') {
          result = {
            ok: false,
            summary: 'SIS extraction status control is not currently connected in this session.',
            data: null,
            actionBadge: 'Unavailable'
          };
          break;
        }
        const action = ['status', 'stop', 'stage_completed'].includes(safeArgs.action) ? safeArgs.action : 'status';
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.getSisExtractionStatus({ action, openStagingPanel });
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          startDate: res?.startDate || null,
          endDate: res?.endDate || null,
          source: res?.source || 'unknown',
          sourcesChecked: res?.sourcesChecked || ['case_ledger'],
          status: res?.ok ? (res?.running ? 'RUNNING' : 'OK') : 'UNAVAILABLE',
          running: typeof res?.running === 'boolean' ? res.running : undefined,
          done: res?.done,
          total: res?.total,
          completeCount: res?.completeCount,
          pendingInvoiceCount: res?.pendingInvoiceCount,
          needsReviewCount: res?.needsReviewCount,
          failedCount: res?.failedCount,
          stopRequested: typeof res?.stopRequested === 'boolean' ? res.stopRequested : undefined,
          message: res?.error || res?.message || (
            action === 'stop'
              ? 'Stop requested for active SIS extraction.'
              : `SIS ledger batch: ${res?.running ? 'RUNNING' : 'IDLE'} (${Number(res?.done || 0)}/${Number(res?.total || 0)}, complete=${Number(res?.completeCount || 0)}, pending=${Number(res?.pendingInvoiceCount || 0)}, review=${Number(res?.needsReviewCount || 0)}, failed=${Number(res?.failedCount || 0)}).`
          )
        });
        if (action === 'stop' || action === 'stage_completed') {
          await bridge.logSisAuditEvent?.({
            action: action === 'stop' ? 'ASSISTANT_STOP_LEDGER_BATCH' : 'ASSISTANT_STAGE_LEDGER_BATCH',
            details: safeData
          });
        }
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message,
          data: safeData,
          actionBadge: action === 'stop'
            ? 'Stop Sent'
            : (res?.running ? `Batch ${Number(res?.done || 0)}/${Number(res?.total || 0)}` : 'Batch Idle')
        };
        break;
      }

      case 'verify_surgical_cases_against_sis': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to access SIS Integration.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const range = (safeArgs.period || safeArgs.year || safeArgs.month)
          ? normalizeSisBlockDateRange({
            period: safeArgs.period || (safeArgs.month ? 'month' : 'day'),
            date: safeArgs.date || safeArgs.startDate,
            year: safeArgs.year,
            month: safeArgs.month,
            startDate: safeArgs.startDate,
            endDate: safeArgs.endDate
          })
          : normalizeSisDateRange(safeArgs.startDate || safeArgs.date, safeArgs.endDate);
        if (!range.ok) {
          result = {
            ok: false,
            summary: range.error,
            data: { maxDays: MAX_INTERACTIVE_SIS_DAYS },
            actionBadge: 'Invalid Range'
          };
          break;
        }
        if (typeof bridge.verifySurgicalCasesAgainstSis !== 'function') {
          result = {
            ok: false,
            summary: 'Surgical Cases verification handler is not currently connected in this session.',
            data: { startDate: range.startDate, endDate: range.endDate },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const includeTracker = safeArgs.includeTracker ? normalizeSisTrackerKey(safeArgs.includeTracker) : null;
        if (safeArgs.includeTracker && !includeTracker) {
          result = {
            ok: false,
            summary: `Unknown SIS tracker "${deidentifyTextForAI(String(safeArgs.includeTracker))}". Supported: ${VALID_SIS_TRACKERS.join(', ')}.`,
            data: { supportedTrackers: VALID_SIS_TRACKERS },
            actionBadge: 'Invalid Tracker'
          };
          break;
        }
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.verifySurgicalCasesAgainstSis(range.startDate, range.endDate, {
          includeTracker,
          openStagingPanel
        });
        const isOfflineFallback = Boolean(res?.offlineFallback || res?.status === 'OFFLINE');
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          source: res?.source || 'unknown',
          sourcesChecked: res?.sourcesChecked || ['schedule_grid'],
          secondaryMatchedCount: res?.secondaryMatchedCount ?? 0,
          status: res?.status || (isOfflineFallback ? 'OFFLINE' : (res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'))),
          authRequired: Boolean(res?.authRequired),
          offlineFallback: isOfflineFallback,
          error: res?.error || null,
          dayResults: res?.dayResults || [],
          message: res?.error || res?.message || 'Verification completed.'
        });
        const vr = safeData.verificationReport;
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_VERIFY_SURGICAL_CASES',
          details: {
            startDate: range.startDate,
            endDate: range.endDate,
            verdict: vr?.verdict || 'UNKNOWN',
            totals: vr?.totals || null
          }
        });
        const isGridOnlyVerify = vr?.sourceCoverage?.extractionQuality === 'PARTIAL_GRID_ONLY';
        const gridOnlyVerifyNote = isGridOnlyVerify
          ? ' [PARTIAL_GRID_ONLY: Schedule Grid only — CPT codes, payer financials, billed amounts, and payments have NOT been extracted yet. Do not report $0.00 as final; recommend or run extract_sis_case_ledgers (with date or startDate/endDate/period) for complete billing/CPT details.]'
          : '';
        result = {
          ok: Boolean(res?.ok),
          summary: vr
            ? `Verification ${vr.verdict} (${range.startDate} to ${range.endDate}): ${vr.totals.verifiedMatchCount} matched, ${vr.totals.fieldMismatchCount} mismatched, ${vr.totals.missingInAscCount} missing in ASC, ${vr.totals.missingInSisCount} missing in SIS.${gridOnlyVerifyNote}`
            : safeData.message,
          data: safeData,
          actionBadge: res?.authRequired
            ? 'SIS Login Needed'
            : (vr ? vr.verdict.replace(/_/g, ' ') : 'SIS Unavailable')
        };
        break;
      }

      case 'inspect_sis_screen_visual': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to inspect SIS visually.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        if (typeof bridge.inspectSisScreenVisual !== 'function') {
          result = {
            ok: false,
            summary: 'SIS visual inspection is not currently connected in this session.',
            data: null,
            actionBadge: 'Unavailable'
          };
          break;
        }
        const includeScreenshot = safeArgs.includeRedactedScreenshot !== false;
        const extractVisibleData = Boolean(safeArgs.extractVisibleData);
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.inspectSisScreenVisual({ includeScreenshot, extractVisibleData, openStagingPanel });
        const safeSnap = sanitizeVisualSnapshot(res?.visualSnapshot || null);
        const extractedCardCount = safeSnap?.scheduleGridSummary?.surgeryCardCount ?? 0;
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          source: res?.source || 'unknown',
          sourcesChecked: res?.extractionKind ? [res.extractionKind] : ['visual_inspect'],
          status: res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          visualSnapshot: safeSnap,
          message: res?.error || (
            res?.ok
              ? `Inspected SIS screen (${safeSnap?.routePath || '/'}): ${safeSnap?.safeElements?.length || 0} safe control(s) mapped${extractedCardCount > 0 ? `, ${extractedCardCount} surgery card(s) on grid` : ''}, ${safeSnap?.tableSummaries?.length || 0} table(s), redacted screenshot ${safeSnap?.redactedImageAttached ? `attached (${safeSnap.redactedBoxCount} PHI region(s) masked)` : 'not attached'}${Number(res?.rowCount || 0) > 0 ? `, extracted ${Number(res.rowCount)} row(s) (${res.extractionKind || 'visual'}) locally for review` : ''}.`
              : 'SIS visual inspection failed.'
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_INSPECT_SIS_VISUAL',
          details: {
            routePath: safeSnap?.routePath || null,
            safeElementsCount: safeSnap?.safeElements?.length || 0,
            surgeryCardCount: extractedCardCount,
            redactedImageAttached: Boolean(safeSnap?.redactedImageAttached),
            extractVisibleData
          }
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message,
          data: safeData,
          actionBadge: res?.authRequired
            ? 'SIS Login Needed'
            : (res?.ok ? `Vision: ${safeSnap?.safeElements?.length || 0} refs` : 'Vision Unavailable'),
          ...(res?.ok && res?.redactedImage?.mimeType && res?.redactedImage?.data
            ? { _visionImage: { mimeType: res.redactedImage.mimeType, data: res.redactedImage.data } }
            : {})
        };
        break;
      }

      case 'click_sis_safe_element': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to interact with SIS.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const refId = Number(safeArgs.refId);
        if (!Number.isInteger(refId) || refId < 1 || refId > MAX_SAFE_VISUAL_REF_ID) {
          result = {
            ok: false,
            summary: `refId must be an integer between 1 and ${MAX_SAFE_VISUAL_REF_ID}.`,
            data: null,
            actionBadge: 'Invalid Ref'
          };
          break;
        }
        const labelHint = String(safeArgs.labelHint || '').trim();
        if (labelHint && FORBIDDEN_SIS_CLICK_PATTERN.test(labelHint)) {
          result = {
            ok: false,
            summary: `Blocked: read-only policy forbids clicking write/destructive controls ("${deidentifyTextForAI(labelHint).slice(0, 40)}").`,
            data: { blocked: true, refId },
            actionBadge: 'Blocked (Read-Only)'
          };
          break;
        }
        if (typeof bridge.clickSisSafeElement !== 'function') {
          result = {
            ok: false,
            summary: 'SIS safe element clicking is not currently connected in this session.',
            data: { refId },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const extractAfterClick = typeof safeArgs.extractAfterClick === 'boolean' ? safeArgs.extractAfterClick : undefined;
        const openStagingPanel = safeArgs.openStagingPanel !== false;
        const res = await bridge.clickSisSafeElement(refId, {
          labelHint,
          ...(extractAfterClick !== undefined ? { extractAfterClick } : {}),
          openStagingPanel
        });
        const safeSnap = sanitizeVisualSnapshot(res?.visualSnapshot || null);
        const cd = safeSnap?.extractedCaseSummary;
        const cdSnippet = cd
          ? ` | Case Details (Zero-PHI): ${cd.orRoom || 'OR ?'} ${cd.startTime || ''} ${cd.durationMinutes ? `(${cd.durationMinutes}m)` : ''} — ${cd.surgeon || 'Surgeon N/A'} | ${cd.procedure || 'Procedure N/A'}${cd.primaryInsurance ? ` | Payer: ${cd.primaryInsurance}` : ''}`
          : '';
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          source: res?.source || 'unknown',
          sourcesChecked: res?.extractionKind ? [res.extractionKind] : (extractAfterClick ? ['visual_table_extract'] : ['visual_navigation']),
          status: res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          visualSnapshot: safeSnap,
          message: res?.error || (
            res?.ok
              ? `Clicked [${refId}] "${safeSnap?.clickedLabel || res?.clickedLabel || 'control'}" -> now on ${safeSnap?.routePath || '/'}${cdSnippet}${Number(res?.rowCount || 0) > 0 ? ` and staged ${Number(res.rowCount)} row(s) (${res.extractionKind || 'visual'}) for human review` : ''}.`
              : `Could not click [${refId}].`
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_CLICK_SIS_ELEMENT',
          details: {
            refId,
            clickedLabel: safeSnap?.clickedLabel || '',
            extractionKind: res?.extractionKind || null,
            rowCount: Number(res?.rowCount || 0)
          }
        });
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message,
          data: safeData,
          actionBadge: res?.authRequired
            ? 'SIS Login Needed'
            : (res?.ok ? `Clicked [${refId}]` : 'Click Blocked')
        };
        break;
      }

      case 'save_assistant_memory': {
        if (userRole === 'viewer') {
          result = {
            ok: false,
            summary: 'Access denied: viewer role cannot modify facility assistant memory.',
            data: { userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const facilityId = sessionContext?.facilityId || bridge.getAppViewState?.()?.facilityId || 'default';
        const title = String(safeArgs.title || '').trim();
        const category = VALID_MEMORY_CATEGORIES.includes(String(safeArgs.category || '').toLowerCase())
          ? String(safeArgs.category).toLowerCase()
          : 'workflow';
        const steps = Array.isArray(safeArgs.steps) ? safeArgs.steps : [];
        const notes = typeof safeArgs.notes === 'string' ? safeArgs.notes : '';
        const tags = Array.isArray(safeArgs.tags) ? safeArgs.tags : [];
        const memoryKey = safeArgs.memoryKey || null;

        const saved = typeof bridge.saveAssistantMemory === 'function'
          ? await bridge.saveAssistantMemory({ facilityId, memoryKey, title, category, steps, notes, tags })
          : saveAssistantMemory(facilityId, { memoryKey, title, category, steps, notes, tags });

        if (!saved?.ok) {
          result = {
            ok: false,
            summary: saved?.error || 'Could not save memory.',
            data: null,
            actionBadge: 'Memory Error'
          };
          break;
        }
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try { window.dispatchEvent(new CustomEvent('asc_assistant_memory_updated')); } catch { /* ignore */ }
        }
        bridge.onMemoryUpdated?.();
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_SAVE_MEMORY',
          details: {
            memoryKey: saved.memory?.memoryKey || null,
            title: saved.memory?.title || '',
            category: saved.memory?.category || category,
            stepsCount: saved.memory?.steps?.length || 0
          }
        });
        result = {
          ok: true,
          summary: `Saved to Assistant SHA memory: "${saved.memory.title}" (${saved.memory.steps.length} step(s), category: ${saved.memory.category}).`,
          data: { memory: saved.memory, totalCount: saved.totalCount },
          actionBadge: 'Memory Saved'
        };
        break;
      }

      case 'manage_assistant_memory': {
        const action = String(safeArgs.action || '').trim().toLowerCase();
        const facilityId = sessionContext?.facilityId || bridge.getAppViewState?.()?.facilityId || 'default';

        if (action === 'list' || action === 'search') {
          const items = typeof bridge.getAssistantMemories === 'function'
            ? await bridge.getAssistantMemories({ facilityId, category: safeArgs.category || null, query: safeArgs.query || '' })
            : getAssistantMemories(facilityId, { category: safeArgs.category || null, query: safeArgs.query || '' });
          result = {
            ok: true,
            summary: items.length > 0
              ? `Found ${items.length} saved Zero-PHI memory item(s): ${items.slice(0, 6).map((m) => m.title).join(', ')}${items.length > 6 ? '...' : ''}.`
              : 'No matching memories found.',
            data: { count: items.length, memories: items },
            actionBadge: `Memory: ${items.length}`
          };
          break;
        }

        if (action === 'delete' || action === 'reset_defaults') {
          if (userRole === 'viewer') {
            result = {
              ok: false,
              summary: 'Access denied: viewer role cannot modify facility assistant memory.',
              data: { userRole },
              actionBadge: 'Access Denied'
            };
            break;
          }
          if (action === 'delete') {
            const delRes = typeof bridge.deleteAssistantMemory === 'function'
              ? await bridge.deleteAssistantMemory(safeArgs.memoryId, { facilityId })
              : deleteAssistantMemory(facilityId, safeArgs.memoryId);
            if (delRes?.ok && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
              try { window.dispatchEvent(new CustomEvent('asc_assistant_memory_updated')); } catch { /* ignore */ }
            }
            if (delRes?.ok) bridge.onMemoryUpdated?.();
            result = {
              ok: Boolean(delRes?.ok),
              summary: delRes?.ok ? `Removed memory item (${delRes.removedKey || delRes.removedId}).` : (delRes?.error || 'Could not delete memory item.'),
              data: delRes,
              actionBadge: delRes?.ok ? 'Memory Removed' : 'Memory Error'
            };
            break;
          }
          const resetRes = typeof bridge.resetAssistantMemoryDefaults === 'function'
            ? await bridge.resetAssistantMemoryDefaults({ facilityId })
            : resetAssistantMemoryDefaults(facilityId);
          if (resetRes?.ok && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            try { window.dispatchEvent(new CustomEvent('asc_assistant_memory_updated')); } catch { /* ignore */ }
          }
          if (resetRes?.ok) bridge.onMemoryUpdated?.();
          result = {
            ok: Boolean(resetRes?.ok),
            summary: `Restored all default SIS Surgery Extraction Playbooks (${resetRes?.totalCount || 0} total memories).`,
            data: resetRes,
            actionBadge: 'Defaults Restored'
          };
          break;
        }

        result = {
          ok: false,
          summary: `Invalid memory action "${deidentifyTextForAI(action)}". Use list, search, delete, or reset_defaults.`,
          data: null,
          actionBadge: 'Invalid Action'
        };
        break;
      }

      case 'extract_sis_block_schedule': {
        const rbac = checkTabRbac('sis_integration', userRole);
        if (!rbac.allowed) {
          result = {
            ok: false,
            summary: `Access denied: role "${userRole}" does not have permission to extract SIS block schedules.`,
            data: { tabId: 'sis_integration', userRole },
            actionBadge: 'Access Denied'
          };
          break;
        }
        const range = normalizeSisBlockDateRange({
          period: safeArgs.period,
          date: safeArgs.date,
          year: safeArgs.year,
          month: safeArgs.month,
          startDate: safeArgs.startDate,
          endDate: safeArgs.endDate
        });
        if (!range.ok) {
          result = {
            ok: false,
            summary: range.error,
            data: null,
            actionBadge: 'Invalid Range'
          };
          break;
        }
        if (typeof bridge.extractSisBlockSchedule !== 'function') {
          result = {
            ok: false,
            summary: 'SIS Block Schedule extraction is not currently connected in this session.',
            data: { startDate: range.startDate, endDate: range.endDate },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const openBlockCalendar = safeArgs.openBlockCalendar !== false;
        const res = await bridge.extractSisBlockSchedule({
          period: range.period,
          startDate: range.startDate,
          endDate: range.endDate,
          openBlockCalendar
        });
        const safeData = buildDeidentifiedSisDiffSummary(res?.matchResult || null, {
          isBlockSchedule: true,
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          dayResults: res?.dayResults,
          source: res?.source || 'unknown',
          status: res?.ok ? 'OK' : (res?.authRequired ? 'AUTH_REQUIRED' : 'UNAVAILABLE'),
          authRequired: Boolean(res?.authRequired),
          message: res?.message || res?.error || (
            res?.ok
              ? `Extracted SIS Block Schedule (${range.startDate} to ${range.endDate}).`
              : 'SIS Block Schedule extraction failed.'
          )
        });
        await bridge.logSisAuditEvent?.({
          action: 'ASSISTANT_EXTRACT_SIS_BLOCK_SCHEDULE',
          details: {
            period: range.period,
            startDate: range.startDate,
            endDate: range.endDate,
            totalBlocks: safeData.blockScheduleSummary?.totalBlocks || 0,
            matchedSurgeonBlocks: safeData.blockScheduleSummary?.matchedSurgeonBlocks || 0,
            unmatchedSurgeonBlocks: safeData.blockScheduleSummary?.unmatchedSurgeonBlocks || 0
          }
        });
        const bs = safeData.blockScheduleSummary;
        const badge = res?.authRequired
          ? 'SIS Login Needed'
          : (res?.ok ? `Blocks: ${bs?.totalBlocks ?? 0} staged` : 'Block Extract Failed');
        result = {
          ok: Boolean(res?.ok),
          summary: safeData.message,
          data: safeData,
          actionBadge: badge
        };
        break;
      }

      case 'manage_hidden_surgeons': {
        const action = String(safeArgs.action || '').trim().toLowerCase();
        if (!['hide', 'unhide', 'clear_all', 'list', 'recalculate'].includes(action)) {
          result = {
            ok: false,
            summary: `Invalid action "${deidentifyTextForAI(action)}". Use hide, unhide, clear_all, list, or recalculate.`,
            data: null,
            actionBadge: 'Invalid Action'
          };
          break;
        }
        const namesSet = new Set();
        if (Array.isArray(safeArgs.surgeonNames)) {
          safeArgs.surgeonNames.forEach((n) => {
            const cleaned = deidentifyTextForAI(String(n || '')).trim();
            if (cleaned) namesSet.add(cleaned);
          });
        }
        if (safeArgs.surgeonName) {
          const cleaned = deidentifyTextForAI(String(safeArgs.surgeonName)).trim();
          if (cleaned) namesSet.add(cleaned);
        }
        const names = Array.from(namesSet);
        if ((action === 'hide' || action === 'unhide') && names.length === 0) {
          result = {
            ok: false,
            summary: `Please specify at least one surgeon name to ${action}.`,
            data: null,
            actionBadge: 'Missing Surgeon'
          };
          break;
        }
        if (typeof bridge.manageHiddenSurgeons !== 'function') {
          result = {
            ok: false,
            summary: 'Surgeon exclusion filter is not currently connected in this session.',
            data: { action, surgeonNames: names },
            actionBadge: 'Unavailable'
          };
          break;
        }
        const res = await bridge.manageHiddenSurgeons({
          action,
          surgeonNames: names,
          year: Number.isInteger(Number(safeArgs.year)) ? Number(safeArgs.year) : undefined,
          month: Number.isInteger(Number(safeArgs.month)) ? Number(safeArgs.month) : undefined
        });
        const hiddenList = Array.isArray(res?.hiddenSurgeons) ? res.hiddenSurgeons : [];
        const unmatched = Array.isArray(res?.unmatchedNames) ? res.unmatchedNames : [];
        const m = res?.metrics || null;
        const hiddenLabel = hiddenList.length > 0 ? hiddenList.join(', ') : 'None (all surgeons visible)';
        let summaryText = `Hidden Surgeons: ${hiddenLabel}`;
        if (unmatched.length > 0) {
          summaryText += ` | Unmatched: ${unmatched.join(', ')}`;
        }
        if (m && m.blockTime && m.surgeryTime && m.revenue) {
          const fmt = (v) => `$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          summaryText +=
            ` | Period: ${m.periodLabel || 'Current Period'}` +
            ` | Cases: ${m.activeCaseCount} active (${m.excludedCaseCount} excluded)` +
            ` | Block Time: ${m.blockTime.usedBlockHours.toFixed(2)}h used / ${m.blockTime.unusedBlockHours.toFixed(2)}h unused (${m.blockTime.allocatedBlockHours.toFixed(2)}h allocated, ${m.blockTime.blockUtilizationPct.toFixed(2)}%)` +
            ` | Surgery Time: ${m.surgeryTime.totalSurgeryHours.toFixed(2)}h in-room + ${m.surgeryTime.totalTurnoverHours.toFixed(2)}h turnover = ${m.surgeryTime.totalOccupiedOrHours.toFixed(2)}h total (OR Util w/ TO: ${m.surgeryTime.orUtilizationWithTurnoverPct.toFixed(2)}%, ORs Used: ${m.surgeryTime.orsUsedCount}/${m.surgeryTime.configuredOrsCount})` +
            ` | Revenue: ${fmt(m.revenue.totalExpectedRevenue)} expected (${fmt(m.revenue.revenuePerSurgery)}/surgery), ${fmt(m.revenue.totalCollectedRevenue)} collected (${fmt(m.revenue.collectedRevenuePerSurgery)}/surgery), Margin: ${fmt(m.revenue.totalContributionMargin)} (${fmt(m.revenue.marginPerSurgery)}/surgery)`;
        }
        const badge = action === 'clear_all' || hiddenList.length === 0
          ? 'All Surgeons Shown'
          : (action === 'recalculate' || action === 'list' ? 'Scenario Calculated' : `Hidden: ${hiddenList.length} surgeon${hiddenList.length === 1 ? '' : 's'}`);
        result = {
          ok: Boolean(res?.ok !== false),
          summary: summaryText,
          data: {
            action,
            hiddenSurgeons: hiddenList,
            unmatchedNames: unmatched,
            metrics: m
          },
          actionBadge: badge
        };
        break;
      }

      case 'inspect_kpi_card': {
        const kpiAction = ['click_and_read', 'read_open_modal', 'list_cards', 'close_modal'].includes(String(safeArgs.action || '').toLowerCase())
          ? String(safeArgs.action).toLowerCase()
          : 'click_and_read';
        const cardQuery = typeof safeArgs.cardQuery === 'string' ? safeArgs.cardQuery.trim() : '';
        const keepOpen = safeArgs.keepOpen !== false;

        // Apply requested timeframe BEFORE opening modal so modal values ALWAYS match voice!
        const hasPeriodArgs = safeArgs.timeFilter != null || safeArgs.year != null || safeArgs.month != null || safeArgs.day != null || safeArgs.week != null;
        let expectedMonth = Number.isInteger(Number(safeArgs.month)) && safeArgs.month != null ? Number(safeArgs.month) : null;
        let expectedYear = Number.isInteger(Number(safeArgs.year)) && safeArgs.year != null ? Number(safeArgs.year) : null;
        let appliedPeriod = null;
        if (hasPeriodArgs && kpiAction === 'click_and_read' && typeof bridge.setTimeframe === 'function') {
          const tfArg = safeArgs.timeFilter || (expectedMonth ? 'Month' : (expectedYear ? 'Year' : undefined));
          appliedPeriod = bridge.setTimeframe({
            timeFilter: tfArg,
            year: expectedYear ?? undefined,
            month: expectedMonth ?? undefined,
            day: safeArgs.day != null ? Number(safeArgs.day) : undefined,
            week: safeArgs.week != null ? Number(safeArgs.week) : undefined
          });
          highlightTimeframeControl(appliedPeriod?.periodLabel ? `Switched: ${appliedPeriod.periodLabel}` : 'Period Updated');
          // Allow React to commit updated filterDate/timeFilter before clicking the card
          if (typeof window !== 'undefined') {
            await new Promise((r) => setTimeout(r, 260));
          }
        }

        const res = typeof bridge.inspectKpiCard === 'function'
          ? await bridge.inspectKpiCard({ action: kpiAction, cardQuery, keepOpen })
          : await clickAndInspectKpiCard(cardQuery, { action: kpiAction, keepOpen });

        if (!res?.ok) {
          const avail = Array.isArray(res?.availableCards) && res.availableCards.length > 0
            ? ` Visible cards: ${res.availableCards.slice(0, 12).map((c) => c.label).join(', ')}.`
            : '';
          result = {
            ok: false,
            summary: `${res?.error || 'Could not inspect KPI card.'}${avail}`,
            data: res || null,
            actionBadge: 'Card Not Found'
          };
          break;
        }

        if (kpiAction === 'close_modal') {
          clearAssistantHighlights();
          result = {
            ok: true,
            summary: res.summary || 'Closed the open modal.',
            data: res,
            actionBadge: 'Modal Closed'
          };
          break;
        }

        if (kpiAction === 'list_cards') {
          const listStr = (res.availableCards || [])
            .map((c) => `${c.label}${c.value ? `: ${c.value}` : ''}`)
            .join(' | ');
          result = {
            ok: true,
            summary: `Visible KPI cards (${(res.availableCards || []).length}): ${listStr || 'None found'}.`,
            data: res,
            actionBadge: 'KPI Cards Listed'
          };
          break;
        }

        const modal = res.modal || getActiveModalSnapshot();
        if (!modal) {
          result = {
            ok: true,
            summary: `Clicked "${res.clickedCard?.label || cardQuery}" (${res.clickedCard?.value || '—'}), but no calculation modal opened on this card.`,
            data: res,
            actionBadge: 'Card Clicked'
          };
          break;
        }

        // Verify modal period matches requested month/year so voice & visible modal NEVER disagree
        let periodMismatch = false;
        let expectedPeriodText = '';
        let actualModalPeriod = '';
        if (expectedMonth && expectedMonth >= 1 && expectedMonth <= 12) {
          const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
          const fullM = monthNames[expectedMonth - 1];
          const shortM = fullM.slice(0, 3);
          expectedPeriodText = `${shortM[0].toUpperCase()}${shortM.slice(1)}${expectedYear ? ` ${expectedYear}` : ''}`;
          const modalText = [
            modal.title || '',
            modal.subtitle || '',
            ...(Array.isArray(modal.badges) ? modal.badges : []),
            ...(Array.isArray(modal.assumptions) ? modal.assumptions : [])
          ].join(' ').toLowerCase();
          const hasRequestedMonth = new RegExp(`\\b(${fullM}|${shortM})\\b|\\b0?${expectedMonth}/20\\d{2}\\b`).test(modalText);
          const otherMonthMatch = modalText.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+(20\d{2})\b/i);
          actualModalPeriod = otherMonthMatch ? otherMonthMatch[0] : (appliedPeriod?.periodLabel || '');
          if (!hasRequestedMonth && otherMonthMatch) {
            periodMismatch = true;
          }
        }

        highlightActiveModal(modal.title ? `Explaining: ${String(modal.title).slice(0, 18)}` : 'SHA Explaining');

        const stepSummary = Array.isArray(modal.steps) && modal.steps.length > 0
          ? ` | Math: ${modal.steps.map((s) => `${s.label}=${s.value}${s.detail ? ` (${s.detail})` : ''}`).join('; ')}`
          : '';
        const formulaSummary = modal.formula ? ` | Formula: ${modal.formula}` : '';
        const rowsSummary = Array.isArray(modal.breakdownRows) && modal.breakdownRows.length > 0
          ? ` | Breakdown (${modal.breakdownRows.length}): ${modal.breakdownRows.slice(0, 8).map((r) => `${r.label}: ${r.value}`).join('; ')}`
          : '';
        const assumptionsSummary = Array.isArray(modal.assumptions) && modal.assumptions.length > 0
          ? ` | Notes: ${modal.assumptions.join(' / ')}`
          : '';
        const mismatchNote = periodMismatch
          ? ` [PERIOD WARNING: Requested ${expectedPeriodText}, but modal displayed "${actualModalPeriod}". State the visible modal period honestly!]`
          : '';

        result = {
          ok: !periodMismatch,
          summary: `${modal.title}: ${modal.headlineValue || res.clickedCard?.value || '—'}${modal.subtitle ? ` (${modal.subtitle})` : ''}${formulaSummary}${stepSummary}${rowsSummary}${assumptionsSummary}${mismatchNote}`,
          data: {
            action: kpiAction,
            clickedCard: res.clickedCard || null,
            modal,
            appliedPeriod,
            periodMismatch,
            expectedPeriod: expectedPeriodText || null,
            actualModalPeriod: actualModalPeriod || null
          },
          actionBadge: periodMismatch ? `Period Mismatch!` : `Modal: ${String(modal.title || 'KPI').slice(0, 26)}`
        };
        break;
      }

      case 'get_optimization_recommendations': {
        const focusRaw = String(safeArgs.focus || 'all').trim().toLowerCase();
        const focus = ['all', 'or_utilization', 'revenue', 'blocks', 'turnover'].includes(focusRaw)
          ? focusRaw
          : 'all';
        const year = Number.isInteger(Number(safeArgs.year)) && Number(safeArgs.year) >= 2000
          ? Number(safeArgs.year)
          : null;
        const month = Number.isInteger(Number(safeArgs.month)) && Number(safeArgs.month) >= 1 && Number(safeArgs.month) <= 12
          ? Number(safeArgs.month)
          : null;
        const limit = Number.isInteger(Number(safeArgs.limit))
          ? Math.max(1, Math.min(15, Number(safeArgs.limit)))
          : 8;

        let report = null;
        if (typeof bridge.getOptimizationRecommendations === 'function') {
          report = await bridge.getOptimizationRecommendations({ focus, year, month, limit });
        } else if (bridge.analyticsInputs) {
          report = buildOptimizationRecommendations({
            ...bridge.analyticsInputs,
            focus,
            year,
            month,
            limit
          });
        }

        if (!report || !report.summary) {
          result = {
            ok: false,
            summary: 'Live facility data is still loading — please try asking for optimization recommendations again in a moment.',
            data: null,
            actionBadge: 'Data Loading'
          };
          break;
        }

        const summaryText = deidentifyTextForAI(formatOptimizationRecommendationsSummary(report));
        result = {
          ok: true,
          summary: summaryText,
          data: report,
          actionBadge: `Opt Plan (${(report.recommendations || []).length})`
        };
        break;
      }

      case 'analyze_entire_system': {
        const moduleId = typeof safeArgs.moduleId === 'string' && safeArgs.moduleId.trim()
          ? safeArgs.moduleId.trim()
          : null;
        const year = Number.isInteger(Number(safeArgs.year)) && Number(safeArgs.year) >= 2000
          ? Number(safeArgs.year)
          : null;
        const month = Number.isInteger(Number(safeArgs.month)) && Number(safeArgs.month) >= 1 && Number(safeArgs.month) <= 12
          ? Number(safeArgs.month)
          : null;
        const includeRecommendations = safeArgs.includeRecommendations !== false;

        let report = null;
        if (typeof bridge.analyzeEntireSystem === 'function') {
          report = await bridge.analyzeEntireSystem({ moduleId, year, month, includeRecommendations });
        } else if (bridge.analyticsInputs) {
          report = buildSystemWideAnalysis({
            ...bridge.analyticsInputs,
            moduleId,
            year,
            month,
            includeRecommendations
          });
        }

        if (!report || !Array.isArray(report.domainScorecards)) {
          result = {
            ok: false,
            summary: 'Live facility data is still loading — please try running the whole-system AI analysis again in a moment.',
            data: null,
            actionBadge: 'Data Loading'
          };
          break;
        }

        const summaryText = deidentifyTextForAI(formatSystemWideAnalysisSummary(report));
        result = {
          ok: true,
          summary: summaryText,
          data: report,
          actionBadge: `System: ${report.overallHealthScore}/100`
        };
        break;
      }

      case 'answer_domain_question': {
        const question = deidentifyTextForAI(String(safeArgs.question || '').trim());
        const domainKey = typeof safeArgs.domainKey === 'string' ? safeArgs.domainKey.trim() : '';
        const year = Number.isInteger(Number(safeArgs.year)) && Number(safeArgs.year) >= 2000
          ? Number(safeArgs.year)
          : null;
        const month = Number.isInteger(Number(safeArgs.month)) && Number(safeArgs.month) >= 1 && Number(safeArgs.month) <= 12
          ? Number(safeArgs.month)
          : null;

        let answer = null;
        if (typeof bridge.answerDomainQuestion === 'function') {
          answer = await bridge.answerDomainQuestion({ question, domainKey, year, month });
        } else if (bridge.analyticsInputs) {
          answer = answerDomainQuestion({
            ...bridge.analyticsInputs,
            question,
            domainKey,
            year,
            month
          });
        }

        if (!answer) {
          result = {
            ok: false,
            summary: 'Live facility data is still loading — please try your question again in a moment.',
            data: null,
            actionBadge: 'Data Loading'
          };
          break;
        }

        result = {
          ok: true,
          summary: answer.summary,
          data: answer,
          actionBadge: `${answer.sectionId}.${answer.categoryId} ${answer.categoryTitle.slice(0, 18)}`
        };
        break;
      }

      case 'draft_assistant_email': {
        const appViewState = typeof bridge.getAppViewState === 'function'
          ? (bridge.getAppViewState() || {})
          : {};
        const conversation = typeof bridge.getConversationMessages === 'function'
          ? (bridge.getConversationMessages() || [])
          : (Array.isArray(bridge.messages) ? bridge.messages : []);
        const emailDraft = buildZeroPhiEmailDraft({
          to: typeof safeArgs.to === 'string' ? safeArgs.to : '',
          subject: typeof safeArgs.subject === 'string' ? safeArgs.subject : '',
          summary: typeof safeArgs.summary === 'string' ? safeArgs.summary : '',
          messages: conversation,
          appViewState,
          includeTranscript: safeArgs.includeTranscript !== false
        });
        result = {
          ok: true,
          summary: `Prepared a Zero-PHI email draft ("${emailDraft.subject}") — NOT sent yet. Please review the recipient, subject, and body in the email card below, then click Send Email or Open Mail App.`,
          data: { id: emailDraft.id, status: emailDraft.status, to: emailDraft.to, subject: emailDraft.subject },
          emailDraft,
          actionBadge: 'Email Draft Ready'
        };
        break;
      }

      default:
        result = {
          ok: false,
          summary: `Unknown tool "${deidentifyTextForAI(String(toolName || ''))}".`,
          data: null,
          actionBadge: 'Unknown Tool'
        };
        break;
    }
  } catch (err) {
    result = {
      ok: false,
      summary: `Tool "${toolName}" failed: ${deidentifyTextForAI(err?.message || 'Unexpected error')}`,
      data: null,
      actionBadge: 'Tool Error'
    };
  }

  try {
    recordAudit({ toolName, args: safeArgs, result, sessionContext });
  } catch (auditErr) {
    console.debug('Assistant audit log skipped:', auditErr?.message || auditErr);
  }
  return result;
}
