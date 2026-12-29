import { extractFacilitySnapshot } from './analysisHelpers.js';
import { MODULE_CATALOG, isModuleAnalysisEligible, getModuleMeta } from './moduleCatalog.js';
import { analyzeDashboardAndScheduling } from './analyzers/dashboardAndSchedulingAnalyzers.js';
import { analyzeClinicalAndProvider } from './analyzers/clinicalAndProviderAnalyzers.js';
import { analyzePayerAndVendor } from './analyzers/payerAndVendorAnalyzers.js';
import { analyzeCfoFinancial } from './analyzers/cfoFinancialAnalyzers.js';
import { analyzeRcmAndLeakage } from './analyzers/rcmAndLeakageAnalyzers.js';
import { analyzeAiGovernance } from './analyzers/aiGovernanceAnalyzers.js';
import { analyzeEnterpriseOps } from './analyzers/enterpriseOpsAnalyzers.js';

const GROUP_ANALYZERS = {
  dashboard_scheduling: analyzeDashboardAndScheduling,
  clinical_provider: analyzeClinicalAndProvider,
  payer_vendor: analyzePayerAndVendor,
  cfo_financial: analyzeCfoFinancial,
  rcm_leakage: analyzeRcmAndLeakage,
  ai_governance: analyzeAiGovernance,
  enterprise_ops: analyzeEnterpriseOps
};

/**
 * Generates an in-depth deterministic analysis + ranked actionable recommendations
 * for any operational/analytical module in MODULE_CATALOG.
 */
export function analyzeModule(tabId, appContext = {}, precomputedSnapshot = null) {
  const meta = getModuleMeta(tabId);
  if (!meta) return null;

  const snap = precomputedSnapshot || extractFacilitySnapshot(appContext);
  const analyzer = GROUP_ANALYZERS[meta.analyzerGroup] || analyzeEnterpriseOps;
  const result = analyzer(tabId, meta, snap);

  return {
    ...result,
    generatedAt: new Date().toISOString(),
    facilityName: snap.facilityName,
    activeCaseCount: snap.activeCount,
    totalCaseCount: snap.totalCases
  };
}

/**
 * Builds a PHI-safe summary prompt for optional Gemini Deep Dive synthesis.
 */
export function buildGeminiDeepDivePrompt(analysis) {
  if (!analysis) return '';
  const kpiSummary = (analysis.kpis || []).map((k) => `- ${k.label}: ${k.value} (Target: ${k.target || 'N/A'})`).join('\n');
  const rcSummary = (analysis.rootCauses || []).map((r) => `- ${r.driver}: ${r.count} cases, $${r.dollarImpact} impact (${r.sharePct}%) — ${r.detail}`).join('\n');
  const recSummary = (analysis.recommendations || []).map((r) => `- [${r.priority}] ${r.title} (${r.quantifiedImpact})`).join('\n');

  return [
    `You are an expert Ambulatory Surgery Center (ASC) Operations & Financial Consultant.`,
    `Provide a concise, executive-grade deep dive for the module "${analysis.title}" (${analysis.domain}) at ${analysis.facilityName}.`,
    `STRICT RULES: Do NOT invent or recalculate numbers. Only reference the verified metrics below. Format with clear headings: 1) Strategic Diagnosis, 2) Root-Cause Interactions, 3) 30-Day Execution Sequence.`,
    `\nHealth Score: ${analysis.healthScore}/100 (${analysis.healthStatus?.label})`,
    `Executive Thesis: ${analysis.executiveThesis}`,
    `\nVerified KPIs:\n${kpiSummary}`,
    `\nRoot Causes:\n${rcSummary}`,
    `\nDeterministic Recommendations:\n${recSummary}`
  ].join('\n');
}

export { MODULE_CATALOG, isModuleAnalysisEligible, getModuleMeta, extractFacilitySnapshot };
