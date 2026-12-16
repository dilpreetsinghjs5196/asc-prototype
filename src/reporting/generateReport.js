// Report generation service: one entry point used by the Report Center, exports and tests.
// cases -> buildContext (canonical engine, once per case) -> provider -> createReportDocument.
// Every output format (preview, PDF, XLSX, CSV, print) renders the returned document; none
// recomputes totals.
import { createReportDocument } from './dataset/reportDocument.js';
import { resolvePeriod } from './dataset/period.js';
import { getReportById } from './registry/reportRegistry.js';
import * as F from './dataset/caseFields.js';
import { buildContext } from './providers/context.js';
import { dailyAdminBrief, monthlyCfo, monthlyCaseLog } from './providers/executiveAndCases.js';
import { paidVsUnpaid, expectedVsActual, reimbursementVariance } from './providers/revenueCycle.js';
import { outstandingInsurance, outstandingPatient, arAging, deniedClaims, revenueLeakage, underpayments, appealsTracking } from './providers/arAndClaims.js';
import {
  surgeonProductivity, surgeonScorecard, payerScorecard, cptEconomics, implantProfitability, orUtilization, blockUtilization,
  blockUtilizationBySpecialty, monthlySurgeonProduction, payerTurnaround, payerProfitability, implantCostPerCase, implantProfitMargin,
} from './providers/performance.js';
import {
  managementPnl, budgetVsActual, breakEven, boardPackage, cashFlow13Week, proForma, valuation,
  facilityFinancialHealth, financialRisk, cashRunway,
} from './providers/finance.js';
import {
  dailyRevenue, monthlyRevenue, revenueBySurgeon, revenueBySpecialty, revenueByFacility,
  actualVsProjectedRevenue, grossChargesVsNetCollections, expectedReimbursementReport, ebitdaReport,
  contributionMarginPerCase, costPerSurgicalCase, financialVarianceReport, revenueForecasting,
  ebitdaForecasting, ceoExecutiveDashboard, kpiScorecard, timezoneConsistency,
} from './providers/wave2Finance.js';
import {
  rejectedClaims, denialRateByPayer, daysInAr, cleanClaimRate, netCollectionRate,
  insurancePaymentReconciliation, expectedVsActualByCpt, agingBucketsDetail, averageAllowedAmount,
  caseProfitability, casesMissingProcedureCodes, firstCaseOnTimeStart, scheduledVsActualDuration,
  unusedSurgicalCapacity, surgeonRevenue, surgeonProfitability, avgReimbursementPerCase,
  implantCostBySurgeon, implantCostByProcedure, vendorPriceComparison,
} from './providers/wave2RcmAndOps.js';
import {
  weeklyRevenue, quarterlyFinancial, annualFinancial, ytdFinancial, revenueByPayer,
  overpaymentReport, daysToPayment, grossCollectionRate, claimSubmissionReport,
  claimStatusReport, unsubmittedClaims, denialRateBySurgeon, medicareVsCommercial,
  contractualAdjustmentAnalysis, payerDenialTrends, payerContractComparison, completedCases,
  cancelledCases, caseCancellationReasons, casesBySpecialty, casesByCpt, casesByPayer,
  casesByOperatingRoom, caseDurationReport,
} from './providers/wave3BatchA.js';
import {
  avgSurgicalTime, casesRequiringReconciliation, uniquePatientVsCaseCounts,
  surgeonProcedureMix, surgeonPayerMix, surgeonCancellationRate, surgeonGrowthTrends,
  casesPerOperatingDay, avgRoomTurnoverTime, orRevenuePerHour, orProfitPerHour,
  implantUtilization, supplyCostPerCase, highCostProcedureCases, missingImplantCostData,
  growthTrendsReport, clinicalIssueCancellations, clinicalDocumentationCompleteness,
  unmappedCptCodes, unmappedInsurancePayers, unmappedSurgeons, missingProcedureInfo,
  missingReimbursementInfo, missingPaymentRecords, missingImplantData,
  historicalImportCoverage, dataQualityScore,
  surgeonEbitdaContribution, payerUnderpaymentTrends, fiveYearBusinessForecast,
  workingCapitalAnalysis, lastSuccessfulSync, dataFreshness,
} from './providers/wave3BatchB.js';
import {
  facilityProductivity, orBottleneckAnalysis, surgicalScheduleDelays, staffingUtilization,
  capacityForecasting, strategicExpansionScenario, complianceReporting,
  extractionCompleteness, missingRecordsReport, duplicateRecordsReport, sisExtractionAudit,
} from './providers/wave4Batch.js';
import {
  rescheduledCases, surgeonRevenueForecast, surgeonProductionVsTarget,
  vendorExpenditure, inventoryConsumption, actualVsEstimatedSupplyCosts, investorPerformanceReport,
} from './providers/wave5Batch.js';
import {
  pendingClaims, claimDenialReasons, payerContractPerformance, debtServiceCoverage, capitalExpenditure,
} from './providers/wave6Batch.js';

export const PROVIDERS = {
  dailyAdminBrief, monthlyCfo, monthlyCaseLog, paidVsUnpaid, expectedVsActual, reimbursementVariance,
  outstandingInsurance, outstandingPatient, arAging, deniedClaims, revenueLeakage, underpayments, appealsTracking,
  surgeonProductivity, surgeonScorecard, payerScorecard, cptEconomics, implantProfitability, orUtilization, blockUtilization,
  blockUtilizationBySpecialty, monthlySurgeonProduction, payerTurnaround, payerProfitability, implantCostPerCase, implantProfitMargin,
  managementPnl, budgetVsActual, breakEven, boardPackage, cashFlow13Week, proForma, valuation,
  facilityFinancialHealth, financialRisk, cashRunway,
  dailyRevenue, monthlyRevenue, revenueBySurgeon, revenueBySpecialty, revenueByFacility,
  actualVsProjectedRevenue, grossChargesVsNetCollections, expectedReimbursementReport, ebitdaReport,
  contributionMarginPerCase, costPerSurgicalCase, financialVarianceReport, revenueForecasting,
  ebitdaForecasting, ceoExecutiveDashboard, kpiScorecard, timezoneConsistency,
  rejectedClaims, denialRateByPayer, daysInAr, cleanClaimRate, netCollectionRate,
  insurancePaymentReconciliation, expectedVsActualByCpt, agingBucketsDetail, averageAllowedAmount,
  caseProfitability, casesMissingProcedureCodes, firstCaseOnTimeStart, scheduledVsActualDuration,
  unusedSurgicalCapacity, surgeonRevenue, surgeonProfitability, avgReimbursementPerCase,
  implantCostBySurgeon, implantCostByProcedure, vendorPriceComparison,
  weeklyRevenue, quarterlyFinancial, annualFinancial, ytdFinancial, revenueByPayer,
  overpaymentReport, daysToPayment, grossCollectionRate, claimSubmissionReport,
  claimStatusReport, unsubmittedClaims, denialRateBySurgeon, medicareVsCommercial,
  contractualAdjustmentAnalysis, payerDenialTrends, payerContractComparison, completedCases,
  cancelledCases, caseCancellationReasons, casesBySpecialty, casesByCpt, casesByPayer,
  casesByOperatingRoom, caseDurationReport,
  avgSurgicalTime, casesRequiringReconciliation, uniquePatientVsCaseCounts,
  surgeonProcedureMix, surgeonPayerMix, surgeonCancellationRate, surgeonGrowthTrends,
  casesPerOperatingDay, avgRoomTurnoverTime, orRevenuePerHour, orProfitPerHour,
  implantUtilization, supplyCostPerCase, highCostProcedureCases, missingImplantCostData,
  growthTrendsReport, clinicalIssueCancellations, clinicalDocumentationCompleteness,
  unmappedCptCodes, unmappedInsurancePayers, unmappedSurgeons, missingProcedureInfo,
  missingReimbursementInfo, missingPaymentRecords, missingImplantData,
  historicalImportCoverage, dataQualityScore,
  surgeonEbitdaContribution, payerUnderpaymentTrends, fiveYearBusinessForecast,
  workingCapitalAnalysis, lastSuccessfulSync, dataFreshness,
  facilityProductivity, orBottleneckAnalysis, surgicalScheduleDelays, staffingUtilization,
  capacityForecasting, strategicExpansionScenario, complianceReporting,
  extractionCompleteness, missingRecordsReport, duplicateRecordsReport, sisExtractionAudit,
  rescheduledCases, surgeonRevenueForecast, surgeonProductionVsTarget,
  vendorExpenditure, inventoryConsumption, actualVsEstimatedSupplyCosts, investorPerformanceReport,
  pendingClaims, claimDenialReasons, payerContractPerformance, debtServiceCoverage, capitalExpenditure,
};

export const hasProvider = (reportId) => Boolean(PROVIDERS[getReportById(reportId)?.datasetProvider]);

/**
 * @param {string} reportId  'PR-01'..'PR-25'
 * @param {object} p
 *   cases (RLS-scoped surgeries), facility {id,name,timezone}, period (resolvePeriod input or
 *   resolved period), asOf YYYY-MM-DD, filters, config (facility OpEx, budget, assumptions),
 *   transactionsByCase, synthetic, generatedAt
 */
export function generateReport(reportId, {
  cases = [], facility, period, asOf, filters = {}, config = {}, transactionsByCase = null, synthetic = false, generatedAt,
} = {}) {
  const definition = getReportById(reportId);
  if (!definition) throw new Error(`Unknown report ${reportId}`);
  const provider = PROVIDERS[definition.datasetProvider];
  if (!provider) throw new Error(`Report ${reportId} has no implemented provider`);
  if (!asOf) throw new Error('asOf is required');
  const resolved = period?.start && period?.end && period?.label
    ? period
    : resolvePeriod({ timezone: facility?.timezone, anchorDate: asOf, ...(period || {}), type: period?.type || definition.periods[0] });
  const ctx = buildContext({ cases, facilityId: facility?.id ?? null, period: resolved, asOf, filters, transactionsByCase, config });
  const out = provider(ctx);
  return createReportDocument({
    definition,
    facility,
    period: resolved,
    asOf,
    filters: ctx.filters,
    kpis: out.kpis,
    sections: out.sections,
    dataQuality: [...ctx.issues, ...(out.dataQuality || [])],
    missingData: out.missingData || [],
    assumptions: out.assumptions || [],
    coverage: { ...ctx.coverage, ...(out.coverage || {}) },
    completeness: out.completeness,
    comparison: out.comparison || null,
    executiveSummary: out.executiveSummary || [],
    synthetic,
    caseIds: ctx.inScope.map((r) => F.caseId(r.s)),
    ...(generatedAt ? { generatedAt } : {}),
  });
}
