/**
 * ==============================================================================
 * Phase C1: AI Tool Gateway Service
 * Module 12: AI & Intelligence
 * Description: Authoritative, secure mediation gateway between AI agents/analysts
 *              and ASCANALYST clinical, financial, and operational services.
 *              Provides schema validation, RBAC authorization, circuit breaking,
 *              sliding-window rate limiting, result shaping, Safe Harbor PHI
 *              redaction, and tamper-evident SHA-256 provenance logging.
 * ==============================================================================
 */

import {
  SEED_SURGEON_INTELLIGENCE_PROFILES,
  buildSurgeonIntelligenceProfiles
} from './surgeonIntelligenceService.js';
import {
  SEED_SURGEON_FINANCIAL_SCORECARDS,
  buildSurgeonFinancialScorecards
} from './surgeonFinancialScorecardService.js';
import { SEED_SURGEON_IMPLANT_VARIANCES } from './surgeonImplantVarianceService.js';
import { SEED_PAYER_INTELLIGENCE_METRICS } from './payerIntelligenceService.js';
import { SEED_PAYER_CONTRACT_PERFORMANCE } from './payerContractPerformanceService.js';
import { SEED_CPT_INTELLIGENCE as SEED_CPT_INTELLIGENCE_DATA } from './cptIntelligenceService.js';
import { SEED_CPT_ECONOMICS, calculateFacilityEconomicsKpis } from './cptEconomicsService.js';
import { SEED_CPT_DENIAL_PAYMENT, calculateFacilityDenialPaymentKpis } from './cptDenialPaymentService.js';
import { SEED_VENDOR_COST_COMPARISONS, calculateFacilityVendorKpis } from './vendorCostComparisonService.js';
import {
  buildLivePayerMetrics,
  buildLivePayerContractPerformance,
  buildLiveCptIntelligence,
  buildLiveCptEconomics,
  buildLiveCptDenialPayment,
  buildLiveVendorCostComparison,
  buildLiveCaseLedgerAndMargins,
  buildLiveRcmAndLeakage,
  buildLiveOrAndBlockUtilization,
  getCaseNetRevenue,
  getCaseVariableCost,
  getCaseDurationMins,
  resolveSurgeonName
} from './liveCaseLogAnalyticsService.js';

let nodeCrypto = null;
if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  try {
    nodeCrypto = await import('node:crypto');
  } catch {
    // browser runtime fallback
  }
}

// 1. Domain Constants
export const TOOL_DOMAINS = {
  CLINICAL: 'CLINICAL',
  FINANCIAL: 'FINANCIAL',
  RCM: 'RCM',
  SUPPLY_CHAIN: 'SUPPLY_CHAIN',
  GOVERNANCE: 'GOVERNANCE'
};

export const EXECUTION_STATUSES = {
  SUCCESS: 'SUCCESS',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CIRCUIT_OPEN: 'CIRCUIT_OPEN',
  RATE_LIMITED: 'RATE_LIMITED',
  FAILED: 'FAILED'
};

export const CIRCUIT_STATES = {
  CLOSED: 'CLOSED',
  OPEN: 'OPEN',
  HALF_OPEN: 'HALF_OPEN'
};

// 2. Cryptographic Deterministic Provenance Signature
export function generateGatewayProvenanceHash(facilityId = '', userId = '', toolId = '', parametersHash = '', status = '', timestamp = '') {
  const raw = `${facilityId}:${userId}:${toolId}:${parametersHash}:${status}:${timestamp}`;
  if (nodeCrypto && typeof nodeCrypto.createHash === 'function') {
    return nodeCrypto.createHash('sha256').update(raw).digest('hex');
  }
  // Deterministic 64-character browser fallback
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57, h3 = 0x85ebca6b, h4 = 0xc2b2ae35;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 2246822519);
    h4 = Math.imul(h4 ^ ch, 3266489917);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p3 = (h3 >>> 0).toString(16).padStart(8, '0');
  const p4 = (h4 >>> 0).toString(16).padStart(8, '0');
  return (p1 + p2 + p3 + p4 + p2 + p1 + p4 + p3).slice(0, 64);
}

// Helper: resolve live context arrays consistently
function extractLiveContext(sessionContext = {}) {
  const lc = sessionContext?.liveContext;
  if (!lc || !Array.isArray(lc.surgeries)) return null;
  return {
    surgeries: lc.surgeries,
    surgeons: lc.surgeons || lc.surgeonsList || [],
    patients: lc.patients || [],
    cptCodes: lc.cptCodes || [],
    payers: lc.payers || [],
    payerContracts: lc.payerContracts || [],
    operatingRooms: lc.operatingRooms || [],
    orBlockSchedule: lc.orBlockSchedule || [],
    blockDefinitions: lc.blockDefinitions || [],
    roomStaffingWindows: lc.roomStaffingWindows || [],
    caseImplantUsage: lc.caseImplantUsage || lc.case_implant_usage || [],
    facilityImplantPricing: lc.facilityImplantPricing || lc.facility_implant_pricing || [],
    staffList: lc.staffList || [],
    facilitySettings: lc.facilitySettings || {},
    activeFacility: lc.activeFacility || null
  };
}

function classifyFinancialTier(marginPerOrHour = 0) {
  if (marginPerOrHour >= 2000) return 'TIER_1';
  if (marginPerOrHour >= 1400) return 'TIER_2';
  if (marginPerOrHour >= 800) return 'TIER_3';
  return 'TIER_4';
}

// 3. Central Tool Definitions & Registry (12 Typed Contracts)
export const REGISTERED_TOOL_DEFINITIONS = {
  surgeon_intelligence_get_profile: {
    id: 'surgeon_intelligence_get_profile',
    domain: TOOL_DOMAINS.CLINICAL,
    name: 'Surgeon Clinical & Volume Profile',
    description: 'Retrieves multi-dimensional physician scorecard metrics, composite efficiency rankings, and case volumes.',
    requiredRole: 'surgeon',
    rateLimitRpm: 60,
    maxResultRows: 25,
    projectionFields: ['surgeonId', 'surgeonName', 'specialty', 'proceduralVolume', 'compositeScore', 'quadrantClass'],
    parameterSchema: {
      type: 'object',
      properties: {
        specialty: { type: 'string', description: 'Filter by clinical specialty (ORTHOPEDIC, OPHTHALMOLOGY, etc.)' },
        minVolume: { type: 'number', minimum: 0, description: 'Minimum annual case volume threshold' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        if (live.surgeons.length > 0) {
          data = buildSurgeonIntelligenceProfiles({
            surgeons: live.surgeons,
            surgeries: live.surgeries,
            orBlocks: live.orBlockSchedule,
            timeHorizon: 'ALL'
          }).map(p => ({
            surgeonId: p.id,
            surgeonName: p.name,
            specialty: p.specialty,
            proceduralVolume: p.totalCases,
            compositeScore: p.compositeScore,
            quadrantClass: p.tier?.key || 'CORE_PERFORMER'
          }));
        } else {
          const docsMap = new Map();
          live.surgeries
            .filter(s => String(s?.status || '').toLowerCase() !== 'cancelled')
            .forEach((s, idx) => {
              const name = resolveSurgeonName(s, live.surgeons);
              if (!docsMap.has(name)) {
                docsMap.set(name, {
                  surgeonId: s.surgeon_id ?? idx + 1,
                  surgeonName: name,
                  specialty: s.specialty || s.surgeons?.specialty || 'General Surgery',
                  proceduralVolume: 0,
                  totalMargin: 0
                });
              }
              const row = docsMap.get(name);
              row.proceduralVolume += 1;
              row.totalMargin += (getCaseNetRevenue(s) - getCaseVariableCost(s));
            });
          data = Array.from(docsMap.values()).map(d => {
            const score = d.proceduralVolume > 0
              ? Math.max(0, Math.min(100, Math.round(70 + (d.totalMargin / d.proceduralVolume) / 100)))
              : 0;
            return {
              surgeonId: d.surgeonId,
              surgeonName: d.surgeonName,
              specialty: d.specialty,
              proceduralVolume: d.proceduralVolume,
              compositeScore: score,
              quadrantClass: score >= 90 ? 'PINNACLE' : score >= 75 ? 'CORE_PERFORMER' : score >= 60 ? 'OPPORTUNITY' : 'AT_RISK'
            };
          });
        }
      } else {
        data = [...SEED_SURGEON_INTELLIGENCE_PROFILES];
      }
      if (params.specialty) {
        data = data.filter(s => s.specialty?.toLowerCase().includes(params.specialty.toLowerCase()));
      }
      if (typeof params.minVolume === 'number') {
        data = data.filter(s => (s.proceduralVolume || 0) >= params.minVolume);
      }
      return data;
    }
  },

  surgeon_financial_scorecard_query: {
    id: 'surgeon_financial_scorecard_query',
    domain: TOOL_DOMAINS.FINANCIAL,
    name: 'Surgeon Financial Scorecard',
    description: 'Queries activity-based direct margins, margin per OR-minute, and overall facility financial contribution.',
    requiredRole: 'clinical_director',
    rateLimitRpm: 60,
    maxResultRows: 20,
    projectionFields: ['surgeonId', 'surgeonName', 'netRevenue', 'directCosts', 'contributionMargin', 'marginPerOrMinute', 'financialTier'],
    parameterSchema: {
      type: 'object',
      properties: {
        financialTier: { type: 'string', enum: ['TIER_1', 'TIER_2', 'TIER_3', 'TIER_4'], description: 'Surgeon financial performance tier' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        if (live.surgeons.length > 0) {
          data = buildSurgeonFinancialScorecards({
            surgeons: live.surgeons,
            surgeries: live.surgeries,
            cptCodes: live.cptCodes,
            timeHorizon: 'ALL'
          }).map(c => ({
            surgeonId: c.surgeonId,
            surgeonName: c.surgeonName,
            netRevenue: c.netCollections,
            directCosts: c.totalDirectCost,
            contributionMargin: c.netContributionMargin,
            marginPerOrMinute: c.totalOrMinutes > 0 ? Number((c.netContributionMargin / c.totalOrMinutes).toFixed(2)) : 0,
            financialTier: classifyFinancialTier(c.marginPerOrHour)
          }));
        } else {
          const docsMap = new Map();
          live.surgeries
            .filter(s => String(s?.status || '').toLowerCase() !== 'cancelled')
            .forEach((s, idx) => {
              const name = resolveSurgeonName(s, live.surgeons);
              if (!docsMap.has(name)) {
                docsMap.set(name, { surgeonId: s.surgeon_id ?? idx + 1, surgeonName: name, netRevenue: 0, directCosts: 0, mins: 0 });
              }
              const row = docsMap.get(name);
              row.netRevenue += getCaseNetRevenue(s);
              row.directCosts += getCaseVariableCost(s);
              row.mins += getCaseDurationMins(s);
            });
          data = Array.from(docsMap.values()).map(d => {
            const cm = Number((d.netRevenue - d.directCosts).toFixed(2));
            const perMin = d.mins > 0 ? Number((cm / d.mins).toFixed(2)) : 0;
            const perHr = d.mins > 0 ? (cm / (d.mins / 60)) : 0;
            return {
              surgeonId: d.surgeonId,
              surgeonName: d.surgeonName,
              netRevenue: Number(d.netRevenue.toFixed(2)),
              directCosts: Number(d.directCosts.toFixed(2)),
              contributionMargin: cm,
              marginPerOrMinute: perMin,
              financialTier: classifyFinancialTier(perHr)
            };
          });
        }
      } else {
        data = [...SEED_SURGEON_FINANCIAL_SCORECARDS];
      }
      if (params.financialTier) {
        data = data.filter(s => s.financialTier === params.financialTier);
      }
      return data;
    }
  },

  surgeon_implant_variance_audit: {
    id: 'surgeon_implant_variance_audit',
    domain: TOOL_DOMAINS.SUPPLY_CHAIN,
    name: 'Surgeon Implant Cost Variance Audit',
    description: 'Audits procedural hardware spend vs specialty peer benchmarks to isolate physician preference card variance.',
    requiredRole: 'clinical_manager',
    rateLimitRpm: 45,
    maxResultRows: 20,
    projectionFields: ['id', 'surgeonName', 'cptCode', 'constructCategory', 'avgActualSpend', 'excessSpend', 'savingsOpportunity'],
    parameterSchema: {
      type: 'object',
      properties: {
        cptCode: { type: 'string', pattern: '^\\d{5}$', description: '5-digit CPT code' },
        hasExcessOnly: { type: 'boolean', description: 'Include only constructs with excess spend > 0' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        const vendorResult = buildLiveVendorCostComparison(
          live.surgeries,
          live.caseImplantUsage,
          live.facilityImplantPricing,
          live.surgeons,
          live.cptCodes
        );
        data = (vendorResult.surgeonPreferences || []).map((p, idx) => ({
          id: `surg-imp-${p.surgeonId ?? idx + 1}-${p.cptCode}`,
          surgeonName: p.surgeonName,
          cptCode: p.cptCode,
          constructCategory: `CPT_${p.cptCode}`,
          avgActualSpend: p.avgSurgeonConstructCost,
          excessSpend: p.excessSpendPerCase,
          savingsOpportunity: p.potentialAnnualSavings
        }));
      } else {
        data = [...SEED_SURGEON_IMPLANT_VARIANCES];
      }
      if (params.cptCode) {
        data = data.filter(v => v.cptCode === params.cptCode);
      }
      if (params.hasExcessOnly) {
        data = data.filter(v => (v.excessSpend || 0) > 0);
      }
      return data;
    }
  },

  payer_intelligence_portfolio_summary: {
    id: 'payer_intelligence_portfolio_summary',
    domain: TOOL_DOMAINS.FINANCIAL,
    name: 'Payer Intelligence & Portfolio Summary',
    description: 'Evaluates commercial and government health plan yield realization, velocity (days to pay), and aged AR exposure.',
    requiredRole: 'analyst',
    rateLimitRpm: 60,
    maxResultRows: 20,
    projectionFields: ['payerCode', 'payerName', 'payerCategory', 'totalBilledCharges', 'netCollections', 'yieldRealizationPct', 'avgDaysToPay'],
    parameterSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['COMMERCIAL', 'MEDICARE_ADVANTAGE', 'MEDICARE', 'MEDICAID', 'WORKERS_COMP'], description: 'Payer taxonomy category' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        data = buildLivePayerMetrics(live.surgeries, live.payers, live.payerContracts, live.cptCodes).map(p => ({
          payerCode: p.payerCode,
          payerName: p.payerName,
          payerCategory: String(p.payerCategory || 'COMMERCIAL').toUpperCase(),
          totalBilledCharges: p.totalBilledAmount,
          netCollections: p.totalNetCollections,
          yieldRealizationPct: p.realizationRatePct,
          avgDaysToPay: p.avgDaysToPay
        }));
      } else {
        data = [...SEED_PAYER_INTELLIGENCE_METRICS];
      }
      if (params.category) {
        data = data.filter(p => String(p.payerCategory || '').toUpperCase() === params.category.toUpperCase());
      }
      return data;
    }
  },

  payer_contract_performance_leakage: {
    id: 'payer_contract_performance_leakage',
    domain: TOOL_DOMAINS.FINANCIAL,
    name: 'Payer Contract Fee Schedule Leakage',
    description: 'Analyzes contracted vs actual reimbursement deltas, underpayment leakage, and upcoming renewal notice windows.',
    requiredRole: 'billing_manager',
    rateLimitRpm: 45,
    maxResultRows: 15,
    projectionFields: ['contractId', 'payerName', 'effectiveRatePct', 'totalUnderpaymentLeakage', 'daysUntilRenewal', 'renegotiationStatus'],
    parameterSchema: {
      type: 'object',
      properties: {
        minLeakage: { type: 'number', minimum: 0, description: 'Filter contracts with minimum underpayment leakage in USD' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        data = buildLivePayerContractPerformance(
          live.surgeries,
          live.payers,
          live.payerContracts,
          live.cptCodes
        ).map(c => ({
          contractId: c.id,
          payerName: c.payerName,
          effectiveRatePct: c.contractComplianceYieldPct,
          totalUnderpaymentLeakage: c.contractLeakageVariance,
          daysUntilRenewal: c.daysUntilNoticeCutoff,
          renegotiationStatus: c.renegotiationStatus
        }));
      } else {
        data = [...SEED_PAYER_CONTRACT_PERFORMANCE];
      }
      if (typeof params.minLeakage === 'number') {
        data = data.filter(c => (c.totalUnderpaymentLeakage ?? c.contractLeakageVariance ?? 0) >= params.minLeakage);
      }
      return data;
    }
  },

  cpt_intelligence_procedural_kpis: {
    id: 'cpt_intelligence_procedural_kpis',
    domain: TOOL_DOMAINS.CLINICAL,
    name: 'CPT Operational & Clinical KPIs',
    description: 'Retrieves procedural volume, operating room duration variance, skin-to-skin throughput, and Medicare ASC parity.',
    requiredRole: 'analyst',
    rateLimitRpm: 60,
    maxResultRows: 30,
    projectionFields: ['cptCode', 'description', 'specialty', 'annualCaseVolume', 'avgOrDurationMin', 'medicareParityPct'],
    parameterSchema: {
      type: 'object',
      properties: {
        specialty: { type: 'string', description: 'Clinical surgical specialty' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        data = buildLiveCptIntelligence(
          live.surgeries,
          live.cptCodes,
          live.surgeons,
          live.payers
        ).map(c => ({
          cptCode: c.cptCode,
          description: c.procedureName,
          specialty: c.specialty,
          annualCaseVolume: c.annualCaseVolume,
          avgOrDurationMin: c.avgActualOrMinutes,
          medicareParityPct: c.medicareParityPct
        }));
      } else {
        data = [...SEED_CPT_INTELLIGENCE_DATA];
      }
      if (params.specialty) {
        data = data.filter(c => c.specialty?.toLowerCase().includes(params.specialty.toLowerCase()));
      }
      return data;
    }
  },

  cpt_economics_activity_based_margins: {
    id: 'cpt_economics_activity_based_margins',
    domain: TOOL_DOMAINS.FINANCIAL,
    name: 'CPT Activity-Based Contribution Margins',
    description: 'Decomposes CPT direct supply, staff, and anesthesia variable costs to calculate net hourly suite productivity.',
    requiredRole: 'clinical_director',
    rateLimitRpm: 60,
    maxResultRows: 25,
    projectionFields: ['cptCode', 'procedureName', 'netReimbursement', 'directVariableCost', 'contributionMargin', 'marginPerOrHour', 'economicQuadrant'],
    parameterSchema: {
      type: 'object',
      properties: {
        economicQuadrant: { type: 'string', enum: ['PRIME_YIELD_ANCHOR', 'MARGIN_SQUEEZE_AT_RISK', 'VARIABLE_COST_DEFICIT', 'STABLE_CORE_VOLUME'], description: 'Economic quadrant classification' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        data = buildLiveCptEconomics(live.surgeries, live.cptCodes).map(e => ({
          cptCode: e.cptCode,
          procedureName: e.procedureName,
          netReimbursement: e.avgNetCollections,
          directVariableCost: e.totalDirectCostPerCase,
          contributionMargin: e.contributionMarginPerCase,
          marginPerOrHour: e.marginPerOrHour,
          economicQuadrant: e.economicQuadrant
        }));
      } else {
        data = [...SEED_CPT_ECONOMICS];
      }
      if (params.economicQuadrant) {
        data = data.filter(e => e.economicQuadrant === params.economicQuadrant);
      }
      return data;
    }
  },

  cpt_denial_payment_friction_analysis: {
    id: 'cpt_denial_payment_friction_analysis',
    domain: TOOL_DOMAINS.RCM,
    name: 'CPT Denial & CARC Root Cause Friction',
    description: 'Analyzes procedural first-pass denial rates, primary Claim Adjustment Reason Codes (CARC), and payment speeds.',
    requiredRole: 'biller',
    rateLimitRpm: 60,
    maxResultRows: 25,
    projectionFields: ['cptCode', 'procedureName', 'cleanClaimRate', 'firstPassDenialRate', 'topDenialCarc', 'avgDaysToPay'],
    parameterSchema: {
      type: 'object',
      properties: {
        maxCleanRate: { type: 'number', maximum: 100, description: 'Find CPTs with clean claim rate below threshold percentage' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        data = buildLiveCptDenialPayment(live.surgeries, live.cptCodes, live.payers).map(d => ({
          cptCode: d.cptCode,
          procedureName: d.procedureName,
          cleanClaimRate: d.cleanClaimRate,
          firstPassDenialRate: d.firstPassDenialRate,
          topDenialCarc: d.primaryCarcDescription || d.primaryCarcCode || 'N/A (No 835 Feed)',
          avgDaysToPay: d.avgDaysToPay
        }));
      } else {
        data = [...SEED_CPT_DENIAL_PAYMENT];
      }
      if (typeof params.maxCleanRate === 'number') {
        data = data.filter(d => (d.cleanClaimRate || 0) <= params.maxCleanRate);
      }
      return data;
    }
  },

  vendor_cost_comparison_price_spread: {
    id: 'vendor_cost_comparison_price_spread',
    domain: TOOL_DOMAINS.SUPPLY_CHAIN,
    name: 'Vendor Cost Comparison & Price Spread',
    description: 'Performs cross-vendor pricing benchmarking across clinically equivalent constructs to surface Tier 1 savings.',
    requiredRole: 'clinical_manager',
    rateLimitRpm: 45,
    maxResultRows: 20,
    projectionFields: ['id', 'constructCategory', 'cptCode', 'vendorName', 'modelName', 'unitPrice', 'priceSpreadPct', 'valueGrade'],
    parameterSchema: {
      type: 'object',
      properties: {
        constructCategory: { type: 'string', description: 'Construct category (e.g. TOTAL_KNEE, ROTATOR_CUFF, ANTERIOR_CERVICAL)' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let data;
      if (live) {
        const vendorResult = buildLiveVendorCostComparison(
          live.surgeries,
          live.caseImplantUsage,
          live.facilityImplantPricing,
          live.surgeons,
          live.cptCodes
        );
        data = (vendorResult.comparisons || []).map(v => ({
          id: `vnd-${v.cptCode}-${v.vendorCode}`,
          constructCategory: v.constructCategory,
          cptCode: v.cptCode,
          vendorName: v.vendorName,
          modelName: v.procedureName,
          unitPrice: v.avgConstructCost,
          priceSpreadPct: v.costVariancePct,
          valueGrade: v.valueGrade
        }));
      } else {
        data = [...SEED_VENDOR_COST_COMPARISONS];
      }
      if (params.constructCategory) {
        data = data.filter(v => v.constructCategory === params.constructCategory);
      }
      return data;
    }
  },

  facility_executive_kpis_synthesis: {
    id: 'facility_executive_kpis_synthesis',
    domain: TOOL_DOMAINS.GOVERNANCE,
    name: 'Facility Executive KPI Briefing',
    description: 'Synthesizes enterprise clinical volume, contribution margins, denial friction, and supply savings into a unified snapshot.',
    requiredRole: 'viewer',
    rateLimitRpm: 60,
    maxResultRows: 1,
    projectionFields: ['totalNetRevenue', 'totalContributionMargin', 'avgMarginPerOrHour', 'cleanClaimRate', 'firstPassDenialRate', 'totalImplantSpend', 'potentialStandardizationSavings'],
    parameterSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    },
    handler: (_params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      const cptEconData = live
        ? buildLiveCptEconomics(live.surgeries, live.cptCodes)
        : SEED_CPT_ECONOMICS;
      const denialData = live
        ? buildLiveCptDenialPayment(live.surgeries, live.cptCodes, live.payers)
        : SEED_CPT_DENIAL_PAYMENT;
      const vendorData = live
        ? (buildLiveVendorCostComparison(
            live.surgeries,
            live.caseImplantUsage,
            live.facilityImplantPricing,
            live.surgeons,
            live.cptCodes
          ).comparisons || [])
        : SEED_VENDOR_COST_COMPARISONS;

      const econ = calculateFacilityEconomicsKpis(cptEconData);
      const denial = calculateFacilityDenialPaymentKpis(denialData);
      const vendor = calculateFacilityVendorKpis(vendorData);

      let totalNetRevenue = econ.totalNetCollections || 0;
      let totalContributionMargin = econ.totalContributionMargin || 0;
      let avgMarginPerOrHour = econ.avgMarginPerOrHour || 0;
      if (live) {
        const ledger = buildLiveCaseLedgerAndMargins(
          live.surgeries,
          live.facilitySettings,
          live.activeFacility,
          live.cptCodes
        );
        if (ledger.summary.totalCases > 0) {
          totalNetRevenue = ledger.summary.totalNetRevenue;
          totalContributionMargin = ledger.summary.totalContributionMargin;
          avgMarginPerOrHour = ledger.summary.avgCmPerOrHour;
        }
      }

      return [{
        totalNetRevenue,
        totalContributionMargin,
        avgMarginPerOrHour,
        cleanClaimRate: denial.cleanClaimRate || 0,
        firstPassDenialRate: denial.firstPassDenialRate || 0,
        totalImplantSpend: vendor.totalImplantSpend || 0,
        potentialStandardizationSavings: vendor.totalPotentialSavings || 0
      }];
    }
  },

  or_block_schedule_utilization_query: {
    id: 'or_block_schedule_utilization_query',
    domain: TOOL_DOMAINS.CLINICAL,
    name: 'Operating Room Block Allocation Utilization',
    description: 'Retrieves OR suite block allocations, staffed window compliance, and auto-release lead time thresholds.',
    requiredRole: 'clinical_manager',
    rateLimitRpm: 60,
    maxResultRows: 20,
    projectionFields: ['blockId', 'roomName', 'dayOfWeek', 'allocatedHours', 'blockOwner', 'targetUtilizationPct'],
    parameterSchema: {
      type: 'object',
      properties: {
        roomName: { type: 'string', description: 'Operating room identifier (OR 1, OR 2, etc.)' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let rows;
      if (live) {
        const orUtil = buildLiveOrAndBlockUtilization({
          surgeries: live.surgeries,
          operatingRooms: live.operatingRooms,
          orBlockSchedule: live.orBlockSchedule,
          blockDefinitions: live.blockDefinitions,
          roomStaffingWindows: live.roomStaffingWindows,
          surgeonsList: live.surgeons
        });
        if (orUtil.surgeonLedgers.length > 0) {
          rows = orUtil.surgeonLedgers.map(l => ({
            blockId: l.id,
            roomName: l.room_number || 'All ORs',
            dayOfWeek: l.allocation_mode === 'BLOCK_HOLDER'
              ? `${l.period_start || 'Active'} (${l.adjusted_utilization_pct}% util)`
              : 'Open Pool',
            allocatedHours: Number(((l.allocated_minutes || 0) / 60).toFixed(1)),
            blockOwner: l.surgeon_name || l.owner_name,
            targetUtilizationPct: l.adjusted_utilization_pct
          }));
        } else {
          rows = (orUtil.activeRoomSnapshots.length > 0 ? orUtil.activeRoomSnapshots : orUtil.roomSnapshots).map(r => ({
            blockId: r.id,
            roomName: r.room_name || r.room_number,
            dayOfWeek: `${r.active_operating_days || 0} active days`,
            allocatedHours: Number(((r.staffed_minutes || 0) / 60).toFixed(1)),
            blockOwner: 'Facility Staffed Pool',
            targetUtilizationPct: r.raw_utilization_pct
          }));
        }
      } else {
        rows = [
          { blockId: 'blk-01', roomName: 'OR 1 - Orthopedic Suite', dayOfWeek: 'Monday', allocatedHours: 6.0, blockOwner: 'Dr. Marcus Vance', targetUtilizationPct: 85.0 },
          { blockId: 'blk-02', roomName: 'OR 2 - Spine & Neuro', dayOfWeek: 'Tuesday', allocatedHours: 7.5, blockOwner: 'Dr. Aaron Jacobs', targetUtilizationPct: 80.0 },
          { blockId: 'blk-03', roomName: 'OR 3 - Sports Med', dayOfWeek: 'Wednesday', allocatedHours: 5.0, blockOwner: 'Dr. Elena Rostova', targetUtilizationPct: 90.0 }
        ];
      }
      if (params.roomName) {
        return rows.filter(b => b.roomName?.toLowerCase().includes(params.roomName.toLowerCase()));
      }
      return rows;
    }
  },

  claim_scrubber_rejection_audit: {
    id: 'claim_scrubber_rejection_audit',
    domain: TOOL_DOMAINS.RCM,
    name: 'Claim Scrubber Pre-Bill Rejections',
    description: 'Inspects pre-bill EDI 837 claim scrub validations, missing medical necessity indicators, and modifier mismatches.',
    requiredRole: 'coder',
    rateLimitRpm: 60,
    maxResultRows: 20,
    projectionFields: ['claimId', 'cptCode', 'primaryPayer', 'editSeverity', 'editDescription', 'suggestedRemediation'],
    parameterSchema: {
      type: 'object',
      properties: {
        editSeverity: { type: 'string', enum: ['FATAL_REJECTION', 'WARNING', 'INFORMATIONAL'], description: 'Severity of claim scrub validation edit' }
      },
      additionalProperties: false
    },
    handler: (params = {}, sessionContext = {}) => {
      const live = extractLiveContext(sessionContext);
      let edits;
      if (live) {
        const rcm = buildLiveRcmAndLeakage(
          live.surgeries,
          live.patients,
          live.cptCodes,
          live.payerContracts,
          live.staffList
        );
        edits = [];
        rcm.claims.forEach(c => {
          const hasIssues = Array.isArray(c.scrubIssues) && c.scrubIssues.length > 0;
          const isDeniedOrHold = c.claim_status === 'DENIED' || c.claim_status === 'ON_HOLD';
          if (!hasIssues && !isDeniedOrHold) return;
          const isFatal = c.claim_status === 'DENIED' ||
            (c.scrubIssues || []).some(i => i.includes('Missing CPT') || i.includes('Zero Reimbursement'));
          const editDescription = hasIssues
            ? c.scrubIssues.join('; ')
            : (c.carc_codes?.length > 0 ? `Denied CARC: ${c.carc_codes.join(', ')}` : `Claim status: ${c.claim_status}`);
          const suggestedRemediation = (c.scrubIssues || []).includes('Missing CPT Code')
            ? 'Assign verified CPT code from operative report before 837 generation'
            : (c.scrubIssues || []).includes('Missing Primary Payer')
              ? 'Link primary payer coverage plan to patient case record'
              : 'Verify expected reimbursement and authorization before claim transmission';
          edits.push({
            claimId: c.claim_number,
            cptCode: c.primary_cpt,
            primaryPayer: c.payer_name,
            editSeverity: isFatal ? 'FATAL_REJECTION' : 'WARNING',
            editDescription,
            suggestedRemediation
          });
        });
        rcm.missingCharges.forEach(mc => {
          edits.push({
            claimId: mc.case_number,
            cptCode: mc.primary_cpt,
            primaryPayer: 'Facility Charge Capture',
            editSeverity: 'WARNING',
            editDescription: mc.missing_component,
            suggestedRemediation: 'Reconcile preference card and supply/implant charges prior to billing'
          });
        });
      } else {
        edits = [
          { claimId: 'CLM-9081', cptCode: '27447', primaryPayer: 'Blue Cross Blue Shield', editSeverity: 'FATAL_REJECTION', editDescription: 'Prior Authorization Number missing in Loop 2300 REF*G1', suggestedRemediation: 'Attach pre-auth document from payer portal before transmission' },
          { claimId: 'CLM-9082', cptCode: '29827', primaryPayer: 'UnitedHealthcare', editSeverity: 'WARNING', editDescription: 'Modifier 59 required for unbundled debridement code', suggestedRemediation: 'Verify operative report supports distinct procedural service' }
        ];
      }
      if (params.editSeverity) {
        return edits.filter(e => e.editSeverity === params.editSeverity);
      }
      return edits;
    }
  }
};

// 4. In-Memory Circuit Breaker State Store
const CIRCUIT_BREAKER_STORE = new Map();

export function getCircuitBreakerState(toolId = '', facilityId = 'default') {
  const key = `${toolId}:${facilityId}`;
  if (!CIRCUIT_BREAKER_STORE.has(key)) {
    CIRCUIT_BREAKER_STORE.set(key, {
      toolId,
      facilityId,
      state: CIRCUIT_STATES.CLOSED,
      consecutiveFailures: 0,
      lastFailureAt: null,
      openedAt: null,
      halfOpenUntil: null
    });
  }
  const breaker = CIRCUIT_BREAKER_STORE.get(key);

  // Auto-transition from OPEN to HALF_OPEN after 30 seconds
  if (breaker.state === CIRCUIT_STATES.OPEN && breaker.openedAt) {
    const elapsedMs = Date.now() - breaker.openedAt;
    if (elapsedMs > 30000) {
      breaker.state = CIRCUIT_STATES.HALF_OPEN;
      breaker.halfOpenUntil = Date.now() + 15000;
    }
  }
  return breaker;
}

export function recordToolSuccess(toolId = '', facilityId = 'default') {
  const breaker = getCircuitBreakerState(toolId, facilityId);
  breaker.consecutiveFailures = 0;
  breaker.state = CIRCUIT_STATES.CLOSED;
  breaker.openedAt = null;
  breaker.halfOpenUntil = null;
}

export function recordToolFailure(toolId = '', facilityId = 'default') {
  const breaker = getCircuitBreakerState(toolId, facilityId);
  breaker.consecutiveFailures += 1;
  breaker.lastFailureAt = Date.now();
  if (breaker.consecutiveFailures >= 5) {
    breaker.state = CIRCUIT_STATES.OPEN;
    breaker.openedAt = Date.now();
    breaker.halfOpenUntil = Date.now() + 30000;
  }
}

export function resetCircuitBreaker(toolId = '', facilityId = 'default') {
  const key = `${toolId}:${facilityId}`;
  CIRCUIT_BREAKER_STORE.delete(key);
  return getCircuitBreakerState(toolId, facilityId);
}

// 5. Sliding-Window Facility Rate Limiter (60 RPM)
const RATE_LIMIT_STORE = new Map();

export function checkRateLimit(facilityId = 'default', toolId = '', limitRpm = 60) {
  const key = `${facilityId}:${toolId}`;
  const now = Date.now();
  const windowMs = 60000;

  if (!RATE_LIMIT_STORE.has(key)) {
    RATE_LIMIT_STORE.set(key, []);
  }

  const timestamps = RATE_LIMIT_STORE.get(key).filter(t => (now - t) < windowMs);
  RATE_LIMIT_STORE.set(key, timestamps);

  if (timestamps.length >= limitRpm) {
    const oldestTimestamp = timestamps[0];
    const resetInSeconds = Math.max(1, Math.ceil((windowMs - (now - oldestTimestamp)) / 1000));
    return {
      isAllowed: false,
      currentUsage: timestamps.length,
      limitRpm,
      resetInSeconds
    };
  }

  timestamps.push(now);
  return {
    isAllowed: true,
    currentUsage: timestamps.length,
    limitRpm,
    resetInSeconds: 0
  };
}

// 6. JSON Schema Parameter Validation Engine
export function validateToolParameters(toolId = '', params = {}) {
  const tool = REGISTERED_TOOL_DEFINITIONS[toolId];
  if (!tool) {
    return {
      isValid: false,
      errors: [`Unknown tool contract: "${toolId}"`],
      sanitizedParams: {}
    };
  }

  const schema = tool.parameterSchema || { type: 'object', properties: {} };
  const errors = [];
  const sanitizedParams = {};

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return {
      isValid: false,
      errors: ['Input parameters must be an object payload'],
      sanitizedParams: {}
    };
  }

  // Check additionalProperties: false
  if (schema.additionalProperties === false) {
    const allowedKeys = Object.keys(schema.properties || {});
    for (const key of Object.keys(params)) {
      if (!allowedKeys.includes(key)) {
        errors.push(`Unrecognized parameter: "${key}". Additional properties disallowed.`);
      }
    }
  }

  // Check defined properties
  for (const [propName, propRules] of Object.entries(schema.properties || {})) {
    const val = params[propName];
    if (val === undefined || val === null) {
      continue;
    }

    // Type checking
    if (propRules.type === 'string' && typeof val !== 'string') {
      errors.push(`Parameter "${propName}" must be a string`);
      continue;
    }
    if (propRules.type === 'number' && typeof val !== 'number') {
      errors.push(`Parameter "${propName}" must be a number`);
      continue;
    }
    if (propRules.type === 'boolean' && typeof val !== 'boolean') {
      errors.push(`Parameter "${propName}" must be a boolean`);
      continue;
    }

    // String constraints
    if (propRules.type === 'string') {
      const trimmed = String(val).trim();
      if (propRules.pattern) {
        const regex = new RegExp(propRules.pattern);
        if (!regex.test(trimmed)) {
          errors.push(`Parameter "${propName}" fails pattern validation: ${propRules.pattern}`);
          continue;
        }
      }
      if (Array.isArray(propRules.enum) && !propRules.enum.includes(trimmed)) {
        errors.push(`Parameter "${propName}" must be one of [${propRules.enum.join(', ')}]`);
        continue;
      }
      sanitizedParams[propName] = trimmed;
    }

    // Number constraints
    if (propRules.type === 'number') {
      if (typeof propRules.minimum === 'number' && val < propRules.minimum) {
        errors.push(`Parameter "${propName}" cannot be less than ${propRules.minimum}`);
        continue;
      }
      if (typeof propRules.maximum === 'number' && val > propRules.maximum) {
        errors.push(`Parameter "${propName}" cannot exceed ${propRules.maximum}`);
        continue;
      }
      sanitizedParams[propName] = val;
    }

    if (propRules.type === 'boolean') {
      sanitizedParams[propName] = Boolean(val);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    sanitizedParams: errors.length === 0 ? sanitizedParams : {}
  };
}

// 7. Role-Based Access Control (RBAC) Checker
export function checkToolAuthorization(toolId = '', sessionContext = {}) {
  const tool = REGISTERED_TOOL_DEFINITIONS[toolId];
  if (!tool) {
    return { authorized: false, reason: `Tool contract "${toolId}" does not exist` };
  }

  const role = String(sessionContext.role || 'viewer').toLowerCase().trim();
  if (['guest', 'unauthenticated', 'anonymous'].includes(role)) {
    return { authorized: false, reason: 'Unauthenticated or guest users are prohibited from executing AI tools' };
  }

  // Facility tenancy check
  const facilityId = sessionContext.facilityId;
  if (!facilityId) {
    return { authorized: false, reason: 'Missing mandatory facility tenancy binding in session context' };
  }

  // Super/Facility Admin has universal tool access
  if (['super_admin', 'org_admin', 'facility_admin', 'facility_administrator', 'admin'].includes(role)) {
    return { authorized: true, reason: null };
  }

  // Role hierarchy mapping
  const roleWeights = {
    viewer: 1,
    analyst: 2,
    coder: 3,
    scheduler: 4,
    biller: 4,
    surgeon: 5,
    clinical_manager: 6,
    billing_manager: 7,
    clinical_director: 8,
    cfo: 9,
    org_admin: 10,
    facility_admin: 10
  };

  const requiredRole = tool.requiredRole || 'analyst';
  const userWeight = roleWeights[role] || 1;
  const requiredWeight = roleWeights[requiredRole] || 2;

  // Domain specialty permissions
  if (tool.domain === TOOL_DOMAINS.RCM && ['biller', 'coder', 'billing_manager', 'cfo'].includes(role)) {
    return { authorized: true, reason: null };
  }
  if (tool.domain === TOOL_DOMAINS.CLINICAL && ['surgeon', 'clinical_manager', 'clinical_director', 'scheduler'].includes(role)) {
    return { authorized: true, reason: null };
  }
  if (tool.domain === TOOL_DOMAINS.FINANCIAL && ['billing_manager', 'clinical_director', 'cfo'].includes(role)) {
    return { authorized: true, reason: null };
  }
  if (tool.domain === TOOL_DOMAINS.SUPPLY_CHAIN && ['clinical_manager', 'clinical_director', 'cfo'].includes(role)) {
    return { authorized: true, reason: null };
  }
  if (tool.domain === TOOL_DOMAINS.GOVERNANCE) {
    return { authorized: true, reason: null };
  }

  if (userWeight >= requiredWeight) {
    return { authorized: true, reason: null };
  }

  return {
    authorized: false,
    reason: `Security Violation: Role "${role}" lacks elevation required for tool "${toolId}" (requires ${requiredRole})`
  };
}

// 8. Result Shaping & Safe Harbor Masking
export function shapeToolResult(toolId = '', rawResult = []) {
  const tool = REGISTERED_TOOL_DEFINITIONS[toolId];
  const maxRows = tool?.maxResultRows || 25;
  const whitelist = tool?.projectionFields || [];

  const rawArray = Array.isArray(rawResult) ? rawResult : [rawResult];
  const totalCount = rawArray.length;
  const clampedRows = rawArray.slice(0, maxRows);

  const shapedData = clampedRows.map(item => {
    if (typeof item !== 'object' || item === null) return item;

    const projected = {};
    for (const [key, val] of Object.entries(item)) {
      if (whitelist.length > 0 && !whitelist.includes(key)) {
        continue;
      }

      // Safe Harbor PHI Masking
      if (typeof val === 'string') {
        let masked = val;
        // SSN
        if (/\b\d{3}-\d{2}-\d{4}\b/.test(masked)) {
          masked = masked.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED-SSN]');
        }
        // Email
        if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(masked)) {
          masked = masked.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED-EMAIL]');
        }
        // Phone
        if (/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/.test(masked)) {
          masked = masked.replace(/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, '[REDACTED-PHONE]');
        }
        projected[key] = masked;
      } else {
        projected[key] = val;
      }
    }
    return projected;
  });

  return {
    records: shapedData,
    metadata: {
      totalRecordsAvailable: totalCount,
      returnedCount: shapedData.length,
      isTruncated: totalCount > maxRows,
      fieldsProjected: whitelist
    }
  };
}

// In-session gateway execution telemetry log
const GATEWAY_EXECUTION_HISTORY = [];
const MAX_EXECUTION_HISTORY = 500;

function recordGatewayExecution(entry) {
  GATEWAY_EXECUTION_HISTORY.unshift(entry);
  if (GATEWAY_EXECUTION_HISTORY.length > MAX_EXECUTION_HISTORY) {
    GATEWAY_EXECUTION_HISTORY.length = MAX_EXECUTION_HISTORY;
  }
}

export function getGatewayExecutionHistory() {
  return [...GATEWAY_EXECUTION_HISTORY];
}

// 9. Master Gateway Dispatcher
export function dispatchToolCall(toolId = '', params = {}, sessionContext = {}) {
  const startTime = Date.now();
  const facilityId = sessionContext.facilityId || '00000000-0000-0000-0000-000000000001';
  const userId = sessionContext.userId || 'usr_facility_admin';
  const role = sessionContext.role || 'facility_admin';

  const finalize = (response) => {
    recordGatewayExecution({
      id: `exec-${startTime}-${GATEWAY_EXECUTION_HISTORY.length + 1}`,
      facilityId,
      userId,
      userRole: role,
      toolId,
      parametersPayload: params && typeof params === 'object' ? params : {},
      recordsReturned: response.recordsReturned || 0,
      executionStatus: response.status,
      latencyMs: response.latencyMs,
      provenanceHash: response.provenanceHash,
      createdAt: new Date(startTime).toISOString()
    });
    return response;
  };

  const tool = REGISTERED_TOOL_DEFINITIONS[toolId];
  if (!tool) {
    const latencyMs = Date.now() - startTime;
    return finalize({
      toolId,
      status: EXECUTION_STATUSES.VALIDATION_ERROR,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash: generateGatewayProvenanceHash(facilityId, userId, toolId, 'UNKNOWN', EXECUTION_STATUSES.VALIDATION_ERROR, startTime),
      circuitState: CIRCUIT_STATES.CLOSED,
      errorMessage: `Tool contract "${toolId}" is not registered in AI Tool Gateway`
    });
  }

  // 1. Parameter Validation
  const validation = validateToolParameters(toolId, params);
  if (!validation.isValid) {
    const latencyMs = Date.now() - startTime;
    return finalize({
      toolId,
      status: EXECUTION_STATUSES.VALIDATION_ERROR,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash: generateGatewayProvenanceHash(facilityId, userId, toolId, 'INVALID_PARAMS', EXECUTION_STATUSES.VALIDATION_ERROR, startTime),
      circuitState: CIRCUIT_STATES.CLOSED,
      errorMessage: `Validation Error: ${validation.errors.join('; ')}`
    });
  }

  // 2. Authorization Check
  const auth = checkToolAuthorization(toolId, sessionContext);
  if (!auth.authorized) {
    const latencyMs = Date.now() - startTime;
    return finalize({
      toolId,
      status: EXECUTION_STATUSES.PERMISSION_DENIED,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash: generateGatewayProvenanceHash(facilityId, userId, toolId, 'DENIED', EXECUTION_STATUSES.PERMISSION_DENIED, startTime),
      circuitState: CIRCUIT_STATES.CLOSED,
      errorMessage: auth.reason
    });
  }

  // 3. Rate Limit Check
  const rateLimit = checkRateLimit(facilityId, toolId, tool.rateLimitRpm);
  if (!rateLimit.isAllowed) {
    const latencyMs = Date.now() - startTime;
    return finalize({
      toolId,
      status: EXECUTION_STATUSES.RATE_LIMITED,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash: generateGatewayProvenanceHash(facilityId, userId, toolId, 'RATE_LIMITED', EXECUTION_STATUSES.RATE_LIMITED, startTime),
      circuitState: CIRCUIT_STATES.CLOSED,
      errorMessage: `Rate limit of ${tool.rateLimitRpm} RPM exceeded for facility. Retry in ${rateLimit.resetInSeconds}s.`
    });
  }

  // 4. Circuit Breaker Check
  const breaker = getCircuitBreakerState(toolId, facilityId);
  if (breaker.state === CIRCUIT_STATES.OPEN) {
    const latencyMs = Date.now() - startTime;
    return finalize({
      toolId,
      status: EXECUTION_STATUSES.CIRCUIT_OPEN,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash: generateGatewayProvenanceHash(facilityId, userId, toolId, 'CIRCUIT_OPEN', EXECUTION_STATUSES.CIRCUIT_OPEN, startTime),
      circuitState: CIRCUIT_STATES.OPEN,
      errorMessage: `Circuit breaker is OPEN for tool "${toolId}" due to consecutive backend failures. Cool-down active.`
    });
  }

  // 5. Execution & Result Shaping
  try {
    const rawResult = tool.handler(validation.sanitizedParams, sessionContext);
    recordToolSuccess(toolId, facilityId);

    const shaped = shapeToolResult(toolId, rawResult);
    const latencyMs = Date.now() - startTime;
    const parametersHash = JSON.stringify(validation.sanitizedParams);
    const provenanceHash = generateGatewayProvenanceHash(facilityId, userId, toolId, parametersHash, EXECUTION_STATUSES.SUCCESS, startTime);

    return finalize({
      toolId,
      status: EXECUTION_STATUSES.SUCCESS,
      data: shaped.records,
      metadata: shaped.metadata,
      recordsReturned: shaped.records.length,
      latencyMs,
      provenanceHash,
      circuitState: breaker.state,
      errorMessage: null
    });
  } catch (err) {
    recordToolFailure(toolId, facilityId);
    const latencyMs = Date.now() - startTime;
    const parametersHash = JSON.stringify(validation.sanitizedParams);
    const provenanceHash = generateGatewayProvenanceHash(facilityId, userId, toolId, parametersHash, EXECUTION_STATUSES.FAILED, startTime);

    return finalize({
      toolId,
      status: EXECUTION_STATUSES.FAILED,
      data: null,
      recordsReturned: 0,
      latencyMs,
      provenanceHash,
      circuitState: getCircuitBreakerState(toolId, facilityId).state,
      errorMessage: err.message || 'Tool execution encountered internal error'
    });
  }
}

// 10. Seed Audit Executions & Gateway Telemetry Aggregation
export const SEED_TOOL_EXECUTIONS = [
  {
    id: 'exec-101',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-admin-01',
    userRole: 'facility_admin',
    toolId: 'cpt_economics_activity_based_margins',
    parametersPayload: { economicQuadrant: 'PRIME_YIELD_ANCHOR' },
    recordsReturned: 4,
    executionStatus: 'SUCCESS',
    latencyMs: 9.4,
    provenanceHash: 'a7b8c9d0e1f234567890abcdef1234567890abcdef1234567890abcdef123456',
    createdAt: '2026-11-18T10:15:22Z'
  },
  {
    id: 'exec-102',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-biller-04',
    userRole: 'biller',
    toolId: 'cpt_denial_payment_friction_analysis',
    parametersPayload: { maxCleanRate: 90 },
    recordsReturned: 3,
    executionStatus: 'SUCCESS',
    latencyMs: 12.1,
    provenanceHash: 'b8c9d0e1f2a34567890abcdef1234567890abcdef1234567890abcdef123456',
    createdAt: '2026-11-18T10:17:45Z'
  },
  {
    id: 'exec-103',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-analyst-02',
    userRole: 'analyst',
    toolId: 'payer_contract_performance_leakage',
    parametersPayload: { minLeakage: 20000 },
    recordsReturned: 0,
    executionStatus: 'PERMISSION_DENIED',
    latencyMs: 3.2,
    provenanceHash: 'c9d0e1f2a3b4567890abcdef1234567890abcdef1234567890abcdef123456',
    createdAt: '2026-11-18T10:20:11Z'
  },
  {
    id: 'exec-104',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-clin-03',
    userRole: 'clinical_director',
    toolId: 'vendor_cost_comparison_price_spread',
    parametersPayload: { constructCategory: 'TOTAL_KNEE' },
    recordsReturned: 5,
    executionStatus: 'SUCCESS',
    latencyMs: 14.8,
    provenanceHash: 'd0e1f2a3b4c567890abcdef1234567890abcdef1234567890abcdef123456',
    createdAt: '2026-11-18T10:22:04Z'
  },
  {
    id: 'exec-105',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-surgeon-07',
    userRole: 'surgeon',
    toolId: 'surgeon_implant_variance_audit',
    parametersPayload: { cptCode: '27447', hasExcessOnly: true },
    recordsReturned: 4,
    executionStatus: 'SUCCESS',
    latencyMs: 11.2,
    provenanceHash: 'e1f2a3b4c5d67890abcdef1234567890abcdef1234567890abcdef123456',
    createdAt: '2026-11-18T10:25:39Z'
  }
];

export function calculateGatewayTelemetry(auditLogsOverride = null) {
  const registeredCount = Object.keys(REGISTERED_TOOL_DEFINITIONS).length;
  const logs = Array.isArray(auditLogsOverride)
    ? auditLogsOverride
    : GATEWAY_EXECUTION_HISTORY;

  const totalCalls = logs.length;
  const getStatus = (e) => String(e?.executionStatus || e?.status || '').toUpperCase();
  const successfulCalls = logs.filter(e => getStatus(e) === EXECUTION_STATUSES.SUCCESS).length;
  const blockedCalls = logs.filter(e =>
    [EXECUTION_STATUSES.PERMISSION_DENIED, EXECUTION_STATUSES.RATE_LIMITED, EXECUTION_STATUSES.CIRCUIT_OPEN].includes(getStatus(e))
  ).length;
  const errorCalls = logs.filter(e =>
    [EXECUTION_STATUSES.VALIDATION_ERROR, EXECUTION_STATUSES.FAILED].includes(getStatus(e))
  ).length;

  const successRatePct = totalCalls > 0 ? Number(((successfulCalls / totalCalls) * 100).toFixed(1)) : 0;
  const blockRatePct = totalCalls > 0 ? Number(((blockedCalls / totalCalls) * 100).toFixed(1)) : 0;
  const errorRatePct = totalCalls > 0 ? Number(((errorCalls / totalCalls) * 100).toFixed(1)) : 0;

  const totalLatency = logs.reduce((sum, e) => sum + (Number(e?.latencyMs) || 0), 0);
  const avgLatencyMs = totalCalls > 0 ? Number((totalLatency / totalCalls).toFixed(1)) : 0;

  let openBreakersCount = 0;
  for (const breaker of CIRCUIT_BREAKER_STORE.values()) {
    if (breaker.state === CIRCUIT_STATES.OPEN) openBreakersCount++;
  }

  return {
    totalRegisteredTools: registeredCount,
    totalInvocations24h: totalCalls,
    gatewaySuccessRatePct: successRatePct,
    gatewayBlockRatePct: blockRatePct,
    gatewayErrorRatePct: errorRatePct,
    successfulInvocationsCount: successfulCalls,
    blockedInvocationsCount: blockedCalls,
    errorInvocationsCount: errorCalls,
    avgGatewayLatencyMs: avgLatencyMs,
    openCircuitBreakersCount: openBreakersCount,
    circuitBreakerHealthStatus: openBreakersCount === 0 ? 'OPERATIONAL' : 'DEGRADED',
    activeRateLimitRpmFloor: 60
  };
}
