// Centralized report registry: all 188 audited reports. Priority templates (PR-01..PR-25) carry
// full definitions and an engine provider; every other report keeps its audited status and is
// NOT presented as operational.
import { AUDIT_INVENTORY } from './inventory.generated.js';
import { PRIORITY_REPORTS } from './priorityReports.js';
import { ACCESS_LEVEL_FOR_CATEGORY, categoryForInventoryId } from './categories.js';
import { CALCULATION_VERSION } from '../version.js';

export const IMPLEMENTATION_STATUSES = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'REQUIRES_ADDITIONAL_DATA', 'UNDER_DEVELOPMENT'];
export const VALIDATION_STATUSES = ['NOT_VALIDATED', 'LOCALLY_VALIDATED', 'STAGING_VALIDATED', 'PRODUCTION_VERIFIED'];

// Audit status → implementation status for reports without a Phase 2 template. "IMPLEMENTED
// UNVERIFIED" legacy views are only PARTIALLY_AVAILABLE: they are not in the shared engine.
const AUDIT_TO_IMPLEMENTATION = {
  'IMPLEMENTED UNVERIFIED': 'PARTIALLY_AVAILABLE',
  'PARTIALLY IMPLEMENTED': 'PARTIALLY_AVAILABLE',
  INCORRECT: 'UNDER_DEVELOPMENT',
  MISSING: 'UNDER_DEVELOPMENT',
  'UI ONLY': 'UNDER_DEVELOPMENT',
  'DATA BLOCKED': 'REQUIRES_ADDITIONAL_DATA',
};

const GENERIC_FILTERS = {
  executive_board: ['facility'], financial_performance: ['facility', 'payer', 'surgeon'], revenue_cycle: ['facility', 'payer', 'claimStatus', 'paymentStatus'],
  surgical_cases: ['facility', 'surgeon', 'specialty', 'cptCode', 'operatingRoom', 'caseStatus'], operating_rooms: ['facility', 'operatingRoom', 'surgeon'],
  surgeon_performance: ['facility', 'surgeon', 'specialty'], insurance_payers: ['facility', 'payer'], cpt_economics: ['facility', 'cptCode', 'payer'],
  inventory_implants: ['facility', 'surgeon'], forecasting: ['facility', 'scenario'], data_integrity: ['facility'], clinical_quality: ['facility', 'surgeon'],
};

let cached = null;

function buildRegistry() {
  const priorityByInventory = new Map(PRIORITY_REPORTS.map((p) => [p.inventoryId, p]));
  const coveredBy = new Map();
  PRIORITY_REPORTS.forEach((p) => p.relatedInventoryIds.forEach((id) => { if (!coveredBy.has(id)) coveredBy.set(id, p.id); }));

  return AUDIT_INVENTORY.map((inv) => {
    const p = priorityByInventory.get(inv.inventoryId);
    const category = p ? p.category : categoryForInventoryId(inv.inventoryId);
    const common = {
      inventoryId: inv.inventoryId,
      auditCategory: inv.auditCategory,
      auditStatus: inv.auditStatus,
      auditCompletionPct: inv.auditCompletionPct,
      auditPriority: inv.auditPriority,
      category,
      accessLevel: ACCESS_LEVEL_FOR_CATEGORY[category],
      calculationVersion: CALCULATION_VERSION,
    };
    if (p) {
      return {
        ...common,
        reportId: p.id,
        name: p.name,
        description: p.description,
        requiredPermissions: { access: ACCESS_LEVEL_FOR_CATEGORY[category], export: true, patientLevelDetail: p.containsPatientLevelRows },
        sourceData: p.dataRequirements,
        periods: p.periods,
        filters: p.filters,
        methodology: p.methodology,
        datasetProvider: p.provider,
        summaryMetrics: p.summaryMetrics,
        tables: p.tables,
        charts: p.charts,
        exportFormats: p.exportFormats,
        dataAvailability: p.dataRequirements.filter((r) => r.status !== 'CAPTURED').map((r) => `${r.name}: ${r.status}`),
        implementationStatus: p.implementationStatus,
        validationStatus: p.validationStatus,
        reportVersion: p.reportVersion,
        relatedInventoryIds: p.relatedInventoryIds,
      };
    }
    const status = AUDIT_TO_IMPLEMENTATION[inv.auditStatus] || 'UNDER_DEVELOPMENT';
    return {
      ...common,
      reportId: `INV-${inv.inventoryId}`,
      name: inv.name,
      description: inv.missingFunctionality ? `Audit gap: ${inv.missingFunctionality}` : inv.name,
      requiredPermissions: { access: ACCESS_LEVEL_FOR_CATEGORY[category], export: false, patientLevelDetail: false },
      sourceData: inv.sourceData ? [{ name: inv.sourceData, field: null, status: status === 'REQUIRES_ADDITIONAL_DATA' ? 'NOT_CAPTURED' : 'CAPTURED' }] : [],
      periods: [],
      filters: GENERIC_FILTERS[category] || ['facility'],
      methodology: null,
      datasetProvider: null,
      summaryMetrics: [],
      tables: [],
      charts: [],
      // Exports are only offered for reports backed by the shared engine.
      exportFormats: [],
      dataAvailability: status === 'REQUIRES_ADDITIONAL_DATA' ? ['Source data not captured by ASCANALYST'] : [],
      implementationStatus: status,
      validationStatus: 'NOT_VALIDATED',
      reportVersion: null,
      coveredByPriorityReport: coveredBy.get(inv.inventoryId) || null,
    };
  });
}

export function getReportRegistry() {
  if (!cached) cached = buildRegistry();
  return cached;
}

export function getReportById(reportId) {
  return getReportRegistry().find((r) => r.reportId === reportId || r.inventoryId === reportId) || null;
}

export function getPriorityReports() {
  return getReportRegistry().filter((r) => r.datasetProvider);
}

export function registrySummary(registry = getReportRegistry()) {
  const count = (key) => registry.reduce((acc, r) => ({ ...acc, [r[key]]: (acc[r[key]] || 0) + 1 }), {});
  return { total: registry.length, byImplementation: count('implementationStatus'), byValidation: count('validationStatus'), byCategory: count('category') };
}
