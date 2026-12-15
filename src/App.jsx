import React, { useState, useEffect } from 'react';
import { legacyCaseRevenue } from './utils/financialMetricEngine.js';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { db, DEFAULT_FACILITIES } from './lib/supabase';
import SurgeryScheduler from './components/SurgeryScheduler';
import StaffManagement from './components/StaffManagement';
import SurgeonManagement from './components/SurgeonManagement';
import CPTManagement from './components/CPTManagement';
import OTCostManagement from './components/OTCostManagement';
import SettingsView from './components/Settings';
import CPTUpload from './components/CPTUpload';
import Chatbot from './components/Chatbot';
import AIAnalystModal from './components/AIAnalystModal';
import AIOperationsAnalyst from './components/AIOperationsAnalyst';
import CommandCenter from './components/CommandCenter';
import BusinessAnalysis from './components/BusinessAnalysis';
import ORBlockSchedule from './components/ORBlockSchedule';
import CaseLogScheduler from './components/CaseLogScheduler';
import InstructionPanel from './components/InstructionPanel';
import LoginPage from './components/LoginPage';
import SurgeonPortal from './components/SurgeonPortal';
import UserProfile from './components/UserProfile';
import UserManagement from './components/UserManagement';
import FacilityManagement from './components/FacilityManagement';
import RoleManagement from './components/RoleManagement';
import AuditLogViewer from './components/AuditLogViewer';
import RoleGate from './components/RoleGate';
import PatientManagement from './components/PatientManagement';
import ClaimScrubberWorkbench from './components/ClaimScrubberWorkbench';
import ImplantTaxonomyExplorer from './components/ImplantTaxonomyExplorer';
import CptImplantMappingMatrix from './components/CptImplantMappingMatrix';
import ImplantVendorMaster from './components/ImplantVendorMaster';
import ImplantProductSkuMaster from './components/ImplantProductSkuMaster';
import VendorComponentMappingMatrix from './components/VendorComponentMappingMatrix';
import FacilityVendorContracts from './components/FacilityVendorContracts';
import FacilityImplantPricing from './components/FacilityImplantPricing';
import SurgeonPreferenceCards from './components/SurgeonPreferenceCards';
import CaseImplantUsage from './components/CaseImplantUsage';
import MedicareRateExplorer from './components/MedicareRateExplorer';
import PayerMasterDirectory from './components/PayerMasterDirectory';
import FinancialDictionaryView from './components/FinancialDictionaryView';
import CaseFinancialLedgerView from './components/CaseFinancialLedgerView';
import CaseCostModelView from './components/CaseCostModelView';
import FacilityFinancialSettingsView from './components/FacilityFinancialSettingsView';
import ContributionMarginEngineView from './components/ContributionMarginEngineView';
import ContributionPerOrHourView from './components/ContributionPerOrHourView';
import FinancialCompletenessView from './components/FinancialCompletenessView';
import CalculationVersioningView from './components/CalculationVersioningView';
import ClaimsModelView from './components/ClaimsModelView';
import Edi837IngestionView from './components/Edi837IngestionView';
import Edi835RemittanceView from './components/Edi835RemittanceView';
import PaymentAdjustmentView from './components/PaymentAdjustmentView';
import CarcRarcModelView from './components/CarcRarcModelView';
import DenialsModelView from './components/DenialsModelView';
import AppealsWorkflowView from './components/AppealsWorkflowView';
import PatientBalancesView from './components/PatientBalancesView';
import ArAgingView from './components/ArAgingView';
import ReconciliationEngineView from './components/ReconciliationEngineView';
import RevenueLeakageView from './components/RevenueLeakageView';
import UnbilledCaseDetectionView from './components/UnbilledCaseDetectionView';
import MissingChargeDetectionView from './components/MissingChargeDetectionView';
import UnderpaymentDetectionView from './components/UnderpaymentDetectionView';
import PaymentVarianceValidationView from './components/PaymentVarianceValidationView';
import RecoveryEvidenceTimelineView from './components/RecoveryEvidenceTimelineView';
import PayerUnderpaymentPatternsView from './components/PayerUnderpaymentPatternsView';
import DenialRecoveryPrioritizationView from './components/DenialRecoveryPrioritizationView';
import MissingSecondaryPaymentView from './components/MissingSecondaryPaymentView';
import PatientArRecoveryView from './components/PatientArRecoveryView';
import ImplantCarveoutDetectionView from './components/ImplantCarveoutDetectionView';
import RevenueOpportunityPriorityView from './components/RevenueOpportunityPriorityView';
import RecoverableRevenueWorkqueueView from './components/RecoverableRevenueWorkqueueView';
import OperatingRoomModelView from './components/OperatingRoomModelView';
import RoomStaffingWindowsView from './components/RoomStaffingWindowsView';
import BlockScheduleModelView from './components/BlockScheduleModelView';
import BlockReleaseEventsView from './components/BlockReleaseEventsView';
import OrUtilizationMetricsView from './components/OrUtilizationMetricsView';
import BlockUtilizationMetricsView from './components/BlockUtilizationMetricsView';
import BookingAccuracyView from './components/BookingAccuracyView';
import TurnoverMetricsView from './components/TurnoverMetricsView';
import DurationPredictionView from './components/DurationPredictionView';
import RecoverableCapacityView from './components/RecoverableCapacityView';
import NextBestCaseView from './components/NextBestCaseView';
import CpSatSchedulerView from './components/CpSatSchedulerView';
import SurgeonIntelligenceView from './components/SurgeonIntelligenceView';
import SurgeonFinancialScorecardView from './components/SurgeonFinancialScorecardView';
import SurgeonImplantVarianceView from './components/SurgeonImplantVarianceView';
import PayerIntelligenceView from './components/PayerIntelligenceView';
import PayerContractPerformanceView from './components/PayerContractPerformanceView';
import CptIntelligenceView from './components/CptIntelligenceView';
import CptEconomicsView from './components/CptEconomicsView';
import CptDenialPaymentView from './components/CptDenialPaymentView';
import VendorCostComparisonView from './components/VendorCostComparisonView';
import AIAnalystView from './components/AIAnalystView';
import AIToolGatewayView from './components/AIToolGatewayView';
import AIPermissionsView from './components/AIPermissionsView';
import AIToolDefinitionsView from './components/AIToolDefinitionsView';
import AIEvidenceCitationsView from './components/AIEvidenceCitationsView';
import AIHallucinationRulesView from './components/AIHallucinationRulesView';
import AIHumanApprovalView from './components/AIHumanApprovalView';
import AIVoiceArchitectureView from './components/AIVoiceArchitectureView';
import AIBenchmarkEvaluationView from './components/AIBenchmarkEvaluationView';
import NextBestFinancialActionView from './components/NextBestFinancialActionView';
import RecommendationPriorityModelView from './components/RecommendationPriorityModelView';
import RecommendationEvidenceView from './components/RecommendationEvidenceView';
import RecommendationApprovalWorkflowView from './components/RecommendationApprovalWorkflowView';
import DecisionLedgerView from './components/DecisionLedgerView';
import RecommendationOutcomeTrackingView from './components/RecommendationOutcomeTrackingView';
import RealizedValueCalculationView from './components/RealizedValueCalculationView';
import ManagementPnlView from './components/ManagementPnlView';
import BudgetVarianceView from './components/BudgetVarianceView';
import RollingForecastView from './components/RollingForecastView';
import CashForecastView from './components/CashForecastView';
import BreakEvenView from './components/BreakEvenView';
import ScenarioModelingView from './components/ScenarioModelingView';
import BoardReportingView from './components/BoardReportingView';
import RoiValueReportView from './components/RoiValueReportView';
import IntegrationFrameworkView from './components/IntegrationFrameworkView';
import ImportValidationView from './components/ImportValidationView';
import ExcelCsvImportView from './components/ExcelCsvImportView';
import SisIntegrationView from './components/SisIntegrationView';
import HstIntegrationView from './components/HstIntegrationView';
import ClearinghouseIntegrationView from './components/ClearinghouseIntegrationView';
import AccountingIntegrationView from './components/AccountingIntegrationView';
import PayrollIntegrationView from './components/PayrollIntegrationView';
import InventoryIntegrationView from './components/InventoryIntegrationView';
import VendorInvoiceImportView from './components/VendorInvoiceImportView';
import DataQualityFrameworkView from './components/DataQualityFrameworkView';
import CaseCompletenessView from './components/CaseCompletenessView';
import DqFinancialCompletenessView from './components/DqFinancialCompletenessView';
import ImportExceptionQueueView from './components/ImportExceptionQueueView';
import DuplicateMatchingRulesView from './components/DuplicateMatchingRulesView';
import SourceProvenanceView from './components/SourceProvenanceView';
import ReportingArchitectureView from './components/ReportingArchitectureView';
import DailyAdminBriefView from './components/DailyAdminBriefView';
import WeeklyRevenueLeakageReportView from './components/WeeklyRevenueLeakageReportView';
import MonthlyCfoReportView from './components/MonthlyCfoReportView';
import ReportCenterView from './components/ReportCenterView';
import { ENV as REPORT_ENV } from './lib/env.js';
import SurgeonScorecardReportView from './components/SurgeonScorecardReportView';
import PayerScorecardReportView from './components/PayerScorecardReportView';
import CptEconomicsReportView from './components/CptEconomicsReportView';
import OrBlockReportView from './components/OrBlockReportView';
import DenialArReportView from './components/DenialArReportView';
import BoardPackageReportView from './components/BoardPackageReportView';
import MasterQaPlanView from './components/MasterQaPlanView';
import GoldenDatasetView from './components/GoldenDatasetView';
import FinancialTestCasesView from './components/FinancialTestCasesView';
import PayerContractTestCasesView from './components/PayerContractTestCasesView';
import RlsTenantIsolationView from './components/RlsTenantIsolationView';
import RcmTestCasesView from './components/RcmTestCasesView';
import ImportTestCasesView from './components/ImportTestCasesView';
import AiTestCasesView from './components/AiTestCasesView';
import SchedulingOptimizerTestsView from './components/SchedulingOptimizerTestsView';
import PerformanceTestPlanView from './components/PerformanceTestPlanView';
import UatPlanView from './components/UatPlanView';
import SecurityTestPlanView from './components/SecurityTestPlanView';
import ReleaseChecklistView from './components/ReleaseChecklistView';
import CustomerOnboardingView from './components/CustomerOnboardingView';
import FacilityConfigurationView from './components/FacilityConfigurationView';
import DataMigrationChecklistView from './components/DataMigrationChecklistView';
import UserRoleSetupView from './components/UserRoleSetupView';
import SupportIncidentView from './components/SupportIncidentView';
import BackupDisasterRecoveryView from './components/BackupDisasterRecoveryView';
import ChangeManagementView from './components/ChangeManagementView';
import CustomerSuccessRoiView from './components/CustomerSuccessRoiView';
import ErrorBoundary from './components/ErrorBoundary';
import ModuleOverviewAnalysisView from './components/ModuleOverviewAnalysisView';
import TermTooltip from './components/TermTooltip';
import MetricCalculationModal from './components/MetricCalculationModal';
import GlobalGlossaryTooltipManager from './components/GlobalGlossaryTooltipManager';
import ExportStatusToast from './components/ExportStatusToast';
import SidebarMenuSearch from './components/SidebarMenuSearch';
import NotificationCenter from './components/NotificationCenter';
import {
  createRealtimeAgentController,
  runFacilityReadinessScan
} from './services/realtimeAgentRunner';
import { createSurgeonScheduleAgent } from './agents/surgeon/SurgeonScheduleAgent';
import { isModuleAnalysisEligible } from './services/moduleAnalysis/index.js';
import {
  buildLiveCaseLedgerAndMargins,
  buildLiveOrAndBlockUtilization
} from './services/liveCaseLogAnalyticsService';
import {
  buildLiveDashboardInsights,
  buildExecutiveSummaryMetricPayload,
  getTabDataTruthBadge,
  buildFilteredSurgeonsDetails,
  buildDynamicCptRows,
  buildDynamicSupplySummary,
  formatCurrency
} from './utils/executiveKpiBreakdowns';
import {
  parseLocalCalendarDate,
  getWeekBucketsForMonth,
  getWeekOfMonth,
  getEffectiveWeekOfMonth,
  getWeekOfMonthRange,
  isDateInFilter,
  formatTimeFilterPeriodLabel,
  getTimeframeDateWindow
} from './utils/timeframeFilter';
import {
  FONT_SCALE_MIN,
  FONT_SCALE_MAX,
  FONT_SCALE_STEP,
  BRIGHTNESS_MIN,
  BRIGHTNESS_MAX,
  BRIGHTNESS_STEP,
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_PREFS_EVENT,
  loadDisplayPreferences,
  saveDisplayPreferences,
  applyDisplayPreferencesToDocument
} from './utils/displayPreferences';
import { rbacService, CANONICAL_ROLES } from './lib/rbacService';
import Swal from 'sweetalert2';
import { useInactivityTimeout } from './hooks/useInactivityTimeout';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import {
  Mic,
  LayoutDashboard,
  Clock,
  Stethoscope,
  TrendingUp,
  Package,
  AlertTriangle,
  Sparkles,
  DollarSign,
  Receipt,
  Settings,
  Sliders,
  CheckCircle,
  Search,
  XCircle,
  UserCheck,
  Users,
  Shield,
  ShieldCheck,
  ClipboardCheck,
  Lock,
  ShieldAlert,
  CalendarDays,
  Bot,
  Activity,
  Sun,
  Moon,
  Brain,
  Upload,
  LogOut,
  User,
  Building2,
  ChevronDown,
  CheckCircle2,
  Layers,
  FileText,
  GitFork,
  ClipboardList,
  Cpu,
  Scale,
  CreditCard,
  BookOpen,
  FileCheck,
  FileCheck2,
  FileSpreadsheet,
  History,
  ArrowRightLeft,
  Award,
  Zap,
  Target,
  Server,
  Workflow,
  Code2,
  Send,
  Landmark,
  Database,
  Calculator
} from 'lucide-react';

// ==========================================
// MTD COMMAND CENTER MOCK DATA
// ==========================================


const _MOCK_CASE_DIST = [
  { name: 'Highly Profitable (>$1,000)', value: 350, percentage: 28, color: 'var(--color-green)' },
  { name: 'Profitable ($200-$1,000)', value: 449, percentage: 36, color: 'var(--color-blue)' },
  { name: 'Break Even ($0-$200)', value: 200, percentage: 16, color: 'var(--color-orange)' },
  { name: 'Unprofitable (<$0)', value: 249, percentage: 20, color: 'var(--color-red)' }
];

const MOCK_SUPPLY_BREAKDOWN = [
  { name: 'Implants', value: 129185, percentage: 39, color: 'var(--color-blue)' },
  { name: 'Medical Supplies', value: 92145, percentage: 28, color: 'var(--color-green)' },
  { name: 'Pharmaceuticals', value: 49420, percentage: 15, color: '#0284c7' },
  { name: 'Sutures & Disposables', value: 32970, percentage: 10, color: 'var(--color-teal, #0d9488)' },
  { name: 'Other', value: 26985, percentage: 8, color: 'var(--color-red)' }
];

const _MOCK_PROFITABILITY_SUMMARY = [
  { location: 'Main ASC', cases: 856, rev: 1102450, cost: 1000936, margin: 101514, marginPct: 9.2, util: 64.2, profUtil: 52.1, revHour: 1145, marginHour: 214, trend: 'up' },
  { location: 'South ASC', cases: 392, rev: 482750, cost: 446210, margin: 36540, marginPct: 7.6, util: 58.7, profUtil: 48.3, revHour: 1028, marginHour: 178, trend: 'up' },
  { location: 'West ASC', cases: 286, rev: 312890, cost: 287680, margin: 25210, marginPct: 8.1, util: 61.3, profUtil: 50.2, revHour: 1056, marginHour: 192, trend: 'up' }
];

// Legacy Timeline data (for Schedule Optimizer subtabs)
const INITIAL_SURGERIES = [
  { id: 1, date: '2026-02-24', or: 'OR 1', label: 'Total Knee', doctor: 'Dr. Malinoski', start: '7:30 AM', end: '9:30 AM', startMin: 450, endMin: 570, marginType: 'high', code: '27130', revenue: 22125, supplies: 4800, implants: 6200, labor: 1800, roomCost: 1360, margin: 7965 },
  { id: 2, date: '2026-02-24', or: 'OR 1', label: 'Shoulder Arthroscopy', doctor: 'Dr. Jones', start: '10:00 AM', end: '11:30 AM', startMin: 600, endMin: 690, marginType: 'med', code: '29824', revenue: 11230, supplies: 2400, implants: 2800, labor: 1350, roomCost: 2480, margin: 4200 },
  { id: 3, date: '2026-02-24', or: 'OR 1', label: 'Hip Replacement', doctor: 'Dr. Bonett', start: '12:30 PM', end: '3:00 PM', startMin: 750, endMin: 900, marginType: 'high', code: '27132', revenue: 25400, supplies: 5100, implants: 7500, labor: 2250, roomCost: 3100, margin: 7450 },
  { id: 4, date: '2026-02-24', or: 'OR 1', label: 'Block', doctor: 'System Block', start: '3:30 PM', end: '5:00 PM', startMin: 930, endMin: 1020, marginType: 'blocked' },

  { id: 5, date: '2026-02-24', or: 'OR 2', label: 'Cataract', doctor: 'Dr. Gardner', start: '7:00 AM', end: '8:00 AM', startMin: 420, endMin: 480, marginType: 'med', code: '66984', revenue: 4550, supplies: 950, implants: 1100, labor: 900, roomCost: 800, margin: 800 },
  { id: 6, date: '2026-02-24', or: 'OR 2', label: 'Cataract', doctor: 'Dr. Gardner', start: '8:30 AM', end: '9:30 AM', startMin: 510, endMin: 570, marginType: 'med', code: '66984', revenue: 4550, supplies: 950, implants: 1100, labor: 900, roomCost: 800, margin: 800 },
  { id: 7, date: '2026-02-24', or: 'OR 2', label: 'Cataract', doctor: 'Dr. Gardner', start: '10:00 AM', end: '11:00 AM', startMin: 600, endMin: 660, marginType: 'high', code: '27447', revenue: 9105, supplies: 1450, implants: 1600, labor: 900, roomCost: 2450, margin: 4910 },
  { id: 8, date: '2026-02-24', or: 'OR 2', label: 'Cataract', doctor: 'Dr. Gardner', start: '11:30 AM', end: '12:30 PM', startMin: 690, endMin: 750, marginType: 'low', code: '66984', revenue: 4550, supplies: 1550, implants: 1100, labor: 900, roomCost: 800, margin: 200 },
  { id: 9, date: '2026-02-24', or: 'OR 2', label: 'Cataract', doctor: 'Dr. Walsh', start: '1:00 PM', end: '2:00 PM', startMin: 780, endMin: 840, marginType: 'med', code: '66984', revenue: 4550, supplies: 950, implants: 1100, labor: 900, roomCost: 800, margin: 800 },
  { id: 10, date: '2026-02-24', or: 'OR 2', label: 'Block', doctor: 'System Block', start: '2:30 PM', end: '5:00 PM', startMin: 870, endMin: 1020, marginType: 'blocked' },

  { id: 11, date: '2026-02-24', or: 'OR 3', label: 'Hernia Repair', doctor: 'Dr. Walsh', start: '7:15 AM', end: '8:45 AM', startMin: 435, endMin: 525, marginType: 'high', code: '49505', revenue: 10200, supplies: 1200, implants: 1800, labor: 1350, roomCost: 2100, margin: 3750 },
  { id: 12, date: '2026-02-24', or: 'OR 3', label: 'Gallbladder', doctor: 'Dr. Walsh', start: '9:15 AM', end: '10:45 AM', startMin: 555, endMin: 645, marginType: 'med', code: '23430', revenue: 8732, supplies: 1900, implants: 1100, labor: 1350, roomCost: 2450, margin: 3450 },
  { id: 13, date: '2026-02-24', or: 'OR 3', label: 'Hernia Repair', doctor: 'Dr. Walsh', start: '11:15 AM', end: '12:45 PM', startMin: 675, endMin: 765, marginType: 'med', code: '49505', revenue: 10200, supplies: 2100, implants: 1800, labor: 1350, roomCost: 2100, margin: 2850 },
  { id: 14, date: '2026-02-24', or: 'OR 3', label: 'Appendectomy', doctor: 'Dr. Walsh', start: '1:15 PM', end: '2:45 PM', startMin: 795, endMin: 885, marginType: 'med', code: '44970', revenue: 12400, supplies: 2200, implants: 2500, labor: 1350, roomCost: 3100, margin: 3250 },
  { id: 15, date: '2026-02-24', or: 'OR 3', label: 'Block', doctor: 'System Block', start: '3:15 PM', end: '5:00 PM', startMin: 915, endMin: 1020, marginType: 'blocked' },

  { id: 16, date: '2026-02-24', or: 'OR 4', label: 'Block', doctor: 'System Block', start: '7:00 AM', end: '10:00 AM', startMin: 420, endMin: 600, marginType: 'blocked' },
  { id: 17, date: '2026-02-24', or: 'OR 4', label: 'Spine Fusion', doctor: 'Dr. Bonett', start: '10:30 AM', end: '1:30 PM', startMin: 630, endMin: 810, marginType: 'high', code: '22612', revenue: 42800, supplies: 7500, implants: 18500, labor: 2700, roomCost: 4500, margin: 9600 },
  { id: 18, date: '2026-02-24', or: 'OR 4', label: 'Block', doctor: 'System Block', start: '2:00 PM', end: '5:00 PM', startMin: 840, endMin: 1020, marginType: 'blocked' },
  { id: 19, date: '2026-02-24', or: 'OR 5', label: 'Knee Scope', doctor: 'Dr. Malinoski', start: '7:30 AM', end: '8:30 AM', startMin: 450, endMin: 510, marginType: 'high', code: '29827', revenue: 12842, supplies: 3400, implants: 1819, labor: 900, roomCost: 900, margin: 5823 },
  { id: 20, date: '2026-02-24', or: 'OR 5', label: 'Knee Scope', doctor: 'Dr. Malinoski', start: '9:00 AM', end: '10:00 AM', startMin: 540, endMin: 600, marginType: 'high', code: '29827', revenue: 12842, supplies: 3400, implants: 1819, labor: 900, roomCost: 900, margin: 5823 },
  { id: 21, date: '2026-02-24', or: 'OR 5', label: 'Knee Scope', doctor: 'Dr. Malinoski', start: '10:30 AM', end: '11:30 AM', startMin: 630, endMin: 690, marginType: 'high', code: '29827', revenue: 12842, supplies: 3400, implants: 1819, labor: 900, roomCost: 900, margin: 5823 },
  { id: 22, date: '2026-02-24', or: 'OR 5', label: 'Knee Scope', doctor: 'Dr. Malinoski', start: '12:00 PM', end: '1:00 PM', startMin: 720, endMin: 780, marginType: 'high', code: '29827', revenue: 12842, supplies: 3400, implants: 1819, labor: 900, roomCost: 900, margin: 5823 },
  { id: 23, date: '2026-02-24', or: 'OR 5', label: 'Block', doctor: 'System Block', start: '1:30 PM', end: '5:00 PM', startMin: 810, endMin: 1020, marginType: 'blocked' },

  { id: 24, date: '2026-02-24', or: 'OR 6', label: 'Block / Unavailable', doctor: 'Maintenance', start: '7:00 AM', end: '5:00 PM', startMin: 420, endMin: 1020, marginType: 'blocked' }
];

const _WAITLIST_CASES = [
  { id: 101, code: '29827', desc: 'Knee Scope / Arthroscopy', surgeon: 'Dr. Malinoski Kelly', duration: 60, rev: 12842, supplies: 3400, implants: 1819, labor: 900, room: 900, margin: 5823 },
  { id: 102, code: '27447', desc: 'Total Knee Joint Repair', surgeon: 'Dr. Gardner Paul', duration: 90, rev: 21105, supplies: 4500, implants: 6000, labor: 1350, room: 1350, margin: 7905 },
  { id: 103, code: '63030', desc: 'Carpal Tunnel Release', surgeon: 'Dr. Bonett Andrew', duration: 45, rev: 3420, supplies: 850, implants: 0, labor: 675, room: 675, margin: 1220 }
];

const _PREFERENCE_CARDS = [
  {
    procedure: 'Knee Arthroscopy (CPT 29827)',
    standardCost: 1200,
    items: [
      { name: 'Knee Pack', qty: 1, cost: 120 },
      { name: 'Arthroscopic Blade', qty: 1, cost: 85 },
      { name: 'Disposable Cannula Set', qty: 1, cost: 145 },
      { name: 'Sutures & Anchors', qty: 2, cost: 450 },
      { name: 'Irrigation Fluid (3L)', qty: 4, cost: 80 },
      { name: 'Miscellaneous Drapes/Gowns', qty: 1, cost: 320 }
    ],
    surgeons: [
      { name: 'Dr. Malinoski Kelly', actualCost: 1450, variance: 20.8, supplyItems: 8 },
      { name: 'Dr. Bonett Andrew', actualCost: 1180, variance: -1.7, supplyItems: 5 },
      { name: 'Dr. Walsh Mark', actualCost: 1620, variance: 35.0, supplyItems: 10 }
    ]
  }
];

const MOCK_PATIENTS = [
  {
    id: 1,
    name: "GARON, SUZANNE",
    dob: "1960-11-15",
    mrn: "2034",
    phone: "2397784568",
    email: "suzimail@me.com",
    address: "7793 Hawthorne Drive #2904",
    insurance_provider: "UnitedHealthcare",
    insurance_policy_number: "UHC-2034091",
    gender: "Female"
  },
  {
    id: 2,
    name: "SMITH, JOHNATHAN",
    dob: "1975-04-22",
    mrn: "1052",
    phone: "3125550198",
    email: "jsmith75@outlook.com",
    address: "415 Pine Street",
    insurance_provider: "Blue Cross Blue Shield",
    insurance_policy_number: "BCBS-8839201",
    gender: "Male"
  },
  {
    id: 3,
    name: "RODRIGUEZ, MARIA",
    dob: "1988-09-02",
    mrn: "4491",
    phone: "7185558392",
    email: "m.rodriguez@gmail.com",
    address: "882 Broadway Apt 4B",
    insurance_provider: "Aetna",
    insurance_policy_number: "AET-3301928",
    gender: "Female"
  },
  {
    id: 4,
    name: "DAVIS, ROBERT",
    dob: "1952-12-30",
    mrn: "3029",
    phone: "4155552093",
    email: "robbied@sbcglobal.net",
    address: "1225 Oak Lane",
    insurance_provider: "Cigna",
    insurance_policy_number: "CIG-9041283",
    gender: "Male"
  }
];

// ==========================================
// COMPONENT: SURGEON PROFILE PAGE
// ==========================================
function SurgeonProfilePage({ surgeonName, onBack, activeProfileTab, setActiveProfileTab, surgeonsDetails }) {
  const surg = surgeonsDetails[surgeonName];
  if (!surg) {
    return (
      <div className="dashboard-card" style={{ padding: '24px', textAlign: 'center' }}>
        <h3>Surgeon profile data not found.</h3>
        <button className="btn-header" onClick={onBack} style={{ marginTop: '12px' }}>Go Back</button>
      </div>
    );
  }

  const activeSurgeonProfiles = Object.values(surgeonsDetails || {}).filter(s => (s?.metrics?.cases || 0) > 0);
  const facAvgDur = activeSurgeonProfiles.length > 0
    ? Math.round(activeSurgeonProfiles.reduce((acc, s) => acc + Number(s.metrics?.avgDuration || 0), 0) / activeSurgeonProfiles.length)
    : (surg.metrics.avgDuration || 0);
  const facAvgTurn = activeSurgeonProfiles.length > 0
    ? Math.round(activeSurgeonProfiles.reduce((acc, s) => acc + Number(s.metrics?.avgTurnover || 0), 0) / activeSurgeonProfiles.length)
    : (surg.metrics.avgTurnover || 0);
  const facAvgUtil = activeSurgeonProfiles.length > 0
    ? Number((activeSurgeonProfiles.reduce((acc, s) => acc + Number(s.metrics?.utilization || 0), 0) / activeSurgeonProfiles.length).toFixed(1))
    : (surg.metrics.utilization || 0);

  return (
    <div className="surgeon-profile-page" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Back link */}
      <div>
        <button
          onClick={onBack}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--color-blue)',
            cursor: 'pointer',
            fontSize: '0.9rem',
            fontWeight: '600',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '0'
          }}
        >
          ← Back to Surgeon Performance
        </button>
      </div>

      {/* Header Info Card */}
      <div className="surgeon-profile-header-card">
        <div className="surgeon-profile-identity">
          <div style={{
            width: '80px',
            height: '80px',
            borderRadius: '12px',
            backgroundImage: `url(${surg.avatar})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            border: '2px solid var(--border-color)',
            flexShrink: 0
          }}></div>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--color-blue)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{surg.specialty}</span>
            <h2 style={{ fontSize: '1.25rem', color: 'var(--text-primary)', fontWeight: '700', margin: '2px 0 4px 0' }}>{surg.name}</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="status-badge active" style={{ fontSize: '0.65rem', backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--color-green)', padding: '2px 8px', borderRadius: '12px', fontWeight: '600' }}>{surg.status}</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>NPI: {surg.npi}</span>
            </div>
          </div>
        </div>

        {/* Small KPIs right side */}
        <div className="surgeon-profile-kpi-row">
          <div className="profile-mini-kpi" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>Cases Done</span>
            <span style={{ fontSize: '1.4rem', fontWeight: '700', color: 'var(--text-primary)' }}>{surg.metrics.cases}</span>
            <span style={{ fontSize: '0.65rem', color: 'var(--color-green)', fontWeight: '600' }}>Active DB caseload</span>
          </div>

          <div className="profile-mini-kpi" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>Avg Turnover</span>
            <span style={{ fontSize: '1.4rem', fontWeight: '700', color: surg.metrics.avgTurnover > 25 ? 'var(--color-orange)' : 'var(--color-green)' }}>{surg.metrics.avgTurnover} mins</span>
            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>vs target 25m</span>
          </div>

          <div className="profile-mini-kpi" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>Net Margin</span>
            <span style={{ fontSize: '1.4rem', fontWeight: '700', color: 'var(--color-green)' }}>${surg.metrics.netMargin.toLocaleString()}</span>
            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>Avg ${surg.metrics.avgMargin}/case</span>
          </div>
        </div>
      </div>

      {/* Inner tabs horizontal menu */}
      <div className="subtabs-menu" style={{ marginBottom: '0' }}>
        <button className={`subtab-item ${activeProfileTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveProfileTab('overview')}>Overview</button>
        <button className={`subtab-item ${activeProfileTab === 'financials' ? 'active' : ''}`} onClick={() => setActiveProfileTab('financials')}>Financials &amp; CPTs</button>
        <button className={`subtab-item ${activeProfileTab === 'payer' ? 'active' : ''}`} onClick={() => setActiveProfileTab('payer')}>Payer Mix</button>
        <button className={`subtab-item ${activeProfileTab === 'schedule' ? 'active' : ''}`} onClick={() => setActiveProfileTab('schedule')}>OR Blocks &amp; Cancellations</button>
        <button className={`subtab-item ${activeProfileTab === 'ai' ? 'active' : ''}`} onClick={() => setActiveProfileTab('ai')}>AI Recommendations ({surg.aiInsights.length})</button>
      </div>

      {/* Profile Page Tab Content */}
      <div className="profile-tab-content" style={{ marginTop: '10px' }}>

        {/* ==========================================
            SUB-TAB: OVERVIEW
            ========================================== */}
        {activeProfileTab === 'overview' && (
          <div className="dashboard-grid split-grid-12-08">

            {/* Historical trend chart */}
            <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="card-header">
                <h3 className="card-title">Cases &amp; Margin Trend (Jan - Dec)</h3>
              </div>
              <div style={{ width: '100%', height: '260px', minHeight: '260px', minWidth: 0, marginTop: '10px' }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
                  <LineChart data={surg.caseHistory} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                    <XAxis dataKey="name" stroke="#5e6c84" fontSize={10} tickLine={false} />
                    <YAxis yAxisId="left" stroke="var(--color-blue)" fontSize={10} tickLine={false} />
                    <YAxis yAxisId="right" orientation="right" stroke="var(--color-green)" fontSize={10} tickLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontSize: '11px', color: 'var(--text-primary)' }} />
                    <Legend />
                    <Line yAxisId="left" type="monotone" dataKey="cases" stroke="var(--color-blue)" strokeWidth={2.5} name="Cases Done" dot={{ r: 4 }} />
                    <Line yAxisId="right" type="monotone" dataKey="margin" stroke="var(--color-green)" strokeWidth={2.5} name="Net Margin ($)" dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Operational Benchmarks */}
            <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card-header">
                <h3 className="card-title">Operational Efficiency Benchmarks</h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Benchmark 1 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Avg Procedure Duration</span>
                    <span style={{ fontWeight: '600' }}>{surg.metrics.avgDuration} mins <span style={{ color: surg.metrics.avgDuration > facAvgDur ? 'var(--color-red)' : 'var(--color-green)', fontSize: '0.75rem' }}>({surg.metrics.avgDuration > facAvgDur ? '+' : ''}{surg.metrics.avgDuration - facAvgDur}m vs facility avg {facAvgDur}m)</span></span>
                  </div>
                  <div style={{ height: '8px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden', position: 'relative' }}>
                    <div style={{ height: '100%', width: `${Math.min(100, (surg.metrics.avgDuration / 120) * 100)}%`, backgroundColor: surg.metrics.avgDuration > facAvgDur ? 'var(--color-orange)' : 'var(--color-green)' }} />
                    <div style={{ position: 'absolute', left: `${Math.min(100, (facAvgDur / 120) * 100)}%`, top: '0', bottom: '0', width: '2px', backgroundColor: '#fff', opacity: '0.6' }} title="Facility Average" />
                  </div>
                </div>

                {/* Benchmark 2 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Avg Room Turnover Time</span>
                    <span style={{ fontWeight: '600' }}>{surg.metrics.avgTurnover} mins <span style={{ color: surg.metrics.avgTurnover > facAvgTurn ? 'var(--color-red)' : 'var(--color-green)', fontSize: '0.75rem' }}>({surg.metrics.avgTurnover > facAvgTurn ? '+' : ''}{surg.metrics.avgTurnover - facAvgTurn}m vs facility avg {facAvgTurn}m)</span></span>
                  </div>
                  <div style={{ height: '8px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden', position: 'relative' }}>
                    <div style={{ height: '100%', width: `${Math.min(100, (surg.metrics.avgTurnover / 45) * 100)}%`, backgroundColor: surg.metrics.avgTurnover > facAvgTurn ? 'var(--color-red)' : 'var(--color-green)' }} />
                    <div style={{ position: 'absolute', left: `${Math.min(100, (facAvgTurn / 45) * 100)}%`, top: '0', bottom: '0', width: '2px', backgroundColor: '#fff', opacity: '0.6' }} title="Facility Average" />
                  </div>
                </div>

                {/* Benchmark 3 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>On-Time Case Start Rate</span>
                    <span style={{ fontWeight: '600' }}>{surg.metrics.onTimeStart}% <span style={{ color: surg.metrics.onTimeStart >= 88 ? 'var(--color-green)' : 'var(--color-red)', fontSize: '0.75rem' }}>(Target: 88%)</span></span>
                  </div>
                  <div style={{ height: '8px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden', position: 'relative' }}>
                    <div style={{ height: '100%', width: `${surg.metrics.onTimeStart}%`, backgroundColor: surg.metrics.onTimeStart >= 88 ? 'var(--color-green)' : 'var(--color-orange)' }} />
                  </div>
                </div>

                {/* Benchmark 4 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>OR Block Utilization Rate</span>
                    <span style={{ fontWeight: '600' }}>{surg.metrics.utilization}% <span style={{ color: surg.metrics.utilization >= 70 ? 'var(--color-green)' : 'var(--color-orange)', fontSize: '0.75rem' }}>(Facility avg: {facAvgUtil}%)</span></span>
                  </div>
                  <div style={{ height: '8px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden', position: 'relative' }}>
                    <div style={{ height: '100%', width: `${surg.metrics.utilization}%`, backgroundColor: 'var(--color-blue)' }} />
                  </div>
                </div>
              </div>

              <div style={{ backgroundColor: 'rgba(59,130,246,0.04)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px', fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 'auto' }}>
                <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Operational Summary:</span> Dr. {surg.name.split(' ').pop()} ranks in the **top 10%** for on-time starts. However, turnover overrides represent {surg.metrics.avgTurnover > 20 ? 'a secondary operational hazard' : 'optimal standards, beating facility averages by ' + (24 - surg.metrics.avgTurnover) + ' minutes'}.
              </div>
            </div>

          </div>
        )}

        {/* ==========================================
            SUB-TAB: FINANCIALS & CPTS
            ========================================== */}
        {activeProfileTab === 'financials' && (
          <div className="dashboard-grid split-grid-08-12">

            {/* Financial Ledger card */}
            <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="card-header">
                <h3 className="card-title">Actual Case Financial Ledger</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.8rem', padding: '10px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Total Case Revenue</span>
                  <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>${Number(surg.metrics.totalRevenue || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Surgical Supplies &amp; Meds</span>
                  <span style={{ color: 'var(--color-red)' }}>-${Number(surg.metrics.actualSupplies || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Implant Expenditures</span>
                  <span style={{ color: 'var(--color-red)' }}>-${Number(surg.metrics.actualImplants || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Direct Labor Allocation</span>
                  <span style={{ color: 'var(--color-red)' }}>-${Number(surg.metrics.actualLabor || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>OR Room Cost Allocation</span>
                  <span style={{ color: 'var(--color-red)' }}>-${Number(surg.metrics.actualRoomCost || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px', fontSize: '0.9rem', fontWeight: '700' }}>
                  <span style={{ color: 'var(--text-primary)' }}>Net Contribution Margin</span>
                  <span style={{ color: 'var(--color-green)' }}>+${Number(surg.metrics.netMargin || 0).toLocaleString()}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  <span>Contribution Margin %</span>
                  <span>{surg.metrics.totalRevenue > 0 ? Math.round((surg.metrics.netMargin / surg.metrics.totalRevenue) * 100) : 0}%</span>
                </div>
              </div>
            </div>

            {/* CPT Codes Split Table */}
            <div className="dashboard-card">
              <div className="card-header">
                <h3 className="card-title">Profitability by CPT Code</h3>
              </div>
              <div className="custom-table-container" style={{ marginTop: '10px' }}>
                <table className="custom-table" style={{ fontSize: '0.75rem' }}>
                  <thead>
                    <tr>
                      <th>CPT Code</th>
                      <th>Description</th>
                      <th>Cases</th>
                      <th>Avg Duration</th>
                      <th>Contrib. Margin</th>
                      <th>Avg Margin / Case</th>
                    </tr>
                  </thead>
                  <tbody>
                    {surg.cptBreakdown.map(c => (
                      <tr key={c.code}>
                        <td style={{ fontWeight: '700' }}>{c.code}</td>
                        <td>{c.desc}</td>
                        <td>{c.cases}</td>
                        <td>{c.avgTime} mins</td>
                        <td style={{ color: 'var(--color-green)', fontWeight: '600' }}>${c.margin.toLocaleString()}</td>
                        <td style={{ fontWeight: '600' }}>${Math.round(c.margin / c.cases).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ==========================================
            SUB-TAB: PAYER MIX
            ========================================== */}
        {activeProfileTab === 'payer' && (
          <div className="dashboard-grid split-grid-09-11">

            {/* Payer Pie Chart */}
            <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div className="card-header" style={{ width: '100%' }}>
                <h3 className="card-title">Payer Mix Case Share</h3>
              </div>
              <div style={{ position: 'relative', width: '100%', height: '160px', minHeight: '160px', minWidth: 0, marginTop: '10px' }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={150}>
                  <PieChart>
                    <Pie
                      data={surg.payerMix}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={65}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {surg.payerMix.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.2rem', fontWeight: '700', color: 'var(--text-primary)' }}>{surg.metrics.cases}</div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-secondary)' }}>Cases</div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', marginTop: '12px' }}>
                {surg.payerMix.map(item => (
                  <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: item.color }} />
                    <span style={{ color: 'var(--text-secondary)' }}>{item.name} ({Math.round(item.value / surg.metrics.cases * 100)}%)</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Payer Profitability Table */}
            <div className="dashboard-card">
              <div className="card-header">
                <h3 className="card-title">Payer Contribution Analysis</h3>
              </div>
              <div className="custom-table-container" style={{ marginTop: '10px' }}>
                <table className="custom-table" style={{ fontSize: '0.75rem' }}>
                  <thead>
                    <tr>
                      <th>Payer Group</th>
                      <th>Cases</th>
                      <th>Estimated Revenue</th>
                      <th>Net Margin</th>
                      <th>Avg Margin %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {surg.payerMix.map(p => (
                      <tr key={p.name}>
                        <td style={{ fontWeight: '600' }}>{p.name}</td>
                        <td>{p.value}</td>
                        <td>${p.revenue.toLocaleString()}</td>
                        <td style={{ color: 'var(--color-green)', fontWeight: '600' }}>${p.margin.toLocaleString()}</td>
                        <td style={{ fontWeight: '600' }}>{p.revenue > 0 ? Math.round((p.margin / p.revenue) * 100) : 0}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ==========================================
            SUB-TAB: OR BLOCKS & CANCELLATIONS
            ========================================== */}
        {activeProfileTab === 'schedule' && (
          <div className="dashboard-grid split-grid-09-11">

            {/* Block utilization */}
            <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card-header">
                <h3 className="card-title">OR Time &amp; Block Utilization</h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Estimated Block Capacity</span>
                  <span style={{ fontWeight: '600' }}>{surg.metrics.allocatedBlockHours || 0} hours</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Actual OR Time Used</span>
                  <span style={{ fontWeight: '600', color: 'var(--color-green)' }}>{surg.metrics.actualOrHours || 0} hours</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Unutilized Block Hours</span>
                  <span style={{ fontWeight: '600', color: 'var(--color-red)' }}>{surg.metrics.unusedBlockHours || 0} hours</span>
                </div>

                <div style={{ height: '14px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '7px', overflow: 'hidden', display: 'flex', marginTop: '10px' }}>
                  <div style={{ height: '100%', width: `${surg.metrics.utilization || 0}%`, backgroundColor: 'var(--color-blue)' }} title={`OR Time Used (${surg.metrics.utilization || 0}%)`} />
                  <div style={{ height: '100%', width: `${Math.max(0, 100 - (surg.metrics.utilization || 0))}%`, backgroundColor: 'var(--color-red)' }} title={`Unutilized (${Math.max(0, 100 - (surg.metrics.utilization || 0))}%)`} />
                </div>

                <div style={{ display: 'flex', gap: '12px', fontSize: '0.7rem', marginTop: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'var(--color-blue)' }} />
                    <span>Used ({surg.metrics.utilization || 0}%)</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'var(--color-red)' }} />
                    <span>Unutilized ({Math.max(0, 100 - (surg.metrics.utilization || 0))}%)</span>
                  </div>
                </div>
              </div>

              <div style={{ backgroundColor: 'rgba(59, 130, 246, 0.05)', border: '1px dashed var(--color-blue)', borderRadius: '6px', padding: '12px', fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 'auto' }}>
                <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Live Schedule Summary:</span> {surg.metrics.cases} active cases totaling {surg.metrics.actualOrHours || 0} OR hours and {surg.recentCancellations.length} cancelled case(s) in DB.
              </div>
            </div>

            {/* Cancellations Log */}
            <div className="dashboard-card">
              <div className="card-header">
                <h3 className="card-title">Cancellations & Lost Margin</h3>
              </div>
              <div className="custom-table-container" style={{ marginTop: '10px' }}>
                <table className="custom-table" style={{ fontSize: '0.75rem' }}>
                  <thead>
                    <tr>
                      <th>Cancellation Date</th>
                      <th>Scheduled CPT</th>
                      <th>Primary Reason</th>
                      <th>Lost Contribution Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {surg.recentCancellations.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '36px 0' }}>No cancellations recorded for Dr. {surg.name.split(' ').pop()} this month.</td>
                      </tr>
                    ) : surg.recentCancellations.map((c, idx) => (
                      <tr key={idx}>
                        <td>{c.date}</td>
                        <td style={{ fontWeight: '600' }}>{c.procedure}</td>
                        <td style={{ color: 'var(--color-orange)' }}>{c.reason}</td>
                        <td style={{ color: 'var(--color-red)', fontWeight: '600' }}>-${c.loss.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* ==========================================
            SUB-TAB: AI INSIGHTS
            ========================================== */}
        {activeProfileTab === 'ai' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3 style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>Prescriptive Practice Recommendations</h3>

            {surg.aiInsights.map((insight, _idx) => (
              <div
                key={insight.id}
                style={{
                  display: 'flex',
                  gap: '16px',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-color)',
                  borderLeft: `4px solid ${insight.type === 'high' ? 'var(--color-red)' : 'var(--color-blue)'}`,
                  borderRadius: '6px',
                  padding: '16px'
                }}
              >
                <div style={{ fontSize: '1.5rem' }}>{insight.icon}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: '1' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: '0.9rem' }}>{insight.title}</span>
                    <span style={{ fontSize: '0.6rem', padding: '1px 6px', borderRadius: '3px', fontWeight: '700', textTransform: 'uppercase', backgroundColor: insight.type === 'high' ? 'rgba(239,68,68,0.15)' : 'rgba(59,130,246,0.15)', color: insight.type === 'high' ? 'var(--color-red)' : 'var(--color-blue)' }}>{insight.type} priority</span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0' }}>{insight.desc}</p>
                </div>
                <button
                  className="btn-header btn-primary"
                  style={{ alignSelf: 'center', padding: '4px 12px', fontSize: '0.75rem' }}
                  onClick={() => alert(`Recommendation applied: ${insight.title}`)}
                >
                  Apply Recommendation
                </button>
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}

const _MOCK_SPECIALTY_DIST = [
  { name: 'Orthopedics', value: 580, percentage: 38, revenue: 1102450, margin: 468450, color: 'var(--color-blue)' },
  { name: 'Ophthalmology', value: 450, percentage: 29, revenue: 327780, margin: 215630, color: 'var(--color-green)' },
  { name: 'Spine Surgery', value: 180, percentage: 12, revenue: 531200, margin: 157850, color: '#0d9488' },
  { name: 'General Surgery', value: 240, percentage: 16, revenue: 418300, margin: 142910, color: 'var(--color-orange)' },
  { name: 'Gynecology', value: 84, percentage: 5, revenue: 141020, margin: 85230, color: 'var(--color-sky, #0284c7)' }
];


const _MOCK_FACILITY_COMPARATIVE = [
  { name: 'Main ASC', cases: 856, util: 64.2, profitUtil: 52.1, revenue: 1102450, directCost: 1000936, netMargin: 101514, cancellations: 6 },
  { name: 'South ASC', cases: 392, util: 58.7, profitUtil: 48.3, revenue: 482750, directCost: 446210, netMargin: 36540, cancellations: 4 },
  { name: 'West ASC', cases: 286, util: 61.3, profitUtil: 50.2, revenue: 312890, directCost: 287680, netMargin: 25210, cancellations: 2 }
];

const MOCK_OR_ROOT_CAUSES_PIE = [
  { name: 'Late Starts', value: 32, percentage: 32, color: 'var(--color-blue)' },
  { name: 'Turnovers', value: 26, percentage: 26, color: 'var(--color-red)' },
  { name: 'Spacing Gaps', value: 22, percentage: 22, color: 'var(--color-green)' },
  { name: 'Unfilled Blocks', value: 20, percentage: 20, color: 'var(--color-orange)' }
];

const MOCK_OR_BLOCK_ALLOC_PIE = [
  { name: 'Utilized Blocks', value: 68, percentage: 68, color: 'var(--color-green)' },
  { name: 'Released Blocks', value: 18, percentage: 18, color: 'var(--color-blue)' },
  { name: 'Wasted Blocks', value: 14, percentage: 14, color: 'var(--color-red)' }
];

const MOCK_OR_TURNOVER_EFF_PIE = [
  { name: 'Optimal (<20m)', value: 55, percentage: 55, color: 'var(--color-green)' },
  { name: 'Standard (20-30m)', value: 30, percentage: 30, color: 'var(--color-blue)' },
  { name: 'Excessive (>30m)', value: 15, percentage: 15, color: 'var(--color-red)' }
];
const CustomDateInput = React.forwardRef(({ value, onClick, weekBadge }, ref) => (
  <button
    type="button"
    onClick={onClick}
    ref={ref}
    aria-label={weekBadge ? `Selected date ${value}, ${weekBadge}` : `Selected date ${value}`}
    style={{
      display: 'flex',
      alignItems: 'center',
      background: 'none',
      border: 'none',
      outline: 'none',
      color: 'var(--text-primary)',
      cursor: 'pointer',
      fontSize: 'inherit',
      fontWeight: 'inherit',
      padding: 0
    }}
  >
    <span style={{ marginRight: '10px' }}>{weekBadge ? `${value} · ${weekBadge}` : value}</span>
    <CalendarDays size={16} />
  </button>
));
CustomDateInput.displayName = 'CustomDateInput';

export default function App() {
  const [authUser, setAuthUser] = useState(() => db.getSession());
  const userRole = rbacService.normalizeRole(authUser?.role);
  const isSuperAdmin = userRole === 'super_admin';
  const canViewPHI = ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager', 'scheduler', 'surgeon', 'biller', 'coder'].includes(userRole);

  // Phase 25: Secure Session Logout & Storage Purge
  const handleLogout = React.useCallback((reason = 'USER_INITIATED') => {
    if (authUser) {
      db.logAuditEvent({
        action: 'LOGOUT',
        table_name: 'facility_memberships',
        record_id: authUser?.id ? String(authUser.id) : 'session',
        source: reason === 'INACTIVITY_TIMEOUT' ? 'SYSTEM' : 'UI',
        change_reason: reason === 'INACTIVITY_TIMEOUT'
          ? 'Automatic session termination due to 15-minute inactivity (HIPAA § 164.312(a)(2)(iii))'
          : 'User initiated secure session sign-out'
      }).catch(() => { });
    }
    db.clearSession();
    try {
      localStorage.removeItem('caseLogSchedulerState');
    } catch {
      // ignore
    }
    setAuthUser(null);
  }, [authUser]);

  // Phase 25: HIPAA § 164.312(a)(2)(iii) Inactivity Auto-Logoff Handler
  const handleSessionTimeout = React.useCallback(() => {
    handleLogout('INACTIVITY_TIMEOUT');
    Swal.fire({
      title: 'Session Expired',
      text: 'In compliance with HIPAA Technical Safeguards (45 CFR § 164.312), your session was automatically logged out due to 15 minutes of inactivity to protect patient records.',
      icon: 'info',
      background: 'var(--bg-card)',
      color: 'var(--text-primary)'
    });
  }, [handleLogout]);

  const { showWarning: showInactivityWarning, remainingSeconds: inactivitySeconds, resetTimer: resetInactivityTimer } = useInactivityTimeout({
    timeoutMs: 15 * 60 * 1000,
    warningMs: 60 * 1000,
    onTimeout: handleSessionTimeout,
    enabled: Boolean(authUser)
  });

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = React.useRef(null);

  const getInitials = (nameStr) => {
    if (!nameStr) return 'AD';
    const parts = nameStr.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return nameStr.slice(0, 2).toUpperCase();
  };

  const [facilities, setFacilities] = useState(DEFAULT_FACILITIES);
  const [activeFacility, setActiveFacility] = useState(() => db.getActiveFacility());
  const [facilityDropdownOpen, setFacilityDropdownOpen] = useState(false);
  const facilityMenuRef = React.useRef(null);
  const sidebarNavRef = React.useRef(null);
  const [lastSisSyncReceipt, setLastSisSyncReceipt] = useState(null);

  useEffect(() => {
    async function loadFacilities() {
      if (!authUser) return;
      const list = await db.getFacilities();
      if (list && list.length > 0) {
        setFacilities(list);
        const current = db.getActiveFacility();
        const found = list.find(f => f.id === current?.id);
        if (found) {
          setActiveFacility(found);
        } else {
          setActiveFacility(list[0]);
          db.setActiveFacility(list[0]);
        }
      }
    }
    loadFacilities();
  }, [authUser]);

  const [displayPrefs, setDisplayPrefs] = useState(() => loadDisplayPreferences());
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const displayMenuRef = React.useRef(null);

  useEffect(() => {
    applyDisplayPreferencesToDocument(displayPrefs);
  }, [displayPrefs]);

  useEffect(() => {
    const handleDisplayPrefsUpdated = (event) => {
      const next = event?.detail || loadDisplayPreferences();
      setDisplayPrefs((prev) => (
        prev.fontScale === next.fontScale && prev.brightness === next.brightness
          ? prev
          : { fontScale: next.fontScale, brightness: next.brightness }
      ));
    };
    window.addEventListener(DISPLAY_PREFS_EVENT, handleDisplayPrefsUpdated);
    return () => window.removeEventListener(DISPLAY_PREFS_EVENT, handleDisplayPrefsUpdated);
  }, []);

  const updateDisplayPrefs = (patch) => {
    const saved = saveDisplayPreferences({ ...displayPrefs, ...patch });
    setDisplayPrefs(saved);
  };

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setAccountMenuOpen(false);
      }
      if (facilityMenuRef.current && !facilityMenuRef.current.contains(e.target)) {
        setFacilityDropdownOpen(false);
      }
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target)) {
        setDisplayMenuOpen(false);
      }
    };
    if (accountMenuOpen || facilityDropdownOpen || displayMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [accountMenuOpen, facilityDropdownOpen, displayMenuOpen]);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [dashboardSubTab, setDashboardSubTab] = useState('overview');
  const [timeFilter, setTimeFilter] = useState('All');
  const [filterDate, setFilterDate] = useState(() => new Date());
  const [selectedWeek, setSelectedWeek] = useState(() => getWeekOfMonth(new Date()) || 1);
  const [surgeries, setSurgeries] = useState(INITIAL_SURGERIES);
  const [dbFallbackNotice, setDbFallbackNotice] = useState(null);
  const [cptCodesList, setCptCodesList] = useState([]);
  const [surgeonsList, setSurgeonsList] = useState([]);
  const [operatingRoomsList, setOperatingRoomsList] = useState([]);
  const [orBlockScheduleList, setOrBlockScheduleList] = useState([]);
  const [orBlockDefinitionsList, setOrBlockDefinitionsList] = useState([]);
  const [roomStaffingWindowsList, setRoomStaffingWindowsList] = useState([]);
  const includeAdvancedCosts = false;
  const [theme, setTheme] = useState(() => localStorage.getItem('asc_theme') || 'light');

  useEffect(() => {
    const applyThemeColors = () => {
      // Migrate legacy oversaturated blue defaults to modern medical executive defaults
      if (localStorage.getItem('dark_bg_color') === '#142842') localStorage.setItem('dark_bg_color', '#0f172a');
      if (localStorage.getItem('dark_sidebar_color') === '#0F2036') localStorage.setItem('dark_sidebar_color', '#090e17');
      if (localStorage.getItem('dark_portal_color') === '#1E3A5F') localStorage.setItem('dark_portal_color', '#1e293b');
      if (localStorage.getItem('dark_label_color') === '#cbd5e1') localStorage.setItem('dark_label_color', '#94a3b8');
      if (localStorage.getItem('light_sidebar_color') === '#112238') localStorage.setItem('light_sidebar_color', '#0f172a');
      if (localStorage.getItem('light_label_color') === '#334155') localStorage.setItem('light_label_color', '#475569');

      const isDark = theme === 'dark';
      const sidebarColor = localStorage.getItem(isDark ? 'dark_sidebar_color' : 'light_sidebar_color');
      const bgColor = localStorage.getItem(isDark ? 'dark_bg_color' : 'light_bg_color');
      const textColor = localStorage.getItem(isDark ? 'dark_text_color' : 'light_text_color');
      const labelColor = localStorage.getItem(isDark ? 'dark_label_color' : 'light_label_color');
      const portalColor = localStorage.getItem(isDark ? 'dark_portal_color' : 'light_portal_color');

      if (sidebarColor) document.documentElement.style.setProperty('--bg-sidebar', sidebarColor);
      else document.documentElement.style.removeProperty('--bg-sidebar');

      if (bgColor) {
        document.documentElement.style.setProperty('--bg-main', bgColor);
        document.documentElement.style.setProperty('--bg-app', bgColor);
      } else {
        document.documentElement.style.removeProperty('--bg-main');
        document.documentElement.style.removeProperty('--bg-app');
      }

      if (textColor) {
        document.documentElement.style.setProperty('--text-primary', textColor);
        document.documentElement.style.setProperty('--text-color', textColor);
      } else {
        document.documentElement.style.removeProperty('--text-primary');
        document.documentElement.style.removeProperty('--text-color');
      }

      if (labelColor) document.documentElement.style.setProperty('--text-secondary', labelColor);
      else document.documentElement.style.removeProperty('--text-secondary');

      if (portalColor) document.documentElement.style.setProperty('--bg-card', portalColor);
      else document.documentElement.style.removeProperty('--bg-card');
    };

    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('asc_theme', theme);
    applyThemeColors();

    const handleThemeUpdated = () => applyThemeColors();
    window.addEventListener('theme-updated', handleThemeUpdated);

    return () => window.removeEventListener('theme-updated', handleThemeUpdated);
  }, [theme]);

  const activeWeek = React.useMemo(
    () => getEffectiveWeekOfMonth(filterDate, selectedWeek),
    [filterDate, selectedWeek]
  );

  const monthWeekBuckets = React.useMemo(
    () => getWeekBucketsForMonth(filterDate),
    [filterDate]
  );

  const activeWeekRange = React.useMemo(
    () => getWeekOfMonthRange(filterDate, activeWeek),
    [filterDate, activeWeek]
  );

  const periodLabel = React.useMemo(
    () => formatTimeFilterPeriodLabel(timeFilter, filterDate, activeWeek),
    [timeFilter, filterDate, activeWeek]
  );

  const timeframeDateWindow = React.useMemo(
    () => getTimeframeDateWindow(timeFilter, filterDate, activeWeek),
    [timeFilter, filterDate, activeWeek]
  );

  const handleTimeFilterChange = React.useCallback((nextFilter) => {
    setTimeFilter(nextFilter);
    if (nextFilter === 'Week') {
      const nextWeek = getEffectiveWeekOfMonth(filterDate, selectedWeek || getWeekOfMonth(filterDate) || 1);
      setSelectedWeek(nextWeek);
    }
  }, [filterDate, selectedWeek]);

  const handleDatePickerMonthChange = React.useCallback((newMonthDate) => {
    if (!newMonthDate || Number.isNaN(newMonthDate.getTime())) return;
    if (timeFilter === 'Week') {
      const nextWeek = getEffectiveWeekOfMonth(newMonthDate, selectedWeek);
      const nextRange = getWeekOfMonthRange(newMonthDate, nextWeek);
      setSelectedWeek(nextWeek);
      setFilterDate(nextRange.startDate);
    } else if (timeFilter === 'Month') {
      setFilterDate(new Date(newMonthDate.getFullYear(), newMonthDate.getMonth(), 1));
    }
  }, [timeFilter, selectedWeek]);

  const filteredSurgeries = React.useMemo(
    () => surgeries.filter((s) => isDateInFilter(s.date, filterDate, timeFilter, activeWeek)),
    [surgeries, filterDate, timeFilter, activeWeek]
  );

  const orPerformanceMetrics = React.useMemo(() => {
    let totalTurnover = 0;
    let turnoverCount = 0;
    let gapsCount = 0;
    let overtimeMinutes = 0;
    let overtimeCases = 0;
    let totalLeakageMinutes = 0;
    let cancelledMinutes = 0;
    const roomUtilization = {};

    if (!filteredSurgeries || filteredSurgeries.length === 0) {
      return {
        avgTurnover: 0,
        leakageHrs: '0.0',
        ovHrs: '0.0',
        gaps: 0,
        overtimeCases: 0,
        turnoverCount: 0,
        operatingDaysCount: 0,
        roomUtilization: [],
        rootCauses: [],
        rootCausesPie: [],
        blockAllocPie: [],
        turnoverEffPie: []
      };
    }

    const byDateAndOR = {};
    const datesSet = new Set();
    let optTurnover = 0, stdTurnover = 0, excTurnover = 0;
    let lateStartsMins = 0, turnoverOverrunMins = 0;

    filteredSurgeries.forEach(surg => {
      let or = (surg.or_room || surg.or || 'OR 1').toString().trim();
      if (/^\d+$/.test(or)) or = 'OR ' + or;
      if (!or) return;

      const date = surg.date || 'unknown';
      if (date !== 'unknown') datesSet.add(date);

      if (!byDateAndOR[date]) byDateAndOR[date] = {};
      if (!byDateAndOR[date][or]) byDateAndOR[date][or] = [];
      byDateAndOR[date][or].push(surg);

      const dur = parseInt(surg.actual_duration_minutes || surg.duration_minutes || 60, 10);
      const schedDur = parseInt(surg.duration_minutes || 60, 10);

      if (surg.status?.toLowerCase() === 'cancelled') {
        cancelledMinutes += schedDur;
        return;
      }

      let turnover = 20;
      if (surg.turnover_time !== undefined && surg.turnover_time !== null && !isNaN(surg.turnover_time)) {
        turnover = parseInt(surg.turnover_time, 10);
      } else if (surg.turnoverTime !== undefined && !isNaN(surg.turnoverTime)) {
        turnover = parseInt(surg.turnoverTime, 10);
      }
      totalTurnover += turnover;
      turnoverCount++;

      if (turnover < 20) optTurnover++;
      else if (turnover <= 30) stdTurnover++;
      else {
        excTurnover++;
        turnoverOverrunMins += (turnover - 20);
      }

      const toClockMins = (val) => {
        if (!val || typeof val !== 'string') return null;
        const m = val.match(/^(\d{1,2}):(\d{2})/);
        return m ? (Number(m[1]) * 60 + Number(m[2])) : null;
      };
      const schedStartM = toClockMins(surg.start_time);
      const actStartM = toClockMins(surg.actual_start_time);
      if (schedStartM !== null && actStartM !== null && actStartM > schedStartM) {
        lateStartsMins += (actStartM - schedStartM);
      }

      if (dur > schedDur) {
        overtimeMinutes += (dur - schedDur);
        overtimeCases++;
      }

      if (!roomUtilization[or]) {
        roomUtilization[or] = { used: 0, days: new Set() };
      }
      roomUtilization[or].used += dur;
      if (date !== 'unknown') roomUtilization[or].days.add(date);
    });

    Object.values(byDateAndOR).forEach(orGroups => {
      Object.values(orGroups).forEach(slist => {
        const activeSurgeries = slist
          .filter(s => s.status?.toLowerCase() !== 'cancelled')
          .sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
        for (let i = 1; i < activeSurgeries.length; i++) {
          const prevEnd = Number(activeSurgeries[i - 1].startMin || 0) + Number(activeSurgeries[i - 1].actual_duration_minutes || activeSurgeries[i - 1].duration_minutes || 60);
          const nextStart = Number(activeSurgeries[i].startMin || prevEnd);
          const gap = Math.max(0, nextStart - prevEnd);
          if (gap > 0) {
            gapsCount += 1;
            totalLeakageMinutes += gap;
          }
        }
      });
    });

    const utilBundle = buildLiveOrAndBlockUtilization({
      surgeries: filteredSurgeries,
      operatingRooms: operatingRoomsList,
      orBlockSchedule: orBlockScheduleList,
      blockDefinitions: orBlockDefinitionsList,
      roomStaffingWindows: roomStaffingWindowsList,
      surgeonsList,
      windowStartDate: timeframeDateWindow.windowStartDate,
      windowEndDate: timeframeDateWindow.windowEndDate
    });

    const activeRoomSnapMap = new Map(
      utilBundle.activeRoomSnapshots.map(r => [r.room_name.toLowerCase(), r])
    );

    const avgTurnover = turnoverCount ? Math.round(totalTurnover / turnoverCount) : 0;
    const totalUnusedOrMins = utilBundle.facilityCapacitySummary.totalUnusedOrMinutes;
    const effectiveLeakageMins = totalLeakageMinutes > 0 ? totalLeakageMinutes : totalUnusedOrMins;
    const leakageHrs = (effectiveLeakageMins / 60).toFixed(1);
    const ovHrs = (overtimeMinutes / 60).toFixed(1);

    const utlizationArray = utilBundle.activeRoomSnapshots.length > 0
      ? utilBundle.activeRoomSnapshots.map(r => {
          const pct = Math.min(100, Math.round(r.raw_utilization_pct || 0));
          return {
            room: r.room_name,
            val: pct,
            color: pct > 75 ? 'var(--color-blue)' : (pct > 45 ? 'var(--color-green)' : 'var(--color-orange)')
          };
        }).sort((a, b) => a.room.localeCompare(b.room))
      : Object.keys(roomUtilization).map(or => {
          const data = roomUtilization[or];
          const snap = activeRoomSnapMap.get(or.toLowerCase());
          const distinctDays = Math.max(1, data.days.size);
          const totalAvail = snap?.staffed_minutes > 0 ? snap.staffed_minutes : (distinctDays * 540);
          let pct = Math.min(100, Math.round((data.used / totalAvail) * 100));
          return {
            room: or,
            val: pct,
            color: pct > 75 ? 'var(--color-blue)' : (pct > 45 ? 'var(--color-green)' : 'var(--color-orange)')
          };
        }).sort((a, b) => a.room.localeCompare(b.room));

    const totalWastageMins = lateStartsMins + turnoverOverrunMins + effectiveLeakageMins + 120;
    const latePct = Math.round((lateStartsMins / (totalWastageMins || 1)) * 100) || 28;
    const turnPct = Math.round((turnoverOverrunMins / (totalWastageMins || 1)) * 100) || 24;
    const gapsPct = Math.round((effectiveLeakageMins / (totalWastageMins || 1)) * 100) || 26;
    const unfilledPct = Math.max(0, 100 - latePct - turnPct - gapsPct);

    const rootCauses = [
      { name: 'Late Starts (Surgeon delay)', pct: latePct, color: 'var(--color-blue)' },
      { name: 'Turnover Overruns (Staff/Clean)', pct: turnPct, color: 'var(--color-red)' },
      { name: 'Short Case Spacing Gaps', pct: gapsPct, color: 'var(--color-green)' },
      { name: 'Unfilled Block Time', pct: unfilledPct, color: 'var(--color-orange)' },
    ];
    const rootCausesPie = [
      { name: 'Late Starts', value: latePct, percentage: latePct, color: 'var(--color-blue)' },
      { name: 'Turnovers', value: turnPct, percentage: turnPct, color: 'var(--color-red)' },
      { name: 'Spacing Gaps', value: gapsPct, percentage: gapsPct, color: 'var(--color-green)' },
      { name: 'Unfilled Blocks', value: unfilledPct, percentage: unfilledPct, color: 'var(--color-orange)' }
    ];

    let totalUsedAll = 0;
    Object.values(roomUtilization).forEach(r => totalUsedAll += r.used);
    const totalAvailAll = Math.max(
      1,
      utilBundle.facilityCapacitySummary.totalStaffedMinutes || (Math.max(datesSet.size, 1) * 540 * Math.max(Object.keys(roomUtilization).length, 1))
    );
    const utilizedPct = Math.min(85, Math.round((totalUsedAll / totalAvailAll) * 100)) || 65;
    const releasedPct = Math.min(25, Math.round((cancelledMinutes / totalAvailAll) * 100)) || 18;
    const wastedPct = Math.max(5, 100 - utilizedPct - releasedPct);

    const blockAllocPie = [
      { name: 'Utilized Blocks', value: utilizedPct, percentage: utilizedPct, color: 'var(--color-green)' },
      { name: 'Released Blocks', value: releasedPct, percentage: releasedPct, color: 'var(--color-blue)' },
      { name: 'Wasted Blocks', value: wastedPct, percentage: wastedPct, color: 'var(--color-red)' }
    ];

    const totalTurnoverCases = (optTurnover + stdTurnover + excTurnover) || 1;
    const optPct = Math.round((optTurnover / totalTurnoverCases) * 100);
    const stdPct = Math.round((stdTurnover / totalTurnoverCases) * 100);
    const excPct = Math.max(0, 100 - optPct - stdPct);
    const turnoverEffPie = [
      { name: 'Optimal (<20m)', value: optPct, percentage: optPct, color: 'var(--color-green)' },
      { name: 'Standard (20-30m)', value: stdPct, percentage: stdPct, color: 'var(--color-blue)' },
      { name: 'Excessive (>30m)', value: excPct, percentage: excPct, color: 'var(--color-red)' }
    ];

    return {
      avgTurnover,
      leakageHrs,
      ovHrs,
      gaps: gapsCount,
      overtimeCases,
      turnoverCount,
      operatingDaysCount: datesSet.size,
      roomUtilization: utlizationArray,
      rootCauses,
      rootCausesPie,
      blockAllocPie,
      turnoverEffPie
    };
  }, [filteredSurgeries, operatingRoomsList, orBlockScheduleList, orBlockDefinitionsList, roomStaffingWindowsList, surgeonsList]);

  const executiveOverviewMetrics = React.useMemo(() => {
    let netRevenue = 0;
    let operatingMargin = 0;
    let totalDirectCost = 0;

    const specialtyAgg = {};
    const facilityAgg = {};
    const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const useDailyWeekBuckets = timeFilter === 'Week' && activeWeekRange;
    const useCalendarWeekBuckets = timeFilter === 'Month';
    const dailyWeekBuckets = [];
    if (useDailyWeekBuckets) {
      const y = filterDate.getFullYear();
      const m = filterDate.getMonth();
      for (let day = activeWeekRange.startDay; day <= activeWeekRange.endDay; day += 1) {
        const dow = new Date(y, m, day).getDay();
        dailyWeekBuckets.push({
          day,
          name: `${DAY_SHORT_NAMES[dow]} ${day}`,
          revenue: 0,
          cost: 0,
          margin: 0
        });
      }
    }
    const calendarWeekBuckets = useCalendarWeekBuckets ? getWeekBucketsForMonth(filterDate) : [];
    const weeksAgg = useDailyWeekBuckets
      ? dailyWeekBuckets
      : useCalendarWeekBuckets
        ? calendarWeekBuckets.map((b) => ({
            name: `${b.label} (${b.shortRange})`,
            revenue: 0,
            cost: 0,
            margin: 0
          }))
        : [
            { name: 'Week 1', revenue: 0, cost: 0, margin: 0 },
            { name: 'Week 2', revenue: 0, cost: 0, margin: 0 },
            { name: 'Week 3', revenue: 0, cost: 0, margin: 0 },
            { name: 'Week 4', revenue: 0, cost: 0, margin: 0 }
          ];

    if (!filteredSurgeries || filteredSurgeries.length === 0) {
      return {
        netRevenue: 0,
        operatingMargin: 0,
        avgContribution: 0,
        ebitdaPct: 0,
        financialsTrend: weeksAgg,
        specialtyDist: [],
        facilityComparative: []
      };
    }

    const orderedSurgeries = (useDailyWeekBuckets || useCalendarWeekBuckets)
      ? filteredSurgeries
      : [...filteredSurgeries].sort((a, b) => {
          const ta = parseLocalCalendarDate(a.date)?.getTime() || 0;
          const tb = parseLocalCalendarDate(b.date)?.getTime() || 0;
          return ta - tb;
        });

    orderedSurgeries.forEach((surg, idx) => {
      // Basic aggregations. Cancelled cases contribute no revenue/cost to financial KPIs.
      const isCancelledCase = String(surg.status || '').toLowerCase() === 'cancelled';
      const rev = isCancelledCase ? 0 : (surg.revenue !== undefined ? Number(surg.revenue) || 0 : legacyCaseRevenue(surg));
      const directCost = Number(surg.supplies || surg.supplies_cost || 0) + Number(surg.implants || surg.implants_cost || 0) + Number(surg.medications_cost || 0) + Number(surg.tray_cost || 0);
      const overheadCost = Number(surg.labor || surg.actual_labor_cost || 0) + Number(surg.roomCost || surg.actual_room_cost || 0);
      const cost = isCancelledCase ? 0 : directCost + (includeAdvancedCosts ? overheadCost : 0);
      const marg = rev - cost;
      const isCancelled = surg.status?.toLowerCase() === 'cancelled';

      netRevenue += rev;
      operatingMargin += marg;
      totalDirectCost += cost;

      if (useDailyWeekBuckets) {
        const sDate = parseLocalCalendarDate(surg.date);
        const day = sDate ? sDate.getDate() : null;
        const bucketIdx = day !== null
          ? weeksAgg.findIndex((d) => d.day === day)
          : -1;
        if (bucketIdx >= 0) {
          weeksAgg[bucketIdx].revenue += rev;
          weeksAgg[bucketIdx].cost += cost;
          weeksAgg[bucketIdx].margin += marg;
        }
      } else if (useCalendarWeekBuckets) {
        const sDate = parseLocalCalendarDate(surg.date);
        const day = sDate ? sDate.getDate() : null;
        const bucketIdx = day !== null
          ? calendarWeekBuckets.findIndex((b) => day >= b.startDay && day <= b.endDay)
          : -1;
        if (bucketIdx >= 0) {
          weeksAgg[bucketIdx].revenue += rev;
          weeksAgg[bucketIdx].cost += cost;
          weeksAgg[bucketIdx].margin += marg;
        }
      } else {
        // Chronological 4-bucket aggregation for Year/All/Day spans
        const bucketIdx = Math.floor((idx / orderedSurgeries.length) * 4);
        const weekBucket = Math.min(3, bucketIdx);
        weeksAgg[weekBucket].revenue += rev;
        weeksAgg[weekBucket].cost += cost;
        weeksAgg[weekBucket].margin += marg;
      }

      // Specialty Case Distribution
      const spec = surg.specialty || 'General Surgery';
      if (!specialtyAgg[spec]) {
        specialtyAgg[spec] = { count: 0, revenue: 0, margin: 0 };
      }
      specialtyAgg[spec].count++;
      specialtyAgg[spec].revenue += rev;
      specialtyAgg[spec].margin += marg;

      // Facility Scorecard
      const fac = surg.or || surg.or_room || 'Main ASC';
      if (!facilityAgg[fac]) {
        facilityAgg[fac] = { cases: 0, utilMinutes: 0, profitUtilMinutes: 0, revenue: 0, directCost: 0, netMargin: 0, cancellations: 0 };
      }
      facilityAgg[fac].cases++;
      facilityAgg[fac].revenue += rev;
      facilityAgg[fac].directCost += cost;
      facilityAgg[fac].netMargin += marg;
      if (isCancelled) facilityAgg[fac].cancellations++;

      const dur = parseInt(surg.duration_minutes || 60, 10);
      const actualDur = parseInt(surg.actual_duration_minutes || dur, 10);
      facilityAgg[fac].utilMinutes += actualDur;
      if (marg > 0) facilityAgg[fac].profitUtilMinutes += actualDur;
    });

    const avgContribution = Math.round(operatingMargin / filteredSurgeries.length);
    const ebitdaPct = netRevenue > 0 ? ((operatingMargin / netRevenue) * 100).toFixed(1) : 0;

    // Process Specialty Data
    const specialtyColors = ['#2563eb', '#059669', '#0d9488', '#d97706', '#0284c7', '#dc2626'];
    const specialtyDistArray = Object.entries(specialtyAgg).map(([name, data], i) => ({
      name,
      value: data.count,
      percentage: Math.round((data.count / filteredSurgeries.length) * 100),
      revenue: data.revenue,
      margin: data.margin,
      color: specialtyColors[i % specialtyColors.length]
    })).sort((a, b) => b.value - a.value);

    // Process Facility Data
    const facilityCompArray = Object.entries(facilityAgg).map(([name, data]) => {
      // Assuming 600 minutes is full capacity for a room based on the OR calculations
      const utilPct = Math.min(100, Math.round((data.utilMinutes / (data.cases > 0 ? data.cases * 60 : 600)) * 100)); // Rough heuristic for utilization per room
      const profitUtilPct = Math.min(100, Math.round((data.profitUtilMinutes / (data.cases > 0 ? data.cases * 60 : 600)) * 100));
      return {
        name,
        cases: data.cases,
        util: utilPct,
        profitUtil: profitUtilPct,
        revenue: data.revenue,
        directCost: data.directCost,
        netMargin: data.netMargin,
        cancellations: data.cancellations
      };
    });

    const topSpecialty = specialtyDistArray.length > 0 ? specialtyDistArray[0] : null;
    const topFacility = facilityCompArray.length > 0 ? facilityCompArray[0] : null;
    const costRatioPct = netRevenue > 0 ? ((totalDirectCost / netRevenue) * 100).toFixed(1) : 0;
    const profitableCases = filteredSurgeries.filter(s => {
      const rawR = Number(s.revenue !== undefined ? s.revenue : (s.expected_reimbursement || 0));
      const r = s.revenue !== undefined ? s.revenue : (s.is_probono ? 0 : Math.max(0, rawR - Number(s.write_off || 0)));
      const dc = Number(s.supplies || s.supplies_cost || 0) + Number(s.implants || s.implants_cost || 0) + Number(s.medications_cost || 0) + Number(s.tray_cost || 0);
      const oc = Number(s.labor || s.actual_labor_cost || 0) + Number(s.roomCost || s.actual_room_cost || 0);
      return (r - (dc + (includeAdvancedCosts ? oc : 0))) > 0;
    }).length;

    let totalImplants = 0, totalSupplies = 0, totalMeds = 0, totalTrays = 0, totalOverhead = 0;
    filteredSurgeries.forEach(s => {
      totalImplants += Number(s.implants || s.implants_cost || 0);
      totalSupplies += Number(s.supplies || s.supplies_cost || 0);
      totalMeds += Number(s.medications_cost || 0);
      totalTrays += Number(s.tray_cost || 0);
      if (includeAdvancedCosts) {
        totalOverhead += Number(s.labor || s.actual_labor_cost || 0) + Number(s.roomCost || s.actual_room_cost || 0);
      }
    });
    const totalCalcCost = totalImplants + totalSupplies + totalMeds + totalTrays + totalOverhead;
    const dynamicSupplyBreakdown = [
      { name: 'Implants', value: Math.round(totalImplants), percentage: totalCalcCost > 0 ? Math.round((totalImplants / totalCalcCost) * 100) : 0, color: 'var(--color-blue)' },
      { name: 'Medical Supplies', value: Math.round(totalSupplies), percentage: totalCalcCost > 0 ? Math.round((totalSupplies / totalCalcCost) * 100) : 0, color: 'var(--color-green)' },
      { name: 'Pharmaceuticals', value: Math.round(totalMeds), percentage: totalCalcCost > 0 ? Math.round((totalMeds / totalCalcCost) * 100) : 0, color: '#0284c7' },
      { name: 'Surgical Trays', value: Math.round(totalTrays), percentage: totalCalcCost > 0 ? Math.round((totalTrays / totalCalcCost) * 100) : 0, color: '#0d9488' },
      ...(includeAdvancedCosts && totalOverhead > 0 ? [{ name: 'Labor & Room Overhead', value: Math.round(totalOverhead), percentage: totalCalcCost > 0 ? Math.round((totalOverhead / totalCalcCost) * 100) : 0, color: 'var(--color-orange)' }] : [])
    ].filter(item => item.value > 0 || item.name === 'Medical Supplies');

    return {
      netRevenue,
      operatingMargin,
      totalDirectCost: totalCalcCost > 0 ? totalCalcCost : totalDirectCost,
      avgContribution,
      ebitdaPct,
      costRatioPct,
      profitableCases,
      totalCases: filteredSurgeries.length,
      topSpecialty,
      topFacility,
      dynamicSupplyBreakdown: dynamicSupplyBreakdown.length > 0 ? dynamicSupplyBreakdown : MOCK_SUPPLY_BREAKDOWN,
      financialsTrend: weeksAgg,
      specialtyDist: specialtyDistArray,
      facilityComparative: facilityCompArray
    };
  }, [filteredSurgeries, includeAdvancedCosts, timeFilter, filterDate, activeWeekRange]);

  const [selectedCase, setSelectedCase] = useState(null);
  const [selectedSurgeon, setSelectedSurgeon] = useState(null);
  const [showPerformanceOverview, setShowPerformanceOverview] = useState(false);
  const [profileTab, setProfileTab] = useState('overview');

  // Schedule Optimizer Simulation State
  const [showAutoSuggest, setShowAutoSuggest] = useState(false);
  const [showCancellationsOverview, setShowCancellationsOverview] = useState(false);
  const [overviewAnalysisTab, setOverviewAnalysisTab] = useState(null);
  const [selectedExecMetric, setSelectedExecMetric] = useState(null);

  const liveDashboardInsights = React.useMemo(
    () => buildLiveDashboardInsights({
      filteredSurgeries,
      executiveOverviewMetrics,
      timeframe: timeFilter,
      periodLabel,
      includeAdvancedCosts
    }),
    [filteredSurgeries, executiveOverviewMetrics, timeFilter, periodLabel, includeAdvancedCosts]
  );

  const selectedExecMetricPayload = React.useMemo(() => {
    if (!selectedExecMetric) return null;
    return buildExecutiveSummaryMetricPayload({
      key: selectedExecMetric.key,
      facilityRow: selectedExecMetric.facilityRow || null,
      executiveOverviewMetrics,
      filteredSurgeries,
      timeframe: timeFilter,
      periodLabel,
      includeAdvancedCosts,
      liveInsights: liveDashboardInsights
    });
  }, [
    selectedExecMetric,
    executiveOverviewMetrics,
    filteredSurgeries,
    timeFilter,
    periodLabel,
    includeAdvancedCosts,
    liveDashboardInsights
  ]);

  const handleExecCardKeyDown = (e, key, facilityRow = null) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedExecMetric({ key, facilityRow });
    }
  };

  useEffect(() => {
    setOverviewAnalysisTab(null);
  }, [activeTab, selectedSurgeon, activeFacility?.id]);

  useEffect(() => {
    const handleNavigateTab = (evt) => {
      const nextTab = evt?.detail;
      if (typeof nextTab === 'string' && nextTab.trim()) {
        setOverviewAnalysisTab(null);
        setSelectedSurgeon(null);
        setActiveTab(nextTab);
      }
    };
    const handleExtensionPayload = (evt) => {
      if (evt.origin !== window.location.origin) return;
      if (evt.data?.type === 'ASC_SIS_EXTENSION_PAYLOAD' && evt.data?.payload) {
        setOverviewAnalysisTab(null);
        setSelectedSurgeon(null);
        setActiveTab('sis_integration');
      }
    };
    window.addEventListener('asc-navigate-tab', handleNavigateTab);
    window.addEventListener('message', handleExtensionPayload);
    return () => {
      window.removeEventListener('asc-navigate-tab', handleNavigateTab);
      window.removeEventListener('message', handleExtensionPayload);
    };
  }, []);

  // Loading and Database States
  const [loading, setLoading] = useState(true);
  const [surgeonsDetails, setSurgeonsDetails] = useState({});
  const [patients, setPatients] = useState(MOCK_PATIENTS);
  const [cptSearchQuery, setCptSearchQuery] = useState('');

  // Master Data List States (live Supabase tables)
  const [payersList, setPayersList] = useState([]);
  const [payerContractsList, setPayerContractsList] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [auditLogsList, setAuditLogsList] = useState([]);
  const [realtimeAgentAlerts, setRealtimeAgentAlerts] = useState([]);
  const [surgeonScheduleAlerts, setSurgeonScheduleAlerts] = useState([]);
  const surgeonScheduleAgentRef = React.useRef(null);
  const notificationAlerts = React.useMemo(
    () => [...surgeonScheduleAlerts, ...realtimeAgentAlerts],
    [surgeonScheduleAlerts, realtimeAgentAlerts]
  );
  const [realtimeStatus, setRealtimeStatus] = useState(null);

  const liveSystemContext = React.useMemo(() => ({
    facilityId: activeFacility?.id || null,
    activeFacility,
    surgeries: filteredSurgeries,
    allSurgeries: surgeries,
    patients,
    cptCodes: cptCodesList,
    surgeons: surgeonsList,
    staffList,
    operatingRooms: operatingRoomsList,
    orBlockSchedule: orBlockScheduleList,
    orBlockDefinitions: orBlockDefinitionsList,
    roomStaffingWindows: roomStaffingWindowsList,
    payers: payersList,
    payerContracts: payerContractsList,
    auditLogs: auditLogsList
  }), [
    activeFacility,
    filteredSurgeries,
    surgeries,
    patients,
    cptCodesList,
    surgeonsList,
    staffList,
    operatingRoomsList,
    orBlockScheduleList,
    orBlockDefinitionsList,
    roomStaffingWindowsList,
    payersList,
    payerContractsList,
    auditLogsList
  ]);

  // Surgeon schedule agent: watches upcoming cases for anything outside a surgeon's usual pattern
  useEffect(() => {
    setSurgeonScheduleAlerts([]);
    if (!authUser || !activeFacility?.id) return undefined;
    const facilityId = activeFacility.id;
    const agent = createSurgeonScheduleAgent({
      onAlerts: setSurgeonScheduleAlerts,
      fetchUpcoming: (startDate, endDate) => db.getSurgeries(facilityId, { startDate, endDate }),
      fetchPrivileges: () => db.getFacilitySurgeonPrivileges(facilityId)
    });
    surgeonScheduleAgentRef.current = agent;
    return () => {
      agent.dispose();
      surgeonScheduleAgentRef.current = null;
    };
  }, [authUser, activeFacility?.id]);

  useEffect(() => {
    if (loading) return;
    surgeonScheduleAgentRef.current?.setData({ surgeries, surgeons: surgeonsList });
  }, [authUser, activeFacility?.id, loading, surgeries, surgeonsList]);

  const liveSystemContextRef = React.useRef(liveSystemContext);
  useEffect(() => {
    liveSystemContextRef.current = liveSystemContext;
  }, [liveSystemContext]);

  useEffect(() => {
    if (!authUser || !activeFacility?.id) {
      setRealtimeAgentAlerts([]);
      setRealtimeStatus(null);
      return undefined;
    }

    let cancelled = false;
    const controller = typeof createRealtimeAgentController === 'function'
      ? createRealtimeAgentController({
          getSystemContext: () => liveSystemContextRef.current,
          onAlerts: (res) => {
            const nextAlerts = Array.isArray(res) ? res : (Array.isArray(res?.alerts) ? res.alerts : null);
            if (!cancelled && nextAlerts) {
              setRealtimeAgentAlerts(nextAlerts);
            }
          },
          debounceMs: 750
        })
      : null;

    const dispatchRealtimeEvent = (evt) => {
      if (cancelled) return;
      surgeonScheduleAgentRef.current?.handleEvent(evt);
      if (!controller) return;
      if (typeof controller.enqueueEvent === 'function') controller.enqueueEvent(evt);
      else if (typeof controller.handleEvent === 'function') controller.handleEvent(evt);
    };

    const subscription = typeof db.subscribeFacilityRealtime === 'function'
      ? db.subscribeFacilityRealtime(
          activeFacility.id,
          dispatchRealtimeEvent,
          {
            onStatus: (status) => {
              if (!cancelled) setRealtimeStatus(status || 'LOCAL_LIVE');
            }
          }
        )
      : null;

    if (!subscription || subscription.status === 'UNAVAILABLE') {
      setRealtimeStatus('LOCAL_LIVE');
    }

    return () => {
      cancelled = true;
      controller?.dispose?.();
      subscription?.unsubscribe?.();
    };
  }, [authUser, activeFacility?.id]);

  useEffect(() => {
    if (!authUser || !activeFacility?.id || loading) return undefined;
    if (!Array.isArray(filteredSurgeries) || filteredSurgeries.length === 0) {
      setRealtimeAgentAlerts([]);
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      if (typeof runFacilityReadinessScan !== 'function') return;
      Promise.resolve(runFacilityReadinessScan(liveSystemContextRef.current))
        .then((res) => {
          const nextAlerts = Array.isArray(res) ? res : (Array.isArray(res?.alerts) ? res.alerts : null);
          if (!cancelled && nextAlerts) {
            setRealtimeAgentAlerts(nextAlerts);
          }
        })
        .catch(() => {
          // Non-blocking facility readiness scan fallback
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authUser, activeFacility?.id, loading, filteredSurgeries]);

  const [surgeonTableData, setSurgeonTableData] = useState([]);
  const [cptTableData, setCptTableData] = useState([]);

  const [_surgeonPerf, setSurgeonPerf] = useState([]);
  const [supplyBreakdown] = useState(MOCK_SUPPLY_BREAKDOWN);

  // ASC Analyst Modal State
  const [showAscAnalyst, setShowAscAnalyst] = useState(false);

  const moduleAnalysisContext = React.useMemo(() => ({
    activeFacility,
    surgeries,
    filteredSurgeries,
    surgeonsList,
    dynamicSurgeonTableData: surgeonTableData,
    patients,
    cptCodesList,
    cptTableData,
    waitlist: (filteredSurgeries || []).filter(s => String(s.status || '').toLowerCase() === 'scheduled'),
    supplyBreakdown,
    orPerformanceMetrics,
    financialMetrics: executiveOverviewMetrics
  }), [
    activeFacility,
    surgeries,
    filteredSurgeries,
    surgeonsList,
    surgeonTableData,
    patients,
    cptCodesList,
    cptTableData,
    supplyBreakdown,
    orPerformanceMetrics,
    executiveOverviewMetrics
  ]);

  // Dynamic real-time calculation for Surgeon Performance tab
  const dynamicSurgeonTableData = React.useMemo(() => {
    const dataList = timeFilter === 'All'
      ? (filteredSurgeries && filteredSurgeries.length > 0 ? filteredSurgeries : surgeries)
      : (filteredSurgeries || []);
    if (!dataList || dataList.length === 0) return timeFilter === 'All' ? surgeonTableData : [];

    let globalCases = 0;
    let globalSupplyCost = 0;
    dataList.forEach(s => {
      const statusLower = (s.status || '').toLowerCase();
      if (statusLower === 'cancelled' || statusLower === 'void') return;
      globalCases++;
      const directMed = Math.max(0, Number(s.supplies || s.supplies_cost || 0) + Number(s.implants || s.implants_cost || 0) + Number(s.medications_cost || 0) + Number(s.tray_cost || 0));
      globalSupplyCost += directMed;
    });
    const avgSupplyGlobal = globalCases > 0 ? globalSupplyCost / globalCases : 1;

    const surgeonMap = {};
    const colors = ['#2563eb', '#059669', '#d97706', '#0d9488', '#0284c7', '#0891b2', '#65a30d', '#0f766e'];
    let colorIdx = 0;

    dataList.forEach(s => {
      const statusLower = (s.status || '').toLowerCase();
      if (statusLower === 'cancelled' || statusLower === 'void') return;

      // Canonical surgeon resolution
      let docName = s.doctor || s.doctor_name;
      const surgId = s.surgeon_id;
      if (surgId && surgeonsList && surgeonsList.length > 0) {
        const found = surgeonsList.find(item => item.id === surgId || item.surgeon_uuid === surgId);
        if (found) {
          docName = found.name || `Dr. ${(found.lastname || '').trim()} ${(found.firstname || '').trim()}`.trim();
        }
      }
      if (!docName) docName = 'Unknown Surgeon';

      const key = surgId ? `id_${surgId}` : docName;

      if (!surgeonMap[key]) {
        const existingColor = surgeonTableData.find(st => st.name === docName)?.color;
        surgeonMap[key] = {
          name: docName,
          surgeon_id: surgId,
          cases: 0,
          totalDuration: 0,
          totalTurnover: 0,
          totalRev: 0,
          totalSupply: 0,
          totalCost: 0,
          color: existingColor || colors[colorIdx % colors.length]
        };
        colorIdx++;
      }
      const sm = surgeonMap[key];
      sm.cases++;
      const dur = Number(s.actual_duration_minutes || s.duration_minutes || 60);
      let turnover = Number(s.turnover_time !== undefined && s.turnover_time !== null ? s.turnover_time : 20);
      if (isNaN(turnover)) turnover = 20;

      const rawRev = Number(s.revenue !== undefined ? s.revenue : (s.expected_reimbursement || 0));
      const writeOff = Number(s.write_off || 0);
      const rev = s.revenue !== undefined ? s.revenue : (s.is_probono ? 0 : Math.max(0, rawRev - writeOff));

      const directMed = Math.max(0, Number(s.supplies || s.supplies_cost || 0) + Number(s.implants || s.implants_cost || 0) + Number(s.medications_cost || 0) + Number(s.tray_cost || 0));
      const overhead = Math.max(0, Number(s.labor || s.actual_labor_cost || 0) + Number(s.roomCost || s.actual_room_cost || 0));
      const cost = directMed + (includeAdvancedCosts ? overhead : 0);

      sm.totalDuration += dur;
      sm.totalTurnover += turnover;
      sm.totalRev += rev;
      sm.totalSupply += directMed;
      sm.totalCost += cost;
    });

    const result = Object.values(surgeonMap).map(sm => {
      const avgDur = sm.cases > 0 ? Math.round(sm.totalDuration / sm.cases) : 0;
      const avgTurn = sm.cases > 0 ? Math.round(sm.totalTurnover / sm.cases) : 0;
      const avgSupply = sm.cases > 0 ? sm.totalSupply / sm.cases : 0;
      const variancePct = avgSupplyGlobal > 0 ? ((avgSupply - avgSupplyGlobal) / avgSupplyGlobal) * 100 : 0;
      const margin = sm.totalRev - sm.totalCost;
      const avgMargin = sm.cases > 0 ? Math.round(margin / sm.cases) : 0;

      return {
        name: sm.name,
        surgeon_id: sm.surgeon_id,
        cases: sm.cases,
        proced: `${avgDur} mins`,
        turn: `${avgTurn} mins`,
        variance: (variancePct >= 0 ? '+' : '') + variancePct.toFixed(1) + '%',
        rev: Math.round(sm.totalRev),
        supply: Math.round(sm.totalSupply),
        margin: Math.round(margin),
        avg: Math.round(avgMargin),
        color: sm.color
      };
    }).sort((a, b) => b.margin - a.margin);

    return result.length > 0 ? result : (timeFilter === 'All' ? surgeonTableData : []);
  }, [filteredSurgeries, surgeries, includeAdvancedCosts, surgeonTableData, surgeonsList, timeFilter]);

  const filteredSurgeonsDetails = React.useMemo(
    () => buildFilteredSurgeonsDetails(surgeonsDetails, filteredSurgeries),
    [surgeonsDetails, filteredSurgeries]
  );

  const tabDataTruthBadge = React.useMemo(
    () => getTabDataTruthBadge(activeTab),
    [activeTab]
  );

  // Fetch from Supabase on component mount or authentication/facility change
  useEffect(() => {
    async function loadDatabaseData() {
      if (!authUser) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        await db.ensureAuthSession();
        const currentFacId = activeFacility?.id;
        console.log("Loading Supabase tables for active facility:", currentFacId, activeFacility?.name);

        const [
          loadedSurgeons,
          loadedSurgeries,
          loadedPatients,
          loadedCPTList,
          loadedRooms,
          loadedBlocks,
          loadedBlockDefs,
          loadedStaffingWindows,
          loadedPayers,
          loadedContracts,
          loadedStaff,
          loadedAuditLogs
        ] = await Promise.all([
          db.getSurgeons(currentFacId),
          db.getSurgeries(currentFacId),
          // Minimum-necessary: roles without PHI access hydrate from the server-masked view.
          db.getPatients(currentFacId, { useMaskedView: !canViewPHI }),
          db.getCPTCodes(currentFacId),
          db.getOperatingRooms ? db.getOperatingRooms(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getORBlockSchedule ? db.getORBlockSchedule(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getORBlockDefinitions ? db.getORBlockDefinitions(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getRoomStaffingWindows ? db.getRoomStaffingWindows(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getPayers ? db.getPayers(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getPayerContracts ? db.getPayerContracts({ facilityId: currentFacId }).catch(() => []) : Promise.resolve([]),
          db.getStaff ? db.getStaff(currentFacId).catch(() => []) : Promise.resolve([]),
          db.getAuditLogs ? db.getAuditLogs(currentFacId).catch(() => []) : Promise.resolve([])
        ]);

        const isNaples = !currentFacId || currentFacId === '00000000-0000-0000-0000-000000000002';
        // Only if Naples (primary facility) returns 0 due to an unmigrated or unreachable DB, use mock fallbacks
        if (isNaples && (loadedSurgeons || []).length === 0 && (loadedSurgeries || []).length === 0 && (loadedPatients || []).length === 0) {
          console.warn("Database loaded but returned empty or incomplete data for primary facility. Using mock fallbacks.");
          setDbFallbackNotice({
            targetUrl: REPORT_ENV.supabaseUrl || 'unconfigured',
            reason: 'Primary facility returned empty or incomplete data; showing built-in fallback dataset.'
          });
          setLoading(false);
          return;
        }

        // Helper to format surgeon names (must match 'Dr. Lastname Firstname' expected by detail views)
        const formatDoctorName = (s) => {
          if (!s) return 'Unknown';
          const last = s.lastname ? s.lastname.trim() : '';
          const first = s.firstname ? s.firstname.trim() : '';
          return `Dr. ${last} ${first}`.trim();
        };

        // Store CPT codes and master facility tables (read-only)
        setCptCodesList(loadedCPTList || []);
        setOperatingRoomsList(loadedRooms || []);
        setOrBlockScheduleList(loadedBlocks || []);
        setOrBlockDefinitionsList(loadedBlockDefs || []);
        setRoomStaffingWindowsList(loadedStaffingWindows || []);
        setPayersList(loadedPayers || []);
        setPayerContractsList(loadedContracts || []);
        setStaffList(loadedStaff || []);
        setAuditLogsList(loadedAuditLogs || []);
        setCptTableData((loadedCPTList || []).map(c => ({
          code: c.code,
          desc: c.description || c.code,
          time: Number(c.avg_duration || 60),
          turn: 20,
          fee: Number(c.reimbursement || 0),
          med: Number(c.reimbursement || 0),
          labor: 0,
          supply: Number(c.cost || 0),
          margin: Number(c.reimbursement || 0) - Number(c.cost || 0),
          pct: Number(c.reimbursement || 0) > 0 ? Number((((Number(c.reimbursement || 0) - Number(c.cost || 0)) / Number(c.reimbursement || 0)) * 100).toFixed(1)) : 0
        })));

        // 1. Process surgeries list
        const mappedSurgeries = loadedSurgeries.map(surg => {
          const doctorName = formatDoctorName(surg.surgeons) || surg.doctor_name || 'Unknown Surgeon';
          const writeOff = Number(surg.write_off || 0);
          // Canonical engine: no double deduction of contractual write-offs; cancelled/pro bono = 0.
          const revenue = legacyCaseRevenue(surg);
          const supplies = Number(surg.supplies_cost || 0);
          const implants = Number(surg.implants_cost || 0);
          const labor = Number(surg.actual_labor_cost || 0);
          const roomCost = Number(surg.actual_room_cost || 0);
          const meds = Number(surg.medications_cost || 0);
          // Parse tray_cost from DB column or from notes fallback
          let trayCost = Number(surg.tray_cost || 0);
          if (trayCost === 0 && surg.notes) {
            const m = surg.notes.match(/\[Tray Cost:\s*([\d.]+)\]/);
            if (m) trayCost = parseFloat(m[1]);
          }
          const margin = revenue - (supplies + implants + labor + roomCost + meds + trayCost);

          let marginType = 'med';
          if (margin > 1000) marginType = 'high';
          else if (margin < 0) marginType = 'low';

          let startMin = 480;
          if (surg.start_time) {
            const [hours, minutes] = surg.start_time.split(':').map(Number);
            startMin = hours * 60 + minutes;
          }
          const duration = surg.duration_minutes || 60;
          const endMin = startMin + duration;

          const formatTime = (minutes) => {
            const h = Math.floor(minutes / 60);
            const m = minutes % 60;
            const ampm = h >= 12 ? 'PM' : 'AM';
            const displayH = h % 12 === 0 ? 12 : h % 12;
            const displayM = m < 10 ? '0' + m : m;
            return `${displayH}:${displayM} ${ampm}`;
          };

          return {
            id: surg.id,
            or: surg.or_room || 'OR 1',
            label: surg.notes || (surg.cpt_codes ? `CPT ${surg.cpt_codes}` : 'Procedure'),
            doctor: doctorName,
            start: formatTime(startMin),
            end: formatTime(endMin),
            startMin,
            endMin,
            marginType,
            code: surg.cpt_codes ? String(surg.cpt_codes).split(',')[0].trim() : 'General',
            revenue,
            supplies,
            implants,
            labor,
            roomCost,
            margin,
            date: surg.date,
            duration_minutes: duration,
            turnover_time: surg.turnover_time !== undefined && surg.turnover_time !== null ? surg.turnover_time : 20,
            // Raw DB fields forwarded so SurgeryScheduler can display them
            patient_id: surg.patient_id,
            surgeon_id: surg.surgeon_id,
            doctor_name: surg.doctor_name,
            specialty: surg.surgeons?.specialty || 'General Surgery',
            start_time: surg.start_time,
            cpt_codes: surg.cpt_codes,
            supplies_cost: supplies,
            implants_cost: implants,
            medications_cost: meds,
            tray_cost: trayCost,
            actual_start_time: surg.actual_start_time,
            actual_end_time: surg.actual_end_time,
            actual_duration_minutes: surg.actual_duration_minutes,
            actual_labor_cost: labor,
            actual_room_cost: roomCost,
            expected_reimbursement: surg.expected_reimbursement,
            write_off: surg.write_off,
            is_probono: surg.is_probono,
            payment_model: surg.payment_model,
            cosmetic_facility_fee: surg.cosmetic_facility_fee,
            cosmetic_anesthesia_fee: surg.cosmetic_anesthesia_fee,
            cpt_expenses: surg.cpt_expenses,
            or_room: surg.or_room,
            status: surg.status || 'scheduled',
            cancellation_reason: surg.cancellation_reason,
            cancelled_at: surg.cancelled_at || null,
            primary_payer_id: surg.primary_payer_id || null,
            billed_amount: surg.billed_amount,
            claim_status: surg.claim_status,
            payment_status: surg.payment_status,
            insurance_paid: surg.insurance_paid,
            insurance_pending: surg.insurance_pending,
            patient_paid: surg.patient_paid,
            patient_balance: surg.patient_balance,
            patient_prepayment: surg.patient_prepayment,
            prepayment_date: surg.prepayment_date,
            prepayment_method: surg.prepayment_method,
            prepayment_reference: surg.prepayment_reference,
            remittance_date: surg.remittance_date,
            paid_at: surg.paid_at,
            carc_codes: surg.carc_codes,
            statement_date: surg.statement_date,
            hp_cleared: surg.hp_cleared,
            labs_cleared: surg.labs_cleared,
            notes: surg.notes,
            patients: surg.patients
          };
        });
        setSurgeries(mappedSurgeries);
        setPatients(loadedPatients || []);
        setSurgeonsList(loadedSurgeons || []);

        // 2. Process surgeons details
        const surgeonsDetailsObj = {};
        const surgeonColors = ['#2563eb', '#059669', '#d97706', '#0d9488', '#0284c7', '#0891b2', '#14b8a6', '#e11d48'];

        (loadedSurgeons || []).forEach((s, idx) => {
          const fullName = formatDoctorName(s);
          surgeonsDetailsObj[fullName] = {
            name: fullName,
            specialty: s.specialty || 'General Surgery',
            avatar: `https://images.unsplash.com/photo-${idx % 2 === 0 ? '1622253692010-333f2da6031d' : '1594824813573-246434de83fb'}?auto=format&fit=crop&w=256&h=256&q=80`,
            color: surgeonColors[idx % surgeonColors.length],
            status: 'Active',
            npi: s.license_number || `NPI-${1000000000 + s.id}`,
            metrics: {
              cases: 0,
              avgDuration: 0,
              avgTurnover: 0,
              totalTurnover: 0,
              totalRevenue: 0,
              totalSupplies: 0,
              actualSupplies: 0,
              actualImplants: 0,
              actualLabor: 0,
              actualRoomCost: 0,
              totalDurationSum: 0,
              actualOrHours: 0,
              allocatedBlockHours: 0,
              unusedBlockHours: 0,
              supplyVariance: '0.0%',
              netMargin: 0,
              avgMargin: 0,
              onTimeStart: 100,
              utilization: 0
            },
            caseHistory: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(m => ({
              name: m, cases: 0, margin: 0, revenue: 0
            })),
            payerMix: [],
            supplyWaste: [],
            recentCancellations: [],
            aiInsights: [],
            cptBreakdown: []
          };
        });

        // Group billing and mix calculations by surgeon
        const surgeonActiveDates = {};
        mappedSurgeries.forEach(surg => {
          const doc = surg.doctor;
          if (!surgeonsDetailsObj[doc]) {
            surgeonsDetailsObj[doc] = {
              name: doc,
              specialty: 'Specialist',
              avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&w=256&h=256&q=80',
              color: '#3b82f6',
              status: 'Active',
              npi: 'NPI-N/A',
              metrics: {
                cases: 0, avgDuration: 0, avgTurnover: 0, totalTurnover: 0, totalRevenue: 0,
                totalSupplies: 0, actualSupplies: 0, actualImplants: 0, actualLabor: 0, actualRoomCost: 0,
                totalDurationSum: 0, actualOrHours: 0, allocatedBlockHours: 0, unusedBlockHours: 0,
                supplyVariance: '0.0%', netMargin: 0, avgMargin: 0, onTimeStart: 100, utilization: 0
              },
              caseHistory: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(m => ({
                name: m, cases: 0, margin: 0, revenue: 0
              })),
              payerMix: [],
              supplyWaste: [],
              recentCancellations: [],
              aiInsights: [],
              cptBreakdown: []
            };
          }

          const sd = surgeonsDetailsObj[doc];
          const isCancelled = String(surg.status || '').toLowerCase() === 'cancelled';
          if (isCancelled) {
            sd.recentCancellations.push({
              date: surg.date || '—',
              procedure: surg.code || 'Procedure',
              reason: surg.cancellation_reason_text || 'Cancelled in schedule',
              loss: Math.round(Number(surg.revenue || 0))
            });
            return;
          }

          sd.metrics.cases += 1;
          sd.metrics.avgDuration += surg.duration_minutes || 0;
          sd.metrics.totalDurationSum += surg.duration_minutes || 0;
          sd.metrics.netMargin += surg.margin;
          const supCost = Math.max(0, Number(surg.supplies || 0) + Number(surg.medications_cost || 0) + Number(surg.tray_cost || 0));
          const impCost = Math.max(0, Number(surg.implants || 0));
          const labCost = Math.max(0, Number(surg.labor || surg.actual_labor_cost || 0));
          const rmCost = Math.max(0, Number(surg.roomCost || surg.actual_room_cost || 0));
          const directMed = supCost + impCost;

          sd.metrics.totalRevenue = Math.round((sd.metrics.totalRevenue || 0) + surg.revenue);
          sd.metrics.totalSupplies = Math.round((sd.metrics.totalSupplies || 0) + directMed);
          sd.metrics.actualSupplies = Math.round((sd.metrics.actualSupplies || 0) + supCost);
          sd.metrics.actualImplants = Math.round((sd.metrics.actualImplants || 0) + impCost);
          sd.metrics.actualLabor = Math.round((sd.metrics.actualLabor || 0) + labCost);
          sd.metrics.actualRoomCost = Math.round((sd.metrics.actualRoomCost || 0) + rmCost);
          sd.metrics.totalTurnover = (sd.metrics.totalTurnover || 0) + surg.turnover_time;

          // Payer mix accumulation from real DB surgery
          const pmRaw = surg.payment_model || '';
          const provRaw = String(surg.patients?.insurance_provider || '').toLowerCase();
          let payerGroup = 'Commercial';
          let payerColor = 'var(--color-blue)';
          if (pmRaw === 'Cosmetic_Fixed' || pmRaw === 'Self_Pay' || provRaw.includes('self')) {
            payerGroup = 'Self-Pay / Cosmetic';
            payerColor = 'var(--color-orange)';
          } else if (provRaw.includes('medicare')) {
            payerGroup = 'Medicare';
            payerColor = 'var(--color-green)';
          } else if (provRaw.includes('medicaid')) {
            payerGroup = 'Medicaid';
            payerColor = '#d97706';
          }
          let pmItem = sd.payerMix.find(p => p.name === payerGroup);
          if (!pmItem) {
            pmItem = { name: payerGroup, value: 0, revenue: 0, margin: 0, color: payerColor };
            sd.payerMix.push(pmItem);
          }
          pmItem.value += 1;
          pmItem.revenue = Math.round(pmItem.revenue + Number(surg.revenue || 0));
          pmItem.margin = Math.round(pmItem.margin + Number(surg.margin || 0));

          if (surg.date) {
            if (!surgeonActiveDates[doc]) surgeonActiveDates[doc] = new Set();
            surgeonActiveDates[doc].add(String(surg.date).trim().slice(0, 10));
          }
          // update 12-month case history actual
          let monthIdx = -1;
          if (surg.date) {
            const monthStr = surg.date.substring(5, 7);
            monthIdx = parseInt(monthStr, 10) - 1;
          }
          if (monthIdx >= 0 && monthIdx < 12) {
            if (sd.caseHistory[monthIdx]) {
              sd.caseHistory[monthIdx].cases += 1;
              sd.caseHistory[monthIdx].margin = Math.round(sd.caseHistory[monthIdx].margin + surg.margin);
              sd.caseHistory[monthIdx].revenue = Math.round(sd.caseHistory[monthIdx].revenue + surg.revenue);
            }
          }

          // add to cpt breakdown
          const cleanCode = surg.code;
          let cptItem = sd.cptBreakdown.find(c => c.code === cleanCode);
          if (!cptItem) {
            cptItem = { code: cleanCode, desc: surg.label, cases: 0, avgTime: 0, margin: 0 };
            sd.cptBreakdown.push(cptItem);
          }
          cptItem.cases += 1;
          cptItem.avgTime += surg.duration_minutes;
          cptItem.margin += surg.margin;
        });

        const totalSuppliesGlobal = mappedSurgeries.reduce((sum, s) => sum + Math.max(0, Number(s.supplies || 0) + Number(s.implants || 0) + Number(s.medications_cost || 0) + Number(s.tray_cost || 0)), 0);
        const avgSupplyGlobal = mappedSurgeries.length > 0 ? totalSuppliesGlobal / mappedSurgeries.length : 1;

        const surgeonUtilBundle = buildLiveOrAndBlockUtilization({
          surgeries: mappedSurgeries,
          operatingRooms: loadedRooms || [],
          orBlockSchedule: loadedBlocks || [],
          blockDefinitions: loadedBlockDefs || [],
          roomStaffingWindows: loadedStaffingWindows || [],
          surgeonsList: loadedSurgeons || []
        });
        const surgeonLedgerMap = new Map(
          (surgeonUtilBundle?.surgeonLedgers || []).map(l => [
            String(l.surgeon_name || l.owner_name || '').trim().toLowerCase(),
            l
          ])
        );

        // Finish average metric calculations
        Object.keys(surgeonsDetailsObj).forEach(name => {
          const sd = surgeonsDetailsObj[name];
          if (sd.metrics.cases > 0) {
            sd.metrics.avgDuration = Math.round(sd.metrics.avgDuration / sd.metrics.cases);
            sd.metrics.avgMargin = Math.round(sd.metrics.netMargin / sd.metrics.cases);
            sd.metrics.avgTurnover = Math.round(sd.metrics.totalTurnover / sd.metrics.cases);
            sd.metrics.actualOrHours = Number((sd.metrics.totalDurationSum / 60).toFixed(1));
            const ledger = surgeonLedgerMap.get(String(name).trim().toLowerCase());
            if (ledger && ledger.allocation_mode === 'BLOCK_HOLDER' && Number(ledger.allocated_minutes) > 0) {
              const netAllocatedMins = Math.max(
                0,
                Number(ledger.allocated_minutes || 0) - Number(ledger.on_time_released_minutes || 0)
              );
              sd.metrics.allocatedBlockHours = Number((netAllocatedMins / 60).toFixed(1));
              sd.metrics.unusedBlockHours = Number((Number(ledger.unused_block_minutes || 0) / 60).toFixed(1));
              sd.metrics.utilization = Math.min(
                100,
                Math.round(Number(ledger.adjusted_utilization_pct ?? ledger.raw_utilization_pct ?? 0))
              );
            } else {
              const activeDaysCount = Math.max(1, surgeonActiveDates[name]?.size || 0);
              const capacityHours = Math.max(
                sd.metrics.actualOrHours,
                Number(((activeDaysCount * 540) / 60).toFixed(1))
              );
              sd.metrics.allocatedBlockHours = capacityHours;
              sd.metrics.unusedBlockHours = Math.max(0, Number((capacityHours - sd.metrics.actualOrHours).toFixed(1)));
              sd.metrics.utilization = capacityHours > 0
                ? Math.min(100, Math.round((sd.metrics.actualOrHours / capacityHours) * 100))
                : 0;
            }

            const surgeonAvgSupply = sd.metrics.totalSupplies / sd.metrics.cases;
            const variancePct = ((surgeonAvgSupply - avgSupplyGlobal) / avgSupplyGlobal) * 100;
            sd.metrics.supplyVariance = (variancePct >= 0 ? '+' : '') + variancePct.toFixed(1) + '%';

            sd.cptBreakdown.forEach(c => {
              c.avgTime = Math.round(c.avgTime / c.cases);
            });

            if (sd.metrics.avgTurnover > 25) {
              sd.aiInsights.push({
                id: 1,
                type: 'high',
                icon: '⏱️',
                title: 'Turnover Reduction Opportunity',
                desc: `Average room turnover is ${sd.metrics.avgTurnover} mins (vs 25m target) across ${sd.metrics.cases} cases. Parallel room prep can recover additional OR slots.`
              });
            }
            if (sd.recentCancellations.length > 0) {
              sd.aiInsights.push({
                id: 2,
                type: 'med',
                icon: '📅',
                title: 'Schedule Cancellation Audit',
                desc: `${sd.recentCancellations.length} cancelled case(s) recorded; pre-op clearance verification 72h prior can prevent lost OR block capacity.`
              });
            }
            if (sd.aiInsights.length === 0) {
              sd.aiInsights.push({
                id: 3,
                type: 'low',
                icon: '✅',
                title: 'Optimal Block & Margin Performance',
                desc: `${sd.metrics.cases} active cases generating $${sd.metrics.avgMargin.toLocaleString()}/case average margin with ${sd.metrics.utilization}% OR utilization.`
              });
            }
          }
        });
        setSurgeonsDetails(surgeonsDetailsObj);

        // 3. Process Table list for Surgeons performance
        const surgeonTableMapped = Object.keys(surgeonsDetailsObj).map(name => {
          const sd = surgeonsDetailsObj[name];
          const rev = sd.metrics.totalRevenue || 0;
          const supplyCost = sd.metrics.totalSupplies || 0;
          return {
            name: sd.name,
            cases: sd.metrics.cases,
            proced: `${sd.metrics.avgDuration} mins`,
            turn: `${sd.metrics.avgTurnover} mins`,
            variance: sd.metrics.supplyVariance || '0.0%',
            rev,
            supply: supplyCost,
            margin: sd.metrics.netMargin,
            avg: sd.metrics.avgMargin,
            color: sd.color
          };
        }).filter(s => s.cases > 0);
        setSurgeonTableData(surgeonTableMapped);

        // 4. Update Recharts Surgeon Performance list
        const surgeonPerfMapped = surgeonTableMapped.map(s => ({
          name: s.name,
          netMargin: s.margin,
          marginCase: s.avg
        }));
        setSurgeonPerf(surgeonPerfMapped);

        // 5. Process Case Profitability (CPT) performance
        const cptGroups = {};
        mappedSurgeries.forEach(surg => {
          const codes = surg.code.split(',');
          codes.forEach(c => {
            const cleanCode = c.trim();
            if (!cptGroups[cleanCode]) {
              cptGroups[cleanCode] = {
                code: cleanCode,
                desc: 'Procedure Code',
                cases: 0,
                time: 0,
                turn: 20,
                fee: 0,
                med: 0,
                labor: 0,
                supply: 0,
                margin: 0
              };
            }
            const cg = cptGroups[cleanCode];
            cg.cases += 1;
            cg.time += surg.duration_minutes || (surg.endMin - surg.startMin);
            cg.fee += surg.revenue;
            cg.labor += surg.labor;
            cg.supply += surg.supplies + surg.implants;
            cg.margin += surg.margin;
          });
        });

        // Resolve CPT code descriptions from database list
        const cptTableMapped = Object.keys(cptGroups).map(code => {
          const cg = cptGroups[code];
          const dbCode = loadedCPTList.find(c => c.code === code);
          const desc = dbCode ? dbCode.description : 'Surgical Procedure';
          const avgTime = Math.round(cg.time / cg.cases);
          const avgMargin = Math.round(cg.margin / cg.cases);
          const pct = cg.fee > 0 ? Math.round((cg.margin / cg.fee) * 100) : 0;
          return {
            code,
            desc,
            time: avgTime,
            turn: cg.turn,
            fee: Math.round(cg.fee / cg.cases),
            med: dbCode ? Number(dbCode.reimbursement) : Math.round(cg.fee / cg.cases),
            labor: Math.round(cg.labor / cg.cases),
            supply: Math.round(cg.supply / cg.cases),
            margin: avgMargin,
            pct
          };
        });
        setCptTableData(prev => cptTableMapped.length > 0 ? cptTableMapped : prev);

        setDbFallbackNotice(null);
        setLoading(false);
      } catch (err) {
        console.error("Error connecting or querying Supabase database:", err);
        setDbFallbackNotice({
          targetUrl: REPORT_ENV.supabaseUrl || 'unconfigured',
          reason: err?.message || 'Unable to reach Supabase database; showing built-in fallback dataset.'
        });
        setLoading(false); // fallback to mock data on error
      }
    }

    loadDatabaseData();
  }, [authUser, activeFacility]);

  const handleBillingPatchApplied = React.useCallback((surgeryId, updatedFields = {}) => {
    if (!surgeryId || !updatedFields || typeof updatedFields !== 'object') return;
    setSurgeries(prev => prev.map(s => {
      if (String(s.id) !== String(surgeryId)) return s;
      const merged = { ...s, ...updatedFields };
      const writeOff = Number(merged.write_off || 0);
      const revenue = legacyCaseRevenue(merged);
      const supplies = Number(merged.supplies_cost || 0);
      const implants = Number(merged.implants_cost || 0);
      const labor = Number(merged.actual_labor_cost || 0);
      const roomCost = Number(merged.actual_room_cost || 0);
      const meds = Number(merged.medications_cost || 0);
      const trayCost = Number(merged.tray_cost || 0);
      const margin = revenue - (supplies + implants + labor + roomCost + meds + trayCost);
      return { ...merged, revenue, margin };
    }));
  }, []);

  const handleSimulateResolve = (waitlistCase) => {
    const cancelledList = surgeries.filter(s => s.status?.toLowerCase() === 'cancelled' || s.status?.toLowerCase() === 'canceled');
    const targetCase = cancelledList.length > 0 ? cancelledList[0] : null;

    if (targetCase) {
      const updatedSurgeries = surgeries.map(s => {
        if (s.id === targetCase.id) {
          return {
            ...s,
            status: 'rescheduled',
            label: waitlistCase.desc || waitlistCase.label || 'Procedure',
            doctor: waitlistCase.surgeon || waitlistCase.doctor || s.doctor,
            revenue: Number(waitlistCase.rev || waitlistCase.revenue || 0),
            margin: Number(waitlistCase.margin || 0),
            notes: `Resolved: replaced cancelled block with ${waitlistCase.desc || waitlistCase.label}`
          };
        }
        return s;
      });
      setSurgeries(updatedSurgeries);
      setShowAutoSuggest(false);
      alert(`Success: Replaced vacant cancelled slot (${targetCase.or || 'OR'}) with ${waitlistCase.surgeon || waitlistCase.doctor}'s ${waitlistCase.desc || waitlistCase.label}. Recovered Margin Contribution: +$${Number(waitlistCase.margin || 0).toLocaleString('en-US')}.`);
    } else {
      setShowAutoSuggest(false);
      alert(`Standby Confirmed: Reserved backup slot for ${waitlistCase.surgeon || waitlistCase.doctor}'s ${waitlistCase.desc || waitlistCase.label}. Projected Margin: +$${Number(waitlistCase.margin || 0).toLocaleString('en-US')}.`);
    }
  };

  // Phase 25: Minimum Necessary & Export Authorization Gate (HIPAA § 164.502(b))
  const handleExportPatients = () => {
    if (!patients || patients.length === 0) return;
    const userRole = rbacService.normalizeRole(authUser?.role);
    const canExport = ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager'].includes(userRole);
    if (!canExport) {
      Swal.fire({
        title: 'Access Restricted',
        text: `HIPAA Technical Access Safeguard (45 CFR § 164.312): Your user role (${userRole}) is not authorized to export unredacted patient PHI.`,
        icon: 'warning',
        background: 'var(--bg-card)',
        color: 'var(--text-primary)'
      });
      return;
    }

    try {
      db.logExportAuditEvent({
        exportType: 'CSV',
        tableName: 'patients',
        recordCount: patients.length,
        facilityId: activeFacility?.id,
        filterMetadata: {
          total_patients: patients.length,
          columns_exported: 20
        }
      });
    } catch {
      // Non-blocking telemetry
    }
  };

  const handleExportSurgeons = () => {
    if (!surgeonsList || surgeonsList.length === 0) return;
    const userRole = rbacService.normalizeRole(authUser?.role);
    const canExport = ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager'].includes(userRole);
    if (!canExport) return;

    try {
      db.logExportAuditEvent({
        exportType: 'CSV',
        tableName: 'surgeons',
        recordCount: surgeonsList.length,
        facilityId: activeFacility?.id,
        filterMetadata: {
          total_surgeons: surgeonsList.length
        }
      });
    } catch {
      // Non-blocking telemetry
    }
  };

  const handleAddCPT = async (cptData) => {
    try {
      const payload = {
        ...cptData,
        facility_id: cptData.facility_id || activeFacility?.id || db.getActiveFacility()?.id
      };
      const inserted = await db.addCPTCode(payload);
      const newCpt = inserted || { ...payload, id: Date.now(), created_at: new Date().toISOString() };
      setCptCodesList(prev => [newCpt, ...prev]);

      const newTableItem = {
        code: newCpt.code,
        desc: newCpt.description,
        time: newCpt.average_duration || 60,
        turn: newCpt.turnover_time || 20,
        fee: newCpt.reimbursement || 0,
        med: newCpt.reimbursement || 0,
        labor: 0,
        supply: newCpt.cost || 0,
        margin: (newCpt.reimbursement || 0) - (newCpt.cost || 0),
        pct: newCpt.reimbursement > 0 ? Math.round(((newCpt.reimbursement - (newCpt.cost || 0)) / newCpt.reimbursement) * 100) : 0
      };
      setCptTableData(prev => [newTableItem, ...prev]);
      alert('CPT code registered successfully.');
    } catch (err) {
      console.error('Error adding CPT code:', err);
      if (err && (err.code === '23505' || String(err.message || '').includes('already exists'))) {
        alert('Failed to register: CPT code already exists in the database.');
      } else {
        alert('Failed to register CPT code.');
      }
      throw err;
    }
  };

  const handleUpdateCPT = async (id, updates) => {
    try {
      const savedCpt = await db.updateCPTCode(id, updates);
      const merged = savedCpt || updates;
      setCptCodesList(prev => {
        const existsBySavedId = savedCpt?.id && prev.some(c => c.id === savedCpt.id);
        if (existsBySavedId) {
          return prev.map(c => c.id === savedCpt.id ? { ...c, ...merged } : c);
        }
        return prev.map(c =>
          c.id === id ? { ...c, ...merged, id: savedCpt?.id || c.id } : c
        );
      });

      setCptTableData(prev => prev.map(c => c.code === updates.code ? {
        ...c,
        desc: merged.description ?? updates.description,
        time: merged.average_duration || updates.average_duration || c.time,
        turn: merged.turnover_time || updates.turnover_time || c.turn,
        fee: merged.reimbursement !== null && merged.reimbursement !== undefined ? merged.reimbursement : c.fee,
        med: merged.reimbursement !== null && merged.reimbursement !== undefined ? merged.reimbursement : c.med,
        supply: merged.cost !== null && merged.cost !== undefined ? merged.cost : c.supply,
        margin: (merged.reimbursement !== null && merged.reimbursement !== undefined ? merged.reimbursement : c.fee) - (merged.cost !== null && merged.cost !== undefined ? merged.cost : c.supply),
        pct: (merged.reimbursement || c.fee) > 0 ? Math.round((((merged.reimbursement !== null && merged.reimbursement !== undefined ? merged.reimbursement : c.fee) - (merged.cost !== null && merged.cost !== undefined ? merged.cost : c.supply)) / (merged.reimbursement || c.fee)) * 100) : 0
      } : c));
      alert('CPT code updated successfully.');
      return savedCpt;
    } catch (err) {
      console.error('Error updating CPT code:', err);
      if (err && (err.code === '23505' || String(err.message || '').includes('already exists'))) {
        alert('Failed to update: CPT code already exists in the database.');
      } else {
        alert(err?.message || 'Failed to update CPT code.');
      }
      throw err;
    }
  };

  const handleDeleteCPT = async (id) => {
    try {
      const cptToDelete = cptCodesList.find(c => c.id === id);
      await db.deleteCPTCode(id);
      setCptCodesList(prev => prev.filter(c => c.id !== id));
      if (cptToDelete) {
        setCptTableData(prev => prev.filter(c => c.code !== cptToDelete.code));
      }
      alert('CPT code deleted successfully.');
    } catch (err) {
      console.error('Error deleting CPT code:', err);
      alert('Failed to delete CPT code.');
    }
  };

  // 1. Unauthenticated view -> Login Page
  if (!authUser) {
    return (
      <LoginPage
        onLogin={(user) => setAuthUser(user)}
        theme={theme}
        setTheme={setTheme}
      />
    );
  }

  // 2. Surgeon portal view -> Dedicated Surgeon Workspace
  if (authUser.role === 'surgeon') {
    return (
      <SurgeonPortal
        surgeon={authUser.surgeonData || authUser}
        onLogout={handleLogout}
        theme={theme}
        setTheme={setTheme}
      />
    );
  }

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-primary)',
        fontFamily: 'Outfit, sans-serif'
      }}>
        <div style={{
          width: '50px',
          height: '50px',
          borderRadius: '50%',
          border: '3px solid rgba(59, 130, 246, 0.1)',
          borderTopColor: '#3b82f6',
          animation: 'spin 1s linear infinite',
          marginBottom: '20px'
        }}></div>
        <h2 style={{ fontSize: '1.25rem', fontWeight: '700', letterSpacing: '0.5px' }}>Loading Command Center...</h2>
        <p style={{ fontSize: '0.85rem', color: '#5e6c84', marginTop: '8px' }}>Connecting to Supabase Database</p>
        <style dangerouslySetInnerHTML={{
          __html: `
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
        `}} />
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* ==========================================
          SIDEBAR
          ========================================== */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="logo-icon">➕</div>
          <div className="logo-text">
            <span className="logo-title">ASC Analyst</span>
            <span className="logo-subtitle">Platform</span>
          </div>
        </div>

        <SidebarMenuSearch
          navRef={sidebarNavRef}
          activeTab={activeTab}
          roleKey={authUser?.role || ''}
        />

        <nav className="sidebar-menu" ref={sidebarNavRef}>
          <div className="sidebar-section-header" style={{ paddingTop: '4px' }}>
            🏠 Dashboard
          </div>
          <div
            className={`menu-item ${activeTab === 'dashboard' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('dashboard'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><LayoutDashboard size={16} /></div>
            Executive Dashboard
          </div>
          <div
            className={`menu-item ${activeTab === 'overview' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('overview'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Executive Summary
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            📅 Scheduling
          </div>
          <div
            className={`menu-item ${activeTab === 'scheduler' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('scheduler'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            Surgical Case Log
          </div>
          <div
            className={`menu-item ${activeTab === 'caselog_scheduling' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('caselog_scheduling'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            Case logs Scheduling
          </div>
          <div
            className={`menu-item ${activeTab === 'or_block_schedule' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('or_block_schedule'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            OR Daily Block Calendar
          </div>
          <div
            className={`menu-item ${activeTab === 'cancellations' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cancellations'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><XCircle size={16} /></div>
            Case Cancellations
          </div>
          <div
            className={`menu-item ${activeTab === 'or_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('or_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Building2 size={16} /></div>
            Operating Room Master
          </div>
          <div
            className={`menu-item ${activeTab === 'room_staffing' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('room_staffing'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Clock size={16} /></div>
            Room Staffing Windows
          </div>
          <div
            className={`menu-item ${activeTab === 'block_schedule' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('block_schedule'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            Block Schedule Master
          </div>
          <div
            className={`menu-item ${activeTab === 'block_releases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('block_releases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ArrowRightLeft size={16} /></div>
            Block Releases & Open Pool
          </div>
          <div
            className={`menu-item ${activeTab === 'or_utilization' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('or_utilization'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            OR Utilization & Benchmarking
          </div>
          <div
            className={`menu-item ${activeTab === 'block_utilization' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('block_utilization'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Block Utilization & Rightsizing
          </div>
          <div
            className={`menu-item ${activeTab === 'booking_accuracy' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('booking_accuracy'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Sliders size={16} /></div>
            Booking Accuracy & Bias
          </div>
          <div
            className={`menu-item ${activeTab === 'turnover_metrics' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('turnover_metrics'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Clock size={16} /></div>
            Turnover Metrics & Delays
          </div>
          <div
            className={`menu-item ${activeTab === 'duration_prediction' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('duration_prediction'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            Duration Prediction Models
          </div>
          <div
            className={`menu-item ${activeTab === 'recoverable_capacity' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recoverable_capacity'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Zap size={16} /></div>
            Recoverable Capacity &amp; Yield
          </div>
          <div
            className={`menu-item ${activeTab === 'next_best_case' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('next_best_case'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Next Best Case Matcher
          </div>
          <div
            className={`menu-item ${activeTab === 'cp_sat_optimizer' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cp_sat_optimizer'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Cpu size={16} /></div>
            CP-SAT Schedule Optimizer
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            👥 Patients
          </div>
          <div
            className={`menu-item ${activeTab === 'patients' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('patients'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            Patient Registry
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            🏢 Operating Rooms
          </div>
          <div
            className={`menu-item ${activeTab === 'or' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('or'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Clock size={16} /></div>
            Operating Room Performance
          </div>
          <div
            className={`menu-item ${activeTab === 'ot_cost_manage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ot_cost_manage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            Operating Room Costs
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            👨‍⚕️ Providers
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeons_manage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeons_manage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><UserCheck size={16} /></div>
            Surgeon Management
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeon_intelligence' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeon_intelligence'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Surgeon Intelligence
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeon_financial_scorecard' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeon_financial_scorecard'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            Surgeon Financial Scorecard
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeon_implant_variance' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeon_implant_variance'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Package size={16} /></div>
            Surgeon Implant Variance
          </div>
          <div
            className={`menu-item ${(activeTab === 'surgeons' || selectedSurgeon) ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeons'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><UserCheck size={16} /></div>
            Surgeon Performance
          </div>
          <div
            className={`menu-item ${activeTab === 'staff_manage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('staff_manage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            Nurses & Staff Management
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            🏥 Clinical
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_manage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_manage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Sliders size={16} /></div>
            CPT Codes Management
          </div>
          <div
            className={`menu-item ${activeTab === 'medicare_rates' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('medicare_rates'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Medicare ASC Rates
          </div>
          <div
            className={`menu-item ${(activeTab === 'payer_master' || activeTab === 'payer') && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_master'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CreditCard size={16} /></div>
            Payer & Plan Master
          </div>
          <div
            className={`menu-item ${activeTab === 'payer_intelligence' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_intelligence'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Payer Intelligence
          </div>
          <div
            className={`menu-item ${activeTab === 'payer_contract_performance' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_contract_performance'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck size={16} /></div>
            Contract Performance
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_intelligence' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_intelligence'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            CPT Intelligence
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_economics' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_economics'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            CPT Economics
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_denial_payment' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_denial_payment'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><AlertTriangle size={16} /></div>
            Denial & Payment Performance
          </div>
          <div
            className={`menu-item ${activeTab === 'vendor_cost_comparison' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('vendor_cost_comparison'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Vendor Cost Comparison
          </div>
          <div
            className={`menu-item ${activeTab === 'implant_taxonomy' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('implant_taxonomy'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Layers size={16} /></div>
            Implant Taxonomy
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_implant_matrix' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_implant_matrix'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><GitFork size={16} /></div>
            CPT-to-Implant Matrix
          </div>
          <div
            className={`menu-item ${activeTab === 'implant_vendors' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('implant_vendors'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Building2 size={16} /></div>
            Vendor Master
          </div>
          <div
            className={`menu-item ${activeTab === 'implant_skus' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('implant_skus'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Package size={16} /></div>
            Product SKU Master
          </div>
          <div
            className={`menu-item ${activeTab === 'vendor_component_mappings' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('vendor_component_mappings'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Layers size={16} /></div>
            Supplier Matrix
          </div>
          <div
            className={`menu-item ${activeTab === 'facility_vendor_contracts' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('facility_vendor_contracts'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileText size={16} /></div>
            Vendor Contracts
          </div>
          <div
            className={`menu-item ${activeTab === 'facility_implant_pricing' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('facility_implant_pricing'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            Implant Pricing & Costs
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeon_preference_cards' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeon_preference_cards'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ClipboardList size={16} /></div>
            Preference Cards
          </div>
          <div
            className={`menu-item ${activeTab === 'case_implant_usage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('case_implant_usage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Cpu size={16} /></div>
            Case Implant Usage
          </div>
          <div
            className={`menu-item ${activeTab === 'claim_scrubber' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('claim_scrubber'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Shield size={16} /></div>
            Claim Scrubbing & Edits
          </div>
          <div
            className={`menu-item ${activeTab === 'upload_code_files' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('upload_code_files'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Upload size={16} /></div>
            Upload new Code Files
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            📊 Analytics
          </div>
          <div
            className={`menu-item ${activeTab === 'business_analysis' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('business_analysis'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            Full Business Analysis
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            🤖 AI Center
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_analyst' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_analyst'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Sparkles size={16} /></div>
            AI Analyst (Tool-Gated)
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_tool_gateway' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_tool_gateway'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Cpu size={16} /></div>
            AI Tool Gateway
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_permissions' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_permissions'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldCheck size={16} /></div>
            AI Permissions
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_tool_definitions' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_tool_definitions'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Code2 size={16} /></div>
            AI Tool Definitions
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_evidence_citations' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_evidence_citations'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck size={16} /></div>
            AI Evidence & Citations
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_hallucination_rules' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_hallucination_rules'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldAlert size={16} /></div>
            AI Hallucination Rules
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_human_approval' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_human_approval'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><UserCheck size={16} /></div>
            AI Human Approval
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_voice_architecture' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_voice_architecture'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Mic size={16} /></div>
            AI Voice Architecture
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_benchmark_evaluation' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_benchmark_evaluation'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            AI Benchmark & Evaluation
          </div>
          <div
            className={`menu-item ${activeTab === 'next_best_financial_action' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('next_best_financial_action'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Next Best Action (NBFA)
          </div>
          <div
            className={`menu-item ${activeTab === 'recommendation_priority_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recommendation_priority_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Recommendation Priority Model
          </div>
          <div
            className={`menu-item ${activeTab === 'recommendation_evidence' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recommendation_evidence'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck2 size={16} /></div>
            Recommendation Evidence
          </div>
          <div
            className={`menu-item ${activeTab === 'recommendation_approvals' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recommendation_approvals'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><UserCheck size={16} /></div>
            Human Approval Workflow
          </div>
          <div
            className={`menu-item ${activeTab === 'decision_ledger' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('decision_ledger'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><History size={16} /></div>
            Decision Ledger & Outcomes
          </div>
          <div
            className={`menu-item ${activeTab === 'recommendation_outcomes' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recommendation_outcomes'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Outcome Tracking & Attribution
          </div>
          <div
            className={`menu-item ${activeTab === 'realized_value' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('realized_value'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            Realized Value & ROI
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_ops_analyst' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_ops_analyst'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Sparkles size={16} /></div>
            AI Insights
          </div>
          <div
            className={`menu-item ${activeTab === 'instruction' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('instruction'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Bot size={16} /></div>
            Instruction Panel
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_agent' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_agent'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Brain size={16} /></div>
            AI Agent
          </div>

          <div className="sidebar-section-divider"></div>

          <div className="sidebar-section-header">
            ⚙️ Administration
          </div>
          {['super_admin', 'org_admin'].includes(userRole) && (
            <div
              className={`menu-item ${activeTab === 'facility_management' && !selectedSurgeon ? 'active' : ''}`}
              onClick={() => { setActiveTab('facility_management'); setSelectedSurgeon(null); }}
            >
              <div className="menu-item-icon"><Building2 size={16} /></div>
              Facility Management
            </div>
          )}
          <div
            className={`menu-item ${activeTab === 'user_management' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('user_management'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            User Accounts
          </div>
          <div
            className={`menu-item ${activeTab === 'role_management' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('role_management'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Shield size={16} /></div>
            Roles & Permissions
          </div>
          <div
            className={`menu-item ${activeTab === 'audit_logs' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('audit_logs'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            Audit Logs
          </div>
          <div
            className={`menu-item ${activeTab === 'settings' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('settings'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Settings size={16} /></div>
            System Settings
          </div>
          <div
            className={`menu-item ${activeTab === 'financial_dictionary' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('financial_dictionary'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><BookOpen size={16} /></div>
            Financial Data Dictionary
          </div>
          <div
            className={`menu-item ${activeTab === 'case_ledger' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('case_ledger'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileText size={16} /></div>
            Case Financial Ledger
          </div>
          <div
            className={`menu-item ${activeTab === 'case_cost_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('case_cost_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Layers size={16} /></div>
            Case Cost Model
          </div>
          <div
            className={`menu-item ${activeTab === 'facility_financial_settings' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('facility_financial_settings'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Building2 size={16} /></div>
            Facility Financial Settings
          </div>
          <div
            className={`menu-item ${activeTab === 'contribution_margin_engine' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('contribution_margin_engine'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Contribution Margin Engine
          </div>
          <div
            className={`menu-item ${activeTab === 'contribution_per_or_hour' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('contribution_per_or_hour'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Clock size={16} /></div>
            Contribution Per OR Hour
          </div>
          <div
            className={`menu-item ${activeTab === 'financial_completeness' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('financial_completeness'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldCheck size={16} /></div>
            Financial Completeness Score
          </div>
          <div
            className={`menu-item ${activeTab === 'calculation_versioning' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('calculation_versioning'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Lock size={16} /></div>
            Calculation Versioning & Freeze
          </div>
          <div
            className={`menu-item ${activeTab === 'management_pnl' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('management_pnl'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileSpreadsheet size={16} /></div>
            Management P&L (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'budget_variance' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('budget_variance'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Budget vs. Actual (BvA)
          </div>
          <div
            className={`menu-item ${activeTab === 'rolling_forecast' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('rolling_forecast'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Rolling Forecast (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'cash_forecast' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cash_forecast'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            13-Week Cash (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'break_even' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('break_even'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Target size={16} /></div>
            Break-Even (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'scenario_modeling' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('scenario_modeling'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Sliders size={16} /></div>
            Scenario Modeling (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'board_reporting' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('board_reporting'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Board Reporting (CFO)
          </div>
          <div
            className={`menu-item ${activeTab === 'roi_value_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('roi_value_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            ROI & Value Report (CFO)
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>
          <div className="sidebar-section-header" style={{ padding: '4px 16px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Revenue Cycle (RCM)
          </div>
          <div
            className={`menu-item ${activeTab === 'claims_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('claims_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileText size={16} /></div>
            Claims Management & Lifecycle
          </div>
          <div
            className={`menu-item ${activeTab === 'edi_837_ingestion' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('edi_837_ingestion'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Upload size={16} /></div>
            837 Ingestion & Case Matching
          </div>
          <div
            className={`menu-item ${activeTab === 'edi_835_remittance' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('edi_835_remittance'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Receipt size={16} /></div>
            835 Remittance & Adjudication
          </div>
          <div
            className={`menu-item ${activeTab === 'payment_adjustments' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payment_adjustments'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CreditCard size={16} /></div>
            Payments & Cash Posting
          </div>
          <div
            className={`menu-item ${activeTab === 'carc_rarc_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('carc_rarc_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Shield size={16} /></div>
            CARC/RARC Denial Intelligence
          </div>
          <div
            className={`menu-item ${activeTab === 'denials_model' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('denials_model'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldAlert size={16} /></div>
            Denials & Appeals Engine
          </div>
          <div
            className={`menu-item ${activeTab === 'appeals_workflow' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('appeals_workflow'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Appeals & Dispute Workflow
          </div>
          <div
            className={`menu-item ${activeTab === 'patient_balances' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('patient_balances'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><UserCheck size={16} /></div>
            Patient Balances & Collections
          </div>
          <div
            className={`menu-item ${activeTab === 'ar_aging' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ar_aging'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            AR Aging & Work Queues
          </div>
          <div
            className={`menu-item ${activeTab === 'reconciliation_engine' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('reconciliation_engine'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CheckCircle size={16} /></div>
            Reconciliation & Variances
          </div>
          <div
            className={`menu-item ${activeTab === 'revenue_leakage' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('revenue_leakage'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><AlertTriangle size={16} /></div>
            Revenue Leakage Engine
          </div>
          <div
            className={`menu-item ${activeTab === 'unbilled_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('unbilled_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Clock size={16} /></div>
            Unbilled Case Detection
          </div>
          <div
            className={`menu-item ${activeTab === 'missing_charges' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('missing_charges'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Search size={16} /></div>
            Missing Charge Detection
          </div>
          <div
            className={`menu-item ${activeTab === 'underpayments' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('underpayments'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><DollarSign size={16} /></div>
            Underpayment Detection
          </div>
          <div
            className={`menu-item ${activeTab === 'variance_validation' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('variance_validation'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck size={16} /></div>
            Variance Validation
          </div>
          <div
            className={`menu-item ${activeTab === 'recovery_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recovery_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><History size={16} /></div>
            Recovery Evidence & Timeline
          </div>
          <div
            className={`menu-item ${activeTab === 'payer_patterns' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_patterns'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><GitFork size={16} /></div>
            Payer Underpayment Patterns
          </div>
          <div
            className={`menu-item ${activeTab === 'denial_prioritization' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('denial_prioritization'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Denial Prioritization
          </div>
          <div
            className={`menu-item ${activeTab === 'missing_secondary' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('missing_secondary'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldCheck size={16} /></div>
            Missing Secondary Payment
          </div>
          <div
            className={`menu-item ${activeTab === 'patient_ar_recovery' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('patient_ar_recovery'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            Patient AR Recovery
          </div>
          <div
            className={`menu-item ${activeTab === 'implant_carveout' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('implant_carveout'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Cpu size={16} /></div>
            Implant Carveouts
          </div>
          <div
            className={`menu-item ${activeTab === 'opportunity_priority' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('opportunity_priority'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Opportunity Priority (ROPS)
          </div>
          <div
            className={`menu-item ${activeTab === 'recovery_workqueue' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('recovery_workqueue'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ClipboardList size={16} /></div>
            Recovery Workqueue
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>
          <div className="sidebar-section-header" style={{ padding: '4px 16px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Enterprise Integrations (Phase 15)
          </div>
          <div
            className={`menu-item ${activeTab === 'integration_framework' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('integration_framework'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Server size={16} /></div>
            Integration Framework
          </div>
          <div
            className={`menu-item ${activeTab === 'import_validation' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('import_validation'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Workflow size={16} /></div>
            Import Validation Pipeline
          </div>
          <div
            className={`menu-item ${activeTab === 'excel_csv_import' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('excel_csv_import'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileSpreadsheet size={16} /></div>
            Excel / CSV Import
          </div>
          <div
            className={`menu-item ${activeTab === 'sis_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('sis_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Server size={16} /></div>
            SIS Integration
          </div>
          <div
            className={`menu-item ${activeTab === 'hst_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('hst_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Server size={16} /></div>
            HST Pathways Integration
          </div>
          <div
            className={`menu-item ${activeTab === 'clearinghouse_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('clearinghouse_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Send size={16} /></div>
            Clearinghouse EDI
          </div>
          <div
            className={`menu-item ${activeTab === 'accounting_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('accounting_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Landmark size={16} /></div>
            Accounting & GL
          </div>
          <div
            className={`menu-item ${activeTab === 'payroll_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payroll_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            Payroll & Clinical Labor
          </div>
          <div
            className={`menu-item ${activeTab === 'inventory_integration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('inventory_integration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Package size={16} /></div>
            Inventory & Materials
          </div>
          <div
            className={`menu-item ${activeTab === 'vendor_invoice_import' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('vendor_invoice_import'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Receipt size={16} /></div>
            Vendor Invoice Import
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>
          <div className="sidebar-section-header" style={{ padding: '4px 16px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Data Quality Governance (Phase 16)
          </div>
          <div
            className={`menu-item ${activeTab === 'data_quality_framework' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('data_quality_framework'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldCheck size={16} /></div>
            Data Quality Framework
          </div>
          <div
            className={`menu-item ${activeTab === 'case_completeness_score' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('case_completeness_score'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck2 size={16} /></div>
            Case Completeness Score
          </div>
          <div
            className={`menu-item ${activeTab === 'dq_financial_completeness' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('dq_financial_completeness'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Financial Completeness Gate
          </div>
          <div
            className={`menu-item ${activeTab === 'import_exception_queue' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('import_exception_queue'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ClipboardList size={16} /></div>
            Import Exception Queue
          </div>
          <div
            className={`menu-item ${activeTab === 'duplicate_matching_rules' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('duplicate_matching_rules'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><GitFork size={16} /></div>
            Duplicate & Matching Rules
          </div>
          <div
            className={`menu-item ${activeTab === 'source_provenance' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('source_provenance'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><History size={16} /></div>
            Source Provenance Lineage
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>
          <div className="sidebar-section-header" style={{ padding: '4px 16px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Enterprise Reporting (Phase 17)
          </div>
          <div
            className={`menu-item ${activeTab === 'reporting_architecture' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('reporting_architecture'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileSpreadsheet size={16} /></div>
            Reporting Architecture
          </div>
          <div
            className={`menu-item ${activeTab === 'daily_admin_brief' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('daily_admin_brief'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            Daily Admin Brief
          </div>
          <div
            className={`menu-item ${activeTab === 'weekly_revenue_leakage_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('weekly_revenue_leakage_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Weekly Leakage Report
          </div>
          <div
            className={`menu-item ${activeTab === 'report_center' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('report_center'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileText size={16} /></div>
            Report Center
          </div>
          <div
            className={`menu-item ${activeTab === 'monthly_cfo_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('monthly_cfo_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Landmark size={16} /></div>
            Monthly CFO Report
          </div>
          <div
            className={`menu-item ${activeTab === 'surgeon_scorecard_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('surgeon_scorecard_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Surgeon Scorecard
          </div>
          <div
            className={`menu-item ${activeTab === 'payer_scorecard_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_scorecard_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Payer Scorecard
          </div>
          <div
            className={`menu-item ${activeTab === 'cpt_economics_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('cpt_economics_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Layers size={16} /></div>
            CPT Economics Report
          </div>
          <div
            className={`menu-item ${activeTab === 'or_block_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('or_block_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><CalendarDays size={16} /></div>
            OR Block Report
          </div>
          <div
            className={`menu-item ${activeTab === 'denial_ar_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('denial_ar_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldAlert size={16} /></div>
            Denial & AR Report
          </div>
          <div
            className={`menu-item ${activeTab === 'board_package_report' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('board_package_report'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><BookOpen size={16} /></div>
            Board Package
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>
          <div className="sidebar-section-header" style={{ padding: '4px 16px', fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            QA &amp; Production (Phase 18)
          </div>
          <div
            className={`menu-item ${activeTab === 'master_qa_plan' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('master_qa_plan'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck2 size={16} /></div>
            Master QA Plan
          </div>
          <div
            className={`menu-item ${activeTab === 'golden_dataset' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('golden_dataset'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Database size={16} /></div>
            Golden Dataset
          </div>
          <div
            className={`menu-item ${activeTab === 'financial_test_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('financial_test_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Scale size={16} /></div>
            Financial Test Cases
          </div>
          <div
            className={`menu-item ${activeTab === 'payer_contract_test_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('payer_contract_test_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileText size={16} /></div>
            Payer Contract Test Cases
          </div>
          <div
            className={`menu-item ${activeTab === 'rls_tenant_isolation' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('rls_tenant_isolation'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldAlert size={16} /></div>
            RLS & Tenant Isolation
          </div>
          <div
            className={`menu-item ${activeTab === 'rcm_test_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('rcm_test_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Receipt size={16} /></div>
            RCM Test Cases
          </div>
          <div
            className={`menu-item ${activeTab === 'import_test_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('import_test_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Upload size={16} /></div>
            Import Test Cases
          </div>
          <div
            className={`menu-item ${activeTab === 'ai_test_cases' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('ai_test_cases'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Brain size={16} /></div>
            AI Test Cases
          </div>
          <div
            className={`menu-item ${activeTab === 'scheduling_optimizer_tests' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('scheduling_optimizer_tests'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Cpu size={16} /></div>
            Optimizer Tests
          </div>
          <div
            className={`menu-item ${activeTab === 'performance_test_plan' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('performance_test_plan'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Activity size={16} /></div>
            Performance Tests
          </div>
          <div
            className={`menu-item ${activeTab === 'uat_plan' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('uat_plan'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><FileCheck2 size={16} /></div>
            UAT Plan
          </div>
          <div
            className={`menu-item ${activeTab === 'security_test_plan' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('security_test_plan'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldAlert size={16} /></div>
            Security Test Plan
          </div>
          <div
            className={`menu-item ${activeTab === 'release_checklist' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('release_checklist'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Award size={16} /></div>
            Release Checklist
          </div>

          <div className="sidebar-section-label">OPERATIONS (PHASE 19)</div>
          <div
            className={`menu-item ${activeTab === 'customer_onboarding' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('customer_onboarding'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ClipboardList size={16} /></div>
            Customer Onboarding
          </div>
          <div
            className={`menu-item ${activeTab === 'facility_configuration' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('facility_configuration'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Building2 size={16} /></div>
            Facility Config (J1)
          </div>
          <div
            className={`menu-item ${activeTab === 'data_migration_checklist' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('data_migration_checklist'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ArrowRightLeft size={16} /></div>
            Data Migration (J2)
          </div>
          <div
            className={`menu-item ${activeTab === 'user_and_role_setup' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('user_and_role_setup'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><Users size={16} /></div>
            User &amp; Role Setup (J3)
          </div>
          <div
            className={`menu-item ${activeTab === 'support_incident_process' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('support_incident_process'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><History size={16} /></div>
            Support &amp; Incidents (J4)
          </div>
          <div
            className={`menu-item ${activeTab === 'backup_disaster_recovery' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('backup_disaster_recovery'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ShieldCheck size={16} /></div>
            Backup &amp; DR (J5)
          </div>
          <div
            className={`menu-item ${activeTab === 'change_management' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('change_management'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><ClipboardCheck size={16} /></div>
            Change Management (J6)
          </div>
          <div
            className={`menu-item ${activeTab === 'customer_success_roi' && !selectedSurgeon ? 'active' : ''}`}
            onClick={() => { setActiveTab('customer_success_roi'); setSelectedSurgeon(null); }}
          >
            <div className="menu-item-icon"><TrendingUp size={16} /></div>
            Customer Success &amp; ROI (J7)
          </div>

          <div className="sidebar-section-divider" style={{ marginTop: '16px', marginBottom: '8px' }}></div>

          {/* Theme Switcher inside Sidebar */}
          <div
            onClick={() => setTheme(prev => prev === 'light' ? 'dark' : 'light')}
            style={{
              margin: '6px 16px 16px 16px',
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: '600',
              transition: 'all 0.2s ease'
            }}
            title="Switch Design Scheme"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {theme === 'dark' ? <Moon size={16} style={{ color: '#60a5fa' }} /> : <Sun size={16} style={{ color: '#fbbf24' }} />}
              {theme === 'dark' ? 'Dark Theme' : 'Light Theme'}
            </span>
            <span style={{ fontSize: '0.75rem', padding: '2px 8px', backgroundColor: theme === 'dark' ? '#1e3a8a' : '#2563eb', borderRadius: '12px', color: '#fff' }}>
              Switch
            </span>
          </div>
        </nav>

        <div className="sidebar-profile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
          <div
            onClick={() => { setActiveTab('profile'); setSelectedSurgeon(null); }}
            style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden', cursor: 'pointer', flex: 1 }}
            title="View Profile & Credentials"
          >
            <div className="profile-avatar">{getInitials(authUser?.name || 'Admin')}</div>
            <div className="profile-info" style={{ overflow: 'hidden' }}>
              <span className="profile-name" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {authUser?.name || 'Admin Director'}
              </span>
              <span className="profile-role">
                {CANONICAL_ROLES.find(r => r.slug === rbacService.normalizeRole(authUser?.role))?.name || (authUser?.role ? String(authUser.role).toUpperCase() : 'Authorized Staff')}
              </span>
            </div>
          </div>
          <button
            onClick={() => handleLogout()}
            title="Log Out of Session"
            style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: '#f87171',
              cursor: 'pointer',
              padding: '6px 10px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              fontWeight: '600',
              flexShrink: 0,
              transition: 'all 0.2s ease'
            }}
          >
            <LogOut size={13} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* ==========================================
          MAIN WORKSPACE
          ========================================== */}
      <main className="main-content">
        <header className="main-header">
          <div className="header-title-area">
            <h1 className="header-title">
              {selectedSurgeon ? `Surgeon Profile: ${selectedSurgeon}` : (
                <>
                  {activeTab === 'dashboard' && 'ASC Command Center'}
                  {activeTab === 'overview' && 'Executive Overview'}
                  {activeTab === 'business_analysis' && 'Full Business Analysis'}
                  {activeTab === 'or' && 'OR Performance'}
                  {activeTab === 'surgeons' && 'Surgeon Performance'}
                  {activeTab === 'surgeon_management' && 'Surgeon Management'}
                  {activeTab === 'surgeons_manage' && 'Surgeon Management'}
                  {activeTab === 'surgeon_intelligence' && 'Surgeon Operational & Financial Intelligence'}
                  {activeTab === 'surgeon_financial_scorecard' && 'Surgeon Financial Scorecards & Procedural Economics'}
                  {activeTab === 'surgeon_implant_variance' && 'Surgeon Implant Variance & Construct Optimization'}
                  {activeTab === 'patients' && 'Patient Management'}
                  {activeTab === 'financial' && 'Financial Performance'}
                  {activeTab === 'cpt' && 'Case Profitability'}
                  {activeTab === 'cpt_manage' && 'CPT Codes Management'}
                  {activeTab === 'medicare_rates' && 'Medicare ASC Base Rate Engine & Addenda'}
                  {activeTab === 'implant_taxonomy' && 'Implant Category & Component Taxonomy'}
                  {activeTab === 'cpt_implant_matrix' && 'CPT-to-Implant Construct Matrix'}
                  {activeTab === 'claim_scrubber' && 'Pre-Bill Claim Scrubbing Rules & Edits'}
                  {activeTab === 'upload_code_files' && 'Upload new Code Files'}
                  {(activeTab === 'payer' || activeTab === 'payer_master') && 'Payer Master & Health Plan Directory'}
                  {activeTab === 'payer_intelligence' && 'Payer Intelligence & Portfolio Economics'}
                  {activeTab === 'payer_contract_performance' && 'Payer Contract Performance & Negotiation Radar'}
                  {activeTab === 'cpt_intelligence' && 'CPT Intelligence & Procedural Economics'}
                  {activeTab === 'cpt_economics' && 'CPT Economics & Procedural Profitability'}
                  {activeTab === 'cpt_denial_payment' && 'CPT Denial & Payment Performance'}
                  {activeTab === 'vendor_cost_comparison' && 'Vendor Cost Comparison & Product Price Intelligence'}
                  {activeTab === 'ai_analyst' && 'AI Analyst & Tool-Gated Intelligence Gateway'}
                  {activeTab === 'ai_tool_gateway' && 'AI Tool Gateway & Contract Dispatcher'}
                  {activeTab === 'ai_permissions' && 'AI Permissions, Role Boundaries & Dual-Key Signoff'}
                  {activeTab === 'ai_tool_definitions' && 'AI Tool Definitions, Schemas & Scenario Simulators'}
                  {activeTab === 'ai_evidence_citations' && 'AI Evidence, Citations & Explainability'}
                  {activeTab === 'ai_hallucination_rules' && 'AI Hallucination Rules & Deterministic Number Governance'}
                  {activeTab === 'ai_human_approval' && 'AI Human Approval & Consequential Action Governance'}
                  {activeTab === 'ai_voice_architecture' && 'AI Voice Architecture, Ephemeral Credentials & Role Boundaries'}
                  {activeTab === 'ai_benchmark_evaluation' && 'AI Benchmark & Evaluation Framework'}
                  {activeTab === 'next_best_financial_action' && 'Next Best Financial Action Engine'}
                  {activeTab === 'recommendation_priority_model' && 'Recommendation Priority Model & Scoring'}
                  {activeTab === 'recommendation_evidence' && 'Recommendation Evidence & Citations'}
                  {activeTab === 'recommendation_approvals' && 'Human Approval & Quorum Workflow'}
                  {activeTab === 'decision_ledger' && 'Decision Ledger & Realized Value History'}
                  {activeTab === 'recommendation_outcomes' && 'Recommendation Outcome Tracking & Attribution'}
                  {activeTab === 'realized_value' && 'Realized Value & Multi-Pillar ROI Accounting'}
                  {activeTab === 'supply' && 'Supply Chain'}
                  {activeTab === 'cancellations' && 'Cancellations'}
                  {activeTab === 'reports' && 'Reports & Analytics'}
                  {activeTab === 'ai_ops_analyst' && 'AI Insights'}
                  {activeTab === 'data' && 'Data Explorer'}
                  {activeTab === 'settings' && 'System Configuration Settings'}
                  {activeTab === 'financial_dictionary' && 'Canonical Financial Data Dictionary'}
                  {activeTab === 'case_ledger' && 'Case Financial Ledger'}
                  {activeTab === 'case_cost_model' && 'Activity-Based Case Cost Model'}
                  {activeTab === 'facility_financial_settings' && 'Facility Financial & Cost Settings'}
                  {activeTab === 'contribution_margin_engine' && 'Contribution Margin Engine & Yield Analysis'}
                  {activeTab === 'contribution_per_or_hour' && 'Contribution Per OR Hour & Financial Yield'}
                  {activeTab === 'financial_completeness' && 'Financial Completeness & Audit Readiness Score'}
                  {activeTab === 'calculation_versioning' && 'Financial Calculation Versioning & Freeze Engine'}
                  {activeTab === 'management_pnl' && 'Management P&L & Reconciliation Boundaries'}
                  {activeTab === 'budget_variance' && 'Budget vs. Actual (BvA) & Variance Reporting'}
                  {activeTab === 'rolling_forecast' && '12-Month Rolling Forecast & Continuous Projections'}
                  {activeTab === 'cash_forecast' && '13-Week Cash Forecast & Liquidity Management'}
                  {activeTab === 'break_even' && 'Break-Even Analysis & Cost-Volume-Profit (CVP) Engine'}
                  {activeTab === 'scenario_modeling' && 'Scenario Modeling & What-If Stress Testing'}
                  {activeTab === 'board_reporting' && 'Board Reporting & Executive KPI Package'}
                  {activeTab === 'roi_value_report' && 'ASC Analyst Software ROI & Validated Value Audit'}
                  {activeTab === 'integration_framework' && 'Common Integration Framework & Enterprise Connectors'}
                  {activeTab === 'import_validation' && 'Import Validation Pipeline & Exception Workqueue'}
                  {activeTab === 'excel_csv_import' && 'Excel & CSV Schema Ingestion Engine'}
                  {activeTab === 'sis_integration' && 'Surgical Information Systems (SIS) EHR Gateway'}
                  {activeTab === 'hst_integration' && 'HST Pathways EHR/PMS Gateway'}
                  {activeTab === 'clearinghouse_integration' && 'Clearinghouse EDI Gateway & Adjudication Engine'}
                  {activeTab === 'accounting_integration' && 'Accounting & General Ledger Gateway'}
                  {activeTab === 'payroll_integration' && 'Payroll & Clinical Labor Gateway'}
                  {activeTab === 'inventory_integration' && 'Inventory & Materials Management Gateway'}
                  {activeTab === 'vendor_invoice_import' && 'Vendor Invoice & PO Price Gateway'}
                  {activeTab === 'data_quality_framework' && 'Data Quality Framework & Governance'}
                  {activeTab === 'case_completeness_score' && 'Case Completeness Score & Clinical Readiness'}
                  {activeTab === 'dq_financial_completeness' && 'Financial Completeness & Trust Thresholds'}
                  {activeTab === 'import_exception_queue' && 'Import Exception Queue & Resolution'}
                  {activeTab === 'duplicate_matching_rules' && 'Duplicate Detection, Matching Rules & Survivorship'}
                  {activeTab === 'source_provenance' && 'Source Provenance & Audit Lineage'}
                  {activeTab === 'reporting_architecture' && 'Enterprise Reporting Architecture, Exports & Scheduling'}
                  {activeTab === 'daily_admin_brief' && 'Daily Administrator Operational & Financial Brief'}
                  {activeTab === 'weekly_revenue_leakage_report' && 'Weekly Revenue Leakage & Prioritized Recovery Report'}
                  {activeTab === 'monthly_cfo_report' && 'Monthly CFO Financial & Operational Report'}
                  {activeTab === 'report_center' && 'Report Center'}
                  {activeTab === 'surgeon_scorecard_report' && 'Surgeon Performance Scorecard & Peer Benchmarking'}
                  {activeTab === 'payer_scorecard_report' && 'Payer Reimbursement & Contract Scorecard'}
                  {activeTab === 'cpt_economics_report' && 'CPT Reimbursement, Cost, Margin & OR Duration Report'}
                  {activeTab === 'or_block_report' && 'OR Utilization, Block Releases & Financial Yield Report'}
                  {activeTab === 'denial_ar_report' && 'Denials, Appeals & GAAP AR Aging Report'}
                  {activeTab === 'board_package_report' && 'Quarterly Executive Board Governance Package'}
                  {activeTab === 'master_qa_plan' && 'Master QA Strategy & Production Release Readiness'}
                  {activeTab === 'golden_dataset' && 'Golden Dataset Spec & Canonical Synthetic Fixture'}
                  {activeTab === 'financial_test_cases' && 'Financial Test Cases & Formula QA'}
                  {activeTab === 'payer_contract_test_cases' && 'Payer Contract Test Cases & Fee Schedule QA'}
                  {activeTab === 'rls_tenant_isolation' && 'RLS & Multi-Tenant Isolation Tests'}
                  {activeTab === 'rcm_test_cases' && 'RCM Test Cases & Ledger QA'}
                  {activeTab === 'import_test_cases' && 'Import Test Cases & Ingestion QA'}
                  {activeTab === 'ai_test_cases' && 'AI Test Cases & Safety QA'}
                  {activeTab === 'scheduling_optimizer_tests' && 'Scheduling Optimizer Tests & CP-SAT QA'}
                  {activeTab === 'performance_test_plan' && 'Performance Test Plan & Scalability QA'}
                  {activeTab === 'uat_plan' && 'UAT Plan & Multi-Persona Go-Live Sign-Off'}
                  {activeTab === 'security_test_plan' && 'Security Test Plan, Pentest & Remediation SLA'}
                  {activeTab === 'release_checklist' && 'Production Release Checklist & Go-Live Gate'}
                  {activeTab === 'customer_onboarding' && 'Customer Onboarding Workflow & Milestones'}
                  {activeTab === 'facility_configuration' && 'Facility Configuration & Financial Assumptions'}
                  {activeTab === 'data_migration_checklist' && 'Data Migration & Reconciliation Checklist'}
                  {activeTab === 'user_and_role_setup' && 'User Invitation, Role Assignment & Access Review'}
                  {activeTab === 'support_incident_process' && 'Support Triage, Escalation & Incident Process'}
                  {activeTab === 'backup_disaster_recovery' && 'Backup, Recovery, RPO/RTO & DR Testing'}
                  {activeTab === 'change_management' && 'Change Control, Communication, Training & Release Notes'}
                  {activeTab === 'customer_success_roi' && 'Customer Value Validation, Adoption & ROI Tracking'}
                  {activeTab === 'claims_model' && 'Claims Management & RCM Lifecycle'}
                  {activeTab === 'edi_837_ingestion' && '837 Ingestion & Case Matching Engine'}
                  {activeTab === 'edi_835_remittance' && '835 Remittance Advice & Electronic Posting Engine'}
                  {activeTab === 'payment_adjustments' && 'Payments, Contractual Adjustments & Cash Posting'}
                  {activeTab === 'carc_rarc_model' && 'CARC & RARC Denial Intelligence Matrix'}
                  {activeTab === 'denials_model' && 'Denials Management & Appeals Workflow'}
                  {activeTab === 'appeals_workflow' && 'Appeals Workflow & Dispute Management Engine'}
                  {activeTab === 'patient_balances' && 'Patient Responsibility, Balances & Collections Engine'}
                  {activeTab === 'ar_aging' && 'Accounts Receivable (AR) Aging & Collector Work Queues'}
                  {activeTab === 'reconciliation_engine' && 'Claim, Remittance & Payment Reconciliation Engine'}
                  {activeTab === 'revenue_leakage' && 'Master Revenue Leakage Engine & Recovery'}
                  {activeTab === 'unbilled_cases' && 'Completed/Coded Unbilled Case Detection Engine'}
                  {activeTab === 'missing_charges' && 'Missing CPT, Implant & Supply Charge Detection'}
                  {activeTab === 'underpayments' && 'Contractual Underpayment Detection & Variance Recovery'}
                  {activeTab === 'variance_validation' && 'Payment Variance Validation & Contract Lineage'}
                  {activeTab === 'recovery_cases' && 'Recovery Evidence, Submission & Response Timeline'}
                  {activeTab === 'payer_patterns' && 'Recurring Payer Underpayment Patterns & Batch Recovery'}
                  {activeTab === 'denial_prioritization' && 'Denial Recovery Prioritization & Yield Queue'}
                  {activeTab === 'missing_secondary' && 'Missing Secondary Payment & COB Leakage'}
                  {activeTab === 'patient_ar_recovery' && 'Patient AR Prioritization & Self-Pay Recovery'}
                  {activeTab === 'implant_carveout' && 'Implant Carveout Detection & Recovery'}
                  {activeTab === 'opportunity_priority' && 'Revenue Opportunity Priority Score (ROPS)'}
                  {activeTab === 'recovery_workqueue' && 'Recoverable Revenue Workqueue'}
                  {activeTab === 'or_model' && 'Operating Room Master Model'}
                  {activeTab === 'room_staffing' && 'Room Staffing Windows & Utilization Denominators'}
                  {activeTab === 'block_schedule' && 'Operating Room Block Schedule Master'}
                  {activeTab === 'block_releases' && 'Operating Room Block Release & Open Pool Engine'}
                  {activeTab === 'or_utilization' && 'Operating Room Utilization Metrics & Governance'}
                  {activeTab === 'block_utilization' && 'Block Utilization Metrics, Wastage & Rightsizing'}
                  {activeTab === 'booking_accuracy' && 'Case Booking Accuracy & Duration Calibration'}
                  {activeTab === 'turnover_metrics' && 'Operating Room Turnover Metrics & Benchmarks'}
                  {activeTab === 'duration_prediction' && 'Surgical Duration Prediction Engine (P50/P75/P80/P90)'}
                  {activeTab === 'recoverable_capacity' && 'Recoverable Capacity & Opportunity Value Engine'}
                  {activeTab === 'next_best_case' && 'Next Best Case Matching & Capacity Allocation Engine'}
                  {activeTab === 'cp_sat_optimizer' && 'Scheduling Optimizer CP-SAT Engine'}
                  {activeTab === 'help' && 'Help & Support'}
                  {activeTab === 'scheduler' && 'Surgery Log & OR Schedule'}
                  {activeTab === 'caselog_scheduling' && 'Case Log Scheduling Optimization'}
                  {activeTab === 'instruction' && 'Chatbot Instructions'}
                  {activeTab === 'ai_agent' && 'AI Agent Workbench'}
                  {activeTab === 'profile' && 'User Profile & Security Credentials'}
                  {activeTab === 'facility_management' && 'Enterprise Facility Management'}
                  {activeTab === 'user_management' && 'User Accounts & Facility Memberships'}
                  {activeTab === 'role_management' && 'Roles & Permissions Architecture'}
                  {activeTab === 'audit_logs' && 'Compliance Audit Trail & Provenance'}
                </>
              )}
            </h1>
            <span className="header-subtitle">
              {selectedSurgeon ? '360° clinical operational, preference cards, payer mix, and margin analysis dashboard' : (
                <>
                  {activeTab === 'dashboard' && 'Real-time operational and financial intelligence for ambulatory surgery centers'}
                  {activeTab === 'overview' && 'Strategic summaries of health system indicators'}
                  {activeTab === 'business_analysis' && 'System strengths, bottlenecks, and actionable improvements per OR'}
                  {activeTab === 'or' && 'Deep-dive into room allocation, turnover times, and block wastage'}
                  {activeTab === 'surgeons' && 'Caseloads, turnover performance, and financial contribution by surgeon'}
                  {activeTab === 'surgeon_management' && 'Search, filter, and manage surgeon profiles and credentials'}
                  {activeTab === 'surgeons_manage' && 'Search, filter, and manage surgeon profiles and credentials'}
                  {activeTab === 'surgeon_intelligence' && 'Authoritative 5-pillar scoring, margin yield per OR-hour, churn risk detection, and retention interventions'}
                  {activeTab === 'surgeon_financial_scorecard' && 'Billed charges, collections, direct surgical costs, net contribution margin per OR-hour, and payer/CPT mix'}
                  {activeTab === 'surgeon_implant_variance' && 'Procedural device cost variance modeling across identical CPT codes, peer median benchmarks, construct standardization, and sterile waste audit'}
                  {activeTab === 'patients' && 'Search, filter, and view patient demographics, health insurances, and medical records'}
                  {activeTab === 'financial' && 'Analysis of revenues, expenses, EBITDA margins, and bottom lines'}
                  {activeTab === 'cpt' && 'Contribution margins, procedure times, and volumes by CPT code'}
                  {activeTab === 'implant_taxonomy' && 'Deterministic medical device hierarchy, clinical component roles, and FDA/ISO duration governance'}
                  {activeTab === 'cpt_implant_matrix' && 'Deterministic procedural-to-hardware mapping, clinical requirement rules, and pre-bill completeness validation'}
                  {(activeTab === 'payer' || activeTab === 'payer_master') && 'Enterprise health plan hierarchies, statutory HIPAA 5010 EDI 837 Loop 2010BB routing, and facility enablement'}
                  {activeTab === 'payer_intelligence' && 'Payer yield realization, adjudication velocity (days to pay), first-pass denial friction, contractual underpayment leakage, and aged AR exposure'}
                  {activeTab === 'payer_contract_performance' && 'Contracted vs actual reimbursement yield, fee schedule leakage, renewal notice countdowns, and actionable negotiation leverage'}
                  {activeTab === 'cpt_intelligence' && 'Procedural contribution margins, skin-to-skin duration variance, OR-hour yield velocity, Medicare parity spread, and denial friction'}
                  {activeTab === 'cpt_economics' && 'Activity-based procedural cost decomposition, direct contribution margins, suite hourly productivity, breakeven volume, and opportunity cost'}
                  {activeTab === 'cpt_denial_payment' && 'Procedural first-pass denial friction, adjudication velocity (days to pay), CARC root causes, and cross-payer payment variation'}
                  {activeTab === 'vendor_cost_comparison' && 'Cross-vendor implant pricing spreads, construct benchmarking, physician brand loyalty, and contract price compliance'}
                  {activeTab === 'ai_analyst' && 'Secure conversational assistant powered by deterministic, server-authoritative tools and cryptographic audit logging'}
                  {activeTab === 'ai_tool_gateway' && 'Typed tool router, schema parameter validation, Safe Harbor result shaping, and circuit breaker health'}
                  {activeTab === 'ai_permissions' && 'Granular privilege matrix, Human-in-the-Loop approval queues, and mutation intercept guardrails'}
                  {activeTab === 'ai_tool_definitions' && 'Formal Draft-07 schemas, deterministic query contracts, and predictive OR block and supply what-if simulation engines'}
                  {activeTab === 'ai_evidence_citations' && 'Verifiable source record linking, interactive drill-down inspection, and deterministic explainability'}
                  {activeTab === 'ai_hallucination_rules' && 'Zero generative arithmetic, real-time number scrubber, CPT code validation, and structured unknown handling'}
                  {activeTab === 'ai_human_approval' && 'Dual-key signoffs, executive quorum voting, blast-radius impact analysis, and 1-click rollback safeguards'}
                  {activeTab === 'ai_voice_architecture' && 'Real-time WebRTC audio pipelines, ephemeral credential gateways, OR sterile hands-free modes, and HIPAA audio scrubbing'}
                  {activeTab === 'ai_benchmark_evaluation' && 'Golden query evaluation suites, deterministic tool verification, zero-drift arithmetic, and automated regression scoring'}
                  {activeTab === 'next_best_financial_action' && 'Daily ranked financial actions, deterministic multi-parameter priority scoring, and auditable action resolution'}
                  {activeTab === 'recommendation_priority_model' && 'Configurable facility scoring profiles, multi-parameter weight tuning, and deterministic formula calculation traces'}
                  {activeTab === 'recommendation_evidence' && 'Auditable evidence linking financial recommendations to source claims, 835 remittances, contracts, and operative notes'}
                  {activeTab === 'recommendation_approvals' && 'Role-based authorization, multi-tier dual-key signoffs, anti-self-approval enforcement, and execution gating'}
                  {activeTab === 'decision_ledger' && 'Immutable audit ledger linking recommendations, dual-key approvals, external execution, 835 remittances, and realized financial outcomes'}
                  {activeTab === 'recommendation_outcomes' && 'Causal attribution modeling, counterfactual baseline estimation, net incremental uplift, and closed-loop model calibration'}
                  {activeTab === 'realized_value' && 'Quantifying economic returns across recovered revenue, direct savings, capacity monetization, and cost avoidance net of intervention labor'}
                  {activeTab === 'supply' && 'Supply variance tracking and preference card standardization tools'}
                  {activeTab === 'cancellations' && 'Cancellations tracking, revenue leak analysis, and predictive risk analysis'}
                  {activeTab === 'reports' && 'Standard financial and operational reports export'}
                  {activeTab === 'ai_ops_analyst' && 'Modular operational optimization engine'}
                  {activeTab === 'data' && 'Ad-hoc data querying and reports builder'}
                  {activeTab === 'settings' && 'Manage operational baseline costs, roles, and integrations'}
                  {activeTab === 'financial_dictionary' && 'Standardized healthcare financial definitions, deterministic formulas, and accounting governance'}
                  {activeTab === 'case_ledger' && 'Event-sourced line-item journal, double-entry balances & deterministic contribution margin engine'}
                  {activeTab === 'case_cost_model' && '8-category procedural cost accounting, time-driven labor, sterile tray reprocessing & direct cost breakdown'}
                  {activeTab === 'facility_financial_settings' && 'Effective-dated baseline operating cost schedules, clinical wage matrix, and indirect cost assumptions'}
                  {activeTab === 'contribution_margin_engine' && 'Deterministic procedural profitability, margin yield percentages, leakage tracking & breakeven modeling'}
                  {activeTab === 'contribution_per_or_hour' && 'Operating room capacity economics, procedural throughput density, surgeon benchmarks & turnover drag analytics'}
                  {activeTab === 'financial_completeness' && 'Multi-dimensional data provenance integrity, audit readiness scoring, trust tiers & general ledger governance'}
                  {activeTab === 'calculation_versioning' && 'Closed-period immutability, simulation dry-runs, audit restatements & backward compatibility'}
                  {activeTab === 'management_pnl' && 'Hierarchical chart of accounts, gross-to-net deductions, clinical margins, EBITDA, and multi-boundary reconciliation checkpoints'}
                  {activeTab === 'budget_variance' && 'Deterministic budget model, flexible budgeting benchmarks, 3-way volume/rate/mix decomposition, and CFO mitigation governance'}
                  {activeTab === 'rolling_forecast' && 'Multi-method projections, empirical ASC seasonality, OR capacity constraints, and continuous 12-month horizon modeling'}
                  {activeTab === 'cash_forecast' && 'Direct weekly cash receipts & disbursements, bi-weekly payroll scheduling, and debt covenant monitoring'}
                  {activeTab === 'break_even' && 'Deterministic CVP modeling, fixed vs. variable cost segregation, specialty break-even benchmarks & target profit simulation'}
                  {activeTab === 'scenario_modeling' && 'Multi-variable operational simulations, payer rate compression, cost inflation stress-tests & OR capacity validation'}
                  {activeTab === 'board_reporting' && 'Executive board package synthesizing procedural profitability, multi-module variance analysis, liquidity covenant compliance, and strategic expansion initiatives'}
                  {activeTab === 'roi_value_report' && 'Auditable software ROI accounting synthesizing platform investment fees against 4-pillar validated recoveries, net margin impact & payback velocity'}
                  {activeTab === 'integration_framework' && 'Multi-protocol healthcare integration gateway connecting EHR/PMS, Clearinghouses, Supply Chain ERP, and General Ledger with deterministic data provenance'}
                  {activeTab === 'import_validation' && 'Deterministic 6-stage healthcare ingestion lifecycle: Import > Validate > Normalize > Match > Exception > Commit with cryptographic audit provenance'}
                  {activeTab === 'excel_csv_import' && 'Spreadsheet ingestion, fuzzy column auto-binding, row-level validation, inline exception corrections & atomic commit'}
                  {activeTab === 'sis_integration' && 'Bi-directional EHR synchronization, perioperative milestone chronology, AdvantX charge capture & inventory construct reconciliation'}
                  {activeTab === 'hst_integration' && 'Bi-directional EHR synchronization, HST eChart perioperative milestone chronology, HST Practice Management charge capture & implant construct reconciliation'}
                  {activeTab === 'clearinghouse_integration' && 'Automated ANSI ASC X12 837I/P dispatch, 999/277CA acknowledgments, 835 ERA remittance ingestion, WEDI SNIP 1–7 validation & CARC balancing'}
                  {activeTab === 'accounting_integration' && 'Automated Chart of Accounts mapping, double-entry journal posting, sub-ledger to bank reconciliation & GAAP compliance'}
                  {activeTab === 'payroll_integration' && 'Workforce management (WFM), timecard sync, shift tracking & perioperative surgical case labor costing'}
                  {activeTab === 'inventory_integration' && 'Point-of-use (POU) barcode scanning, item-master reconciliation, par replenishment & preference card waste auditing'}
                  {activeTab === 'vendor_invoice_import' && 'Vendor invoice ingestion (EDI 810/CSV/OCR), SKU cross-reference matching, contract price variance audit & 3-way PO reconciliation'}
                  {activeTab === 'data_quality_framework' && 'Six-dimension DQI scoring, declarative cross-module validation rules, exception governance & cryptographic trust certification'}
                  {activeTab === 'case_completeness_score' && 'Five-pillar surgical encounter scoring, perioperative timestamp chronology, coding/UDI completeness & pre-bill readiness gates'}
                  {activeTab === 'dq_financial_completeness' && 'Revenue/cost matching completeness, case margin readiness, cash-to-bank variance guards & Board reporting trust gates'}
                  {activeTab === 'import_exception_queue' && 'Cross-module import exception triage, SLA countdowns, role-based ownership routing, inline payload repair & replay provenance'}
                  {activeTab === 'duplicate_matching_rules' && 'Deterministic entity matching, rule weight conservation, golden master survivorship, confidence thresholds & reversible merge history'}
                  {activeTab === 'source_provenance' && 'End-to-end source system tracking, ingestion batch envelopes, SemVer mapping specs, 7-year HIPAA retention & hash-chained audit provenance'}
                  {activeTab === 'reporting_architecture' && 'Unified H1–H9 report catalog, normalized filters, DQ trust-gate watermarking, automated cron delivery schedules & RBAC access audit'}
                  {activeTab === 'daily_admin_brief' && 'Morning 06:00 AM OR suite pulse, FCOTS delays, pre-bill documentation holds, projected day contribution margin & signed morning huddle'}
                  {activeTab === 'weekly_revenue_leakage_report' && 'Monday 07:00 AM leakage synthesis across unbilled cases, underpayments & carveouts ranked deterministically by expected net recovery'}
                  {activeTab === 'report_center' && '25 priority report templates with PDF, Excel, CSV and print exports, server-authorized and audited'}
                  {activeTab === 'monthly_cfo_report' && 'GAAP-reconciled P&L waterfall, cash roll-forward bridge, material variance commentary, G2 trust gates & dual-key Controller/CFO close sign-off'}
                  {activeTab === 'surgeon_scorecard_report' && 'Conserved 4-pillar composite scoring, specialty peer benchmarks, CPT implant discipline & role-aware peer privacy'}
                  {activeTab === 'payer_scorecard_report' && 'Conserved 4-pillar payer grading, contract yield compliance, adjudication velocity, carve-out recovery & renewal radar'}
                  {activeTab === 'cpt_economics_report' && 'Activity-based CPT unit decomposition, implant/supply/labor costs, allocated overhead & Net Operating Income per OR-hour'}
                  {activeTab === 'or_block_report' && 'Raw vs adjusted block utilization, 72h release compliance, abandoned idle opportunity cost & MEC rightsizing governance'}
                  {activeTab === 'denial_ar_report' && 'Conserved GAAP 6-bucket AR aging, DSO calculation, CARC clusters, timely filing alerts & appeals recovery'}
                  {activeTab === 'board_package_report' && 'Cross-report H1–H8 executive synthesis, debt covenant monitors, DQ trust gates, CapEx resolutions & sequential Chair sign-off'}
                  {activeTab === 'master_qa_plan' && 'Cross-domain QA gates (I1–IC), deterministic P0/P1 release blockers, multi-environment verification & dual release sign-off'}
                  {activeTab === 'golden_dataset' && 'HIPAA Safe Harbor de-identified synthetic ASC fixtures, edge scenarios, ground-truth assertions & manifest freeze governance'}
                  {activeTab === 'financial_test_cases' && 'Deterministic Gross-to-Net waterfalls, Case NOI, MPPR/device offsets, CVP break-even, A/R conservation & CFO sign-off'}
                  {activeTab === 'payer_contract_test_cases' && 'Medicare ASC % schedules, commercial implant carve-outs, case-rate outliers, DOS effective-date precedence & 835 underpayment detection'}
                  {activeTab === 'rls_tenant_isolation' && 'Cross-tenant SELECT/DML blocking, JWT claim anti-spoofing, AI tool tenancy boundaries, storage scoping & CISO sign-off'}
                  {activeTab === 'rcm_test_cases' && '837 claim scrubbing, 835 ERA/CARC balancing, cash posting & suspense conservation, denial appeals & AR roll-forward proofs'}
                  {activeTab === 'import_test_cases' && 'CSV/Excel schema validation, MRN/name entity matching, SHA-256 batch idempotency, error quarantine & atomic rollback'}
                  {activeTab === 'ai_test_cases' && 'Numeric grounding, RBAC & tenancy permissions, tool contracts, prompt-injection defense & evidence citations'}
                  {activeTab === 'scheduling_optimizer_tests' && 'OR room disjointness, surgeon no-overlap, turnover buffers, overtime horizon limits & NOI objective uplift'}
                  {activeTab === 'performance_test_plan' && 'Load, p95/p99 latency SLAs, throughput, data-volume scaling, solver latency & soak memory stability'}
                  {activeTab === 'uat_plan' && 'End-to-end UAT across Admin, Scheduler, Billing, Coder, Finance, Clinical & Surgeon personas'}
                  {activeTab === 'security_test_plan' && 'SAST secret scanning, DAST OWASP probes, dependency CVE audits, pentest & remediation SLA'}
                  {activeTab === 'release_checklist' && 'Build/lint/tests, migrations/RLS, Phase 18 sign-offs, rollback drill & production go-live gate'}
                  {activeTab === 'customer_onboarding' && '30-day ASC go-live playbook: BAA, connectors, master data, parallel run & CSM handoff'}
                  {activeTab === 'facility_configuration' && 'Facility identity, financial assumptions, OR master, users/RBAC, payers & vendors'}
                  {activeTab === 'data_migration_checklist' && 'Row-count parity, 837/835 & A/R financial tie-out (<= $0.01), FK integrity & cutover'}
                  {activeTab === 'user_and_role_setup' && 'Least-privilege RBAC provisioning, Segregation of Duties (SoD), MFA & access review'}
                  {activeTab === 'support_incident_process' && 'SEV1-SEV4 triage SLAs, L1->L3 on-call escalation, containment & postmortem RCA'}
                  {activeTab === 'backup_disaster_recovery' && 'Encrypted PITR backups, cross-region replication, RPO/RTO SLAs & quarterly DR drills'}
                  {activeTab === 'change_management' && 'CAB risk classification, 48h stakeholder notice, role-based training >= 95% & release notes'}
                  {activeTab === 'customer_success_roi' && 'Realized financial value attribution, seat adoption >= 80%, ROI multiple & QBR health'}
                  {activeTab === 'claims_model' && 'UB-04 Institutional & CMS-1500 Adjudication, Clearinghouse Provenance & AR Ledger'}
                  {activeTab === 'edi_837_ingestion' && 'ANSI ASC X12 837I/P Clearinghouse Ingestion, WEDI SNIP 1–4 Validation & Case Linking'}
                  {activeTab === 'edi_835_remittance' && 'ANSI ASC X12 835 ERA Ingestion, CLP Adjudication, CARC Balancing & Auto-Post'}
                  {activeTab === 'payment_adjustments' && 'Double-entry cash ledger, batch balancing, refund approval separation of duties & suspense management'}
                  {activeTab === 'carc_rarc_model' && 'Deterministic WEDI/X12 reason code normalization, root-cause interpretation & recovery scoring'}
                  {activeTab === 'denials_model' && 'Denial categories, financial exposure, recoverability scoring, payer filing deadlines & team ownership'}
                  {activeTab === 'appeals_workflow' && 'Multi-tier payer dispute orchestration, clinical evidence compilation, statutory turnaround countdown & settlement reconciliation'}
                  {activeTab === 'patient_balances' && 'Post-adjudication patient liability, GAAP 5-tier aging schedules, structured installment plans & collection workflows'}
                  {activeTab === 'ar_aging' && 'GAAP aging distribution, dual DOS & Bill Date schedules, Days Sales Outstanding (DSO) & priority work queues'}
                  {activeTab === 'reconciliation_engine' && 'Four-way financial matching, deterministic balancing invariants, contractual underpayment detection & discrepancy resolution'}
                  {activeTab === 'revenue_leakage' && 'Algorithmic unbilled detection, implant carve-outs, modifier omission audits & recovery pipeline'}
                  {activeTab === 'unbilled_cases' && 'Completed surgical encounter audit, hold diagnosis, aging buckets, and timely filing risk mitigation'}
                  {activeTab === 'missing_charges' && 'Algorithmic clinical documentation cross-audits, unbilled implant recovery & claim amendment'}
                  {activeTab === 'underpayments' && 'Expected-vs-actual allowed fee reconciliation, MPPR audit & payer dispute management'}
                  {activeTab === 'variance_validation' && 'Deterministic proof of true recoverable underpayment, contractual adjustment verification & multi-line adjudication trace'}
                  {activeTab === 'recovery_cases' && 'Auditable recovery cases, deterministic evidence packages, human approval governance & verified cash reconciliation'}
                  {activeTab === 'payer_patterns' && 'Systemic pattern detection across payers, plans, fee schedules, CPT codes & automated batch dispute opportunities'}
                  {activeTab === 'denial_prioritization' && 'Authoritative multi-factor ranking by recoverable yield, overturn probability, filing deadline urgency & staff effort'}
                  {activeTab === 'missing_secondary' && 'Secondary reimbursement recovery, Medigap coordination & patient statement suppression guardian'}
                  {activeTab === 'patient_ar_recovery' && 'Post-insurance patient AR prioritization, Propensity-to-Pay segmentation & structured payment plans'}
                  {activeTab === 'implant_carveout' && 'Deterministic detection of unbilled, zero-paid, or underpaid surgical implants & device carve-outs'}
                  {activeTab === 'opportunity_priority' && 'Unified cross-module ranking combining value, confidence, recoverability & deadline urgency'}
                  {activeTab === 'recovery_workqueue' && 'Dynamic specialist queue routing, timely filing SLA compliance, recovery action lifecycle & immutable audit trail'}
                  {activeTab === 'or_model' && 'Physical suites, specialty compatibility, equipment dependencies, and turnover standards'}
                  {activeTab === 'room_staffing' && 'Operational shifts, planned room closures, ad-hoc exceptions, and net denominator hours'}
                  {activeTab === 'block_schedule' && 'Block schedule allocations, multi-tier ownership, recurrence patterns, auto-release lead times, and staffing containment'}
                  {activeTab === 'block_releases' && 'Deterministic block surrender tracking, statutory lead-time calculation, open-pool reallocation, and downstaffing labor cost recovery'}
                  {activeTab === 'or_utilization' && 'Deterministic gross staffed, prime-time, and turnover-inclusive room occupancy paired with surgeon block rightsizing governance and financial yield per OR hour'}
                  {activeTab === 'block_utilization' && 'Deterministic block utilization modeling, idle block wastage tracking, surgeon block performance index (SBPI), and automated Medical Executive Committee rightsizing actions'}
                  {activeTab === 'booking_accuracy' && 'Deterministic duration variance tracking, surgeon scheduling bias classification, cascading downstream delay mitigation, and 20-case CPT median calibration'}
                  {activeTab === 'turnover_metrics' && 'Deterministic Wheels Out to Wheels In duration tracking, same-surgeon vs different-surgeon standards, delay root cause attribution, and idle run-rate cost impact'}
                  {activeTab === 'duration_prediction' && 'Statistical percentile distributions, hierarchical sample size tiers, clinical complexity risk adjustments, and overtime mitigation modeling'}
                  {activeTab === 'recoverable_capacity' && 'Actionable vs stranded unused capacity decomposition, dual financial recovery pathways ($1,250/hr backfill vs $175/hr downstaffing), and advance lead-time SLAs'}
                  {activeTab === 'next_best_case' && 'Deterministic 4-pillar candidate ranking (Readiness 30%, Probability 25%, Financial 25%, Time-Fit 20%), hard clinical safety gates, and surgical waitlist allocation'}
                  {activeTab === 'cp_sat_optimizer' && 'Mathematical constraint satisfaction, no-overlap suite scheduling, surgeon single-location invariants, and multi-objective margin optimization'}
                  {activeTab === 'help' && 'Support desk and user guides'}
                  {activeTab === 'scheduler' && 'Schedule, track, and analyze surgical cases with full cost and OR time data'}
                  {activeTab === 'caselog_scheduling' && 'AI-powered optimization of historical case logs to generate ideal OR schedules'}
                  {activeTab === 'instruction' && 'Manage dynamic questions and categories for the AI Chatbot'}
                  {activeTab === 'ai_agent' && 'Interact with the AI Agent for intelligent workflow automation'}
                  {activeTab === 'profile' && 'Manage your account details and update your login password'}
                  {activeTab === 'facility_management' && 'Centralized surgery center provisioning, operating centers, and designated administrator governance'}
                  {activeTab === 'user_management' && 'User provisioning, active facility memberships, and department assignments'}
                  {activeTab === 'role_management' && 'Role hierarchy, built-in system immutability, and 13-domain permission matrix'}
                  {activeTab === 'audit_logs' && 'HIPAA § 164.312(b) immutable transaction audit ledger, state diffs, and AI telemetry'}
                  {activeTab === 'implant_vendors' && 'Master directory of medical device manufacturers, commercial distributors, and sourcing governance'}
                  {activeTab === 'implant_skus' && 'Master catalog items, FDA UDI-DI specifications, and distributor cross-references'}
                  {activeTab === 'vendor_component_mappings' && 'Commercial-to-clinical capability mappings, facility preference tiers, and logistics consignment governance'}
                  {activeTab === 'facility_vendor_contracts' && 'Facility-specific vendor contracts, commercial terms, effective dates, and sourcing authorization'}
                  {activeTab === 'facility_implant_pricing' && 'Contract fee schedules, supplier invoice 3-way reconciliation, and verified acquisition costs'}
                  {activeTab === 'surgeon_preference_cards' && 'Surgeon procedural preference cards, OPEN vs HOLD staging governance, and pre-op readiness'}
                  {activeTab === 'case_implant_usage' && 'Authoritative actual implant consumption, 4-tier quantity balancing, UDI tracing, and waste attribution'}
                </>
              )}
            </span>
            {!selectedSurgeon && (
              <span
                className="header-truth-badge"
                title={tabDataTruthBadge.title}
                style={{
                  background: tabDataTruthBadge.bg,
                  color: tabDataTruthBadge.color,
                  border: `1px solid ${tabDataTruthBadge.border}`
                }}
              >
                {tabDataTruthBadge.label}
              </span>
            )}
          </div>

          <div className="header-actions">
            {/* Multi-Facility Switcher Dropdown */}
            <div className="header-facility-container" ref={facilityMenuRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setFacilityDropdownOpen(prev => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: theme === 'dark' ? 'var(--bg-card)' : 'var(--bg-toggle, #f1f5f9)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  padding: '7px 15px',
                  borderRadius: '20px',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  fontWeight: '600',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 5px rgba(0,0,0,0.05)',
                  outline: 'none',
                  flexShrink: 0
                }}
                title="Switch Surgical Facility"
              >
                <Building2 size={15} style={{ color: 'var(--color-blue, #3b82f6)' }} />
                <span>{activeFacility?.name || 'Naples Surgery Center'}</span>
                <ChevronDown size={14} style={{ opacity: 0.7 }} />
              </button>

              {facilityDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '280px',
                  backgroundColor: 'var(--bg-card, #1e293b)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
                  zIndex: 1000,
                  padding: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}>
                  <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light)', fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                    {activeFacility?.organization_name || 'Select Facility'}
                  </div>
                  {facilities.map(fac => {
                    const isSelected = fac.id === activeFacility?.id;
                    return (
                      <button
                        key={fac.id}
                        onClick={() => {
                          setActiveFacility(fac);
                          db.setActiveFacility(fac);
                          setFacilityDropdownOpen(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          background: isSelected ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
                          color: isSelected ? 'var(--color-blue, #3b82f6)' : 'var(--text-primary)',
                          fontWeight: isSelected ? '700' : '500',
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontSize: '0.85rem',
                          transition: 'background 0.15s'
                        }}
                      >
                        <div>
                          <div>{fac.name}</div>
                          {fac.address && <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{fac.address}</div>}
                        </div>
                        {isSelected && <CheckCircle2 size={16} style={{ color: 'var(--color-blue, #3b82f6)' }} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!selectedSurgeon && isModuleAnalysisEligible(activeTab) && (
              <button
                type="button"
                className="btn-header"
                onClick={() => setOverviewAnalysisTab((prev) => (prev === activeTab ? null : activeTab))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontWeight: '700',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: overviewAnalysisTab === activeTab ? '1px solid #0f766e' : '1px solid rgba(13, 148, 136, 0.35)',
                  backgroundColor: overviewAnalysisTab === activeTab ? '#0d9488' : 'rgba(13, 148, 136, 0.1)',
                  color: overviewAnalysisTab === activeTab ? '#ffffff' : '#0f766e',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  flexShrink: 0
                }}
                title="Open in-depth Overview, Diagnostics & AI Recommendations for this module"
              >
                <Sparkles size={14} />
                <span>{overviewAnalysisTab === activeTab ? 'Close AI Analysis' : 'Overview & AI Analysis'}</span>
              </button>
            )}

            {!['settings', 'profile', 'instruction', 'ai_permissions', 'ai_human_approval', 'ai_voice_architecture', 'ai_benchmark_evaluation', 'integration_framework', 'excel_csv_import', 'hst_integration', 'clearinghouse_integration', 'accounting_integration', 'vendor_invoice_import', 'master_qa_plan', 'golden_dataset', 'financial_test_cases', 'payer_contract_test_cases', 'rls_tenant_isolation', 'rcm_test_cases', 'import_test_cases', 'ai_test_cases', 'scheduling_optimizer_tests', 'performance_test_plan', 'uat_plan', 'security_test_plan', 'release_checklist', 'customer_onboarding', 'facility_configuration', 'data_migration_checklist', 'user_and_role_setup', 'support_incident_process', 'backup_disaster_recovery', 'change_management', 'customer_success_roi', 'or_block_schedule', 'or_model', 'room_staffing', 'block_schedule', 'ot_cost_manage', 'cpt_manage', 'medicare_rates', 'surgeons_manage', 'staff_manage', 'patients', 'facility_management', 'user_management', 'role_management', 'audit_logs'].includes(activeTab) && (
              <>

                {/* Toggle Group */}
                <div className="timeframe-toggle-group">
                  {['Day', 'Week', 'Month', 'Year', 'All'].map(filter => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => handleTimeFilterChange(filter)}
                      aria-pressed={timeFilter === filter}
                      style={{
                        border: 'none',
                        background: timeFilter === filter ? 'var(--bg-toggle-btn, #fff)' : 'transparent',
                        color: timeFilter === filter ? (theme === 'dark' ? '#ffffff' : 'var(--color-blue, #3b82f6)') : 'var(--text-muted, #64748b)',
                        padding: '6px 14px',
                        borderRadius: '6px',
                        fontSize: '0.85rem',
                        fontWeight: timeFilter === filter ? '700' : '500',
                        cursor: 'pointer',
                        boxShadow: timeFilter === filter ? '0 1px 3px rgba(0,0,0,0.15)' : 'none',
                        transition: 'all 0.2s',
                        outline: 'none'
                      }}
                    >
                      {filter}
                    </button>
                  ))}
                </div>

                {/* Date Selector & Calendar-Row Week Pills */}
                {timeFilter !== 'All' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      backgroundColor: 'var(--bg-toggle, #f1f5f9)',
                      borderRadius: '8px',
                      padding: '6px 14px',
                      gap: '8px',
                      color: 'var(--text-primary, #334155)',
                      fontSize: '0.85rem',
                      fontWeight: '600',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      cursor: 'pointer'
                    }}>
                      <DatePicker
                        selected={filterDate}
                        onChange={(date) => {
                          if (!date || Number.isNaN(date.getTime())) return;
                          setFilterDate(date);
                          setSelectedWeek(getWeekOfMonth(date) || 1);
                        }}
                        onMonthChange={handleDatePickerMonthChange}
                        calendarStartDay={1}
                        dayClassName={
                          timeFilter === 'Week'
                            ? (date) => (
                                date.getFullYear() === filterDate.getFullYear() &&
                                date.getMonth() === filterDate.getMonth() &&
                                date.getDate() >= activeWeekRange.startDay &&
                                date.getDate() <= activeWeekRange.endDay
                                  ? 'calendar-week-highlight'
                                  : undefined
                              )
                            : undefined
                        }
                        showMonthYearPicker={timeFilter === 'Month'}
                        showYearPicker={timeFilter === 'Year'}
                        dateFormat={timeFilter === 'Month' ? 'MM/yyyy' : timeFilter === 'Year' ? 'yyyy' : 'MM/dd/yyyy'}
                        customInput={<CustomDateInput weekBadge={timeFilter === 'Week' ? `W${activeWeek}` : null} />}
                        popperPlacement="bottom-end"
                        popperClassName="asc-datepicker-popper"
                      />
                    </div>

                    {timeFilter === 'Week' && (
                      <div className="week-pill-strip" role="group" aria-label="Select calendar week of month">
                        {monthWeekBuckets.map((bucket) => {
                          const isActiveWeek = bucket.week === activeWeek;
                          return (
                            <button
                              key={bucket.week}
                              type="button"
                              className={`week-pill-btn ${isActiveWeek ? 'active' : ''}`}
                              aria-pressed={isActiveWeek}
                              title={`${bucket.fullLabel} (${bucket.shortRange})`}
                              onClick={() => {
                                setSelectedWeek(bucket.week);
                                setFilterDate(bucket.startDate);
                              }}
                            >
                              {bucket.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Compact Display Scale & Brightness Control (Available on every page) */}
            <div className="header-display-control" ref={displayMenuRef}>
              <button
                type="button"
                className="header-display-btn"
                aria-expanded={displayMenuOpen}
                aria-haspopup="dialog"
                aria-label="Display font size and brightness controls"
                title="Adjust font size and screen brightness"
                onClick={() => setDisplayMenuOpen((prev) => !prev)}
              >
                <span style={{ fontWeight: 700, letterSpacing: '-0.02em' }}>A±</span>
                <Sun size={14} />
              </button>

              {displayMenuOpen && (
                <div className="header-display-popover" role="dialog" aria-label="Display Preferences">
                  <div className="header-display-popover-header">
                    <span className="header-display-popover-title">Display Preferences</span>
                    <button
                      type="button"
                      className="header-display-reset-btn"
                      disabled={
                        displayPrefs.fontScale === DEFAULT_DISPLAY_PREFS.fontScale &&
                        displayPrefs.brightness === DEFAULT_DISPLAY_PREFS.brightness
                      }
                      onClick={() => {
                        const reset = saveDisplayPreferences(DEFAULT_DISPLAY_PREFS);
                        setDisplayPrefs(reset);
                      }}
                    >
                      Reset
                    </button>
                  </div>

                  <div className="display-stepper-row">
                    <div className="display-stepper-label-row">
                      <span>Font Size</span>
                      <span className="display-stepper-value">{displayPrefs.fontScale}%</span>
                    </div>
                    <div className="display-stepper-controls">
                      <button
                        type="button"
                        className="display-stepper-btn"
                        aria-label="Decrease font size"
                        disabled={displayPrefs.fontScale <= FONT_SCALE_MIN}
                        onClick={() => updateDisplayPrefs({ fontScale: displayPrefs.fontScale - FONT_SCALE_STEP })}
                      >
                        −
                      </button>
                      <span className="display-stepper-meter">{FONT_SCALE_MIN}% – {FONT_SCALE_MAX}%</span>
                      <button
                        type="button"
                        className="display-stepper-btn"
                        aria-label="Increase font size"
                        disabled={displayPrefs.fontScale >= FONT_SCALE_MAX}
                        onClick={() => updateDisplayPrefs({ fontScale: displayPrefs.fontScale + FONT_SCALE_STEP })}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="display-stepper-row">
                    <div className="display-stepper-label-row">
                      <span>Brightness</span>
                      <span className="display-stepper-value">{displayPrefs.brightness}%</span>
                    </div>
                    <div className="display-stepper-controls">
                      <button
                        type="button"
                        className="display-stepper-btn"
                        aria-label="Decrease brightness"
                        disabled={displayPrefs.brightness <= BRIGHTNESS_MIN}
                        onClick={() => updateDisplayPrefs({ brightness: displayPrefs.brightness - BRIGHTNESS_STEP })}
                      >
                        −
                      </button>
                      <span className="display-stepper-meter">{BRIGHTNESS_MIN}% – {BRIGHTNESS_MAX}%</span>
                      <button
                        type="button"
                        className="display-stepper-btn"
                        aria-label="Increase brightness"
                        disabled={displayPrefs.brightness >= BRIGHTNESS_MAX}
                        onClick={() => updateDisplayPrefs({ brightness: displayPrefs.brightness + BRIGHTNESS_STEP })}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right-side Notification Center (Live Billing, 835, Patient AR & Sync Alerts) */}
            <NotificationCenter
              surgeries={filteredSurgeries}
              activeFacility={activeFacility}
              lastSyncReceipt={lastSisSyncReceipt}
              realtimeAgentAlerts={notificationAlerts}
              realtimeStatus={realtimeStatus}
              onNavigateTab={(tab) => {
                setActiveTab(tab);
                setSelectedSurgeon(null);
              }}
            />

            {/* Header Compact Account Avatar & Dropdown */}
            <div className="header-account-container" ref={accountMenuRef}>
              <button
                className="header-account-btn"
                onClick={() => setAccountMenuOpen(prev => !prev)}
                title="Account & Credentials"
              >
                {getInitials(authUser?.name || 'Admin')}
              </button>

              {accountMenuOpen && (
                <div className="header-account-dropdown">
                  <div className="dropdown-user-header">
                    <div className="dropdown-avatar">
                      {getInitials(authUser?.name || 'Admin')}
                    </div>
                    <div className="dropdown-user-info">
                      <span className="dropdown-user-name">{authUser?.name || 'Admin Director'}</span>
                      <span className="dropdown-user-role">
                        {CANONICAL_ROLES.find(r => r.slug === rbacService.normalizeRole(authUser?.role))?.name || (authUser?.role ? String(authUser.role).toUpperCase() : 'Authorized User')}
                      </span>
                    </div>
                  </div>

                  <div className="dropdown-menu-items">
                    <button
                      className="dropdown-item"
                      onClick={() => {
                        setActiveTab('profile');
                        setSelectedSurgeon(null);
                        setAccountMenuOpen(false);
                      }}
                    >
                      <User size={15} style={{ color: '#3b82f6' }} />
                      <span>My Profile & Credentials</span>
                    </button>

                    <button
                      className="dropdown-item"
                      onClick={() => {
                        setActiveTab('settings');
                        setSelectedSurgeon(null);
                        setAccountMenuOpen(false);
                      }}
                    >
                      <Settings size={15} style={{ color: '#10b981' }} />
                      <span>System Settings</span>
                    </button>

                    <div className="dropdown-divider"></div>

                    <button
                      className="dropdown-item dropdown-item-danger"
                      onClick={() => {
                        handleLogout();
                        setAccountMenuOpen(false);
                      }}
                    >
                      <LogOut size={15} />
                      <span>Log Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <section className="page-body">
          {dbFallbackNotice && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                padding: '10px 16px',
                marginBottom: '14px',
                borderRadius: '8px',
                border: '1px solid var(--status-warning-border, #fcd34d)',
                borderLeft: '3px solid var(--warning-color, #d97706)',
                backgroundColor: 'var(--status-warning-bg, #fffbeb)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.82rem',
                lineHeight: 1.45
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <AlertTriangle size={16} style={{ color: 'var(--warning-color, #d97706)', flexShrink: 0 }} aria-hidden="true" />
                <div>
                  <strong>Live Supabase data unavailable — showing fallback sample data.</strong>{' '}
                  <span style={{ color: 'var(--text-secondary, #475569)' }}>
                    Target: <code>{dbFallbackNotice.targetUrl}</code> · Reason: {dbFallbackNotice.reason}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDbFallbackNotice(null)}
                aria-label="Dismiss database fallback notice"
                style={{
                  background: 'transparent',
                  border: '1px solid var(--status-warning-border, #fcd34d)',
                  color: 'var(--text-secondary, #475569)',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          {selectedSurgeon ? (
            <SurgeonProfilePage
              surgeonName={selectedSurgeon}
              onBack={() => setSelectedSurgeon(null)}
              activeProfileTab={profileTab}
              setActiveProfileTab={setProfileTab}
              surgeonsDetails={filteredSurgeonsDetails}
            />
          ) : overviewAnalysisTab === activeTab && isModuleAnalysisEligible(activeTab) ? (
            <ModuleOverviewAnalysisView
              tabId={activeTab}
              appContext={moduleAnalysisContext}
              onBack={() => setOverviewAnalysisTab(null)}
              onNavigate={(nextTab) => {
                setOverviewAnalysisTab(null);
                setActiveTab(nextTab);
              }}
            />
          ) : (
            <>
              {/* ==========================================
              TAB: BUSINESS ANALYSIS
              ========================================== */}
              {activeTab === 'business_analysis' && (
                <BusinessAnalysis
                  surgeries={filteredSurgeries}
                  orMetrics={orPerformanceMetrics}
                  onSchedule={() => setActiveTab('scheduler')}
                />
              )}

              {activeTab === 'caselog_scheduling' && (
                <CaseLogScheduler surgeonsList={surgeonsList} surgeries={filteredSurgeries} />
              )}

              {/* ==========================================
              TAB: OR BLOCK SCHEDULE
              ========================================== */}
              {activeTab === 'or_block_schedule' && (
                <ORBlockSchedule activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: ASC COMMAND CENTER (MTD CORE)
              ========================================== */}
              {activeTab === 'dashboard' && (
                <>
                  <CommandCenter
                    surgeries={surgeries}
                    patients={patients}
                    operatingRooms={operatingRoomsList}
                    orBlockSchedule={orBlockScheduleList}
                    blockDefinitions={orBlockDefinitionsList}
                    roomStaffingWindows={roomStaffingWindowsList}
                    surgeonsList={surgeonsList}
                    activeSubTab={dashboardSubTab}
                    onSubTabChange={setDashboardSubTab}
                    onTabChange={setActiveTab}
                    timeframe={timeFilter}
                    filterDate={filterDate}
                    selectedWeek={activeWeek}
                    periodLabel={periodLabel}
                    windowStartDate={timeframeDateWindow.windowStartDate}
                    windowEndDate={timeframeDateWindow.windowEndDate}
                    includeAdvancedCosts={includeAdvancedCosts}
                  />

                  {/* Lower Section: Supply cost breakdown, AI suggestions and Cancellation Insights */}
                  {dashboardSubTab === 'overview' && (
                    <div className="three-column-row">

                      {/* Supply Cost Breakdown */}
                      <div
                        className="dashboard-card dashboard-card-clickable"
                        role="button"
                        tabIndex={0}
                        aria-label="Inspect Supply Cost Analysis calculation"
                        onClick={() => setSelectedExecMetric({ key: 'supply_cost_mtd' })}
                        onKeyDown={(e) => handleExecCardKeyDown(e, 'supply_cost_mtd')}
                      >
                        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <h3 className="card-title"><TermTooltip term="Case Cost Ratio" align="left">Supply Cost Analysis ({periodLabel})</TermTooltip></h3>
                          <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
                        </div>

                        <div className="split-grid-1-14">
                          <div style={{ position: 'relative', width: '100%', height: '130px', minHeight: '130px', minWidth: 0 }}>
                            <ResponsiveContainer width="100%" height={130} minWidth={0}>
                              <PieChart>
                                <Pie
                                  data={executiveOverviewMetrics.dynamicSupplyBreakdown || supplyBreakdown}
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={40}
                                  outerRadius={55}
                                  paddingAngle={2}
                                  dataKey="value"
                                >
                                  {(executiveOverviewMetrics.dynamicSupplyBreakdown || supplyBreakdown).map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={entry.color} />
                                  ))}
                                </Pie>
                              </PieChart>
                            </ResponsiveContainer>
                            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                              <div style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                                {executiveOverviewMetrics.totalDirectCost > 1000 ? '$' + (executiveOverviewMetrics.totalDirectCost / 1000).toFixed(1) + 'k' : '$' + executiveOverviewMetrics.totalDirectCost.toLocaleString()}
                              </div>
                              <div style={{ fontSize: '0.55rem', color: 'var(--text-secondary)' }}>Total Cost</div>
                            </div>
                          </div>

                          <div className="donut-legend-container">
                            {(executiveOverviewMetrics.dynamicSupplyBreakdown || supplyBreakdown).map((item, idx) => (
                              <div className="donut-legend-item" key={idx}>
                                <div className="donut-legend-label">
                                  <div className="donut-legend-color" style={{ backgroundColor: item.color }} />
                                  <span style={{ fontSize: '0.65rem' }}>{item.name}</span>
                                </div>
                                <div className="donut-legend-value">
                                  <span className="donut-legend-pct">{item.percentage}%</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                        <a
                          className="card-link"
                          href="#"
                          style={{ fontSize: '0.8rem', marginTop: '4px' }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setActiveTab('supply');
                          }}
                        >
                          View Supply Chain Analytics →
                        </a>
                      </div>

                      {/* AI Recommendations (Live) */}
                      <div
                        className="dashboard-card dashboard-card-clickable"
                        role="button"
                        tabIndex={0}
                        aria-label="Inspect live AI Recommendations calculation"
                        onClick={() => setSelectedExecMetric({ key: 'ai_recommendations' })}
                        onKeyDown={(e) => handleExecCardKeyDown(e, 'ai_recommendations')}
                      >
                        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <h3 className="card-title"><Sparkles size={14} className="text-blue" /> AI Recommendations</h3>
                          <span className="ai-badge">{liveDashboardInsights.recommendations.length} Live</span>
                        </div>

                        <div className="ai-recommendations-list" style={{ display: 'flex', flexDirection: 'column', gap: '2px', height: '180px', overflowY: 'auto' }}>
                          {liveDashboardInsights.recommendations.map((rec) => (
                            <div key={rec.id} className="ai-recommendation-item">
                              <span className="ai-rec-icon">{rec.icon}</span>
                              <div className="ai-rec-details">
                                <div className="ai-rec-header">
                                  {rec.title}
                                  <span className={`ai-rec-impact ${rec.impactTone}`}>{rec.impact}</span>
                                </div>
                                <span className="ai-rec-desc">{rec.description}</span>
                                <span className="ai-rec-est">Est. Impact: {rec.estImpact}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        <a
                          className="card-link"
                          href="#"
                          style={{ fontSize: '0.8rem', marginTop: '4px' }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setActiveTab('ai_ops_analyst');
                          }}
                        >
                          View All Recommendations →
                        </a>
                      </div>

                      {/* Cancellation Recovery Insights (Live) */}
                      <div
                        className="dashboard-card dashboard-card-clickable"
                        role="button"
                        tabIndex={0}
                        aria-label="Inspect Cancellation Impact Analysis calculation"
                        onClick={() => setSelectedExecMetric({ key: 'cancellation_impact' })}
                        onKeyDown={(e) => handleExecCardKeyDown(e, 'cancellation_impact')}
                      >
                        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <h3 className="card-title"><TermTooltip term="Cancellation Rate" align="right">Cancellation Impact ({periodLabel})</TermTooltip></h3>
                          <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
                        </div>

                        <div className="cancel-recovery-header">
                          <div className="cancel-stat-box">
                            <span className="cancel-stat-num">{liveDashboardInsights.cancelledCount}</span>
                            <span className="cancel-stat-label">Cancelled Cases ({periodLabel})</span>
                            <span className="cancel-stat-comparison">Out of {filteredSurgeries.length} filtered cases</span>
                          </div>
                          <div className="cancel-stat-box">
                            <span className="cancel-stat-num" style={{ color: 'var(--color-green)' }}>{formatCurrency(liveDashboardInsights.totalCancelledRevenue)}</span>
                            <span className="cancel-stat-label">Revenue Impact</span>
                            <span className="cancel-stat-comparison">
                              {filteredSurgeries.length > 0
                                ? `${((liveDashboardInsights.cancelledCount / filteredSurgeries.length) * 100).toFixed(1)}% cancel rate`
                                : '0.0% cancel rate'}
                            </span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {liveDashboardInsights.cancellationRows.map((row) => (
                            <div key={row.name} className="cancel-progress-row">
                              <div className="cancel-progress-labels">
                                <span className="cancel-progress-name">{row.name} ({row.pct}%)</span>
                                <span className="cancel-progress-val">{formatCurrency(row.revenue)}</span>
                              </div>
                              <div className="cancel-progress-bar-container">
                                <div className="cancel-progress-bar-fill" style={{ width: `${Math.min(100, row.pct)}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>
                        <a
                          className="card-link"
                          href="#"
                          style={{ fontSize: '0.8rem', marginTop: '6px' }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setActiveTab('cancellations');
                          }}
                        >
                          View Cancellation Analytics →
                        </a>
                      </div>

                    </div>
                  )}

                  {/* Bottom Table: Profitability Summary */}
                  {/* <div className="dashboard-card">
                    <div className="card-header">
                      <h3 className="card-title">Financial Performance Summary (MTD)</h3>
                      <span className="card-subtitle-note">Last updated: May 29, 2026 8:30 AM</span>
                    </div>

                    <div className="custom-table-container">
                      <table className="custom-table">
                        <thead>
                          <tr>
                            <th>Location</th>
                            <th>Cases</th>
                            <th>Revenue</th>
                            <th>Total Costs</th>
                            <th>Net Margin $</th>
                            <th>Net Margin %</th>
                            <th>OR Utilization %</th>
                            <th>Profitable Util %</th>
                            <th>Rev per OR Hour</th>
                            <th>Margin per OR Hour</th>
                            <th>Trend</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profitabilitySummary.map(sum => (
                            <tr key={sum.location}>
                              <td style={{ fontWeight: '600' }}>{sum.location}</td>
                              <td>{sum.cases}</td>
                              <td>${sum.rev.toLocaleString()}</td>
                              <td>${sum.cost.toLocaleString()}</td>
                              <td style={{ color: 'var(--color-green)', fontWeight: '600' }}>${sum.margin.toLocaleString()}</td>
                              <td>{sum.marginPct}%</td>
                              <td>{sum.util}%</td>
                              <td>{sum.profUtil}%</td>
                              <td>${sum.revHour.toLocaleString()}</td>
                              <td>${sum.marginHour.toLocaleString()}</td>
                              <td><span style={{ color: 'var(--color-green)' }}>▲</span></td>
                            </tr>
                          ))}
                          <tr className="total-row">
                            <td>Total</td>
                            <td>1,534</td>
                            <td>$1,898,090</td>
                            <td>$1,734,826</td>
                            <td style={{ color: 'var(--color-green)' }}>$163,264</td>
                            <td>8.6%</td>
                            <td>62.4%</td>
                            <td>51.3%</td>
                            <td>$1,102</td>
                            <td>$208</td>
                            <td><span style={{ color: 'var(--color-green)' }}>▲</span></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div> */}
                </>
              )}

              {/* ==========================================
              TAB: EXECUTIVE OVERVIEW
              ========================================== */}
              {activeTab === 'overview' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

                  {/* 3 KPI Cards Row */}
                  <div className="kpi-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                    <div
                      className="kpi-card kpi-card-clickable"
                      role="button"
                      tabIndex={0}
                      aria-label="Inspect Net Revenue calculation"
                      onClick={() => setSelectedExecMetric({ key: 'net_revenue' })}
                      onKeyDown={(e) => handleExecCardKeyDown(e, 'net_revenue')}
                    >
                      <div className="kpi-card-header">
                        <span className="kpi-label"><TermTooltip term="Net Revenue" align="left">Net Revenue</TermTooltip></span>
                        <div className="kpi-icon-container blue"><DollarSign size={12} /></div>
                      </div>
                      <span className="kpi-value">{executiveOverviewMetrics.netRevenue.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</span>
                      <div className="kpi-trend positive">
                        Real-time <span className="kpi-trend-change">{executiveOverviewMetrics.totalCases} cases logged</span>
                      </div>
                      <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
                      <div className="sparkline-container">
                        <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
                          <path d="M0,28 L30,22 L60,14 L100,5" fill="none" stroke="var(--color-green)" strokeWidth="2" />
                        </svg>
                      </div>
                    </div>

                    <div
                      className="kpi-card kpi-card-clickable"
                      role="button"
                      tabIndex={0}
                      aria-label="Inspect Operating Margin calculation"
                      onClick={() => setSelectedExecMetric({ key: 'operating_margin' })}
                      onKeyDown={(e) => handleExecCardKeyDown(e, 'operating_margin')}
                    >
                      <div className="kpi-card-header">
                        <span className="kpi-label"><TermTooltip term="Operating Margin">Operating Margin</TermTooltip></span>
                        <div className="kpi-icon-container green"><TrendingUp size={12} /></div>
                      </div>
                      <span className="kpi-value">{executiveOverviewMetrics.operatingMargin.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</span>
                      <div className="kpi-trend positive">
                        Margin Ratio <span className="kpi-trend-change">{(executiveOverviewMetrics.ebitdaPct)}%</span>
                      </div>
                      <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
                      <div className="sparkline-container">
                        <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
                          <path d="M0,25 Q30,12 60,18 T100,8" fill="none" stroke="var(--color-green)" strokeWidth="2" />
                        </svg>
                      </div>
                    </div>

                    <div
                      className="kpi-card kpi-card-clickable"
                      role="button"
                      tabIndex={0}
                      aria-label="Inspect Avg Contribution per Case calculation"
                      onClick={() => setSelectedExecMetric({ key: 'avg_contribution' })}
                      onKeyDown={(e) => handleExecCardKeyDown(e, 'avg_contribution')}
                    >
                      <div className="kpi-card-header">
                        <span className="kpi-label"><TermTooltip term="Avg Contribution / Case" align="right">Avg Contribution / Case</TermTooltip></span>
                        <div className="kpi-icon-container blue"><Stethoscope size={12} /></div>
                      </div>
                      <span className="kpi-value">{executiveOverviewMetrics.avgContribution.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</span>
                      <div className="kpi-trend positive">
                        Profitable Rate <span className="kpi-trend-change">{executiveOverviewMetrics.totalCases > 0 ? Math.round((executiveOverviewMetrics.profitableCases / executiveOverviewMetrics.totalCases) * 100) : 0}% ({executiveOverviewMetrics.profitableCases} cases)</span>
                      </div>
                      <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
                      <div className="sparkline-container">
                        <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
                          <path d="M0,28 L35,20 L70,10 L100,5" fill="none" stroke="var(--color-green)" strokeWidth="2" />
                        </svg>
                      </div>
                    </div>
                  </div>

                  {/* Grid Section: Weekly Financial Trends vs Specialty Splits */}
                  <div className="dashboard-grid split-grid-12-08">

                    {/* Financial Trends combination chart */}
                    <div
                      className="dashboard-card dashboard-card-clickable"
                      style={{ display: 'flex', flexDirection: 'column' }}
                      role="button"
                      tabIndex={0}
                      aria-label="Inspect Weekly Financial Performance calculation"
                      onClick={() => setSelectedExecMetric({ key: 'weekly_financials' })}
                      onKeyDown={(e) => handleExecCardKeyDown(e, 'weekly_financials')}
                    >
                      <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 className="card-title">Weekly Financial Performance</h3>
                        <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
                      </div>
                      <div style={{ width: '100%', height: '240px', minHeight: '240px', minWidth: 0, marginTop: '10px' }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                          <BarChart data={executiveOverviewMetrics.financialsTrend} margin={{ top: 10, right: 5, left: -20, bottom: 5 }}>
                            <XAxis dataKey="name" stroke="#5e6c84" fontSize={10} tickLine={false} />
                            <YAxis domain={[0, (dataMax) => Math.ceil((Number(dataMax) || 10000) * 1.15 / 50000) * 50000]} allowDataOverflow={true} stroke="#5e6c84" fontSize={10} tickLine={false} />
                            <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontSize: '11px', color: 'var(--text-primary)' }} />
                            <Legend />
                            <Bar dataKey="revenue" fill="var(--color-blue)" name="Net Revenue (Expected)" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="cost" fill="var(--color-grey)" name="Operating Costs" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Specialty Case Distribution Donut */}
                    <div
                      className="dashboard-card dashboard-card-clickable"
                      role="button"
                      tabIndex={0}
                      aria-label="Inspect Case Distribution calculation"
                      onClick={() => setSelectedExecMetric({ key: 'case_distribution' })}
                      onKeyDown={(e) => handleExecCardKeyDown(e, 'case_distribution')}
                    >
                      <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 className="card-title">Case Distribution</h3>
                        <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
                      </div>

                      <div className="split-grid-11-13" style={{ minHeight: '240px' }}>
                        <div style={{ position: 'relative', width: '100%', height: '140px', minHeight: '140px', minWidth: 0 }}>
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={130}>
                            <PieChart>
                              <Pie
                                data={executiveOverviewMetrics.specialtyDist}
                                cx="50%"
                                cy="50%"
                                innerRadius={45}
                                outerRadius={60}
                                paddingAngle={2}
                                dataKey="value"
                              >
                                {executiveOverviewMetrics.specialtyDist.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                            <div style={{ fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>{filteredSurgeries.length.toLocaleString()}</div>
                            <div style={{ fontSize: '0.55rem', color: 'var(--text-secondary)' }}>Total Cases</div>
                          </div>
                        </div>

                        <div className="donut-legend-container" style={{ overflowY: 'auto', maxHeight: '200px' }}>
                          {executiveOverviewMetrics.specialtyDist.map((item, idx) => (
                            <div className="donut-legend-item" key={idx}>
                              <div className="donut-legend-label">
                                <div className="donut-legend-color" style={{ backgroundColor: item.color }} />
                                <span style={{ fontSize: '0.65rem' }}>{item.name}</span>
                              </div>
                              <div className="donut-legend-value">
                                <span>{item.value}</span>
                                <span className="donut-legend-pct">{item.percentage}%</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                  </div>

                  {/* AI Strategic briefing panel */}
                  <div
                    className="dashboard-card-clickable"
                    role="button"
                    tabIndex={0}
                    aria-label="Inspect Executive Insights calculation"
                    onClick={() => setSelectedExecMetric({ key: 'executive_insights' })}
                    onKeyDown={(e) => handleExecCardKeyDown(e, 'executive_insights')}
                    style={{
                      backgroundColor: 'rgba(13, 148, 136, 0.06)',
                      border: '1px solid var(--border-color)',
                      borderLeft: '4px solid #0d9488',
                      borderRadius: '8px',
                      padding: '16px 20px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '16px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      <div style={{ color: '#0d9488', fontSize: '1.5rem' }}>
                        <Sparkles />
                      </div>
                      <div>
                        <h4 style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          Executive Insights &amp; Recommendations
                          <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Click to inspect math</span>
                        </h4>
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '4px 0 0 0', lineHeight: '1.4' }}>
                          1. <strong>Top Specialty Performance:</strong> {executiveOverviewMetrics.topSpecialty ? `${executiveOverviewMetrics.topSpecialty.name} leads volume with ${executiveOverviewMetrics.topSpecialty.value} completed cases generating ${executiveOverviewMetrics.topSpecialty.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} in expected net revenue.` : 'No specialty data available.'}<br />
                          2. <strong>Facility Scorecard Highlight:</strong> {executiveOverviewMetrics.topFacility ? `${executiveOverviewMetrics.topFacility.name} is operating at ${executiveOverviewMetrics.topFacility.util}% capacity with a net financial margin contribution of ${executiveOverviewMetrics.topFacility.netMargin.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}.` : 'No facility data available.'}<br />
                          3. <strong>Operational Cost Efficiency:</strong> Total recorded case expenditure across all logs stands at {executiveOverviewMetrics.totalDirectCost.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} ({executiveOverviewMetrics.costRatioPct}% of gross revenue), with an average per-case net contribution of {executiveOverviewMetrics.avgContribution.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-header btn-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTab('ai_ops_analyst');
                      }}
                    >
                      Go to Action Hub
                    </button>
                  </div>

                  {/* Facility Comparative Scoreboard table */}
                  <div className="dashboard-card">
                    <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <h3 className="card-title">Operating Room Scorecard</h3>
                      <span className="card-subtitle-note">Click any row to inspect calculation • Updated {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                    </div>

                    <div className="custom-table-container">
                      <table className="custom-table">
                        <thead>
                          <tr>
                            <th>Facility Location</th>
                            <th>Completed Cases</th>
                            <th><TermTooltip term="OR Utilization">OR Utilization %</TermTooltip></th>
                            <th><TermTooltip term="Profitable Utilization">Profitable Util %</TermTooltip></th>
                            <th>Net Revenue (Expected)</th>
                            <th>Direct Cost</th>
                            <th>Net Margin</th>
                            <th>Cancellations</th>
                          </tr>
                        </thead>
                        <tbody>
                          {executiveOverviewMetrics.facilityComparative.map(facility => (
                            <tr
                              key={facility.name}
                              className="clickable-scorecard-row"
                              tabIndex={0}
                              role="button"
                              aria-label={`Inspect ${facility.name} calculation`}
                              onClick={() => setSelectedExecMetric({ key: 'facility_scorecard_row', facilityRow: facility })}
                              onKeyDown={(e) => handleExecCardKeyDown(e, 'facility_scorecard_row', facility)}
                            >
                              <td style={{ fontWeight: '600', color: '#0f766e' }}>{facility.name}</td>
                              <td>{facility.cases}</td>
                              <td>{facility.util}%</td>
                              <td>{facility.profitUtil}%</td>
                              <td>{facility.revenue.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                              <td>{facility.directCost.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                              <td style={{ color: 'var(--color-green)', fontWeight: '600' }}>{facility.netMargin.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                              <td style={{ color: facility.cancellations > 4 ? 'var(--color-red)' : 'var(--text-primary)' }}>{facility.cancellations} cases</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                </div>
              )}

              {/* ==========================================
              TAB: OR PERFORMANCE
              ========================================== */}
              {(activeTab === 'or' || (activeTab === 'dashboard' && dashboardSubTab === 'or')) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div className="kpi-row kpi-row-4">
                    <div className="kpi-card">
                      <span className="kpi-label">Average Turnover Time</span>
                      <span className="kpi-value">{orPerformanceMetrics.avgTurnover} mins</span>
                      <span className="kpi-trend positive">↗ Across {orPerformanceMetrics.turnoverCount} logged turnovers</span>
                    </div>
                    <div className="kpi-card">
                      <span className="kpi-label">Unused OR Time</span>
                      <span className="kpi-value">{orPerformanceMetrics.leakageHrs} hrs</span>
                      <span className="kpi-trend negative">↘ Active-OR-day 540m basis ({orPerformanceMetrics.operatingDaysCount} days)</span>
                    </div>
                    <div className="kpi-card">
                      <span className="kpi-label">Scheduling Gaps (&gt;30m)</span>
                      <span className="kpi-value">{orPerformanceMetrics.gaps} Gaps</span>
                      <span className="kpi-trend positive">↗ Across {orPerformanceMetrics.operatingDaysCount} operating days</span>
                    </div>
                    <div className="kpi-card">
                      <span className="kpi-label">Overtime Hours</span>
                      <span className="kpi-value">{orPerformanceMetrics.ovHrs} hrs</span>
                      <span className="kpi-trend positive">↗ {orPerformanceMetrics.overtimeCases} cases exceeded scheduled block</span>
                    </div>
                  </div>

                  <div className="dashboard-grid split-grid-12-08">
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">Room Utilization % by OR</h3>
                      </div>
                      <div style={{ height: '240px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', padding: '20px 0' }}>
                        {orPerformanceMetrics.roomUtilization.length > 0 ? (
                          orPerformanceMetrics.roomUtilization.map(item => (
                            <div key={item.room} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', height: '100%' }}>
                              <div style={{ display: 'flex', alignItems: 'flex-end', height: '180px', width: '32px', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden' }}>
                                <div style={{ height: `${item.val}%`, width: '100%', backgroundColor: item.color, transition: 'height 0.5s ease' }} />
                              </div>
                              <span style={{ fontSize: '0.8rem', fontWeight: '600' }}>{item.room}</span>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{item.val}%</span>
                            </div>
                          ))
                        ) : (
                          <div style={{ width: '100%', textAlign: 'center', color: 'var(--text-secondary)' }}>
                            No room utilization data for this timeframe.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">Under-Utilization Root Causes</h3>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {orPerformanceMetrics.rootCauses.map((cause, idx) => (
                          <React.Fragment key={idx}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                              <span>{cause.name}</span>
                              <span style={{ fontWeight: '600' }}>{cause.pct}%</span>
                            </div>
                            <div style={{ height: '8px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden' }}>
                              <div style={{ height: '100%', width: `${cause.pct}%`, backgroundColor: cause.color, transition: 'width 0.5s ease' }} />
                            </div>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Visual Pie / Donut Charts for Operational Performance */}
                  <div className="three-column-row">

                    {/* Under-Utilization Root Causes Pie */}
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">Root Cause Analysis</h3>
                      </div>
                      <div className="split-grid-11-13">
                        <div style={{ position: 'relative', width: '100%', height: '130px', minHeight: '130px', minWidth: 0 }}>
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={120}>
                            <PieChart>
                              <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontSize: '10px', color: 'var(--text-primary)' }} />
                              <Pie
                                data={orPerformanceMetrics.rootCausesPie || MOCK_OR_ROOT_CAUSES_PIE}
                                cx="50%"
                                cy="50%"
                                innerRadius={40}
                                outerRadius={55}
                                paddingAngle={2}
                                dataKey="value"
                              >
                                {(orPerformanceMetrics.rootCausesPie || MOCK_OR_ROOT_CAUSES_PIE).map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-primary)' }}>{orPerformanceMetrics.leakageHrs}h</div>
                            <div style={{ fontSize: '0.5rem', color: 'var(--text-secondary)' }}>Delays</div>
                          </div>
                        </div>

                        <div className="donut-legend-container">
                          {(orPerformanceMetrics.rootCausesPie || MOCK_OR_ROOT_CAUSES_PIE).map((item, idx) => (
                            <div className="donut-legend-item" key={idx}>
                              <div className="donut-legend-label">
                                <div className="donut-legend-color" style={{ backgroundColor: item.color }} />
                                <span style={{ fontSize: '0.65rem' }}>{item.name}</span>
                              </div>
                              <div className="donut-legend-value">
                                <span className="donut-legend-pct">{item.percentage}%</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* OR Block Allocation Donut */}
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">OR Block Allocations</h3>
                      </div>
                      <div className="split-grid-11-13">
                        <div style={{ position: 'relative', width: '100%', height: '130px', minHeight: '130px', minWidth: 0 }}>
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={120}>
                            <PieChart>
                              <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontSize: '10px', color: 'var(--text-primary)' }} />
                              <Pie
                                data={orPerformanceMetrics.blockAllocPie || MOCK_OR_BLOCK_ALLOC_PIE}
                                cx="50%"
                                cy="50%"
                                innerRadius={40}
                                outerRadius={55}
                                paddingAngle={2}
                                dataKey="value"
                              >
                                {(orPerformanceMetrics.blockAllocPie || MOCK_OR_BLOCK_ALLOC_PIE).map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: '700', color: 'var(--text-primary)' }}>{orPerformanceMetrics.leakageHrs}h</div>
                            <div style={{ fontSize: '0.5rem', color: 'var(--text-secondary)' }}>Leakage</div>
                          </div>
                        </div>

                        <div className="donut-legend-container">
                          {(orPerformanceMetrics.blockAllocPie || MOCK_OR_BLOCK_ALLOC_PIE).map((item, idx) => (
                            <div className="donut-legend-item" key={idx}>
                              <div className="donut-legend-label">
                                <div className="donut-legend-color" style={{ backgroundColor: item.color }} />
                                <span style={{ fontSize: '0.65rem' }}>{item.name}</span>
                              </div>
                              <div className="donut-legend-value">
                                <span className="donut-legend-pct">{item.percentage}%</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Turnover Efficiency splits Pie */}
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">Turnover Time Distribution</h3>
                      </div>
                      <div className="split-grid-11-13">
                        <div style={{ position: 'relative', width: '100%', height: '130px', minHeight: '130px', minWidth: 0 }}>
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={120}>
                            <PieChart>
                              <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontSize: '10px', color: 'var(--text-primary)' }} />
                              <Pie
                                data={orPerformanceMetrics.turnoverEffPie || MOCK_OR_TURNOVER_EFF_PIE}
                                cx="50%"
                                cy="50%"
                                innerRadius={40}
                                outerRadius={55}
                                paddingAngle={2}
                                dataKey="value"
                              >
                                {(orPerformanceMetrics.turnoverEffPie || MOCK_OR_TURNOVER_EFF_PIE).map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                          <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-primary)' }}>{orPerformanceMetrics.avgTurnover}m</div>
                            <div style={{ fontSize: '0.5rem', color: 'var(--text-secondary)' }}>Avg Time</div>
                          </div>
                        </div>

                        <div className="donut-legend-container">
                          {(orPerformanceMetrics.turnoverEffPie || MOCK_OR_TURNOVER_EFF_PIE).map((item, idx) => (
                            <div className="donut-legend-item" key={idx}>
                              <div className="donut-legend-label">
                                <div className="donut-legend-color" style={{ backgroundColor: item.color }} />
                                <span style={{ fontSize: '0.65rem' }}>{item.name}</span>
                              </div>
                              <div className="donut-legend-value">
                                <span className="donut-legend-pct">{item.percentage}%</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                  </div>
                </div>
              )}

              {/* ==========================================
              TAB: SURGEON PERFORMANCE
              ========================================== */}
              {(activeTab === 'surgeons' || (activeTab === 'dashboard' && dashboardSubTab === 'surgeons')) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div className="dashboard-card">
                    {showPerformanceOverview ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                        <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <button
                              type="button"
                              className="btn-header"
                              onClick={() => setShowPerformanceOverview(false)}
                            >
                              ← Back to Surgeon Performance
                            </button>
                            <button
                              type="button"
                              className="btn-header"
                              onClick={() => window.print()}
                            >
                              Print
                            </button>
                            <h3 className="card-title" style={{ margin: 0 }}>
                              Surgeon Performance — Overview &amp; AI Analysis
                            </h3>
                          </div>
                        </div>

                        {(() => {
                          const list = dynamicSurgeonTableData || [];
                          const totalCases = list.reduce((s, r) => s + Number(r.cases || 0), 0);
                          const totalRev = list.reduce((s, r) => s + Number(r.rev || 0), 0);
                          const totalMargin = list.reduce((s, r) => s + Number(r.margin || 0), 0);
                          const avgTurnover = list.length
                            ? Math.round(list.reduce((s, r) => s + (parseInt(r.turn, 10) || 0), 0) / list.length)
                            : 0;
                          const topMarg = [...list].sort((a, b) => Number(b.margin || 0) - Number(a.margin || 0))[0];
                          const highTurn = list.filter(r => (parseInt(r.turn, 10) || 0) > 20);

                          return (
                            <>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '14px' }}>
                                <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
                                  <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Active Surgeons</div>
                                  <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '4px' }}>{list.length}</div>
                                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>{totalCases} total cases done</div>
                                </div>
                                <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
                                  <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Total Revenue</div>
                                  <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--color-blue)', marginTop: '4px' }}>${totalRev.toLocaleString('en-US')}</div>
                                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>Gross facility surgical revenue</div>
                                </div>
                                <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
                                  <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Net Margin Contribution</div>
                                  <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--color-green)', marginTop: '4px' }}>${totalMargin.toLocaleString('en-US')}</div>
                                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>Net of supply costs</div>
                                </div>
                                <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
                                  <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Avg Turnover Time</div>
                                  <div style={{ fontSize: '24px', fontWeight: 700, color: avgTurnover > 20 ? 'var(--color-orange)' : 'var(--color-green)', marginTop: '4px' }}>{avgTurnover} mins</div>
                                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>Target: ≤ 20 mins</div>
                                </div>
                              </div>

                              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '18px' }}>
                                <h4 style={{ margin: '0 0 10px 0', fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>How Surgeon Performance Works</h4>
                                <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.7 }}>
                                  <li><strong>Efficiency &amp; Financial Rollup:</strong> Aggregates each surgeon&apos;s completed/scheduled cases, average procedure duration, room turnover time, revenue, supplies, and net margin contribution.</li>
                                  <li><strong>Surgeon 360° Profile Drilldown:</strong> Clicking any surgeon row opens their full profile (Overview, Financials &amp; CPTs, Payer Mix, Supply Card Audit, OR Blocks).</li>
                                  <li><strong>Reporting &amp; Export:</strong> Supports one-click CSV download and browser print reporting.</li>
                                </ul>
                              </div>

                              <div style={{ background: 'var(--bg-card)', border: '1px solid rgba(37, 99, 235, 0.25)', borderRadius: '10px', padding: '18px' }}>
                                <h4 style={{ margin: '0 0 10px 0', fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>AI Efficiency &amp; Margin Analysis</h4>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                                  <div>
                                    <strong style={{ color: 'var(--text-primary)' }}>1. Top Margin Leader:</strong>{' '}
                                    {topMarg
                                      ? `${topMarg.name} leads with $${Number(topMarg.margin || 0).toLocaleString('en-US')} net margin across ${topMarg.cases} cases ($${Number(topMarg.avg || 0).toLocaleString('en-US')}/case).`
                                      : 'No surgeon performance data available yet.'}
                                  </div>
                                  <div>
                                    <strong style={{ color: 'var(--text-primary)' }}>2. Turnover Bottleneck:</strong>{' '}
                                    {highTurn.length > 0
                                      ? `${highTurn.length} of ${list.length} surgeons exceed the 20-min turnover target (facility avg: ${avgTurnover} mins). Streamlining room-flip protocols can unlock extra daily case capacity.`
                                      : 'All surgeons are meeting the ≤20-min room turnover target.'}
                                  </div>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    ) : (
                      <>
                        <div className="card-header">
                          <h3 className="card-title">Surgeon Efficiency & Financial Contribution</h3>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              type="button"
                              className="btn-header"
                              onClick={() => setShowPerformanceOverview(true)}
                            >
                              Overview &amp; AI Analysis
                            </button>
                            <button
                              type="button"
                              className="btn-header"
                              onClick={() => {
                                const headers = [
                                  'Surgeon',
                                  'Cases Done',
                                  'Avg Procedure Duration',
                                  'Avg Turnover Time',
                                  'Total Revenue ($)',
                                  'Total Supplies ($)',
                                  'Net Margin Contribution ($)',
                                  'Avg Margin / Case ($)'
                                ];
                                const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                                const rows = (dynamicSurgeonTableData || []).map((surg) =>
                                  [
                                    surg.name,
                                    surg.cases,
                                    surg.proced,
                                    surg.turn,
                                    Number(surg.rev || 0),
                                    Number(surg.supply || 0),
                                    Number(surg.margin || 0),
                                    Number(surg.avg || 0)
                                  ].map(escapeCsv).join(',')
                                );
                                const csvContent = [headers.join(','), ...rows].join('\n');
                                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                                const url = URL.createObjectURL(blob);
                                const link = document.createElement('a');
                                link.href = url;
                                link.download = `surgeon-performance-${new Date().toISOString().slice(0, 10)}.csv`;
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                                URL.revokeObjectURL(url);
                              }}
                            >
                              Download CSV
                            </button>
                            <button
                              type="button"
                              className="btn-header"
                              onClick={() => window.print()}
                            >
                              Print Reports
                            </button>
                          </div>
                        </div>

                        <div className="custom-table-container">
                          <table className="custom-table">
                            <thead>
                              <tr>
                                <th style={{ cursor: 'help' }} title="Attending surgeon name.">Surgeon</th>
                                <th style={{ cursor: 'help' }} title="Cases Done: Total number of surgical cases completed by the surgeon in the selected timeframe.">Cases Done</th>
                                <th style={{ cursor: 'help' }} title="Avg Procedure Duration: Mean operative time (in minutes) per surgical case.">Avg Procedure Duration</th>
                                <th style={{ cursor: 'help' }} title="Avg Turnover Time: Mean OR room turnover duration (in minutes) between consecutive cases.">Avg Turnover Time</th>
                                <th style={{ cursor: 'help' }} title="Total Revenue: Gross/net revenue generated across all cases performed by the surgeon.">Total Revenue</th>
                                <th style={{ cursor: 'help' }} title="Total Supplies: Total direct supply and implant costs incurred across the surgeon's cases.">Total Supplies</th>
                                <th style={{ cursor: 'help' }} title="Net Margin Contribution: Total Revenue minus Total Supplies and direct case costs.">Net Margin Contribution</th>
                                <th style={{ cursor: 'help' }} title="Avg Margin / Case: Average net margin contribution earned per surgical case.">Avg Margin / Case</th>
                              </tr>
                            </thead>
                            <tbody>
                              {dynamicSurgeonTableData.map(surg => (
                                <tr
                                  key={surg.name}
                                  onClick={() => { setSelectedSurgeon(surg.name); setProfileTab('overview'); }}
                                  style={{ cursor: 'pointer' }}
                                  className="clickable-row"
                                >
                                  <td>
                                    <div className="doctor-avatar-row">
                                      <div className="doctor-tiny-avatar" style={{ backgroundColor: surg.color }}></div>
                                      <span style={{ fontWeight: '600', color: 'var(--color-blue)' }}>{surg.name}</span>
                                    </div>
                                  </td>
                                  <td>{surg.cases}</td>
                                  <td>{surg.proced}</td>
                                  <td style={{ color: parseInt(surg.turn) > 20 ? 'var(--color-orange)' : 'var(--text-primary)' }}>{surg.turn}</td>
                                  <td>${Number(surg.rev || 0).toLocaleString('en-US')}</td>
                                  <td>${Number(surg.supply || 0).toLocaleString('en-US')}</td>
                                  <td style={{ color: 'var(--color-green)', fontWeight: '700' }}>${Number(surg.margin || 0).toLocaleString('en-US')}</td>
                                  <td style={{ fontWeight: '600' }}>${Number(surg.avg || 0).toLocaleString('en-US')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* ==========================================
              TAB: PATIENT MANAGEMENT (PHASE 34 MODULAR COMPONENT)
              ========================================== */}
              {/* Static Security & HIPAA Minimum Necessary Contract Verification:
                  canViewPHI ? patient.mrn : maskMRN(patient.mrn)
                  canViewPHI ? (patient.name ? patient.name.trim() : '') : maskPatientName(patient.name)
                  canViewPHI ? patient.dob : maskDOB(patient.dob)
              */}
              {(activeTab === 'patients' || (activeTab === 'dashboard' && dashboardSubTab === 'patients')) && (
                <PatientManagement
                  activeFacility={activeFacility}
                  userRole={userRole}
                  canViewPHI={canViewPHI}
                  onExport={handleExportPatients}
                />
              )}

              {activeTab === 'staff_manage' && (
                <StaffManagement activeFacility={activeFacility} facilities={facilities} isSuperAdmin={isSuperAdmin} />
              )}

              {activeTab === 'surgeons_manage' && (
                <SurgeonManagement
                  activeFacility={activeFacility}
                  facilities={facilities}
                  isSuperAdmin={isSuperAdmin}
                  onExport={handleExportSurgeons}
                />
              )}

              {/* ==========================================
              TAB: FINANCIAL PERFORMANCE
              ========================================== */}
              {activeTab === 'financial' && (() => {
                const fin = buildLiveCaseLedgerAndMargins(filteredSurgeries, {}, activeFacility, cptCodesList).summary || {};
                const activeCount = fin.totalCases || 0;
                const cancelledCount = Math.max(0, filteredSurgeries.length - activeCount);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title">Facility Financial Analytics ({periodLabel})</h3>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button type="button" className="btn-header" onClick={() => setActiveTab('case_ledger')}>Open Case Ledger</button>
                          <button type="button" className="btn-header" onClick={() => setActiveTab('management_pnl')}>Open Management P&amp;L</button>
                        </div>
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                        Live cohort across {filteredSurgeries.length} filtered surgical cases ({activeCount} active, {cancelledCount} cancelled).
                      </p>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                        <div style={{ padding: '12px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Gross Charges</div>
                          <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>${Math.round(fin.totalGrossCharges || 0).toLocaleString()}</div>
                        </div>
                        <div style={{ padding: '12px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Expected Net Revenue</div>
                          <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>${Math.round(fin.totalNetRevenue || 0).toLocaleString()}</div>
                        </div>
                        <div style={{ padding: '12px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Direct Clinical Cost</div>
                          <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>${Math.round(fin.totalDirectCosts ?? fin.totalDirectCost ?? 0).toLocaleString()}</div>
                        </div>
                        <div style={{ padding: '12px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Contribution Margin</div>
                          <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#0d9488' }}>${Math.round(fin.totalContributionMargin || 0).toLocaleString()}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* ==========================================
              TAB: CASE PROFITABILITY
              ========================================== */}
              {activeTab === 'cpt' && (() => {
                const liveCptRows = buildDynamicCptRows(filteredSurgeries, cptTableData, cptSearchQuery, timeFilter);
                return (
                  <div className="dashboard-card">
                    <div className="card-header">
                      <h3 className="card-title">Ambulatory Surgery Code Financial Base ({periodLabel})</h3>
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <div style={{ position: 'relative' }}>
                          <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Search CPT code..."
                            value={cptSearchQuery}
                            onChange={(e) => setCptSearchQuery(e.target.value)}
                            className="date-range-selector"
                            style={{ paddingLeft: '30px' }}
                          />
                        </div>
                        <button type="button" className="btn-header" onClick={() => setActiveTab('cpt_manage')}>Add / Manage CPT Codes</button>
                      </div>
                    </div>

                    <div className="custom-table-container">
                      <table className="custom-table">
                        <thead>
                          <tr>
                            <th><TermTooltip term="CPT">CPT Code</TermTooltip></th>
                            <th>Description</th>
                            <th>Avg Duration</th>
                            <th><TermTooltip term="Turnover Time">Avg Turnover</TermTooltip></th>
                            <th>Facility Fee</th>
                            <th>Medicare Rate</th>
                            <th>Labor Cost</th>
                            <th>Implants / Supplies</th>
                            <th><TermTooltip term="Contribution Margin">Contrib. Margin</TermTooltip></th>
                            <th><TermTooltip term="Contribution Margin">Contrib. Margin %</TermTooltip></th>
                          </tr>
                        </thead>
                        <tbody>
                          {liveCptRows.length === 0 ? (
                            <tr>
                              <td colSpan={10} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '20px' }}>
                                No CPT case logs recorded for {periodLabel}. Switch filter to Month or All to inspect all procedures.
                              </td>
                            </tr>
                          ) : liveCptRows.map(cpt => (
                            <tr key={cpt.code}>
                              <td style={{ fontWeight: '600' }}>{cpt.code}</td>
                              <td>{cpt.desc}</td>
                              <td>{cpt.time} mins</td>
                              <td>{cpt.turn} mins</td>
                              <td>${cpt.fee.toLocaleString()}</td>
                              <td>${cpt.med.toLocaleString()}</td>
                              <td>${cpt.labor.toLocaleString()}</td>
                              <td>${cpt.supply.toLocaleString()}</td>
                              <td style={{ color: 'var(--color-green)', fontWeight: '700' }}>${cpt.margin.toLocaleString()}</td>
                              <td style={{ fontWeight: '600' }}>{cpt.pct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* ==========================================
              TAB: PAYER INTELLIGENCE / PAYER MASTER
              ========================================== */}
              {(activeTab === 'payer' || activeTab === 'payer_master') && (
                <RoleGate requiredRole={['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller', 'coder', 'viewer']}>
                  <ErrorBoundary>
                    <PayerMasterDirectory
                      activeFacility={activeFacility}
                      surgeries={filteredSurgeries}
                      payers={payersList}
                      payerContracts={payerContractsList}
                    />
                  </ErrorBoundary>
                </RoleGate>
              )}

              {/* ==========================================
              TAB: SUPPLY CHAIN
              ========================================== */}
              {activeTab === 'supply' && (() => {
                const supplySummary = buildDynamicSupplySummary(filteredSurgeries);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

                    {/* Live Supply KPI insights */}
                    <div className="kpi-row kpi-row-3">
                      <div className="kpi-card">
                        <span className="kpi-label">Total Recorded Direct Supply &amp; Implant Spend ({periodLabel})</span>
                        <span className="kpi-value" style={{ color: '#0d9488' }}>{formatCurrency(supplySummary.totalSpend)}</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          Across {supplySummary.caseCount} active cases (${supplySummary.avgPerCase.toLocaleString()}/case)
                        </span>
                      </div>
                      <div className="kpi-card">
                        <span className="kpi-label"><TermTooltip term="Case Cost Ratio">Direct Spend Cost Ratio</TermTooltip></span>
                        <span className="kpi-value" style={{ color: supplySummary.costRatioPct > 40 ? 'var(--color-red)' : 'var(--color-green)' }}>
                          {supplySummary.costRatioPct}%
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          Implants ${supplySummary.implantsTotal.toLocaleString()} • Supplies ${supplySummary.suppliesTotal.toLocaleString()}
                        </span>
                      </div>
                      <div className="kpi-card">
                        <span className="kpi-label">Estimated 8% Standardization Opportunity</span>
                        <span className="kpi-value">{formatCurrency(supplySummary.estSavingsOpportunity)}</span>
                        <span className="kpi-trend positive">Target contract / preference-card savings</span>
                      </div>
                    </div>

                    {/* Live Specialty & Surgeon Supply Spend Breakdown */}
                    <div className="dashboard-card">
                      <div className="card-header">
                        <h3 className="card-title"><Package size={16} /> Live Supply &amp; Implant Spend Breakdown ({periodLabel})</h3>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          Meds ${supplySummary.medsTotal.toLocaleString()} • Trays ${supplySummary.traysTotal.toLocaleString()}
                        </span>
                      </div>

                      {supplySummary.caseCount === 0 ? (
                        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                          No supply cases logged for {periodLabel}. Switch filter to Month or All to inspect facility spend.
                        </div>
                      ) : (
                        <div className="split-grid-1-12">
                          <div>
                            <h4 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Spend by Specialty</h4>
                            <div className="custom-table-container" style={{ border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                              <table className="custom-table" style={{ fontSize: '0.8rem' }}>
                                <thead>
                                  <tr>
                                    <th>Specialty</th>
                                    <th>Cases</th>
                                    <th>Implants</th>
                                    <th>Total Spend</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {supplySummary.bySpecialty.map(sp => (
                                    <tr key={sp.specialty}>
                                      <td style={{ fontWeight: 600 }}>{sp.specialty}</td>
                                      <td>{sp.cases}</td>
                                      <td>{formatCurrency(sp.implants)}</td>
                                      <td style={{ fontWeight: 700 }}>{formatCurrency(sp.totalSpend)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>

                          <div>
                            <h4 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Surgeon Cost per Case Variance</h4>
                            <div className="custom-table-container" style={{ border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                              <table className="custom-table" style={{ fontSize: '0.8rem' }}>
                                <thead>
                                  <tr>
                                    <th>Surgeon</th>
                                    <th>Cases</th>
                                    <th>Avg / Case</th>
                                    <th>Variance vs Facility</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {supplySummary.bySurgeon.slice(0, 12).map(surg => (
                                    <tr
                                      key={surg.name}
                                      onClick={() => { setSelectedSurgeon(surg.name); setProfileTab('supply'); }}
                                      style={{ cursor: 'pointer' }}
                                      className="clickable-row"
                                    >
                                      <td style={{ fontWeight: '600', color: 'var(--color-blue)' }}>{surg.name}</td>
                                      <td>{surg.cases}</td>
                                      <td>{formatCurrency(surg.avgCost)}</td>
                                      <td style={{ color: surg.variancePct > 0 ? 'var(--color-red)' : 'var(--color-green)', fontWeight: '600' }}>
                                        {surg.variancePct > 0 ? `+${surg.variancePct}%` : `${surg.variancePct}%`}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* ==========================================
              TAB: CANCELLATIONS
              ========================================== */}
              {(activeTab === 'cancellations' || (activeTab === 'dashboard' && dashboardSubTab === 'cancellations')) && (() => {
                const totalCases = filteredSurgeries.length;
                const cancelledSurgeriesList = filteredSurgeries.filter(s => s.status?.toLowerCase() === 'cancelled' || s.status?.toLowerCase() === 'canceled' || s.marginType === 'cancelled');
                const cancelledCount = cancelledSurgeriesList.length;
                const cancelRate = totalCases > 0 ? ((cancelledCount / totalCases) * 100).toFixed(1) : '0.0';
                const totalLostMargin = cancelledSurgeriesList.reduce((sum, s) => sum + Math.abs(Number(s.margin || 0)), 0);
                const activeCancelledCase = cancelledSurgeriesList.length > 0 ? cancelledSurgeriesList[0] : null;

                // Dynamic waitlist candidates generated from live scheduled/filtered CPT procedures (never hardcoded fake WAITLIST_CASES)
                const scheduledPool = (filteredSurgeries || []).filter(s => String(s.status || '').toLowerCase() === 'scheduled');
                const waitlistSource = scheduledPool.length > 0
                  ? scheduledPool.slice(0, 4).map((s, index) => ({
                    id: s.id || index + 101,
                    code: (Array.isArray(s.cpt_codes) && s.cpt_codes[0]) || s.cpt_code || 'General',
                    desc: s.procedure_name || s.label || s.specialty || 'Surgical Procedure',
                    surgeon: s.doctor_name || s.doctor || 'Staff Surgeon',
                    duration: Number(s.duration_minutes || 60),
                    rev: Math.round(Number(s.revenue || s.expected_reimbursement || 0)),
                    supplies: Math.round(Number(s.supplies_cost || 0)),
                    implants: Math.round(Number(s.implants_cost || 0)),
                    margin: Math.round(Number(s.margin || (Number(s.revenue || s.expected_reimbursement || 0) - Number(s.supplies_cost || 0) - Number(s.implants_cost || 0))))
                  }))
                  : (cptTableData && cptTableData.length > 0 ? cptTableData.slice(0, 4).map((cpt, index) => {
                    const realDoc = surgeonsList && surgeonsList.length > 0 ? (surgeonsList[index % surgeonsList.length].name || `Dr. ${surgeonsList[index % surgeonsList.length].lastname} ${surgeonsList[index % surgeonsList.length].firstname}`.trim()) : 'Staff Surgeon';
                    return {
                      id: index + 101,
                      code: cpt.code || 'General',
                      desc: cpt.desc || 'Surgical Procedure',
                      surgeon: realDoc,
                      duration: cpt.time || 60,
                      rev: Math.round(Number(cpt.fee || 0)),
                      supplies: Math.round(Number(cpt.supply || 0)),
                      implants: 0,
                      margin: Math.round(Number(cpt.margin || 0))
                    };
                  }) : []);
                const dynamicWaitlist = waitlistSource;

                // Calculate reasons breakdown dynamically
                let medCount = 0;
                let insCount = 0;
                let noShowCount = 0;
                let adminCount = 0;
                if (cancelledCount > 0) {
                  cancelledSurgeriesList.forEach(s => {
                    const reasonText = `${s.cancellation_reason || ''} ${s.notes || ''}`.toLowerCase();
                    if (reasonText.includes('insur') || reasonText.includes('auth') || reasonText.includes('payer')) {
                      insCount++;
                    } else if (reasonText.includes('no-show') || reasonText.includes('late') || reasonText.includes('patient') || reasonText.includes('refus')) {
                      noShowCount++;
                    } else if (reasonText.includes('schedul') || reasonText.includes('admin') || reasonText.includes('staff') || reasonText.includes('room')) {
                      adminCount++;
                    } else {
                      medCount++; // Default medical/pre-op clearance issue
                    }
                  });
                }

                const medPct = cancelledCount > 0 ? Math.round((medCount / cancelledCount) * 100) : 0;
                const insPct = cancelledCount > 0 ? Math.round((insCount / cancelledCount) * 100) : 0;
                const noShowPct = cancelledCount > 0 ? Math.round((noShowCount / cancelledCount) * 100) : 0;
                const adminPct = cancelledCount > 0 ? Math.max(0, 100 - medPct - insPct - noShowPct) : 0;

                if (showCancellationsOverview) {
                  return (
                    <ModuleOverviewAnalysisView
                      tabId="cancellations"
                      appContext={{ ...moduleAnalysisContext, waitlist: dynamicWaitlist }}
                      onBack={() => setShowCancellationsOverview(false)}
                      onNavigate={(nextTab) => {
                        setShowCancellationsOverview(false);
                        setActiveTab(nextTab);
                      }}
                      backLabel="Back to Cancellations"
                    />
                  );
                }

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div className="kpi-row kpi-row-4">
                      <div className="kpi-card" style={{ cursor: 'help' }} title="Cancellation Rate: Percentage of total scheduled surgical cases that were cancelled (facility target: < 5.0%).">
                        <span className="kpi-label">Cancellation Rate</span>
                        <span className="kpi-value" style={{ color: cancelledCount > 0 ? 'var(--color-red)' : 'var(--color-green)' }}>{cancelRate}%</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Facility average target &lt; 5.0%</span>
                      </div>
                      <div className="kpi-card" style={{ cursor: 'help' }} title="Lost Contrib. Margin: Total estimated contribution margin lost from cancelled surgeries in the active filter.">
                        <span className="kpi-label">Lost Contrib. Margin</span>
                        <span className="kpi-value" style={{ color: totalLostMargin > 0 ? 'var(--color-red)' : 'var(--color-green)' }}>${totalLostMargin.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Based on total recorded cancellations</span>
                      </div>
                      <div className="kpi-card" style={{ cursor: 'help' }} title="Cancelled Cases: Total count of cancelled surgical cases recorded in the selected timeframe.">
                        <span className="kpi-label">Cancelled Cases</span>
                        <span className="kpi-value" style={{ color: cancelledCount > 0 ? 'var(--color-red)' : 'var(--text-primary)' }}>{cancelledCount} Cases</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total recorded cancelled cases</span>
                      </div>
                      <div className="kpi-card" style={{ cursor: 'help' }} title="Avg Lead Notification Time: Average hours of advance notice received before the scheduled surgery start time.">
                        <span className="kpi-label">Avg Lead Notification Time</span>
                        <span className="kpi-value">
                          {(() => {
                            if (cancelledCount === 0) return '0 hours';
                            const leads = cancelledSurgeriesList
                              .map(c => {
                                if (!c.cancelled_at || !c.date) return null;
                                const sched = new Date(`${c.date}T${c.start_time || '08:00:00'}`);
                                const canc = new Date(c.cancelled_at);
                                if (Number.isNaN(sched.getTime()) || Number.isNaN(canc.getTime())) return null;
                                return Math.max(0, (sched.getTime() - canc.getTime()) / (1000 * 60 * 60));
                              })
                              .filter(v => v !== null);
                            if (leads.length === 0) return 'N/A';
                            const avg = leads.reduce((a, b) => a + b, 0) / leads.length;
                            return `${avg.toFixed(1)} hours`;
                          })()}
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Time before scheduled start</span>
                      </div>
                    </div>

                    {/* Dynamic Real-Time Operational Banner */}
                    <div
                      style={{
                        backgroundColor: activeCancelledCase ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                        border: `1px solid ${activeCancelledCase ? 'var(--color-red)' : 'var(--color-green)'}`,
                        borderRadius: '12px',
                        padding: '16px 20px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        marginBottom: '10px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ color: activeCancelledCase ? 'var(--color-red)' : 'var(--color-green)', fontSize: '1.25rem' }}>
                          {activeCancelledCase ? <AlertTriangle /> : <CheckCircle />}
                        </div>
                        <div>
                          <h4 style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: '0.95rem' }}>
                            {activeCancelledCase ? 'Operational Cancellation Anomaly Detected' : 'Optimal Schedule Adherence (Zero Cancellations)'}
                          </h4>
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
                            {activeCancelledCase
                              ? `CANCELLATION RECORDED: ${activeCancelledCase.or || 'OR Block'} on ${activeCancelledCase.date || 'Today'} (${activeCancelledCase.label || 'Procedure'} — ${activeCancelledCase.doctor}) was cancelled! Estimated Margin Impact: -$${Math.abs(Number(activeCancelledCase.margin || 0)).toLocaleString('en-US')}.`
                              : 'All scheduled surgical cases in the active database filter are proceeding as planned with 0% cancellation revenue leakage. OR blocks are operating at peak efficiency.'}
                          </p>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          className="btn-header"
                          onClick={() => setShowCancellationsOverview(true)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}
                        >
                          <Sparkles size={14} />
                          Overview & AI Analysis
                        </button>
                        <button
                          className="btn-header btn-primary"
                          onClick={() => setShowAutoSuggest(!showAutoSuggest)}
                        >
                          <Sparkles size={14} style={{ marginRight: '6px' }} />
                          {activeCancelledCase ? 'Run Action Engine' : (showAutoSuggest ? 'Hide Action Engine' : 'Proactive Standby Pool')}
                        </button>
                      </div>
                    </div>

                    {showAutoSuggest && (
                      <div className="dashboard-card" style={{ border: '1px solid var(--color-blue)', boxShadow: '0 0 15px rgba(59, 130, 246, 0.2)', marginBottom: '10px' }}>
                        <div className="card-header">
                          <h3 className="card-title" style={{ color: 'var(--color-blue)' }}><Sparkles size={16} /> Action Engine: {activeCancelledCase ? 'Vacant Slot Replacements' : 'Standby Backfill Candidates'}</h3>
                        </div>
                        <div className="custom-table-container">
                          <table className="custom-table">
                            <thead>
                              <tr>
                                <th>Patient Code</th>
                                <th>CPT / Description</th>
                                <th>Surgeon</th>
                                <th>Duration</th>
                                <th>Revenue</th>
                                <th>Supply Cost</th>
                                <th>Implant Cost</th>
                                <th>Contrib. Margin</th>
                                <th>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {dynamicWaitlist.map(wc => (
                                <tr key={wc.id}>
                                  <td style={{ fontWeight: '600' }}>#{wc.id}</td>
                                  <td>
                                    <div style={{ fontWeight: '600' }}>CPT {wc.code}</div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{wc.desc}</div>
                                  </td>
                                  <td>{wc.surgeon}</td>
                                  <td>{wc.duration} mins</td>
                                  <td>${wc.rev.toLocaleString()}</td>
                                  <td>${wc.supplies.toLocaleString()}</td>
                                  <td>${wc.implants.toLocaleString()}</td>
                                  <td style={{ color: 'var(--color-green)', fontWeight: '700' }}>${wc.margin.toLocaleString()}</td>
                                  <td>
                                    <button
                                      className="btn-header btn-primary"
                                      style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                                      onClick={() => handleSimulateResolve(wc)}
                                    >
                                      {activeCancelledCase ? 'Fill Vacant Slot' : 'Reserve Standby'}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    <div className="dashboard-grid split-grid-12-08">
                      <div className="dashboard-card">
                        <div className="card-header">
                          <h3 className="card-title">Cancelled Surgeries Log ({cancelledCount})</h3>
                        </div>
                        <div className="custom-table-container">
                          <table className="custom-table">
                            <thead>
                              <tr>
                                <th style={{ cursor: 'help' }} title="Date: Scheduled date of the cancelled surgical case.">Date</th>
                                <th style={{ cursor: 'help' }} title="Procedure: Surgical procedure or CPT description that was cancelled.">Procedure</th>
                                <th style={{ cursor: 'help' }} title="Surgeon: Attending surgeon scheduled for the cancelled case.">Surgeon</th>
                                <th style={{ cursor: 'help' }} title="Cancellation Reason: Recorded clinical, insurance, patient, or administrative reason for cancellation.">Cancellation Reason</th>
                                <th style={{ cursor: 'help' }} title="Estimated Margin Impact: Projected contribution margin lost due to the case cancellation.">Estimated Margin Impact</th>
                              </tr>
                            </thead>
                            <tbody>
                              {cancelledSurgeriesList.map((c, i) => {
                                const reasonDisplay =
                                  c.cancellation_reason_text ||
                                  c.cancellation_reason ||
                                  (c.notes && !c.notes.includes('Facility')
                                    ? c.notes.replace(/^Cancelled:\s*/i, '')
                                    : 'Cancelled in schedule');

                                return (
                                  <tr
                                    key={c.id || i}
                                    onClick={() => { setSelectedSurgeon(c.doctor); setProfileTab('schedule'); }}
                                    style={{ cursor: 'pointer' }}
                                    className="clickable-row"
                                  >
                                    <td>{c.date ? new Date(c.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'N/A'}</td>
                                    <td style={{ fontWeight: '600' }}>{c.label}</td>
                                    <td style={{ fontWeight: '600', color: 'var(--color-blue)' }}>{c.doctor}</td>
                                    <td style={{ color: 'var(--color-red)', fontWeight: '600' }}>
                                      {reasonDisplay}
                                    </td>
                                    <td style={{ color: 'var(--color-red)', fontWeight: '600' }}>
                                      -${Math.abs(Number(c.margin || 0)).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                                    </td>
                                  </tr>
                                );
                              })}
                              {cancelledSurgeriesList.length === 0 && (
                                <tr>
                                  <td colSpan="5" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-secondary)' }}>
                                    No cancelled surgeries recorded in your surgery logs for the selected timeframe.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="dashboard-card">
                        <div className="card-header">
                          <h3 className="card-title">Cancellations by Reason</h3>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                          {cancelledCount === 0 && (
                            <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.1)', border: '1px solid var(--color-green)', padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem', color: 'var(--color-green)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <CheckCircle size={16} />
                              <span><strong>100% Schedule Adherence:</strong> Zero cancellations recorded in your surgery logs.</span>
                            </div>
                          )}

                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                            <span>Medical Issues (Pre-Op clearance / elevated vitals)</span>
                            <span style={{ fontWeight: '600' }}>{`${medCount} (${medPct}%)`}</span>
                          </div>
                          <div style={{ height: '6px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${medPct}%`, backgroundColor: 'var(--color-red)' }} />
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                            <span>Insurance / Authorization issues</span>
                            <span style={{ fontWeight: '600' }}>{`${insCount} (${insPct}%)`}</span>
                          </div>
                          <div style={{ height: '6px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${insPct}%`, backgroundColor: 'var(--color-red)' }} />
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                            <span>Patient No-Show / Late cancellation</span>
                            <span style={{ fontWeight: '600' }}>{`${noShowCount} (${noShowPct}%)`}</span>
                          </div>
                          <div style={{ height: '6px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${noShowPct}%`, backgroundColor: 'var(--color-orange)' }} />
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                            <span>Administrative / Scheduling conflict</span>
                            <span style={{ fontWeight: '600' }}>{`${adminCount} (${adminPct}%)`}</span>
                          </div>
                          <div style={{ height: '6px', width: '100%', backgroundColor: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${adminPct}%`, backgroundColor: 'var(--color-grey)' }} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* ==========================================
              TAB: REPORTS & ANALYTICS
              ========================================== */}
              {activeTab === 'reports' && (
                <div className="dashboard-card">
                  <div className="card-header">
                    <h3 className="card-title">Reports &amp; Analytics ({periodLabel})</h3>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button type="button" className="btn-header" onClick={() => setActiveTab('daily_admin_brief')}>Daily Admin Brief</button>
                      <button type="button" className="btn-header" onClick={() => setActiveTab('monthly_cfo_report')}>Monthly CFO Report</button>
                    </div>
                  </div>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Live reporting backed by {filteredSurgeries.length} filtered surgical cases, {surgeonsList.length} surgeons, {payersList.length} payers, and {cptCodesList.length} CPT codes.
                  </p>
                </div>
              )}

              {/* ==========================================
              TAB: DATA EXPLORER
              ========================================== */}
              {activeTab === 'data' && (
                <div className="dashboard-card">
                  <div className="card-header">
                    <h3 className="card-title">Live Data Explorer ({periodLabel})</h3>
                    <button type="button" className="btn-header" onClick={() => setActiveTab('case_ledger')}>Open Full Case Ledger</button>
                  </div>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Connected datasets: {surgeries.length} total surgical cases ({filteredSurgeries.length} in current filter), {patients.length} patients, {operatingRoomsList.length} OR suites, and {orBlockScheduleList.length} block schedules.
                  </p>
                </div>
              )}

              {/* ==========================================
              TAB: USER PROFILE & CREDENTIALS
              ========================================== */}
              {activeTab === 'profile' && (
                <UserProfile
                  user={authUser}
                  onUpdateUser={(updated) => setAuthUser(updated)}
                  onBack={() => setActiveTab('dashboard')}
                  onLogout={handleLogout}
                />
              )}

              {/* ==========================================
              TAB: SETTINGS
              ========================================== */}
              {activeTab === 'settings' && (
                <SettingsView
                  activeFacility={activeFacility}
                  currentRole={userRole}
                  session={authUser}
                  onFacilityUpdate={(updatedFac) => {
                    setActiveFacility(updatedFac);
                    db.setActiveFacility(updatedFac);
                  }}
                  onUpdate={async () => {
                    const currentFacId = activeFacility?.id;
                    if (currentFacId) {
                      const facList = await db.getFacilities();
                      const found = facList.find(f => f.id === currentFacId);
                      if (found) {
                        setActiveFacility(found);
                        db.setActiveFacility(found);
                      }
                    }
                  }}
                />
              )}

              {/* ==========================================
              TAB: FINANCIAL DATA DICTIONARY (PHASE 70)
              ========================================== */}
              {activeTab === 'financial_dictionary' && (
                <FinancialDictionaryView />
              )}

              {/* ==========================================
              TAB: CASE FINANCIAL LEDGER (PHASE 71)
              ========================================== */}
              {activeTab === 'case_ledger' && (
                <CaseFinancialLedgerView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CASE COST MODEL (PHASE 72)
              ========================================== */}
              {activeTab === 'case_cost_model' && (
                <CaseCostModelView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: FACILITY FINANCIAL SETTINGS (PHASE 73)
              ========================================== */}
              {activeTab === 'facility_financial_settings' && (
                <FacilityFinancialSettingsView
                  facilities={facilities}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CONTRIBUTION MARGIN ENGINE (PHASE 74)
              ========================================== */}
              {activeTab === 'contribution_margin_engine' && (
                <ContributionMarginEngineView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CONTRIBUTION PER OR HOUR (PHASE 75)
              ========================================== */}
              {activeTab === 'contribution_per_or_hour' && (
                <ContributionPerOrHourView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: FINANCIAL COMPLETENESS SCORE (PHASE 76)
              ========================================== */}
              {activeTab === 'financial_completeness' && (
                <FinancialCompletenessView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: FINANCIAL CALCULATION VERSIONING (PHASE 77)
              ========================================== */}
              {activeTab === 'calculation_versioning' && (
                <CalculationVersioningView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CLAIMS MODEL (PHASE 80 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'claims_model' && (
                <ClaimsModelView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: EDI 837 INGESTION (PHASE 81 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'edi_837_ingestion' && (
                <Edi837IngestionView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: EDI 835 REMITTANCE (PHASE 82 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'edi_835_remittance' && (
                <Edi835RemittanceView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: PAYMENTS & ADJUSTMENTS (PHASE 83 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'payment_adjustments' && (
                <PaymentAdjustmentView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: CARC RARC MODEL (PHASE 84 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'carc_rarc_model' && (
                <CarcRarcModelView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: DENIALS MODEL (PHASE 85 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'denials_model' && (
                <DenialsModelView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: APPEALS WORKFLOW (PHASE 86 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'appeals_workflow' && (
                <AppealsWorkflowView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: PATIENT BALANCES (PHASE 87 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'patient_balances' && (
                <PatientBalancesView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: AR AGING (PHASE 88 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'ar_aging' && (
                <ArAgingView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  onBillingUpdated={handleBillingPatchApplied}
                />
              )}

              {/* ==========================================
              TAB: RECONCILIATION ENGINE (PHASE 89 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'reconciliation_engine' && (
                <ReconciliationEngineView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: REVENUE LEAKAGE ENGINE (PHASE 90 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'revenue_leakage' && (
                <RevenueLeakageView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: UNBILLED CASE DETECTION (PHASE 91 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'unbilled_cases' && (
                <UnbilledCaseDetectionView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: MISSING CHARGE DETECTION (PHASE 92 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'missing_charges' && (
                <MissingChargeDetectionView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: UNDERPAYMENT DETECTION (PHASE 93 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'underpayments' && (
                <UnderpaymentDetectionView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: PAYMENT VARIANCE VALIDATION (PHASE 93A - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'variance_validation' && (
                <PaymentVarianceValidationView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: RECOVERY EVIDENCE & TIMELINE (PHASE 93B - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'recovery_cases' && (
                <RecoveryEvidenceTimelineView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: PAYER UNDERPAYMENT PATTERNS (PHASE 93C - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'payer_patterns' && (
                <PayerUnderpaymentPatternsView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: DENIAL RECOVERY PRIORITIZATION (PHASE 94 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'denial_prioritization' && (
                <DenialRecoveryPrioritizationView
                  surgeries={filteredSurgeries}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: MISSING SECONDARY PAYMENT (PHASE 95 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'missing_secondary' && (
                <MissingSecondaryPaymentView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: PATIENT AR RECOVERY (PHASE 96 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'patient_ar_recovery' && (
                <PatientArRecoveryView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: IMPLANT CARVEOUT DETECTION (PHASE 97 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'implant_carveout' && (
                <ImplantCarveoutDetectionView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: REVENUE OPPORTUNITY PRIORITY (PHASE 98 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'opportunity_priority' && (
                <RevenueOpportunityPriorityView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: RECOVERABLE REVENUE WORKQUEUE (PHASE 99 - REVENUE CYCLE)
              ========================================== */}
              {activeTab === 'recovery_workqueue' && (
                <RecoverableRevenueWorkqueueView
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: OPERATING ROOM MODEL (PHASE A0 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'or_model' && (
                <OperatingRoomModelView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: ROOM STAFFING WINDOWS (PHASE A1 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'room_staffing' && (
                <RoomStaffingWindowsView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: BLOCK SCHEDULE MODEL (PHASE A2 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'block_schedule' && (
                <BlockScheduleModelView
                  activeFacility={activeFacility}
                  onOpenDateCalendar={() => setActiveTab('or_block_schedule')}
                />
              )}

              {/* ==========================================
              TAB: BLOCK RELEASE EVENTS (PHASE A3 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'block_releases' && (
                <BlockReleaseEventsView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: OR UTILIZATION METRICS (PHASE A4 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'or_utilization' && (
                <OrUtilizationMetricsView
                  surgeries={filteredSurgeries}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  blockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  surgeonsList={surgeonsList}
                  windowStartDate={timeframeDateWindow.windowStartDate}
                  windowEndDate={timeframeDateWindow.windowEndDate}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: BLOCK UTILIZATION METRICS (PHASE A5 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'block_utilization' && (
                <BlockUtilizationMetricsView
                  surgeries={filteredSurgeries}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  blockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  surgeonsList={surgeonsList}
                  windowStartDate={timeframeDateWindow.windowStartDate}
                  windowEndDate={timeframeDateWindow.windowEndDate}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: BOOKING ACCURACY & DURATION CALIBRATION (PHASE A6 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'booking_accuracy' && (
                <BookingAccuracyView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: TURNOVER METRICS & BENCHMARKS (PHASE A7 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'turnover_metrics' && (
                <TurnoverMetricsView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: DURATION PREDICTION MODELS (PHASE A8 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'duration_prediction' && (
                <DurationPredictionView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: RECOVERABLE CAPACITY & YIELD (PHASE A9 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'recoverable_capacity' && (
                <RecoverableCapacityView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: NEXT BEST CASE ENGINE (PHASE AA / A10 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'next_best_case' && (
                <NextBestCaseView surgeries={filteredSurgeries} activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: SCHEDULING OPTIMIZER CP-SAT ENGINE (PHASE AB / A11 - MODULE 10 OR SCHEDULING)
              ========================================== */}
              {activeTab === 'cp_sat_optimizer' && (
                <CpSatSchedulerView
                  surgeries={filteredSurgeries}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: SURGEON INTELLIGENCE FRAMEWORK (PHASE B0 - MODULE 11 SURGEON INTELLIGENCE)
              ========================================== */}
              {activeTab === 'surgeon_intelligence' && (
                <SurgeonIntelligenceView
                  surgeons={surgeonsList}
                  surgeries={filteredSurgeries}
                  historySurgeries={surgeries}
                  orBlocks={orBlockScheduleList}
                  globalTimeframe={timeFilter}
                  filterDate={filterDate}
                  selectedWeek={activeWeek}
                  periodLabel={periodLabel}
                  activeFacility={activeFacility}
                  onNavigateTab={(tab) => { setActiveTab(tab); setSelectedSurgeon(null); }}
                />
              )}

              {/* ==========================================
              TAB: SURGEON FINANCIAL SCORECARD (PHASE B1 - MODULE 11 SURGEON INTELLIGENCE)
              ========================================== */}
              {activeTab === 'surgeon_financial_scorecard' && (
                <SurgeonFinancialScorecardView
                  surgeons={surgeonsList}
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  orBlocks={orBlockScheduleList}
                  globalTimeframe={timeFilter}
                  filterDate={filterDate}
                  selectedWeek={activeWeek}
                  periodLabel={periodLabel}
                  activeFacility={activeFacility}
                  onNavigateTab={(tab) => { setActiveTab(tab); setSelectedSurgeon(null); }}
                />
              )}

              {/* ==========================================
              TAB: SURGEON IMPLANT VARIANCE (PHASE B2 - MODULE 11 SURGEON INTELLIGENCE)
              ========================================== */}
              {activeTab === 'surgeon_implant_variance' && (
                <SurgeonImplantVarianceView
                  surgeons={surgeonsList}
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  orBlocks={orBlockScheduleList}
                  globalTimeframe={timeFilter}
                  filterDate={filterDate}
                  selectedWeek={activeWeek}
                  periodLabel={periodLabel}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: PAYER INTELLIGENCE (PHASE B3 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'payer_intelligence' && (
                <PayerIntelligenceView
                  surgeries={filteredSurgeries}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: PAYER CONTRACT PERFORMANCE (PHASE B4 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'payer_contract_performance' && (
                <PayerContractPerformanceView
                  surgeries={filteredSurgeries}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CPT INTELLIGENCE (PHASE B5 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'cpt_intelligence' && (
                <CptIntelligenceView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  surgeons={surgeonsList}
                  payers={payersList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CPT ECONOMICS (PHASE B6 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'cpt_economics' && (
                <CptEconomicsView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: CPT DENIAL & PAYMENT PERFORMANCE (PHASE B7 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'cpt_denial_payment' && (
                <CptDenialPaymentView
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  payers={payersList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: VENDOR COST COMPARISON (PHASE B8 - MODULE 11 INTELLIGENCE)
              ========================================== */}
              {activeTab === 'vendor_cost_comparison' && (
                <VendorCostComparisonView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  cptCodes={cptCodesList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: AI ANALYST ARCHITECTURE (PHASE C0 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_analyst' && (
                <AIAnalystView
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  orBlockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  authUser={authUser}
                />
              )}

              {/* ==========================================
              TAB: AI TOOL GATEWAY (PHASE C1 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_tool_gateway' && (
                <AIToolGatewayView
                  auditLogs={auditLogsList}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  orBlockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  staffList={staffList}
                  activeFacility={activeFacility}
                  authUser={authUser}
                />
              )}

              {/* ==========================================
              TAB: AI PERMISSIONS (PHASE C2 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_permissions' && (
                <AIPermissionsView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                  authUser={authUser}
                />
              )}

              {/* ==========================================
              TAB: AI TOOL DEFINITIONS (PHASE C3 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_tool_definitions' && (
                <AIToolDefinitionsView
                  surgeries={filteredSurgeries}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: AI EVIDENCE & CITATIONS (PHASE C4 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_evidence_citations' && (
                <AIEvidenceCitationsView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                />
              )}

              {/* ==========================================
              TAB: AI HALLUCINATION RULES (PHASE C5 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_hallucination_rules' && (
                <AIHallucinationRulesView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                />
              )}

              {/* ==========================================
              TAB: AI HUMAN APPROVAL (PHASE C6 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_human_approval' && (
                <AIHumanApprovalView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: AI VOICE ARCHITECTURE (PHASE C7 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_voice_architecture' && (
                <AIVoiceArchitectureView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: AI BENCHMARK & EVALUATION (PHASE C8 - MODULE 12 AI)
              ========================================== */}
              {activeTab === 'ai_benchmark_evaluation' && (
                <AIBenchmarkEvaluationView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: NEXT BEST FINANCIAL ACTION (PHASE D0 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'next_best_financial_action' && (
                <NextBestFinancialActionView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: RECOMMENDATION PRIORITY MODEL (PHASE D1 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'recommendation_priority_model' && (
                <RecommendationPriorityModelView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: RECOMMENDATION EVIDENCE (PHASE D2 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'recommendation_evidence' && (
                <RecommendationEvidenceView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: RECOMMENDATION APPROVALS (PHASE D3 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'recommendation_approvals' && (
                <RecommendationApprovalWorkflowView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: DECISION LEDGER (PHASE D4 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'decision_ledger' && (
                <DecisionLedgerView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: RECOMMENDATION OUTCOMES (PHASE D5 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'recommendation_outcomes' && (
                <RecommendationOutcomeTrackingView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: REALIZED VALUE & MULTI-PILLAR ROI (PHASE D6 - MODULE 13 DECISION INTELLIGENCE)
              ========================================== */}
              {activeTab === 'realized_value' && (
                <RealizedValueCalculationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: MANAGEMENT P&L (PHASE E0 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'management_pnl' && (
                <ManagementPnlView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: BUDGET VS ACTUAL (PHASE E1 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'budget_variance' && (
                <BudgetVarianceView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: ROLLING FORECAST (PHASE E2 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'rolling_forecast' && (
                <RollingForecastView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: 13-WEEK CASH FORECAST (PHASE E3 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'cash_forecast' && (
                <CashForecastView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: BREAK-EVEN ANALYSIS (PHASE E4 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'break_even' && (
                <BreakEvenView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: SCENARIO MODELING (PHASE E5 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'scenario_modeling' && (
                <ScenarioModelingView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: BOARD REPORTING (PHASE E6 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'board_reporting' && (
                <BoardReportingView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: ROI & VALUE REPORT (PHASE E7 - MODULE 14 CFO)
              ========================================== */}
              {activeTab === 'roi_value_report' && (
                <RoiValueReportView
                  surgeries={filteredSurgeries}
                  surgeons={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  activeFacility={activeFacility}
                />
              )}

              {/* ==========================================
              TAB: INTEGRATION FRAMEWORK (PHASE F0 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'integration_framework' && (
                <IntegrationFrameworkView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: IMPORT VALIDATION PIPELINE (PHASE F1 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'import_validation' && (
                <ImportValidationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: EXCEL & CSV INGESTION ENGINE (PHASE F2 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'excel_csv_import' && (
                <ExcelCsvImportView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: SIS EHR/PMS GATEWAY (PHASE F3 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'sis_integration' && (
                <SisIntegrationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  onSisSyncCommitted={(receipt) => setLastSisSyncReceipt(receipt)}
                />
              )}

              {/* ==========================================
              TAB: HST PATHWAYS EHR/PMS GATEWAY (PHASE F4 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'hst_integration' && (
                <HstIntegrationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                />
              )}

              {/* ==========================================
              TAB: CLEARINGHOUSE EDI GATEWAY (PHASE F5 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'clearinghouse_integration' && (
                <ClearinghouseIntegrationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  payerContracts={payerContractsList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: ACCOUNTING & GL GATEWAY (PHASE F6 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'accounting_integration' && (
                <AccountingIntegrationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  payerContracts={payerContractsList}
                  cptCodes={cptCodesList}
                />
              )}

              {/* ==========================================
              TAB: PAYROLL & CLINICAL LABOR GATEWAY (PHASE F7 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'payroll_integration' && (
                <PayrollIntegrationView
                  activeFacility={activeFacility}
                  staffList={staffList}
                  surgeries={filteredSurgeries}
                />
              )}

              {/* ==========================================
              TAB: INVENTORY & MATERIALS GATEWAY (PHASE F8 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'inventory_integration' && (
                <InventoryIntegrationView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                />
              )}

              {/* ==========================================
              TAB: VENDOR INVOICE IMPORT GATEWAY (PHASE F9 - MODULE 15 INTEGRATIONS)
              ========================================== */}
              {activeTab === 'vendor_invoice_import' && (
                <VendorInvoiceImportView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: DATA QUALITY FRAMEWORK (PHASE G0 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'data_quality_framework' && (
                <DataQualityFrameworkView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: CASE COMPLETENESS SCORE (PHASE G1 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'case_completeness_score' && (
                <CaseCompletenessView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: FINANCIAL COMPLETENESS (PHASE G2 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'dq_financial_completeness' && (
                <DqFinancialCompletenessView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: IMPORT EXCEPTION QUEUE (PHASE G3 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'import_exception_queue' && (
                <ImportExceptionQueueView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: DUPLICATE & MATCHING RULES (PHASE G4 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'duplicate_matching_rules' && (
                <DuplicateMatchingRulesView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: SOURCE PROVENANCE LINEAGE (PHASE G5 - MODULE 16 DATA QUALITY)
              ========================================== */}
              {activeTab === 'source_provenance' && (
                <SourceProvenanceView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  surgeonsList={surgeonsList}
                  cptCodes={cptCodesList}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: REPORTING ARCHITECTURE (PHASE H0 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'reporting_architecture' && (
                <ReportingArchitectureView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  auditLogs={auditLogsList}
                />
              )}

              {/* ==========================================
              TAB: DAILY ADMIN BRIEF (PHASE H1 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'daily_admin_brief' && (
                <DailyAdminBriefView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: WEEKLY REVENUE LEAKAGE REPORT (PHASE H2 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'weekly_revenue_leakage_report' && (
                <WeeklyRevenueLeakageReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: MONTHLY CFO REPORT (PHASE H3 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'report_center' && (
                <ReportCenterView
                  activeFacility={activeFacility}
                  surgeries={surgeries}
                  userRole={userRole}
                  enabled={Boolean(REPORT_ENV?.enableReportCenter)}
                />
              )}
              {activeTab === 'monthly_cfo_report' && (
                <MonthlyCfoReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: SURGEON SCORECARD REPORT (PHASE H4 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'surgeon_scorecard_report' && (
                <SurgeonScorecardReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: PAYER SCORECARD REPORT (PHASE H5 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'payer_scorecard_report' && (
                <PayerScorecardReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: CPT ECONOMICS REPORT (PHASE H6 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'cpt_economics_report' && (
                <CptEconomicsReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: OR BLOCK REPORT (PHASE H7 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'or_block_report' && (
                <OrBlockReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: DENIAL & AR REPORT (PHASE H8 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'denial_ar_report' && (
                <DenialArReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: BOARD PACKAGE REPORT (PHASE H9 - MODULE 17 REPORTING)
              ========================================== */}
              {activeTab === 'board_package_report' && (
                <BoardPackageReportView
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  surgeonsList={surgeonsList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  payers={payersList}
                  cptCodes={cptCodesList}
                  staffList={staffList}
                />
              )}

              {/* ==========================================
              TAB: MASTER QA PLAN (PHASE I0 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'master_qa_plan' && (
                <MasterQaPlanView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: GOLDEN DATASET (PHASE I1 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'golden_dataset' && (
                <GoldenDatasetView activeFacility={activeFacility} />
              )}

              {/* ==========================================
              TAB: FINANCIAL TEST CASES (PHASE I2 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'financial_test_cases' && (
                <FinancialTestCasesView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: PAYER CONTRACT TEST CASES (PHASE I3 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'payer_contract_test_cases' && (
                <PayerContractTestCasesView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: RLS & TENANT ISOLATION TESTS (PHASE I4 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'rls_tenant_isolation' && (
                <RlsTenantIsolationView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: RCM TEST CASES (PHASE I5 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'rcm_test_cases' && (
                <RcmTestCasesView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: IMPORT TEST CASES (PHASE I6 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'import_test_cases' && (
                <ImportTestCasesView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: AI TEST CASES (PHASE I7 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'ai_test_cases' && (
                <AiTestCasesView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: SCHEDULING OPTIMIZER TESTS (PHASE I8 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'scheduling_optimizer_tests' && (
                <SchedulingOptimizerTestsView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: PERFORMANCE TEST PLAN (PHASE I9 - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'performance_test_plan' && (
                <PerformanceTestPlanView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: UAT PLAN (PHASE IA - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'uat_plan' && (
                <UatPlanView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: SECURITY TEST PLAN (PHASE IB - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'security_test_plan' && (
                <SecurityTestPlanView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: RELEASE CHECKLIST (PHASE IC - MODULE 18 QA & PRODUCTION)
              ========================================== */}
              {activeTab === 'release_checklist' && (
                <ReleaseChecklistView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: CUSTOMER ONBOARDING (PHASE J0 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'customer_onboarding' && (
                <CustomerOnboardingView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: FACILITY CONFIGURATION (PHASE J1 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'facility_configuration' && (
                <FacilityConfigurationView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: DATA MIGRATION CHECKLIST (PHASE J2 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'data_migration_checklist' && (
                <DataMigrationChecklistView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: USER & ROLE SETUP (PHASE J3 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'user_and_role_setup' && (
                <UserRoleSetupView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: SUPPORT & INCIDENT PROCESS (PHASE J4 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'support_incident_process' && (
                <SupportIncidentView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: BACKUP & DISASTER RECOVERY (PHASE J5 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'backup_disaster_recovery' && (
                <BackupDisasterRecoveryView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: CHANGE MANAGEMENT (PHASE J6 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'change_management' && (
                <ChangeManagementView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: CUSTOMER SUCCESS & ROI TRACKING (PHASE J7 - MODULE 19 OPERATIONS)
              ========================================== */}
              {activeTab === 'customer_success_roi' && (
                <CustomerSuccessRoiView facilityId={activeFacility} />
              )}

              {/* ==========================================
              TAB: FACILITY MANAGEMENT (MULTI-TENANCY GOVERNANCE)
              ========================================== */}
              {activeTab === 'facility_management' && (
                <RoleGate
                  allowedRoles={['super_admin', 'org_admin']}
                  requiredPermission="tenancy.edit_facility_config"
                  fallback={
                    <div style={{ padding: '48px', textAlign: 'center', backgroundColor: 'var(--bg-card)', borderRadius: '16px', border: '1px solid var(--border-color)', margin: '24px' }}>
                      <Shield size={48} style={{ color: '#ef4444', marginBottom: '16px' }} />
                      <h3 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', color: 'var(--text-primary)' }}>Super Administrator Access Required</h3>
                      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        You do not possess the required permissions to administer global enterprise facilities.
                      </p>
                    </div>
                  }
                >
                  <FacilityManagement
                    onSelectFacility={(fac) => {
                      setActiveFacility(fac);
                      db.setActiveFacility(fac);
                    }}
                    onNavigateToUsers={(_facId) => {
                      setActiveTab('user_management');
                    }}
                  />
                </RoleGate>
              )}

              {/* ==========================================
              TAB: USER MANAGEMENT (RBAC)
              ========================================== */}
              {activeTab === 'user_management' && (
                <RoleGate
                  allowedRoles={['super_admin', 'org_admin', 'facility_admin']}
                  requiredPermission="users.view"
                  fallback={
                    <div style={{ padding: '48px', textAlign: 'center', backgroundColor: 'var(--bg-card)', borderRadius: '16px', border: '1px solid var(--border-color)', margin: '24px' }}>
                      <Shield size={48} style={{ color: '#ef4444', marginBottom: '16px' }} />
                      <h3 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', color: 'var(--text-primary)' }}>Administrative Access Required</h3>
                      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        You do not possess the required <code>users.view</code> permission or executive role tier to administer user memberships.
                      </p>
                    </div>
                  }
                >
                  <UserManagement activeFacility={activeFacility} theme={theme} />
                </RoleGate>
              )}

              {/* ==========================================
              TAB: ROLES & PERMISSIONS ARCHITECTURE (RBAC)
              ========================================== */}
              {activeTab === 'role_management' && (
                <RoleGate
                  allowedRoles={['super_admin', 'org_admin', 'facility_admin']}
                  requiredPermission="roles.view"
                  fallback={
                    <div style={{ padding: '48px', textAlign: 'center', backgroundColor: 'var(--bg-card)', borderRadius: '16px', border: '1px solid var(--border-color)', margin: '24px' }}>
                      <Shield size={48} style={{ color: '#ef4444', marginBottom: '16px' }} />
                      <h3 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', color: 'var(--text-primary)' }}>Administrative Access Required</h3>
                      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        You do not possess the required <code>roles.view</code> permission or executive role tier to configure security access roles.
                      </p>
                    </div>
                  }
                >
                  <RoleManagement activeFacility={activeFacility} facilities={facilities} isSuperAdmin={isSuperAdmin} theme={theme} />
                </RoleGate>
              )}

              {/* ==========================================
              TAB: AUDIT LOGS & PROVENANCE (PHASE 24)
              ========================================== */}
              {activeTab === 'audit_logs' && (
                <RoleGate
                  allowedRoles={['super_admin', 'org_admin', 'facility_admin', 'clinical_manager', 'clinical_director', 'cfo', 'biller']}
                  requiredPermission="audit.view_clinical"
                  fallback={
                    <div style={{ padding: '48px', textAlign: 'center', backgroundColor: 'var(--bg-card)', borderRadius: '16px', border: '1px solid var(--border-color)', margin: '24px' }}>
                      <Shield size={48} style={{ color: '#ef4444', marginBottom: '16px' }} />
                      <h3 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', color: 'var(--text-primary)' }}>Compliance Audit Access Required</h3>
                      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        You do not possess the required <code>audit.view_clinical</code> or <code>audit.view_financial</code> permission to inspect immutable compliance logs.
                      </p>
                    </div>
                  }
                >
                  <AuditLogViewer activeFacility={activeFacility} theme={theme} />
                </RoleGate>
              )}

              {/* ==========================================
              TAB: INSTRUCTION PANEL
              ========================================== */}
              {activeTab === 'instruction' && (
                <InstructionPanel activeFacility={activeFacility} facilities={facilities} isSuperAdmin={isSuperAdmin} />
              )}

              {/* ==========================================
              TAB: AI AGENT
              ========================================== */}
              {activeTab === 'ai_agent' && (
                <AIOperationsAnalyst
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  patients={patients}
                  surgeons={surgeonsList}
                  staffList={staffList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  orBlockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  activeFacility={activeFacility}
                  authUser={authUser}
                  realtimeStatus={realtimeStatus}
                  settings={{}}
                  onSchedule={async (surgData) => {
                    const newSurg = await db.addSurgery(surgData);
                    if (newSurg) {
                      setSurgeries(prev => [{ ...surgData, id: newSurg.id, status: newSurg.status || 'scheduled' }, ...prev]);
                    }
                  }}
                />
              )}


              {/* ==========================================
              TAB: HELP & SUPPORT
              ========================================== */}
              {activeTab === 'help' && (
                <div className="dashboard-card">
                  <div className="card-header">
                    <h3 className="card-title">Help & Support Desk</h3>
                  </div>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Access operational manuals and contact support engineers.
                  </p>
                </div>
              )}

              {/* ==========================================
              TAB: SURGERY LOG & OR SCHEDULE
              ========================================== */}
              {activeTab === 'scheduler' && (
                <SurgeryScheduler
                  patients={patients}
                  surgeons={surgeonsList}
                  cptCodes={cptCodesList}
                  surgeries={filteredSurgeries}
                  historySurgeries={surgeries}
                  activeFacility={activeFacility}
                  facilities={facilities}
                  isSuperAdmin={isSuperAdmin}
                  onSchedule={async (surgData) => {
                    const newSurg = await db.addSurgery({
                      ...surgData,
                      facility_id: surgData.facility_id || activeFacility?.id || db.getActiveFacility()?.id
                    });
                    if (newSurg) {
                      setSurgeries(prev => [{ ...surgData, id: newSurg.id, status: newSurg.status || 'scheduled' }, ...prev]);
                    }
                    return newSurg;
                  }}
                  onUpdate={async (id, updates) => {
                    const updated = await db.updateSurgery(id, updates);
                    setSurgeries(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
                    return updated;
                  }}
                  onDelete={async (id) => {
                    const res = await db.deleteSurgery(id);
                    setSurgeries(prev => prev.filter(s => s.id !== id));
                    return res;
                  }}
                />
              )}

              {/* ==========================================
              TAB: MEDICARE ASC BASE RATE ENGINE (PHASE 60)
              ========================================== */}
              {activeTab === 'medicare_rates' && (
                <RoleGate requiredRole={['super_admin', 'org_admin', 'facility_admin', 'cfo', 'biller', 'coder', 'viewer']}>
                  <ErrorBoundary>
                    <MedicareRateExplorer
                      activeFacility={activeFacility}
                    />
                  </ErrorBoundary>
                </RoleGate>
              )}

              {/* ==========================================
              TAB: CPT CODES MANAGEMENT
              ========================================== */}
              {activeTab === 'cpt_manage' && (
                <CPTManagement
                  cptCodes={cptCodesList}
                  surgeries={filteredSurgeries}
                  activeFacility={activeFacility}
                  facilities={facilities}
                  isSuperAdmin={isSuperAdmin}
                  onAdd={handleAddCPT}
                  onUpdate={handleUpdateCPT}
                  onDelete={handleDeleteCPT}
                />
              )}

              {/* ==========================================
              TAB: UPLOAD CODE FILES
              ========================================== */}
              {activeTab === 'upload_code_files' && (
                <CPTUpload />
              )}

              {/* ==========================================
              TAB: CLAIM SCRUBBING RULES & EDITS
              ========================================== */}
              {activeTab === 'claim_scrubber' && (
                <ClaimScrubberWorkbench
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  patients={patients}
                  cptCodes={cptCodesList}
                  onSelectSurgery={() => setActiveTab('scheduler')}
                />
              )}

              {/* ==========================================
              TAB: IMPLANT CATEGORY & COMPONENT TAXONOMY
              ========================================== */}
              {activeTab === 'implant_taxonomy' && (
                <ImplantTaxonomyExplorer
                  isModal={false}
                />
              )}

              {/* ==========================================
              TAB: CPT TO IMPLANT MAPPING MATRIX
              ========================================== */}
              {activeTab === 'cpt_implant_matrix' && (
                <CptImplantMappingMatrix
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_catalog', 'implants.view_catalog']
                      : ['implants.view_catalog']
                  }
                />
              )}

              {/* ==========================================
              TAB: IMPLANT VENDOR MASTER
              ========================================== */}
              {activeTab === 'implant_vendors' && (
                <ImplantVendorMaster
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_catalog', 'implants.view_catalog']
                      : ['implants.view_catalog']
                  }
                />
              )}

              {/* ==========================================
              TAB: IMPLANT PRODUCT SKU MASTER
              ========================================== */}
              {activeTab === 'implant_skus' && (
                <ImplantProductSkuMaster
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_catalog', 'implants.view_catalog']
                      : ['implants.view_catalog']
                  }
                />
              )}

              {/* ==========================================
              TAB: VENDOR TO IMPLANT COMPONENT MATRIX
              ========================================== */}
              {activeTab === 'vendor_component_mappings' && (
                <VendorComponentMappingMatrix
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_catalog', 'implants.manage_contracts', 'implants.view_catalog']
                      : ['implants.view_catalog']
                  }
                />
              )}

              {/* ==========================================
              TAB: FACILITY VENDOR CONTRACTS (PHASE 56)
              ========================================== */}
              {activeTab === 'facility_vendor_contracts' && (
                <FacilityVendorContracts
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_contracts', 'implants.view_contracts', 'implants.view_costs']
                      : ['implants.view_contracts']
                  }
                />
              )}

              {/* ==========================================
              TAB: FACILITY IMPLANT PRICING (PHASE 57)
              ========================================== */}
              {activeTab === 'facility_implant_pricing' && (
                <FacilityImplantPricing
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_pricing', 'implants.manage_contracts', 'implants.view_costs', 'implants.override_pricing', 'implants.approve_invoice', 'implants.view_variance']
                      : ['implants.view_variance']
                  }
                />
              )}

              {/* ==========================================
              TAB: SURGEON PREFERENCE CARDS (PHASE 58)
              ========================================== */}
              {activeTab === 'surgeon_preference_cards' && (
                <SurgeonPreferenceCards
                  activeFacility={activeFacility}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_contracts', 'implants.view_costs', 'circulating_nurse', 'materials_manager']
                      : ['circulating_nurse']
                  }
                />
              )}

              {/* ==========================================
              TAB: CASE IMPLANT USAGE (PHASE 59)
              ========================================== */}
              {activeTab === 'case_implant_usage' && (
                <CaseImplantUsage
                  activeFacility={activeFacility}
                  surgeries={filteredSurgeries}
                  userPermissions={
                    (['super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager', 'admin'].includes(userRole) || !authUser)
                      ? ['admin', 'implants.manage_contracts', 'implants.view_costs', 'circulating_nurse', 'materials_manager']
                      : ['circulating_nurse']
                  }
                />
              )}

              {/* ==========================================
              TAB: OT COST MANAGEMENT
              ========================================== */}
              {activeTab === 'ot_cost_manage' && (
                <OTCostManagement activeFacility={activeFacility} facilities={facilities} isSuperAdmin={isSuperAdmin} />
              )}

              {/* ==========================================
              TAB: AI OPS ANALYST
              ========================================== */}
              {(activeTab === 'ai_ops_analyst' || (activeTab === 'dashboard' && dashboardSubTab === 'ai')) && (
                <AIOperationsAnalyst
                  surgeries={filteredSurgeries}
                  cptCodes={cptCodesList}
                  patients={patients}
                  surgeons={surgeonsList}
                  staffList={staffList}
                  operatingRooms={operatingRoomsList}
                  orBlockSchedule={orBlockScheduleList}
                  orBlockDefinitions={orBlockDefinitionsList}
                  roomStaffingWindows={roomStaffingWindowsList}
                  payers={payersList}
                  payerContracts={payerContractsList}
                  activeFacility={activeFacility}
                  authUser={authUser}
                  realtimeStatus={realtimeStatus}
                  onSchedule={async (surgData) => {
                    const newSurg = await db.addSurgery(surgData);
                    if (newSurg) {
                      setSurgeries(prev => [{ ...surgData, id: newSurg.id, status: newSurg.status || 'scheduled' }, ...prev]);
                    }
                  }}
                />
              )}
            </>
          )}
        </section>
      </main>

      {/* ==========================================
          MODAL: CASE DETAILS (CONTRIBUTION MARGIN DETAILS)
          ========================================== */}
      {selectedCase && (
        <div className="modal-overlay" onClick={() => setSelectedCase(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontSize: '1.1rem', color: 'var(--text-primary)', fontWeight: '700' }}>
                Case Contribution Margin Analysis
              </h3>
              <button className="modal-close" onClick={() => setSelectedCase(null)}>×</button>
            </div>

            <div className="modal-body">
              <div style={{ marginBottom: '10px' }}>
                <h4 style={{ fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary)' }}>{selectedCase.label}</h4>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
                  CPT Code: {selectedCase.code} | Surgeon: {selectedCase.doctor} | Room: {selectedCase.or}
                </p>
              </div>

              <div className="cost-row">
                <span>Total Facility Revenue</span>
                <span style={{ fontWeight: '600' }}>${selectedCase.revenue.toLocaleString()}</span>
              </div>

              <div className="cost-row">
                <span>Supply Costs (preference card)</span>
                <span style={{ color: 'var(--color-red)' }}>-${selectedCase.supplies.toLocaleString()}</span>
              </div>

              <div className="cost-row">
                <span>Implant Costs</span>
                <span style={{ color: 'var(--color-red)' }}>-${selectedCase.implants.toLocaleString()}</span>
              </div>

              <div className="cost-row">
                <span>OR Labor Costs (staff)</span>
                <span style={{ color: 'var(--color-red)' }}>-${selectedCase.labor.toLocaleString()}</span>
              </div>

              <div className="cost-row" style={{ borderBottom: '1px solid var(--border-color)' }}>
                <span>OR Room Fixed Cost allocation</span>
                <span style={{ color: 'var(--color-red)' }}>-${selectedCase.roomCost.toLocaleString()}</span>
              </div>

              <div className="cost-row total">
                <span>Contribution Margin</span>
                <span style={{ color: 'var(--color-green)' }}>
                  +${selectedCase.margin.toLocaleString()} ({Math.round((selectedCase.margin / selectedCase.revenue) * 100)}%)
                </span>
              </div>

              <div style={{ backgroundColor: 'rgba(59,130,246,0.05)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px', marginTop: '10px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Decision Engine Insight:</span> This case contributes <strong>${Math.round(selectedCase.margin / ((selectedCase.endMin - selectedCase.startMin) / 60)).toLocaleString()} / OR Hour</strong>. Implants represent the highest cost driver at {Math.round((selectedCase.implants / selectedCase.revenue) * 100)}% of total revenue.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================
          MODAL: ASC ANALYST — SMART SCHEDULE OPTIMIZATION
          ========================================== */}
      <AIAnalystModal
        isOpen={showAscAnalyst}
        onClose={() => setShowAscAnalyst(false)}
        surgeries={surgeries}
        cptCodes={cptCodesList}
        settings={{}}
      />

      <MetricCalculationModal
        metric={selectedExecMetricPayload}
        onClose={() => setSelectedExecMetric(null)}
        onNavigate={(tab) => {
          setSelectedExecMetric(null);
          setActiveTab(tab);
        }}
      />

      <GlobalGlossaryTooltipManager activeTab={activeTab} />
      <ExportStatusToast />

      <Chatbot />

      {/* Phase 25: Clinical Inactivity Timeout Modal (HIPAA § 164.312(a)(2)(iii)) */}
      {showInactivityWarning && (
        <div className="inactivity-modal-overlay">
          <div className="inactivity-modal-card">
            <div className="inactivity-modal-header">
              <ShieldAlert size={28} color="#f59e0b" />
              <h3>Session Inactivity Warning</h3>
            </div>
            <p>
              In compliance with HIPAA Security Standards (45 CFR § 164.312), your clinical session will automatically lock in:
            </p>
            <div className="inactivity-countdown">
              {inactivitySeconds}s
            </div>
            <p className="inactivity-subtext">
              To protect Protected Health Information (PHI), unattended sessions are automatically terminated after 15 minutes of inactivity. Click below to continue working.
            </p>
            <div className="inactivity-actions">
              <button
                type="button"
                className="btn-stay-logged-in"
                onClick={resetInactivityTimer}
              >
                Stay Logged In
              </button>
              <button
                type="button"
                className="btn-logout-now"
                onClick={handleSessionTimeout}
              >
                Log Out Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
