// Data Readiness Center model (Phase 5+):
// Inspects approved financial inputs (migration 183), operational schedules (migration 184),
// and case/telemetry coverage to report exact missing inputs, dependent reports, approval status,
// missing periods, responsible roles, and direct navigation targets — without duplicating input screens.
import { getReportRegistry } from '../registry/reportRegistry.js';

export const READINESS_GROUPS = [
  { id: 'financial_statements', label: 'Financial statements', source: 'General ledger / accounting export', role: 'cfo / finance', targetScreen: 'financial_inputs' },
  { id: 'operating_expenses', label: 'Operating expenses', source: 'fin_input_values (Migration 183)', role: 'finance (entry) -> cfo (approve)', targetScreen: 'financial_inputs' },
  { id: 'budgets', label: 'Budgets', source: 'fin_input_values (Migration 183)', role: 'finance (entry) -> cfo (approve)', targetScreen: 'financial_inputs' },
  { id: 'cash_balances', label: 'Cash and bank balances', source: 'fin_input_values (Migration 183)', role: 'finance (entry) -> cfo (approve)', targetScreen: 'financial_inputs' },
  { id: 'debt_schedules', label: 'Debt schedules', source: 'fin_input_values (Migration 183)', role: 'cfo / finance', targetScreen: 'financial_inputs' },
  { id: 'forecast_assumptions', label: 'Forecast assumptions', source: 'fin_input_values (Migration 183)', role: 'cfo (approve)', targetScreen: 'financial_inputs' },
  { id: 'payer_contracts', label: 'Payer contracts', source: 'payer_contracts / fee schedules', role: 'rcm_biller / admin', targetScreen: 'external_or_contract' },
  { id: 'reimbursements', label: 'Reimbursements', source: 'EDI 835 ERA / remittance feed', role: 'rcm_biller', targetScreen: 'external_835' },
  { id: 'implants_supplies', label: 'Implants and supplies', source: 'surgeon_preference_cards / vendor AP / UDI', role: 'materials_mgr / clinical_director', targetScreen: 'external_supply' },
  { id: 'staffing', label: 'Staffing', source: 'room_staffing_windows + RN/tech roster', role: 'scheduler / clinical_director', targetScreen: 'operational_inputs' },
  { id: 'or_schedules', label: 'Operating room schedules', source: 'fn_ops_schedule / or_block_schedule (Migration 184)', role: 'scheduler (entry) -> director (approve)', targetScreen: 'operational_inputs' },
  { id: 'clinical_quality', label: 'Clinical quality', source: 'EHR / QAPI incident & infection log', role: 'clinical_director', targetScreen: 'external_qapi' },
  { id: 'sis_telemetry', label: 'SIS synchronization telemetry', source: 'sis_sync_batches / case_events (Migrations 011, 125)', role: 'admin / integration', targetScreen: 'sis_sync' },
];

const REQUIREMENT_SPECS = [
  {
    key: 'opex', group: 'operating_expenses', label: 'Facility operating expenses',
    matchNeedles: ['operating expenses', 'opex'],
    checkConfig: (finConfig) => Boolean(finConfig?.opexByMonth && Object.keys(finConfig.opexByMonth).length > 0),
    checkPeriods: (finConfig, periods) => periods.filter((m) => !finConfig?.opexByMonth?.[m]),
    lineageMatch: (l) => /OPEX/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'budget', group: 'budgets', label: 'Facility operating budget',
    matchNeedles: ['budget'],
    checkConfig: (finConfig) => Boolean(finConfig?.budgetByMonth && Object.keys(finConfig.budgetByMonth).length > 0),
    checkPeriods: (finConfig, periods) => periods.filter((m) => !finConfig?.budgetByMonth?.[m]),
    lineageMatch: (l) => /BUDGET/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'cash', group: 'cash_balances', label: 'Opening cash / bank balance',
    matchNeedles: ['cash balance', 'treasury', 'bank balance'],
    checkConfig: (finConfig) => finConfig?.cashFlow13?.openingCash !== null && finConfig?.cashFlow13?.openingCash !== undefined,
    checkPeriods: () => [],
    lineageMatch: (l) => /CASH/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'capex', group: 'financial_statements', label: 'Capital expenditure',
    matchNeedles: ['capital expenditure'],
    checkConfig: (finConfig) => Boolean(finConfig?.capexByMonth && Object.keys(finConfig.capexByMonth).length > 0),
    checkPeriods: (finConfig, periods) => periods.filter((m) => !(m in (finConfig?.capexByMonth || {}))),
    lineageMatch: (l) => /CAPEX_ACTUAL/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'debt', group: 'debt_schedules', label: 'Debt schedule & service',
    matchNeedles: ['debt schedule', 'loan agreements'],
    checkConfig: (finConfig) => Boolean(finConfig?.debt && (finConfig.debt.principal != null || finConfig.debt.balance != null)),
    checkPeriods: () => [],
    lineageMatch: (l) => /DEBT/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'assumptions', group: 'forecast_assumptions', label: 'Management forecast assumptions',
    matchNeedles: ['forecast assumption'],
    checkConfig: (finConfig) => Boolean(finConfig?.proForma && Object.keys(finConfig.proForma).length > 0),
    checkPeriods: () => [],
    lineageMatch: (l) => /PROFORMA|FORECAST|GROWTH|WACC/i.test(l.input_key || l.key || ''),
  },
  {
    key: 'gl_accounting', group: 'financial_statements', label: 'General ledger (D&A, interest, taxes)',
    matchNeedles: ['general ledger', 'd&a', 'accounting system'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'payer_contracts', group: 'payer_contracts', label: 'Payer fee-schedule contracts',
    matchNeedles: ['fee-schedule', 'contract rate'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'era_835', group: 'reimbursements', label: 'EDI 835 allowed amounts & CARC/RARC codes',
    matchNeedles: ['allowed amount', '835', 'denial / rejection reason', 'carc/rarc'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'implants_supplies', group: 'implants_supplies', label: 'Implant carve-outs, vendor AP & UDI par inventory',
    matchNeedles: ['implant carve-out', 'vendor sku', 'vendor ap', 'udi', 'preference_cards'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'or_blocks', group: 'or_schedules', label: 'OR block schedule & room staffing windows',
    matchNeedles: ['block schedule', 'or_block_schedule'],
    checkConfig: (_fin, opsConfig) => Boolean((opsConfig?.blockSchedule || []).length > 0 && opsConfig?.operationalSource?.rooms > 0),
    checkPeriods: () => [],
  },
  {
    key: 'staffing_roster', group: 'staffing', label: 'RN / surgical tech shift roster hours',
    matchNeedles: ['staffing roster', 'payroll hours'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'clinical_qapi', group: 'clinical_quality', label: 'QAPI complications, SSI, transfers & satisfaction',
    matchNeedles: ['complications', 'transfers', 'infections', 'adverse events', 'safety incidents', 'satisfaction', 'qapi'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
  {
    key: 'sis_sync', group: 'sis_telemetry', label: 'SIS sync batch telemetry & reschedule audit log',
    matchNeedles: ['sis_sync_batches', 'case_events', 'actual_start_time', 'turnover'],
    checkConfig: () => false,
    checkPeriods: () => [],
    external: true,
  },
];

function trailingMonthsList(asOfIso, count = 3) {
  const [y, m] = String(asOfIso || '2026-12-15').slice(0, 7).split('-').map(Number);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * Computes effective runtime readiness for a single report given approved finInputs and opsConfig.
 * Never alters validationStatus (local/staging/production verification stays separate).
 */
export function computeEffectiveReportStatus(report, { finConfig = {}, opsConfig = {} } = {}) {
  const baseStatus = report.implementationStatus;
  if (baseStatus === 'AVAILABLE' || baseStatus === 'UNDER_DEVELOPMENT') return baseStatus;
  const reqs = report.sourceData || [];
  if (!reqs.length) return baseStatus;

  const hasNotCaptured = reqs.some((r) => r.status === 'NOT_CAPTURED');
  const configReqs = reqs.filter((r) => r.status === 'CONFIG_REQUIRED');
  if (!configReqs.length) return baseStatus;

  const allConfigSatisfied = configReqs.every((req) => {
    const text = `${req.name || ''} ${req.field || ''}`.toLowerCase();
    const spec = REQUIREMENT_SPECS.find((s) => s.matchNeedles.some((n) => text.includes(n)));
    return spec ? spec.checkConfig(finConfig, opsConfig) : false;
  });

  if (allConfigSatisfied && !hasNotCaptured) return 'AVAILABLE';
  if (allConfigSatisfied && hasNotCaptured && baseStatus === 'REQUIRES_ADDITIONAL_DATA') return 'PARTIALLY_AVAILABLE';
  return baseStatus;
}

/**
 * Builds the full Data Readiness Center model across all 13 input groups.
 */
export function buildDataReadinessSummary({
  registry = getReportRegistry(),
  finConfig = {},
  finLineage = [],
  opsConfig = {},
  asOf = '2026-12-15',
} = {}) {
  const periods = trailingMonthsList(asOf, 3);
  const items = REQUIREMENT_SPECS.map((spec) => {
    const groupMeta = READINESS_GROUPS.find((g) => g.id === spec.group);
    const dependentReports = registry
      .filter((r) => {
        const hay = [
          ...(r.sourceData || []).map((s) => `${s.name || ''} ${s.field || ''}`),
          ...(r.dataAvailability || []),
          r.description || '',
        ].join(' ').toLowerCase();
        return spec.matchNeedles.some((n) => hay.includes(n));
      })
      .map((r) => ({ reportId: r.reportId, name: r.name, status: r.implementationStatus }));

    const ready = spec.checkConfig(finConfig, opsConfig);
    const missingPeriods = spec.checkPeriods(finConfig, periods);
    const matchingLineage = spec.lineageMatch ? finLineage.filter(spec.lineageMatch) : [];

    let completion = 'MISSING';
    let approvalStatus = 'NOT_ENTERED';
    if (spec.external) {
      completion = 'EXTERNAL_REQUIRED';
      approvalStatus = 'EXTERNAL_SYSTEM';
    } else if (ready && missingPeriods.length === 0) {
      completion = 'COMPLETE';
      approvalStatus = matchingLineage.length > 0 || spec.group === 'or_schedules' ? 'APPROVED' : 'CONFIGURED';
    } else if (ready || matchingLineage.length > 0) {
      completion = 'PARTIAL';
      approvalStatus = matchingLineage.length > 0 ? 'APPROVED_PARTIAL_PERIODS' : 'PARTIAL';
    }

    return {
      key: spec.key,
      groupId: spec.group,
      groupLabel: groupMeta.label,
      label: spec.label,
      dataSource: groupMeta.source,
      responsibleRole: groupMeta.role,
      targetScreen: groupMeta.targetScreen,
      completion,
      approvalStatus,
      missingPeriods,
      dependentReports,
      dependentCount: dependentReports.length,
    };
  });

  const groups = READINESS_GROUPS.map((g) => ({
    ...g,
    items: items.filter((i) => i.groupId === g.id),
  }));

  const internalItems = items.filter((i) => i.completion !== 'EXTERNAL_REQUIRED');
  const completeCount = internalItems.filter((i) => i.completion === 'COMPLETE').length;

  return {
    asOf,
    periodsChecked: periods,
    groups,
    items,
    summary: {
      totalGroups: groups.length,
      configurableInputs: internalItems.length,
      completeConfigurableInputs: completeCount,
      externalInputs: items.length - internalItems.length,
    },
  };
}
