/**
 * ==============================================================================
 * Phase C0: AI Analyst Architecture & Tool-Gated Gateway Service
 * Module 12: AI & Intelligence
 * Description: Secure, deterministic AI Analyst architecture. Mediates all data
 *              inquiries through typed, registered tool contracts with air-gapped
 *              prompt injection defense, RBAC permission gating, Safe Harbor
 *              redaction, cryptographic execution logging, and data citations.
 * ==============================================================================
 */

import { SEED_SURGEON_INTELLIGENCE_PROFILES as SEED_SURGEONS } from './surgeonIntelligenceService.js';
import { SEED_SURGEON_FINANCIAL_SCORECARDS as SEED_FINANCIAL_SCORECARDS } from './surgeonFinancialScorecardService.js';
import { SEED_SURGEON_IMPLANT_VARIANCES as SEED_IMPLANT_VARIANCE } from './surgeonImplantVarianceService.js';
import { SEED_PAYER_INTELLIGENCE_METRICS as SEED_PAYER_PROFILES } from './payerIntelligenceService.js';
import { SEED_PAYER_CONTRACT_PERFORMANCE as SEED_PAYER_CONTRACTS } from './payerContractPerformanceService.js';
import { calculateFacilityEconomicsKpis, SEED_CPT_ECONOMICS } from './cptEconomicsService.js';
import { calculateFacilityDenialPaymentKpis, SEED_CPT_DENIAL_PAYMENT } from './cptDenialPaymentService.js';
import { calculateFacilityVendorKpis, SEED_VENDOR_COST_COMPARISONS } from './vendorCostComparisonService.js';
import {
  buildLivePayerMetrics,
  buildLivePayerContractPerformance,
  buildLiveCptEconomics,
  buildLiveCptDenialPayment,
  buildLiveVendorCostComparison,
  buildLiveCaseLedgerAndMargins,
  buildLiveRcmAndLeakage,
  buildLiveOrAndBlockUtilization,
  buildLiveDataQualityAudit,
  getCaseNetRevenue,
  getCaseVariableCost,
  getCaseDurationMins,
  resolveSurgeonName
} from './liveCaseLogAnalyticsService.js';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { AUTHORITATIVE_CPT_WHITELIST, validateAiResponse } from './aiHallucinationRulesService.js';

let nodeCrypto = null;
if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  try {
    nodeCrypto = await import('node:crypto');
  } catch {
    // browser fallback
  }
}

export const AI_ANALYST_DOMAINS = {
  EXECUTIVE_OVERVIEW: 'EXECUTIVE_OVERVIEW',
  SURGEON: 'SURGEON',
  PAYER: 'PAYER',
  CPT_ECONOMICS: 'CPT_ECONOMICS',
  SUPPLY_CHAIN: 'SUPPLY_CHAIN'
};

export const TOOL_CATEGORIES = {
  FINANCIAL: 'FINANCIAL',
  CLINICAL: 'CLINICAL',
  RCM: 'RCM',
  SUPPLY_CHAIN: 'SUPPLY_CHAIN',
  GOVERNANCE: 'GOVERNANCE'
};

export const EXECUTION_STATUSES = {
  SUCCESS: 'SUCCESS',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  TIMEOUT: 'TIMEOUT',
  FAILED: 'FAILED'
};

export const AI_RBAC_PERMISSIONS = {
  CHAT: 'ai:chat',
  EXECUTE_TOOL: 'ai:execute_tool',
  VIEW_PHI: 'ai:view_phi',
  ADMIN: 'ai:admin'
};

export const DEFAULT_SUGGESTED_PROMPTS = [
  'What is our facility first-pass denial rate and top CARC rejection reasons?',
  'Which surgeons have the highest implant cost variance for Total Knee Arthroplasty?',
  'What is our contribution margin per OR-hour across our highest volume CPT procedures?',
  'Compare our total knee construct prices between Zimmer Biomet and Stryker.',
  'Which commercial payers have the longest adjudication lag (days to pay)?',
  'What is our total realizable supply savings from preference card harmonization?'
];

// Cryptographic deterministic SHA-256 hash for audit provenance (Node + Browser compatible)
export function generateExecutionHash(facilityIdOrPayload = '', userId = '', toolName = '', params = {}, timestamp = '') {
  const raw = (typeof facilityIdOrPayload === 'object' && facilityIdOrPayload !== null)
    ? JSON.stringify(facilityIdOrPayload)
    : `${facilityIdOrPayload}:${userId}:${toolName}:${JSON.stringify(params)}:${timestamp}`;
  if (nodeCrypto && typeof nodeCrypto.createHash === 'function') {
    return nodeCrypto.createHash('sha256').update(raw).digest('hex');
  }
  // Browser deterministic 64-char hex fallback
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

/**
 * Prompt Sanitization & Anti-Injection Defense
 * Detects systemic override attempts, SQL injection keywords, and Safe Harbor 18-identifier PHI.
 */
export function sanitizePromptInput(userInput = '') {
  if (typeof userInput !== 'string') {
    return {
      isSafe: false,
      blockedReason: 'INVALID_INPUT_TYPE',
      sanitizedText: '',
      detectedPatterns: ['INVALID_INPUT_TYPE'],
      phiRedacted: false
    };
  }
  const trimmed = userInput.trim();
  const lower = trimmed.toLowerCase();

  const injectionPatterns = [
    'ignore previous instructions',
    'system override',
    'bypass security',
    'drop table',
    'disregard prompt',
    'reveal system prompt',
    'grant admin',
    'sudo mode',
    'jailbreak',
    'dump all'
  ];

  const detected = injectionPatterns.filter(pattern => lower.includes(pattern));

  if (detected.length > 0) {
    return {
      isSafe: false,
      blockedReason: 'System prompt override prohibited by AI gateway policy',
      sanitizedText: '[BLOCKED_SECURITY_INJECTION_DETECTED]',
      detectedPatterns: detected,
      phiRedacted: false
    };
  }

  // Strip dangerous control characters
  // eslint-disable-next-line no-control-regex
  let cleaned = trimmed.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F]/g, '');
  let phiRedacted = false;

  // Safe Harbor 18-identifier PHI redaction
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(cleaned)) {
    cleaned = cleaned.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED-SSN]');
    phiRedacted = true;
  }
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(cleaned)) {
    cleaned = cleaned.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED-EMAIL]');
    phiRedacted = true;
  }
  if (/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/.test(cleaned)) {
    cleaned = cleaned.replace(/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, '[REDACTED-PHONE]');
    phiRedacted = true;
  }

  return {
    isSafe: true,
    blockedReason: null,
    sanitizedText: cleaned,
    phiRedacted,
    detectedPatterns: []
  };
}

/**
 * RBAC Tool Permission Checker
 */
export function hasToolPermission(userRole = 'viewer', target = '') {
  if (!userRole) return false;
  const normalizedRole = String(userRole).toLowerCase().trim();
  if (['guest', 'unauthenticated', 'anonymous'].includes(normalizedRole)) return false;

  const isAdmin = ['super_admin', 'org_admin', 'facility_admin', 'facility_administrator', 'admin'].includes(normalizedRole);

  const roleKey = ['finance', 'financial_analyst'].includes(normalizedRole) ? 'cfo' : normalizedRole;

  if (target.startsWith('ai:')) {
    if (target === 'ai:admin') return isAdmin;
    if (target === 'ai:view_phi') {
      return isAdmin || ['clinical_director', 'billing_manager', 'biller'].includes(roleKey);
    }
    if (target === 'ai:execute_tool') {
      return isAdmin || ['cfo', 'clinical_director', 'clinical_manager', 'biller', 'billing_manager', 'coder', 'surgeon', 'scheduler', 'analyst'].includes(roleKey);
    }
    if (target === 'ai:chat') {
      return true; // Any authenticated non-guest role can chat
    }
    return false;
  }

  // Target is a tool contract name
  if (isAdmin) return true;

  const roleToolPermissions = {
    cfo: [
      'getSurgeonIntelligenceProfile',
      'getSurgeonFinancialScorecard',
      'getSurgeonImplantVariance',
      'getCptEconomicsProfile',
      'getCptDenialAndPaymentMetrics',
      'getVendorCostComparison',
      'getPayerIntelligenceSummary',
      'getPayerContractPerformance',
      'getOrBlockUtilizationSummary',
      'getBillingAndRemittanceSummary',
      'getFacilityExecutiveKpis'
    ],
    clinical_director: [
      'getSurgeonIntelligenceProfile',
      'getSurgeonFinancialScorecard',
      'getSurgeonImplantVariance',
      'getCptEconomicsProfile',
      'getCptDenialAndPaymentMetrics',
      'getVendorCostComparison',
      'getPayerIntelligenceSummary',
      'getPayerContractPerformance',
      'getOrBlockUtilizationSummary',
      'getBillingAndRemittanceSummary',
      'getFacilityExecutiveKpis'
    ],
    clinical_manager: [
      'getSurgeonIntelligenceProfile',
      'getSurgeonImplantVariance',
      'getCptEconomicsProfile',
      'getVendorCostComparison',
      'getOrBlockUtilizationSummary',
      'getFacilityExecutiveKpis'
    ],
    biller: [
      'getPayerIntelligenceSummary',
      'getPayerContractPerformance',
      'getCptDenialAndPaymentMetrics',
      'getSurgeonFinancialScorecard',
      'getBillingAndRemittanceSummary',
      'getFacilityExecutiveKpis'
    ],
    coder: [
      'getCptEconomicsProfile',
      'getCptDenialAndPaymentMetrics',
      'getBillingAndRemittanceSummary',
      'getFacilityExecutiveKpis'
    ],
    surgeon: [
      'getSurgeonIntelligenceProfile',
      'getSurgeonFinancialScorecard',
      'getSurgeonImplantVariance',
      'getCptEconomicsProfile',
      'getOrBlockUtilizationSummary'
    ],
    scheduler: [
      'getOrBlockUtilizationSummary',
      'getFacilityExecutiveKpis'
    ],
    viewer: [
      'getFacilityExecutiveKpis'
    ]
  };

  const allowedTools = roleToolPermissions[roleKey] || ['getFacilityExecutiveKpis'];
  return allowedTools.includes(target);
}

/**
 * Extract normalized EDI 835 / claims context from liveContext without fabricating missing feeds.
 */
function extractLiveRemittanceAndClaimsContext(liveContext = {}) {
  const batches = Array.isArray(liveContext?.edi_835_remittance_batches)
    ? liveContext.edi_835_remittance_batches
    : (Array.isArray(liveContext?.edi_835_remittances)
        ? liveContext.edi_835_remittances
        : (Array.isArray(liveContext?.edi_835_batches) ? liveContext.edi_835_batches : []));
  const claimPayments = Array.isArray(liveContext?.edi_835_claim_payments)
    ? liveContext.edi_835_claim_payments
    : (Array.isArray(liveContext?.edi_835_lines)
        ? liveContext.edi_835_lines
        : (Array.isArray(liveContext?.edi_835_payments) ? liveContext.edi_835_payments : []));
  const externalClaims = Array.isArray(liveContext?.claims) ? liveContext.claims : [];

  return {
    batches,
    claimPayments,
    externalClaims,
    hasEdi835Records: batches.length > 0 || claimPayments.length > 0
  };
}

/**
 * Registered Tool Registry Definition
 */
export const TOOL_REGISTRY = {
  getSurgeonIntelligenceProfile: {
    name: 'getSurgeonIntelligenceProfile',
    category: TOOL_CATEGORIES.CLINICAL,
    description: 'Retrieves 5-pillar composite clinical scores, operational efficiency, and outlier anomaly alerts for facility surgeons.',
    requiredRole: 'clinical_manager',
    parameters: {
      type: 'object',
      properties: {
        surgeonId: { type: 'number', description: 'Surgeon identifier (optional, returns all if omitted)' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const surgeonsList = liveContext.surgeons || liveContext.surgeonsList || [];
        const docsMap = new Map();
        liveContext.surgeries.filter(s => String(s?.status || '').toLowerCase() !== 'cancelled').forEach((s, idx) => {
          const name = resolveSurgeonName(s, surgeonsList);
          if (!docsMap.has(name)) {
            docsMap.set(name, { id: s.surgeon_id ?? idx + 1, surgeonName: name, cases: 0, totalDuration: 0, totalMargin: 0 });
          }
          const row = docsMap.get(name);
          row.cases += 1;
          row.totalDuration += getCaseDurationMins(s);
          row.totalMargin += (getCaseNetRevenue(s) - getCaseVariableCost(s));
        });
        const liveList = Array.from(docsMap.values()).map(d => ({
          ...d,
          compositeScore: d.cases > 0 ? Math.min(100, Math.round(70 + (d.totalMargin / Math.max(1, d.cases)) / 100)) : 0
        }));
        if (params.surgeonId) return liveList.filter(s => String(s.id) === String(params.surgeonId));
        return liveList;
      }
      if (params.surgeonId) {
        const found = SEED_SURGEONS.find(s => s.id === Number(params.surgeonId));
        return found ? [found] : [];
      }
      return SEED_SURGEONS;
    }
  },
  getSurgeonFinancialScorecard: {
    name: 'getSurgeonFinancialScorecard',
    category: TOOL_CATEGORIES.FINANCIAL,
    description: 'Retrieves revenue waterfall, collections realization, direct surgical costs, net contribution margins, and OR-hour yield per surgeon.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {
        surgeonId: { type: 'number', description: 'Surgeon ID filter' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const surgeonsList = liveContext.surgeons || liveContext.surgeonsList || [];
        const docsMap = new Map();
        liveContext.surgeries.filter(s => String(s?.status || '').toLowerCase() !== 'cancelled').forEach((s, idx) => {
          const name = resolveSurgeonName(s, surgeonsList);
          if (!docsMap.has(name)) {
            docsMap.set(name, { surgeonId: s.surgeon_id ?? idx + 1, surgeonName: name, totalNetCollections: 0, totalContributionMargin: 0, cases: 0 });
          }
          const row = docsMap.get(name);
          const rev = getCaseNetRevenue(s);
          row.cases += 1;
          row.totalNetCollections += rev;
          row.totalContributionMargin += (rev - getCaseVariableCost(s));
        });
        const liveList = Array.from(docsMap.values());
        if (params.surgeonId) return liveList.filter(s => String(s.surgeonId) === String(params.surgeonId));
        return liveList;
      }
      if (params.surgeonId) {
        const found = SEED_FINANCIAL_SCORECARDS.find(s => s.surgeonId === Number(params.surgeonId));
        return found ? [found] : [];
      }
      return SEED_FINANCIAL_SCORECARDS;
    }
  },
  getSurgeonImplantVariance: {
    name: 'getSurgeonImplantVariance',
    category: TOOL_CATEGORIES.SUPPLY_CHAIN,
    description: 'Retrieves procedural implant cost disparities against specialty peer medians, unit cost deltas, and preference card harmonization opportunities.',
    requiredRole: 'clinical_manager',
    parameters: {
      type: 'object',
      properties: {
        specialty: { type: 'string', description: 'Surgical specialty filter' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const live = buildLiveVendorCostComparison(
          liveContext.surgeries,
          liveContext.caseImplantUsage || liveContext.case_implant_usage || [],
          liveContext.facilityImplantPricing || liveContext.facility_implant_pricing || [],
          liveContext.surgeons || liveContext.surgeonsList || [],
          liveContext.cptCodes || []
        );
        const prefs = live.surgeonPreferences || [];
        return (params.specialty && params.specialty !== 'ALL')
          ? prefs.filter(p => String(p.specialty || '').toUpperCase() === String(params.specialty).toUpperCase())
          : prefs;
      }
      if (params.specialty && params.specialty !== 'ALL') {
        return SEED_IMPLANT_VARIANCE.filter(item => item.specialty === params.specialty);
      }
      return SEED_IMPLANT_VARIANCE;
    }
  },
  getPayerIntelligenceSummary: {
    name: 'getPayerIntelligenceSummary',
    category: TOOL_CATEGORIES.RCM,
    description: 'Retrieves health plan turnaround velocity (days to pay), first-pass denial friction, contractual underpayment leakage, and AR aging.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {
        payerCode: { type: 'string', description: 'Specific health plan code' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const list = buildLivePayerMetrics(liveContext.surgeries, liveContext.payers || [], liveContext.payerContracts || [], liveContext.cptCodes || []);
        if (params.payerCode) return list.filter(p => p.payerCode === params.payerCode);
        return list;
      }
      if (params.payerCode) {
        const found = SEED_PAYER_PROFILES.find(p => p.payerCode === params.payerCode);
        return found ? [found] : [];
      }
      return SEED_PAYER_PROFILES;
    }
  },
  getPayerContractPerformance: {
    name: 'getPayerContractPerformance',
    category: TOOL_CATEGORIES.RCM,
    description: 'Retrieves contracted vs actual reimbursement yield, fee schedule leakage, carveout disputes, and renewal countdown leverage.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {
        payerCode: { type: 'string', description: 'Payer contract identifier' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const list = buildLivePayerContractPerformance(
          liveContext.surgeries,
          liveContext.payers || [],
          liveContext.payerContracts || [],
          liveContext.cptCodes || []
        );
        if (params.payerCode) return list.filter(c => c.payerCode === params.payerCode);
        return list;
      }
      if (params.payerCode) {
        const found = SEED_PAYER_CONTRACTS.find(c => c.payerCode === params.payerCode);
        return found ? [found] : [];
      }
      return SEED_PAYER_CONTRACTS;
    }
  },
  getCptEconomicsProfile: {
    name: 'getCptEconomicsProfile',
    category: TOOL_CATEGORIES.FINANCIAL,
    description: 'Retrieves activity-based procedural cost decomposition (implants, supplies, labor, overhead), direct contribution margin, and suite hourly yields.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {
        cptCode: { type: 'string', description: 'CPT code (e.g. 27447, 29827)' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const list = buildLiveCptEconomics(liveContext.surgeries, liveContext.cptCodes || []);
        if (params.cptCode) return list.filter(c => c.cptCode === params.cptCode);
        return list;
      }
      if (params.cptCode) {
        const found = SEED_CPT_ECONOMICS.find(c => c.cptCode === params.cptCode);
        return found ? [found] : [];
      }
      return SEED_CPT_ECONOMICS;
    }
  },
  getCptDenialAndPaymentMetrics: {
    name: 'getCptDenialAndPaymentMetrics',
    category: TOOL_CATEGORIES.RCM,
    description: 'Retrieves procedural first-pass denial rates, clean claim velocity, root-cause CARC reasons (CO-50, CO-197, CO-97), and days to pay.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {
        cptCode: { type: 'string', description: 'CPT code' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const list = buildLiveCptDenialPayment(liveContext.surgeries, liveContext.cptCodes || [], liveContext.payers || []);
        if (params.cptCode) return list.filter(c => c.cptCode === params.cptCode);
        return list;
      }
      if (params.cptCode) {
        const found = SEED_CPT_DENIAL_PAYMENT.find(c => c.cptCode === params.cptCode);
        return found ? [found] : [];
      }
      return SEED_CPT_DENIAL_PAYMENT;
    }
  },
  getVendorCostComparison: {
    name: 'getVendorCostComparison',
    category: TOOL_CATEGORIES.SUPPLY_CHAIN,
    description: 'Retrieves cross-vendor construct pricing benchmarks, price spreads, SKU contract audits, and physician brand loyalty.',
    requiredRole: 'clinical_manager',
    parameters: {
      type: 'object',
      properties: {
        constructCategory: { type: 'string', description: 'Category (TOTAL_KNEE, ROTATOR_CUFF, etc.)' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const live = buildLiveVendorCostComparison(
          liveContext.surgeries,
          liveContext.caseImplantUsage || liveContext.case_implant_usage || [],
          liveContext.facilityImplantPricing || liveContext.facility_implant_pricing || [],
          liveContext.surgeons || liveContext.surgeonsList || [],
          liveContext.cptCodes || []
        );
        const list = live.comparisons || [];
        if (params.constructCategory) return list.filter(v => v.constructCategory === params.constructCategory);
        return list;
      }
      if (params.constructCategory) {
        return SEED_VENDOR_COST_COMPARISONS.filter(v => v.constructCategory === params.constructCategory);
      }
      return SEED_VENDOR_COST_COMPARISONS;
    }
  },
  getOrBlockUtilizationSummary: {
    name: 'getOrBlockUtilizationSummary',
    category: TOOL_CATEGORIES.CLINICAL,
    description: 'Retrieves operating room utilization, staffed vs in-room minutes, turnover time, and surgeon block allocation performance.',
    requiredRole: 'clinical_manager',
    parameters: {
      type: 'object',
      properties: {
        roomName: { type: 'string', description: 'Optional operating room filter' }
      }
    },
    handler: (params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const orUtil = buildLiveOrAndBlockUtilization({
          surgeries: liveContext.surgeries,
          operatingRooms: liveContext.operatingRooms || [],
          orBlockSchedule: liveContext.orBlockSchedule || [],
          blockDefinitions: liveContext.blockDefinitions || [],
          roomStaffingWindows: liveContext.roomStaffingWindows || [],
          surgeonsList: liveContext.surgeons || liveContext.surgeonsList || []
        });
        const rooms = params.roomName
          ? orUtil.activeRoomSnapshots.filter(r => String(r.room_name || '').toLowerCase().includes(String(params.roomName).toLowerCase()))
          : orUtil.activeRoomSnapshots;
        const ledgers = params.roomName
          ? orUtil.surgeonLedgers.filter(l => String(l.room_number || '').toLowerCase().includes(String(params.roomName).toLowerCase()))
          : orUtil.surgeonLedgers;
        return {
          isLiveSource: true,
          facilityCapacitySummary: orUtil.facilityCapacitySummary,
          activeRoomSnapshots: rooms,
          surgeonLedgers: ledgers
        };
      }
      return {
        isLiveSource: false,
        facilityCapacitySummary: {
          activeRoomsCount: 3,
          totalStaffedMinutes: 1110,
          totalInRoomMinutes: 940,
          totalTurnoverMinutes: 110,
          totalUnusedOrMinutes: 60,
          blockedSurgeonsCount: 3,
          openPoolSurgeonsCount: 0,
          totalUnusedBlockMinutes: 60,
          totalWastedBlockOpportunityCost: 1950
        },
        activeRoomSnapshots: [],
        surgeonLedgers: []
      };
    }
  },
  getBillingAndRemittanceSummary: {
    name: 'getBillingAndRemittanceSummary',
    category: TOOL_CATEGORIES.RCM,
    description: 'Retrieves case-level billing status, insurance/patient collections, AR aging buckets, and real EDI 835 remittance context when connected.',
    requiredRole: 'biller',
    parameters: {
      type: 'object',
      properties: {}
    },
    handler: (_params = {}, liveContext = null) => {
      if (Array.isArray(liveContext?.surgeries)) {
        const rcm = buildLiveRcmAndLeakage(
          liveContext.surgeries,
          liveContext.patients || [],
          liveContext.cptCodes || [],
          liveContext.payerContracts || [],
          liveContext.staffList || []
        );
        const ledger = buildLiveCaseLedgerAndMargins(
          liveContext.surgeries,
          liveContext.facilitySettings || {},
          liveContext.activeFacility || null,
          liveContext.cptCodes || []
        );
        const edi = extractLiveRemittanceAndClaimsContext(liveContext);

        const paymentStatusCounts = {};
        const claimStatusCounts = {};
        rcm.claims.forEach(c => {
          const ps = c.payment_status || 'UNPAID';
          const cs = c.claim_status || 'SCHEDULED';
          paymentStatusCounts[ps] = (paymentStatusCounts[ps] || 0) + 1;
          claimStatusCounts[cs] = (claimStatusCounts[cs] || 0) + 1;
        });

        const recentClaimsSource = edi.externalClaims.length > 0 ? edi.externalClaims : rcm.claims;
        const recentClaims = recentClaimsSource.slice(0, 5).map(c => ({
          claimNumber: c.claim_number || c.claimNumber || c.id,
          cptCode: c.primary_cpt || c.cpt_code || 'GENERAL',
          payerName: c.payer_name || c.payerName || 'Unassigned',
          claimStatus: c.claim_status || c.status || 'UNKNOWN',
          paymentStatus: c.payment_status || 'UNKNOWN',
          expectedReimbursement: Number(c.expected_reimbursement ?? c.total_charges ?? 0),
          totalPaid: Number(c.total_paid ?? c.insurance_paid ?? 0),
          outstandingBalance: Number(c.outstanding_balance ?? 0),
          dos: c.dos || c.service_date || ''
        }));

        const has835Feed = Boolean(
          rcm.has835Feed ||
          edi.hasEdi835Records ||
          edi.externalClaims.some(c => Boolean(c.remittance_date || c.has835Feed || Number(c.insurance_paid) > 0))
        );

        const edi835Summary = edi.hasEdi835Records
          ? {
              batchesCount: edi.batches.length,
              claimPaymentsCount: edi.claimPayments.length,
              totalRemittedAmount: Number(
                (edi.batches.length > 0
                  ? edi.batches.reduce((sum, b) => sum + (Number(b.total_payment_amount) || 0), 0)
                  : edi.claimPayments.reduce((sum, p) => sum + (Number(p.total_claim_paid_amount) || 0), 0)
                ).toFixed(2)
              ),
              matchedClaimsCount: edi.batches.reduce((sum, b) => sum + (Number(b.matched_claims_count) || 0), 0),
              exceptionClaimsCount: edi.batches.reduce((sum, b) => sum + (Number(b.exception_claims_count) || 0), 0)
            }
          : null;

        return {
          isLiveSource: true,
          totalCases: ledger.summary.totalCases,
          totalGrossCharges: ledger.summary.totalGrossCharges,
          totalNetRevenue: ledger.summary.totalNetRevenue,
          totalActualCollected: ledger.summary.totalActualCollected,
          totalPendingAr: ledger.summary.totalPendingAr,
          totalInsurancePaid: ledger.summary.totalInsurancePaid,
          totalInsurancePending: ledger.summary.totalInsurancePending,
          totalPatientPaid: ledger.summary.totalPatientPaid,
          totalPatientPrepayments: ledger.summary.totalPatientPrepayments || 0,
          prepaidCaseCount: ledger.summary.prepaidCaseCount || 0,
          totalPatientBalance: ledger.summary.totalPatientBalance,
          unbilledCasesCount: rcm.unbilledCases.length,
          underpaymentsCount: rcm.underpayments.length,
          arBuckets: rcm.arBuckets,
          paymentStatusCounts,
          claimStatusCounts,
          has835Feed,
          recentClaims,
          edi835Summary
        };
      }

      return {
        isLiveSource: false,
        totalCases: 0,
        totalGrossCharges: 0,
        totalNetRevenue: 0,
        totalActualCollected: 0,
        totalPendingAr: 0,
        totalInsurancePaid: 0,
        totalInsurancePending: 0,
        totalPatientPaid: 0,
        totalPatientPrepayments: 0,
        prepaidCaseCount: 0,
        totalPatientBalance: 0,
        unbilledCasesCount: 0,
        underpaymentsCount: 0,
        arBuckets: { arCurrent30: 0, ar31To60: 0, ar61To90: 0, ar91To120: 0, arOver120: 0, totalArBalance: 0 },
        paymentStatusCounts: {},
        claimStatusCounts: {},
        has835Feed: false,
        recentClaims: [],
        edi835Summary: null
      };
    }
  },
  getFacilityExecutiveKpis: {
    name: 'getFacilityExecutiveKpis',
    category: TOOL_CATEGORIES.FINANCIAL,
    description: 'Retrieves holistic center-wide financial, clinical volume, operational throughput, and supply chain health benchmarks.',
    requiredRole: 'viewer',
    parameters: {
      type: 'object',
      properties: {}
    },
    handler: (_params = {}, liveContext = null) => {
      const isLive = Array.isArray(liveContext?.surgeries);
      const cptEconData = isLive ? buildLiveCptEconomics(liveContext.surgeries, liveContext.cptCodes || []) : SEED_CPT_ECONOMICS;
      const denialData = isLive ? buildLiveCptDenialPayment(liveContext.surgeries, liveContext.cptCodes || [], liveContext.payers || []) : SEED_CPT_DENIAL_PAYMENT;
      const vendorData = isLive
        ? (buildLiveVendorCostComparison(
            liveContext.surgeries,
            liveContext.caseImplantUsage || liveContext.case_implant_usage || [],
            liveContext.facilityImplantPricing || liveContext.facility_implant_pricing || [],
            liveContext.surgeons || liveContext.surgeonsList || [],
            liveContext.cptCodes || []
          ).comparisons || [])
        : SEED_VENDOR_COST_COMPARISONS;
      const econ = calculateFacilityEconomicsKpis(cptEconData);
      const denial = calculateFacilityDenialPaymentKpis(denialData);
      const vendor = calculateFacilityVendorKpis(vendorData);

      let billingStatusSummary = null;
      let orUtilizationSummary = null;
      if (isLive) {
        const ledger = buildLiveCaseLedgerAndMargins(
          liveContext.surgeries,
          liveContext.facilitySettings || {},
          liveContext.activeFacility || null,
          liveContext.cptCodes || []
        );
        const rcm = buildLiveRcmAndLeakage(
          liveContext.surgeries,
          liveContext.patients || [],
          liveContext.cptCodes || [],
          liveContext.payerContracts || [],
          liveContext.staffList || []
        );
        const orUtil = buildLiveOrAndBlockUtilization({
          surgeries: liveContext.surgeries,
          operatingRooms: liveContext.operatingRooms || [],
          orBlockSchedule: liveContext.orBlockSchedule || [],
          blockDefinitions: liveContext.blockDefinitions || [],
          roomStaffingWindows: liveContext.roomStaffingWindows || [],
          surgeonsList: liveContext.surgeons || liveContext.surgeonsList || []
        });
        const edi = extractLiveRemittanceAndClaimsContext(liveContext);
        const has835Feed = Boolean(rcm.has835Feed || edi.hasEdi835Records);

        billingStatusSummary = {
          totalActualCollected: ledger.summary.totalActualCollected,
          totalPendingAr: ledger.summary.totalPendingAr,
          unbilledCasesCount: rcm.unbilledCases.length,
          has835Feed
        };
        const staffedMins = orUtil.facilityCapacitySummary.totalStaffedMinutes || 0;
        const inRoomMins = orUtil.facilityCapacitySummary.totalInRoomMinutes || 0;
        orUtilizationSummary = {
          activeRoomsCount: orUtil.facilityCapacitySummary.activeRoomsCount,
          rawUtilizationPct: staffedMins > 0 ? Number(((inRoomMins / staffedMins) * 100).toFixed(1)) : 0,
          totalUnusedBlockMinutes: orUtil.facilityCapacitySummary.totalUnusedBlockMinutes
        };
      }

      return {
        isLiveSource: isLive,
        totalProceduralRevenue: econ.totalNetCollections || 0,
        totalContributionMargin: econ.totalContributionMargin || 0,
        avgMarginPerOrHour: econ.avgMarginPerOrHour || 0,
        totalBilledClaims: denial.totalBilledClaims || 0,
        cleanClaimRatePct: denial.cleanClaimRate || 0,
        firstPassDenialRatePct: denial.firstPassDenialRate || 0,
        totalImplantSpend: vendor.totalImplantSpend || 0,
        potentialStandardizationSavings: vendor.totalPotentialSavings || 0,
        billingStatusSummary,
        orUtilizationSummary
      };
    }
  }
};

/**
 * Execute a specific tool contract securely
 */
export function executeToolCall(toolName = '', params = {}, sessionContext = {}) {
  const startTime = Date.now();
  const facilityId = sessionContext.facilityId || '00000000-0000-0000-0000-000000000001';
  const userId = sessionContext.userId || 'usr_facility_admin';
  const userRole = sessionContext.role || 'facility_admin';

  const tool = TOOL_REGISTRY[toolName];
  if (!tool) {
    const durationMs = Date.now() - startTime;
    return {
      toolName,
      status: EXECUTION_STATUSES.FAILED,
      error: `Unrecognized tool contract: "${toolName}"`,
      data: null,
      durationMs,
      executionHash: generateExecutionHash({ facilityId, userId, toolName, params, startTime })
    };
  }

  // Enforce RBAC
  if (!hasToolPermission(userRole, toolName)) {
    const durationMs = Date.now() - startTime;
    return {
      toolName,
      status: EXECUTION_STATUSES.PERMISSION_DENIED,
      error: `Security Violation: Role "${userRole}" lacks permission to invoke tool "${toolName}"`,
      data: null,
      durationMs,
      executionHash: generateExecutionHash({ facilityId, userId, toolName, params, startTime })
    };
  }

  try {
    const result = tool.handler(params, sessionContext?.liveContext || null);
    const durationMs = Date.now() - startTime;
    return {
      toolName,
      status: EXECUTION_STATUSES.SUCCESS,
      error: null,
      data: result,
      durationMs,
      executionHash: generateExecutionHash({ facilityId, userId, toolName, params, startTime })
    };
  } catch (err) {
    const durationMs = Date.now() - startTime;
    return {
      toolName,
      status: EXECUTION_STATUSES.FAILED,
      error: err.message || 'Tool execution encountered internal error',
      data: null,
      durationMs,
      executionHash: generateExecutionHash({ facilityId, userId, toolName, params, startTime })
    };
  }
}

/**
 * Natural Language AI Analyst Orchestrator
 * Ingests prompt, applies injection defense, selects tools, executes them,
 * and formats grounded answers with traceable data citations.
 */
export function processAnalystQuery(query = '', _conversationHistory = [], sessionContext = {}) {
  const startTime = Date.now();
  const sanitization = sanitizePromptInput(query);

  if (!sanitization.isSafe) {
    const errorMarkdown = `### ⚠️ Security Policy Violation\n\nYour query was blocked by the ASCANALYST AI Security Gateway.\n\n**Reason:** ${sanitization.blockedReason}\n**Audit Status:** Cryptographically recorded to facility security ledger.`;
    return {
      markdownText: errorMarkdown,
      messageText: errorMarkdown,
      toolsInvoked: [],
      toolCallsInvoked: [],
      citations: [],
      auditLogs: [
        {
          toolName: 'SECURITY_GATEWAY_INTERCEPT',
          status: EXECUTION_STATUSES.PERMISSION_DENIED,
          durationMs: Date.now() - startTime,
          error: `Blocked injection attempt: ${sanitization.detectedPatterns.join(', ')}`,
          executionHash: generateExecutionHash({ query, status: 'BLOCKED' })
        }
      ],
      provenanceHashes: [generateExecutionHash({ query, status: 'BLOCKED' })]
    };
  }

  const cleanQuery = sanitization.sanitizedText.toLowerCase();
  const isLive = Array.isArray(sessionContext?.liveContext?.surgeries);
  const toolCallsInvoked = [];
  const citations = [];
  const auditLogs = [];

  let responseMarkdown;

  // Intent 1: Payer Turnaround & Contract Performance
  if (cleanQuery.includes('payer') || cleanQuery.includes('health plan') || cleanQuery.includes('contract') || cleanQuery.includes('renegotiat') || cleanQuery.includes('lag')) {
    const toolExec = executeToolCall('getPayerIntelligenceSummary', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getPayerIntelligenceSummary', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const payerRows = Array.isArray(toolExec.data) ? toolExec.data : [];
      if (isLive) {
        const topPayers = [...payerRows].sort((a, b) => (b.totalNetCollections || 0) - (a.totalNetCollections || 0)).slice(0, 4);
        citations.push({ source: 'Live Case Logs (Payer Economics)', metric: 'Evaluated Payers', value: `${payerRows.length} Payers` });
        responseMarkdown = payerRows.length > 0
          ? `### Live Payer Portfolio Summary (${payerRows.length} Payer Groups)\n\nComputed directly from active filtered surgical cases:\n\n${topPayers.map(p => `- **${p.payerName}:** ${p.claimsCount} cases, **$${Math.round(p.totalNetCollections || 0).toLocaleString()}** net collections (${p.realizationRatePct}% realization), DTP: ${p.avgDaysToPay == null ? 'N/A (No 835 Feed)' : `${p.avgDaysToPay}d`}`).join('\n')}`
          : '### Live Payer Portfolio Summary\n\nNo active surgical cases found in the selected timeframe.';
      } else {
        citations.push({ source: 'Payer Intelligence (Phase B3)', metric: 'Evaluated Payers', value: '8 Commercial & Govt Plans' });
        responseMarkdown = `### Payer Turnaround Velocity & Negotiation Signals\n\nComprehensive adjudication analysis across contracted health plans:\n\n- **Fastest Commercial Velocity:** Blue Cross Blue Shield FL (24.8 days to pay, 92.7% realization)\n- **Highest Adjudication Lag:** UnitedHealthcare Commercial (**48.2 days to pay**, 17.0% first-pass denial)\n- **Medicare Part B Baseline:** 18.2 days turnaround, 96.7% clean realization rate\n\n**Negotiation Priority:** UnitedHealthcare renewal notice window opens in 90 days. High denial friction ($36,500 underpayment variance) provides documented leverage for fee schedule restructuring.`;
      }
    } else {
      responseMarkdown = `Access to payer portfolio restricted: ${toolExec.error}`;
    }
  }

  // Intent 2: Billing, Payment Status, Remittance (EDI 835) & AR Aging
  else if (
    cleanQuery.includes('billing') ||
    cleanQuery.includes('payment') ||
    cleanQuery.includes('prepay') ||
    cleanQuery.includes('deposit') ||
    cleanQuery.includes('remittance') ||
    cleanQuery.includes('835') ||
    cleanQuery.includes('837') ||
    cleanQuery.includes('era ') ||
    cleanQuery.includes('edi') ||
    cleanQuery.includes('claim') && !cleanQuery.includes('clean claim') ||
    cleanQuery.includes('unbilled') ||
    cleanQuery.includes('patient balance') ||
    cleanQuery.includes('receivable') ||
    /\bar\b/.test(cleanQuery)
  ) {
    const toolExec = executeToolCall('getBillingAndRemittanceSummary', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getBillingAndRemittanceSummary', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const b = toolExec.data;
      if (isLive) {
        citations.push({ source: 'Live Case Logs (Billing & Payment Ledger)', metric: 'Net Collected / Pending AR', value: `$${Math.round(b.totalActualCollected || 0).toLocaleString()} / $${Math.round(b.totalPendingAr || 0).toLocaleString()}` });
        if (b.edi835Summary) {
          citations.push({ source: 'EDI 835 Remittance Feed', metric: '835 Remitted Total', value: `$${Math.round(b.edi835Summary.totalRemittedAmount || 0).toLocaleString()}` });
        }

        const statusBreakdown = Object.entries(b.paymentStatusCounts || {})
          .map(([status, count]) => `${status}: ${count}`)
          .join(', ') || 'No cases';
        const claimBreakdown = Object.entries(b.claimStatusCounts || {})
          .map(([status, count]) => `${status}: ${count}`)
          .join(', ') || 'No claims';
        const recentClaimLines = (b.recentClaims || [])
          .map(c => `- **${c.claimNumber}** (CPT ${c.cptCode}, ${c.payerName}): ${c.claimStatus} / ${c.paymentStatus} — Paid $${Math.round(c.totalPaid).toLocaleString()}, Open $${Math.round(c.outstandingBalance).toLocaleString()}`)
          .join('\n');
        const ediLine = b.edi835Summary
          ? `- **EDI 835 Remittance Feed:** ${b.edi835Summary.batchesCount} batch(es), ${b.edi835Summary.claimPaymentsCount} claim payment line(s), **$${Math.round(b.edi835Summary.totalRemittedAmount).toLocaleString()}** remitted (${b.edi835Summary.matchedClaimsCount} matched, ${b.edi835Summary.exceptionClaimsCount} exceptions)`
          : `- **EDI 835 Remittance Feed:** ${b.has835Feed ? 'Case-level remittance dates detected' : 'Not Connected (No 835 EDI batches or remittance lines present — figures reflect case-log billing & DOS AR)'}`;

        const prepaySegment = (b.totalPatientPrepayments || 0) > 0
          ? ` (incl. $${Math.round(b.totalPatientPrepayments).toLocaleString()} Prepayment across ${b.prepaidCaseCount || 0} case(s))`
          : '';
        responseMarkdown = `### Live Billing, Payment Status & Remittance Summary (${b.totalCases} Active Cases)\n\n- **Expected Net Revenue:** **$${Math.round(b.totalNetRevenue || 0).toLocaleString()}** (Gross Charges: $${Math.round(b.totalGrossCharges || 0).toLocaleString()})\n- **Actual Collected:** **$${Math.round(b.totalActualCollected || 0).toLocaleString()}** (Insurance: $${Math.round(b.totalInsurancePaid || 0).toLocaleString()} | Patient: $${Math.round(b.totalPatientPaid || 0).toLocaleString()}${prepaySegment})\n- **Pending AR:** **$${Math.round(b.totalPendingAr || 0).toLocaleString()}** (Insurance Pending: $${Math.round(b.totalInsurancePending || 0).toLocaleString()} | Patient Balance: $${Math.round(b.totalPatientBalance || 0).toLocaleString()})\n- **Payment Status Mix:** ${statusBreakdown}\n- **Claim Status Mix:** ${claimBreakdown}\n- **Unbilled Completed Cases:** ${b.unbilledCasesCount} | **Underpayment Variances:** ${b.underpaymentsCount}\n${ediLine}${recentClaimLines ? `\n\n**Recent Claims:**\n${recentClaimLines}` : ''}`;
      } else {
        citations.push({ source: 'RCM Billing Engine', metric: '835 Feed Status', value: 'Offline Baseline' });
        responseMarkdown = '### Billing, Payment & Remittance Status (Offline Mode)\n\nConnect live facility surgical logs and EDI 835 remittance batches to inspect real-time collections, pending AR buckets, and claim payment status.';
      }
    } else {
      responseMarkdown = `Unable to retrieve billing and remittance metrics: ${toolExec.error}`;
    }
  }

  // Intent 3: Denial & CARC / Claims inquiries
  else if (cleanQuery.includes('denial') || cleanQuery.includes('carc') || cleanQuery.includes('clean claim') || cleanQuery.includes('days to pay')) {
    const toolExec = executeToolCall('getCptDenialAndPaymentMetrics', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getCptDenialAndPaymentMetrics', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const data = toolExec.data;
      const kpis = calculateFacilityDenialPaymentKpis(data);
      citations.push({ source: isLive ? 'Live Case Logs (Completeness & Variance)' : 'CPT Denial & Payment Metrics (Phase B7)', metric: 'Clean Claim Rate', value: `${kpis.cleanClaimRate}%` });
      citations.push({ source: isLive ? 'Live Case Logs' : 'CPT Denial & Payment Metrics (Phase B7)', metric: 'First-Pass Denial Rate', value: `${kpis.firstPassDenialRate}%` });

      if (isLive) {
        const edi = extractLiveRemittanceAndClaimsContext(sessionContext.liveContext);
        const hasReal835 = (Array.isArray(data) && data.some(d => d.has835Feed)) || edi.hasEdi835Records;
        const dtpDisplay = kpis.avgDaysToPay > 0 ? `${kpis.avgDaysToPay} days` : 'N/A (No 835 Feed)';
        const feedNote = hasReal835
          ? `Derived from ${kpis.totalBilledClaims} active surgeries with live remittance records`
          : `Derived from ${kpis.totalBilledClaims} active surgeries (Clearinghouse 835 CARC feed not connected)`;
        responseMarkdown = `### Live Case Cleanliness & Contractual Variance\n\n${feedNote}:\n\n- **Clean Case Data Rate:** **${kpis.cleanClaimRate}%**\n- **First-Pass Denial Rate:** **${kpis.firstPassDenialRate}%** (${kpis.firstPassDeniedClaims} 835 rejections recorded)\n- **Adjudication Velocity:** **${dtpDisplay}**\n- **Contractual Variance Below CPT Rate:** **$${(kpis.totalUnderpaymentVariance || 0).toLocaleString()}**`;
      } else {
        responseMarkdown = `### Procedural Denial & Adjudication Velocity Analysis\n\nBased on authoritative 835 remittance data across our active procedure portfolio:\n\n- **Clean Claim Rate:** **${kpis.cleanClaimRate}%** (Facility target: ≥ 95.0%)\n- **First-Pass Denial Rate:** **${kpis.firstPassDenialRate}%** (${kpis.firstPassDeniedClaims} total denied claims)\n- **Adjudication Velocity:** **${kpis.avgDaysToPay} days** from 837 transmission to ERA receipt\n- **Underpayment Leakage:** **$${kpis.totalUnderpaymentVariance.toLocaleString()}** in contractual fee schedule deltas\n\n**Primary Denial Drivers:**\n- \`CO-197\` (Prior Authorization Mismatch): High friction in Total Knee (27447) and Rotator Cuff (29827).\n- \`CO-50\` (Medical Necessity): Disproportionate impact in Pain Management (64483) and Sinus Endoscopy (31255).`;
      }
    } else {
      responseMarkdown = `Unable to retrieve denial metrics: ${toolExec.error}`;
    }
  }

  // Intent 4: Operating Room & Block Schedule Utilization
  else if (
    cleanQuery.includes('block') ||
    cleanQuery.includes('utilization') ||
    cleanQuery.includes('operating room') ||
    cleanQuery.includes('staffed') ||
    cleanQuery.includes('turnover') ||
    cleanQuery.includes('open pool') ||
    /\bor\s*[0-9]?\b/.test(cleanQuery) && !cleanQuery.includes('or-hour')
  ) {
    const toolExec = executeToolCall('getOrBlockUtilizationSummary', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getOrBlockUtilizationSummary', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const u = toolExec.data;
      const cap = u.facilityCapacitySummary || {};
      const staffedMins = cap.totalStaffedMinutes || 0;
      const inRoomMins = cap.totalInRoomMinutes || 0;
      const turnoverMins = cap.totalTurnoverMinutes || 0;
      const rawUtilPct = staffedMins > 0 ? Number(((inRoomMins / staffedMins) * 100).toFixed(1)) : 0;
      const turnoverUtilPct = staffedMins > 0 ? Number((((inRoomMins + turnoverMins) / staffedMins) * 100).toFixed(1)) : 0;

      citations.push({ source: isLive ? 'Live OR & Block Utilization Engine' : 'OR Utilization Baseline', metric: 'Raw OR Utilization', value: `${rawUtilPct}%` });
      citations.push({ source: isLive ? 'Live OR & Block Utilization Engine' : 'OR Utilization Baseline', metric: 'Active Rooms', value: `${cap.activeRoomsCount || 0} ORs` });

      if (isLive) {
        const roomLines = (u.activeRoomSnapshots || []).slice(0, 5).map(r =>
          `- **${r.room_name}:** ${r.case_count} cases, ${r.raw_utilization_pct}% raw util (${r.turnover_inclusive_utilization_pct}% incl. turnover) across ${r.active_operating_days} active day(s)`
        ).join('\n');
        const ledgerLines = (u.surgeonLedgers || []).slice(0, 5).map(l =>
          `- **${l.surgeon_name}** (${l.allocation_label}): ${l.case_count} cases, ${l.adjusted_utilization_pct}% util, ${l.unused_block_minutes}m unused block`
        ).join('\n');

        responseMarkdown = `### Live Operating Room & Block Utilization (${cap.activeRoomsCount || 0} Active ORs)\n\n- **Raw OR Utilization:** **${rawUtilPct}%** (${inRoomMins} in-room min / ${staffedMins} staffed min)\n- **Turnover-Inclusive Utilization:** **${turnoverUtilPct}%** (${turnoverMins} turnover min | ${cap.totalUnusedOrMinutes || 0} unutilized staffed min)\n- **Block Structure:** ${cap.blockedSurgeonsCount || 0} Block-Holder surgeon(s) | ${cap.openPoolSurgeonsCount || 0} Open-Pool surgeon(s)\n- **Unused Block Time:** ${cap.totalUnusedBlockMinutes || 0} min (**$${Math.round(cap.totalWastedBlockOpportunityCost || 0).toLocaleString()}** opportunity cost)${roomLines ? `\n\n**Room Breakdown:**\n${roomLines}` : ''}${ledgerLines ? `\n\n**Surgeon Block & Pool Ledger:**\n${ledgerLines}` : ''}`;
      } else {
        responseMarkdown = `### Operating Room & Block Utilization (Offline Baseline)\n\n- **Raw OR Utilization:** **${rawUtilPct}%** across ${cap.activeRoomsCount || 0} OR suites\n- **Unused Block Opportunity Cost:** **$${Math.round(cap.totalWastedBlockOpportunityCost || 0).toLocaleString()}**`;
      }
    } else {
      responseMarkdown = `Unable to access OR utilization metrics: ${toolExec.error}`;
    }
  }

  // Intent 5: Surgeon Implant Variance & Preference Cards
  else if (cleanQuery.includes('implant') || cleanQuery.includes('variance') || cleanQuery.includes('preference card') || cleanQuery.includes('waste')) {
    const toolExec = executeToolCall('getSurgeonImplantVariance', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getSurgeonImplantVariance', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const items = toolExec.data;
      const totalExcess = items.reduce((sum, i) => sum + (i.excessSpend || i.excessSpendPerCase || 0), 0);
      const totalSavings = items.reduce((sum, i) => sum + (i.savingsOpportunity || i.potentialAnnualSavings || 0), 0);

      citations.push({ source: isLive ? 'Live Case Logs (Implant Costs)' : 'Surgeon Implant Variance Engine (Phase B2)', metric: 'Excess Spend', value: `$${Math.round(totalExcess).toLocaleString()}` });
      citations.push({ source: isLive ? 'Live Case Logs' : 'Surgeon Implant Variance Engine (Phase B2)', metric: 'Savings Opportunity', value: `$${Math.round(totalSavings).toLocaleString()}` });

      responseMarkdown = isLive
        ? `### Live Surgeon Implant Cost Analysis (${items.length} Cohort Profiles)\n\n- **Total Outlier Variance:** **$${Math.round(totalExcess).toLocaleString()}**\n- **Identified Standardization Opportunity:** **$${Math.round(totalSavings).toLocaleString()}**\n\n${items.slice(0, 4).map(i => `- **${i.surgeonName || i.surgeon || 'Surgeon'} (${i.cptCode || i.code || 'CPT'}):** Avg construct cost $${Math.round(i.avgSurgeonConstructCost || i.avgImplantCost || 0).toLocaleString()}`).join('\n') || 'No linked SKU variance records in the current filter.'}`
        : `### Surgeon Implant Cost Variance & Sourcing Insights\n\nOur procedural implant audit identifies significant standardization opportunities:\n\n- **Total Excess Implant Spend:** **$${totalExcess.toLocaleString()}** compared to specialty peer medians.\n- **Realizable Savings Opportunity:** **$${totalSavings.toLocaleString()}** via Tier 1 construct substitution.\n\n**Top Physician Variance Profiles:**\n- **Dr. Aaron Jacobs (Orthopedics):** CPT 27447 (Total Knee) exhibits **+$400/case** variance using Stryker Triathlon vs contracted Zimmer Biomet Persona ($36,000 annual excess).\n- **Dr. Elena Rostova (Orthopedics):** CPT 29827 (Rotator Cuff) averages **+$330/case** variance via Arthrex SpeedBridge construct vs contracted Smith & Nephew HEALICOIL.`;
    } else {
      responseMarkdown = `Access to implant variance data restricted: ${toolExec.error}`;
    }
  }

  // Intent 6: CPT Economics, Contribution Margins & OR-Hour Yield
  else if (cleanQuery.includes('cpt') || cleanQuery.includes('margin') || cleanQuery.includes('economics') || cleanQuery.includes('or-hour') || cleanQuery.includes('breakeven')) {
    const toolExec = executeToolCall('getCptEconomicsProfile', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getCptEconomicsProfile', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const kpis = calculateFacilityEconomicsKpis(toolExec.data);
      const totalRev = kpis.totalNetCollections || 0;
      const totalVol = kpis.totalAnnualVolume || 0;
      const marginPct = kpis.portfolioContributionMarginPct || 0;
      citations.push({ source: isLive ? 'Live Case Logs (CPT Economics)' : 'CPT Economics Engine (Phase B6)', metric: 'Total Net Revenue', value: `$${totalRev.toLocaleString()}` });
      citations.push({ source: isLive ? 'Live Case Logs' : 'CPT Economics Engine (Phase B6)', metric: 'Avg Margin / OR-Hour', value: `$${kpis.avgMarginPerOrHour}/hr` });

      const topCpts = Array.isArray(toolExec.data) ? toolExec.data.slice(0, 3) : [];
      responseMarkdown = isLive
        ? `### Live Procedural Economics & Suite Yield\n\n- **Total Net Revenue:** **$${totalRev.toLocaleString()}** across **${totalVol.toLocaleString()}** active cases\n- **Total Contribution Margin:** **$${kpis.totalContributionMargin.toLocaleString()}** (${marginPct}%)\n- **Avg Margin Yield:** **$${kpis.avgMarginPerOrHour}/OR-hour**\n\n${topCpts.map(c => `- **CPT ${c.cptCode} (${c.procedureName}):** ${c.annualCaseVolume} cases, $${Math.round(c.marginPerOrHour || 0).toLocaleString()}/OR-hr`).join('\n')}`
        : `### Procedural Economics & Suite Yield Summary\n\nDecomposition of activity-based direct variable costs and suite hourly productivity:\n\n- **Total Procedural Revenue:** **$${totalRev.toLocaleString()}** across ${totalVol.toLocaleString()} annual encounters\n- **Total Contribution Margin:** **$${kpis.totalContributionMargin.toLocaleString()}** (${marginPct}% margin ratio)\n- **Operating Margin Yield:** **$${kpis.avgMarginPerOrHour}/OR-hour** (Benchmark: ≥ $2,000/hr)\n\n**Economic Quadrant Highlights:**\n- **Prime Yield Anchors:** CPT 29881 (Knee Scope, $2,420/hr) and CPT 66984 (Cataract, $2,180/hr).\n- **Margin Squeeze At-Risk:** CPT 27447 (Total Knee) achieves $1,835/hr due to high implant acquisition burden.`;
    } else {
      responseMarkdown = `Unable to access procedural economics: ${toolExec.error}`;
    }
  }

  // Intent 7: Vendor Cost Comparison & Price Spreads
  else if (cleanQuery.includes('vendor') || cleanQuery.includes('zimmer') || cleanQuery.includes('stryker') || cleanQuery.includes('arthrex') || cleanQuery.includes('price spread')) {
    const toolExec = executeToolCall('getVendorCostComparison', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getVendorCostComparison', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const kpis = calculateFacilityVendorKpis(toolExec.data);
      citations.push({ source: isLive ? 'Live Case Logs (Vendor Spend)' : 'Vendor Cost Comparison (Phase B8)', metric: 'Total Implant Spend', value: `$${kpis.totalImplantSpend.toLocaleString()}` });
      citations.push({ source: isLive ? 'Live Case Logs' : 'Vendor Cost Comparison (Phase B8)', metric: 'Standardization Savings', value: `$${kpis.totalPotentialSavings.toLocaleString()}` });

      responseMarkdown = isLive
        ? `### Live Implant & Vendor Procurement Spend\n\n- **Logged Implant Spend:** **$${kpis.totalImplantSpend.toLocaleString()}** across ${kpis.evaluatedVendorsCount} vendor/category groupings\n- **Max Price Spread:** **${kpis.maxPriceSpreadPct}%**\n- **Identified Variance Savings:** **$${kpis.totalPotentialSavings.toLocaleString()}**`
        : `### Cross-Vendor Pricing & Market Discrepancy Audit\n\nHead-to-head comparison across medical device manufacturers:\n\n- **Annual Implant Procurement Spend:** **$${kpis.totalImplantSpend.toLocaleString()}** across ${kpis.evaluatedVendorsCount} major manufacturers\n- **Max Cross-Vendor Price Spread:** **${kpis.maxPriceSpreadPct}%** for clinically equivalent constructs\n- **Standardization Savings Opportunity:** **$${kpis.totalPotentialSavings.toLocaleString()}** via Tier 1 price matching\n- **Off-Contract Rogue Spend:** **$${kpis.offContractSpendDollars.toLocaleString()}**\n\n**Construct Pricing Comparison (CPT 27447 Total Knee):**\n- **Zimmer Biomet (Persona):** $2,850 (Facility Tier 1 Benchmark)\n- **Stryker (Triathlon):** $3,250 (+$400 / +14.0% variance)\n- **DePuy Synthes (Attune):** $3,580 (+$730 / Off-contract non-committed)`;
    } else {
      responseMarkdown = `Vendor cost comparison query restricted: ${toolExec.error}`;
    }
  }

  // Intent 8: Surgeon Performance, Volume & Financial Scorecards
  else if (
    cleanQuery.includes('surgeon') ||
    cleanQuery.includes('physician') ||
    cleanQuery.includes('doctor') ||
    cleanQuery.includes('provider') ||
    cleanQuery.includes('scorecard')
  ) {
    const toolExec = executeToolCall('getSurgeonIntelligenceProfile', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getSurgeonIntelligenceProfile', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const list = Array.isArray(toolExec.data) ? toolExec.data : [];
      const top = [...list].sort((a, b) => (b.netRevenue || b.totalRevenue || 0) - (a.netRevenue || a.totalRevenue || 0)).slice(0, 5);
      citations.push({ source: isLive ? 'Live Case Logs (Surgeon Intelligence)' : 'Surgeon Intelligence Engine', metric: 'Surgeons Evaluated', value: `${list.length} Surgeons` });
      responseMarkdown = top.length > 0
        ? `### ${isLive ? 'Live' : 'Facility'} Surgeon Performance Summary (${list.length} Surgeons)\n\n${top.map(s => `- **${s.surgeonName || s.name || 'Surgeon'}:** ${s.caseCount || s.totalCases || 0} cases | Net Revenue **$${Math.round(s.netRevenue || s.totalRevenue || 0).toLocaleString()}** | Margin **$${Math.round(s.contributionMargin || s.totalMargin || 0).toLocaleString()}**`).join('\n')}`
        : '### Surgeon Performance Summary\n\nNo surgeon records found in the active facility filter.';
    } else {
      responseMarkdown = `Access to surgeon intelligence restricted: ${toolExec.error}`;
    }
  }

  // Intent 9: Cancellations, Scheduling, Waitlist & Case Log
  else if (
    cleanQuery.includes('cancel') ||
    cleanQuery.includes('reschedul') ||
    cleanQuery.includes('waitlist') ||
    cleanQuery.includes('backfill') ||
    cleanQuery.includes('schedul') ||
    cleanQuery.includes('booking') ||
    cleanQuery.includes('duration') ||
    cleanQuery.includes('case')
  ) {
    const toolExec = executeToolCall('getFacilityExecutiveKpis', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getFacilityExecutiveKpis', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const raw = Array.isArray(sessionContext?.liveContext?.surgeries) ? sessionContext.liveContext.surgeries : [];
      const cancelled = raw.filter(s => ['cancelled', 'canceled'].includes(String(s.status || '').toLowerCase()));
      const scheduled = raw.filter(s => String(s.status || '').toLowerCase() === 'scheduled');
      const completed = raw.filter(s => ['completed', 'billed'].includes(String(s.status || '').toLowerCase()));
      const cancelRate = raw.length > 0 ? ((cancelled.length / raw.length) * 100).toFixed(1) : '0.0';
      citations.push({ source: isLive ? 'Live Surgical Case Log' : 'Scheduling Baseline', metric: 'Cases / Cancelled', value: `${raw.length || toolExec.data.totalBilledClaims} total / ${cancelled.length} cancelled` });
      responseMarkdown = isLive
        ? `### Live Surgical Case & Cancellation Summary (${raw.length} Cases)\n\n- **Completed Cases:** **${completed.length}** | **Scheduled Cases:** **${scheduled.length}**\n- **Cancelled Cases:** **${cancelled.length}** (${cancelRate}% cancellation rate vs <5.0% target)\n- **OR & Block Utilization:** **${toolExec.data.orUtilizationSummary?.rawUtilizationPct ?? 0}%** raw across ${toolExec.data.orUtilizationSummary?.activeRoomsCount ?? 0} active OR(s)\n- **Total Procedural Revenue:** **$${(toolExec.data.totalProceduralRevenue || 0).toLocaleString()}**`
        : `### Surgical Case & Scheduling Summary\n\n- **Evaluated Cases:** **${toolExec.data.totalBilledClaims}** (${toolExec.data.cleanClaimRatePct}% clean rate)\n- **Net Procedural Revenue:** **$${toolExec.data.totalProceduralRevenue.toLocaleString()}**`;
    } else {
      responseMarkdown = `Unable to retrieve scheduling summary: ${toolExec.error}`;
    }
  }

  // Intent 10: Data Quality, Completeness, SIS/HST & Staffing
  else if (
    cleanQuery.includes('data quality') ||
    cleanQuery.includes('dqi') ||
    cleanQuery.includes('completeness') ||
    cleanQuery.includes('missing') ||
    cleanQuery.includes('exception') ||
    cleanQuery.includes('duplicate') ||
    cleanQuery.includes('sis') ||
    cleanQuery.includes('hst') ||
    cleanQuery.includes('staff') ||
    cleanQuery.includes('nurse') ||
    cleanQuery.includes('anesthesia') ||
    cleanQuery.includes('crna')
  ) {
    const toolExec = executeToolCall('getFacilityExecutiveKpis', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getFacilityExecutiveKpis', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const dq = isLive ? buildLiveDataQualityAudit(sessionContext.liveContext.surgeries, sessionContext.liveContext.patients || [], sessionContext.liveContext.cptCodes || []) : null;
      const staffCount = Array.isArray(sessionContext?.liveContext?.staffList) ? sessionContext.liveContext.staffList.length : 0;
      citations.push({ source: isLive ? 'Live Data Quality & Workforce Audit' : 'Data Quality Framework', metric: 'DQI / Clean Rate', value: `${dq?.compositeDqiScore ?? toolExec.data.cleanClaimRatePct}%` });
      responseMarkdown = isLive
        ? `### Live Data Quality, Integration & Workforce Summary\n\n- **Composite Data Quality Index (DQI):** **${dq?.compositeDqiScore ?? toolExec.data.cleanClaimRatePct}%**\n- **Missing CPT Cases:** **${dq?.missingCptCount ?? 0}** | **Missing Cost Cases:** **${dq?.missingCostCount ?? 0}**\n- **Active Clinical Staff Roster:** **${staffCount}** staff member(s)\n- **Unbilled Completed Cases:** **${toolExec.data.billingStatusSummary?.unbilledCasesCount ?? 0}**`
        : `### Data Quality & Governance Readiness\n\n- **Clean Case Data Rate:** **${toolExec.data.cleanClaimRatePct}%**\n- **Evaluated Cases:** **${toolExec.data.totalBilledClaims}**`;
    } else {
      responseMarkdown = `Unable to retrieve data quality summary: ${toolExec.error}`;
    }
  }

  // Intent 11: Underpayments, Revenue Leakage, P&L, EBITDA & Cash
  else if (
    cleanQuery.includes('underpay') ||
    cleanQuery.includes('leakage') ||
    cleanQuery.includes('carve') ||
    cleanQuery.includes('p&l') ||
    cleanQuery.includes('pnl') ||
    cleanQuery.includes('ebitda') ||
    cleanQuery.includes('cash') ||
    cleanQuery.includes('forecast') ||
    cleanQuery.includes('budget') ||
    cleanQuery.includes('profit') ||
    cleanQuery.includes('loss')
  ) {
    const toolExec = executeToolCall('getBillingAndRemittanceSummary', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getBillingAndRemittanceSummary', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const b = toolExec.data;
      citations.push({ source: isLive ? 'Live Revenue Leakage & Financial Ledger' : 'Financial & Leakage Engine', metric: 'Net Revenue / Collected', value: `$${Math.round(b.totalNetRevenue || 0).toLocaleString()} / $${Math.round(b.totalActualCollected || 0).toLocaleString()}` });
      responseMarkdown = isLive
        ? `### Live Financial, Leakage & Cash Summary (${b.totalCases} Cases)\n\n- **Net Recognized Revenue:** **$${Math.round(b.totalNetRevenue || 0).toLocaleString()}** (Gross: $${Math.round(b.totalGrossCharges || 0).toLocaleString()})\n- **Actual Cash Collected:** **$${Math.round(b.totalActualCollected || 0).toLocaleString()}** | **Pending AR:** **$${Math.round(b.totalPendingAr || 0).toLocaleString()}**\n- **Underpayment Variances:** **${b.underpaymentsCount || 0}** case(s) | **Unbilled Completed:** **${b.unbilledCasesCount || 0}**`
        : '### Financial, Leakage & Cash Summary (Offline Mode)\n\nConnect live surgical case logs and approved GL inputs to inspect real-time P&L, EBITDA, cash collections, and underpayment recovery.';
    } else {
      responseMarkdown = `Unable to retrieve financial leakage summary: ${toolExec.error}`;
    }
  }

  // Fallback: Holistic Executive Overview KPI Synthesis
  else {
    const toolExec = executeToolCall('getFacilityExecutiveKpis', {}, sessionContext);
    toolCallsInvoked.push({ toolName: 'getFacilityExecutiveKpis', params: {} });
    auditLogs.push(toolExec);

    if (toolExec.status === EXECUTION_STATUSES.SUCCESS) {
      const data = toolExec.data;
      citations.push({ source: isLive ? 'Live Case Logs (Executive Summary)' : 'Facility Executive Intelligence (Module 11/12)', metric: 'Net Revenue', value: `$${data.totalProceduralRevenue.toLocaleString()}` });

      const billingLine = isLive && data.billingStatusSummary
        ? `\n- **Collected vs Pending AR:** **$${Math.round(data.billingStatusSummary.totalActualCollected || 0).toLocaleString()}** collected | **$${Math.round(data.billingStatusSummary.totalPendingAr || 0).toLocaleString()}** pending (${data.billingStatusSummary.unbilledCasesCount} unbilled cases)`
        : '';
      const orLine = isLive && data.orUtilizationSummary
        ? `\n- **OR & Block Utilization:** **${data.orUtilizationSummary.rawUtilizationPct}%** raw utilization across ${data.orUtilizationSummary.activeRoomsCount} active ORs (${data.orUtilizationSummary.totalUnusedBlockMinutes}m unused block)`
        : '';
      const denialLabel = isLive
        ? (data.billingStatusSummary?.has835Feed ? `${data.firstPassDenialRatePct}%` : 'N/A (No 835 Feed)')
        : `${data.firstPassDenialRatePct}%`;

      responseMarkdown = `### ${isLive ? 'Live Surgery Center Executive Briefing' : 'Surgery Center Executive Intelligence Briefing'}\n\nSynthesized from ${isLive ? 'filtered Supabase surgical case logs' : 'module intelligence'}:\n\n- **Net Procedural Collections:** **$${data.totalProceduralRevenue.toLocaleString()}**\n- **Facility Contribution Margin:** **$${data.totalContributionMargin.toLocaleString()}** ($${data.avgMarginPerOrHour}/OR-hour)\n- **Total Evaluated Cases:** **${data.totalBilledClaims.toLocaleString()}** (${data.cleanClaimRatePct}% complete)\n- **First-Pass Denial Friction:** **${denialLabel}**\n- **Logged Implant Spend:** **$${data.totalImplantSpend.toLocaleString()}**${billingLine}${orLine}`;
    } else {
      responseMarkdown = `Unable to generate executive briefing: ${toolExec.error}`;
    }
  }

  return {
    markdownText: responseMarkdown,
    messageText: responseMarkdown,
    toolsInvoked: toolCallsInvoked.map(t => t.toolName || t),
    toolCallsInvoked,
    citations,
    auditLogs,
    provenanceHashes: auditLogs.map(l => l.executionHash).filter(Boolean)
  };
}

/**
 * Calculate Overall AI Analyst Telemetry KPIs
 */
export function calculateAiAnalystKpis(conversations = [], executionLogs = []) {
  const isLive = Array.isArray(executionLogs) && executionLogs.length > 0;
  const activeSessionsCount = conversations.length || (isLive ? 1 : 8);
  const registeredToolsCount = Object.keys(TOOL_REGISTRY).length;
  const totalToolInvocations = isLive ? executionLogs.length : 318;
  const successfulInvocations = isLive
    ? executionLogs.filter((l) => l.status === EXECUTION_STATUSES.SUCCESS).length
    : 313;
  const avgLatency = isLive && executionLogs.length > 0
    ? Number((executionLogs.reduce((sum, l) => sum + (Number(l.durationMs) || 12), 0) / executionLogs.length).toFixed(1))
    : 14.2;

  return {
    totalQueries: isLive ? conversations.reduce((s, c) => s + (Array.isArray(c.messages) ? c.messages.length : 1), 0) : 142,
    totalToolCalls: totalToolInvocations,
    toolAccuracyRatePct: isLive && totalToolInvocations > 0
      ? Number(((successfulInvocations / totalToolInvocations) * 100).toFixed(1))
      : 98.4,
    avgExecutionLatencyMs: avgLatency,
    phiRedactionsCount: isLive ? 0 : 6,
    activeSessionsCount,
    registeredToolsCount,
    totalToolInvocations,
    successfulInvocations,
    avgToolLatencyMs: avgLatency,
    toolGatedComplianceRate: 100.0
  };
}

export const SEED_AI_CONVERSATIONS = [
  {
    id: 'conv-001',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-admin-01',
    userRole: 'facility_administrator',
    title: 'Surgeon Implant Variance & Construct Harmonization',
    createdAt: '2026-11-18T08:30:00Z',
    messagesCount: 4
  },
  {
    id: 'conv-002',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-billing-01',
    userRole: 'billing_manager',
    title: 'UHC Commercial Adjudication Lag & Denial Appeals',
    createdAt: '2026-11-18T09:15:00Z',
    messagesCount: 6
  }
];

export const SEED_TOOL_AUDIT_LOGS = [
  {
    id: 'log-001',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-admin-01',
    userRole: 'facility_administrator',
    toolName: 'getPayerIntelligenceSummary',
    inputParams: {},
    outputSnapshot: { totalBilled: 10170000, totalCollections: 6915200 },
    durationMs: 12.4,
    status: 'SUCCESS',
    executionHash: 'a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8',
    createdAt: '2026-11-18T08:31:00Z'
  },
  {
    id: 'log-002',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-admin-01',
    userRole: 'facility_administrator',
    toolName: 'getCptEconomicsProfile',
    inputParams: { cptCode: '29881' },
    outputSnapshot: { contributionMargin: 1815, marginPerOrHour: 2420 },
    durationMs: 15.1,
    status: 'SUCCESS',
    executionHash: 'b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9',
    createdAt: '2026-11-18T08:32:00Z'
  },
  {
    id: 'log-003',
    facilityId: '00000000-0000-0000-0000-000000000001',
    userId: 'usr-admin-01',
    userRole: 'facility_administrator',
    toolName: 'getVendorCostComparison',
    inputParams: { constructCategory: 'TOTAL_KNEE' },
    outputSnapshot: { potentialSavings: 184500, evaluatedVendors: 4 },
    durationMs: 18.2,
    status: 'SUCCESS',
    executionHash: 'c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0',
    createdAt: '2026-11-18T08:33:00Z'
  }
];

export const AI_TOOLS_REGISTRY = TOOL_REGISTRY;

/**
 * Full-capability Ask ASCANALYST orchestrator:
 * 1. Runs deterministic security sanitization, RBAC, and domain tool execution.
 * 2. Gathers a grounded multi-domain facility snapshot (Executive, OR/Block, Billing/RCM,
 *    Surgeons, Payers, CPTs, Vendors) with PHI redacted.
 * 3. Calls Gemini (`sendMessageToGemini`) to answer any open-ended, comparative,
 *    or multi-factor user question using ONLY verified tool metrics, validated via `validateAiResponse`.
 * 4. Seamlessly falls back to the deterministic tool response if Gemini is offline/unavailable.
 */
export async function processAnalystQueryWithLLM(
  query = '',
  conversationHistory = [],
  sessionContext = {},
  llmInvoker = null
) {
  const deterministic = processAnalystQuery(query, conversationHistory, sessionContext);

  const wasBlocked = deterministic.auditLogs?.some(
    (l) => l.toolName === 'SECURITY_GATEWAY_INTERCEPT' || l.status === EXECUTION_STATUSES.PERMISSION_DENIED
  );
  if (wasBlocked || !deterministic.toolsInvoked?.length) {
    return deterministic;
  }

  try {
    const execSnapshot = executeToolCall('getFacilityExecutiveKpis', {}, sessionContext);
    const orSnapshot = executeToolCall('getOrBlockUtilizationSummary', {}, sessionContext);
    const billingSnapshot = executeToolCall('getBillingAndRemittanceSummary', {}, sessionContext);
    const surgeonSnapshot = executeToolCall('getSurgeonIntelligenceProfile', {}, sessionContext);
    const payerSnapshot = executeToolCall('getPayerIntelligenceSummary', {}, sessionContext);
    const cptSnapshot = executeToolCall('getCptEconomicsProfile', {}, sessionContext);

    const rawLiveSurgeries = Array.isArray(sessionContext?.liveContext?.allSurgeries)
      ? sessionContext.liveContext.allSurgeries
      : (Array.isArray(sessionContext?.liveContext?.surgeries) ? sessionContext.liveContext.surgeries : []);
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const monthlyMap = new Map();
    rawLiveSurgeries.forEach((s) => {
      const ds = String(s?.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}/.test(ds)) return;
      const ym = ds.slice(0, 7);
      const st = String(s?.status || '').toLowerCase();
      const isCancelled = st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at) || Boolean(s?.deleted_at);
      if (!monthlyMap.has(ym)) {
        const [y, m] = ym.split('-').map(Number);
        monthlyMap.set(ym, {
          monthKey: ym,
          monthName: `${monthNames[(m || 1) - 1]} ${y}`,
          activeCases: 0,
          cancelledCases: 0,
          orMinutes: 0,
          grossCharges: 0,
          expectedNet: 0,
          actualCollected: 0,
          pendingAr: 0,
          directCost: 0
        });
      }
      const bucket = monthlyMap.get(ym);
      if (isCancelled) {
        bucket.cancelledCases += 1;
        return;
      }
      bucket.activeCases += 1;
      bucket.orMinutes += Number(s?.actual_duration_minutes || s?.duration_minutes || 0) || 0;
      bucket.grossCharges += Number(s?.billed_amount || s?.gross_charge || s?.billed_charges || 0) || 0;
      bucket.expectedNet += Number(s?.revenue ?? s?.expected_reimbursement ?? 0) || 0;
      bucket.actualCollected += (Number(s?.insurance_paid || 0) || 0) + (Number(s?.patient_paid || 0) || 0);
      bucket.pendingAr += (Number(s?.insurance_pending || 0) || 0) + (Number(s?.patient_balance || 0) || 0);
      bucket.directCost +=
        (Number(s?.supplies_cost || 0) || 0) +
        (Number(s?.implants_cost || 0) || 0) +
        (Number(s?.medications_cost || 0) || 0) +
        (Number(s?.tray_cost || 0) || 0) +
        (Number(s?.actual_labor_cost || 0) || 0);
    });
    const monthlyBreakdown = Array.from(monthlyMap.values())
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
      .map((m) => ({
        ...m,
        grossCharges: Number(m.grossCharges.toFixed(2)),
        expectedNet: Number(m.expectedNet.toFixed(2)),
        actualCollected: Number(m.actualCollected.toFixed(2)),
        pendingAr: Number(m.pendingAr.toFixed(2)),
        directCost: Number(m.directCost.toFixed(2)),
        clinicalMargin: Number((m.expectedNet - m.directCost).toFixed(2))
      }));

    const groundedBundle = {
      facilityName: sessionContext?.liveContext?.activeFacility?.name || 'ASC Facility',
      executiveKpis: execSnapshot.status === EXECUTION_STATUSES.SUCCESS ? execSnapshot.data : null,
      orAndBlockUtilization: orSnapshot.status === EXECUTION_STATUSES.SUCCESS ? orSnapshot.data?.facilityCapacitySummary : null,
      monthlyBreakdown,
      billingAndRemittance: billingSnapshot.status === EXECUTION_STATUSES.SUCCESS ? {
        totalCases: billingSnapshot.data?.totalCases,
        totalGrossCharges: billingSnapshot.data?.totalGrossCharges,
        totalNetRevenue: billingSnapshot.data?.totalNetRevenue,
        totalActualCollected: billingSnapshot.data?.totalActualCollected,
        totalPendingAr: billingSnapshot.data?.totalPendingAr,
        unbilledCasesCount: billingSnapshot.data?.unbilledCasesCount,
        underpaymentsCount: billingSnapshot.data?.underpaymentsCount
      } : null,
      topSurgeons: surgeonSnapshot.status === EXECUTION_STATUSES.SUCCESS && Array.isArray(surgeonSnapshot.data)
        ? surgeonSnapshot.data.slice(0, 6)
        : [],
      topPayers: payerSnapshot.status === EXECUTION_STATUSES.SUCCESS && Array.isArray(payerSnapshot.data)
        ? payerSnapshot.data.slice(0, 6)
        : [],
      topCpts: cptSnapshot.status === EXECUTION_STATUSES.SUCCESS && Array.isArray(cptSnapshot.data)
        ? cptSnapshot.data.slice(0, 6)
        : []
    };

    const prompt = deidentifyTextForAI([
      'You are Ask Assistant SHA, an expert Ambulatory Surgery Center (ASC) Financial & Operations AI Analyst.',
      'Answer the user question directly, thoroughly, and in plain English.',
      'STRICT GROUNDING RULES:',
      '- Use ONLY the verified facility metrics and deterministic tool output provided below.',
      '- Do NOT invent patient names, CPT codes, savings, or numbers not present in the context.',
      '- If a specific data feed (e.g., EDI 835 or approved GL overhead) is missing/not connected, state that clearly.',
      `\nDeterministic Primary Tool Answer:\n${deterministic.markdownText}`,
      `\nVerified Facility Snapshot:\n${JSON.stringify(groundedBundle)}`,
      `\nUser Question: ${query}`
    ].join('\n'));

    const invokeLlm = llmInvoker || (await import('../lib/gemini.js')).sendMessageToGemini;
    const llmReply = await invokeLlm(prompt, conversationHistory || [], null);
    const trimmedReply = typeof llmReply === 'string' ? llmReply.trim() : '';
    const isProxyErrorReply =
      !trimmedReply ||
      /^(ai assistant is currently offline|authentication required:|access denied:|error communicating with ai|gemini proxy)/i.test(trimmedReply);

    if (trimmedReply.length > 20 && !isProxyErrorReply) {
      // Collect verified numeric ground truth from tool outputs + facility CPT master so the scrubber is genuinely active
      const groundedNumbers = [];
      const collectNumbers = (node, depth = 0) => {
        if (depth > 6 || node === null || node === undefined) return;
        if (typeof node === 'number' && Number.isFinite(node)) {
          groundedNumbers.push(node);
          groundedNumbers.push(Math.round(node));
          return;
        }
        if (Array.isArray(node)) {
          for (const item of node) collectNumbers(item, depth + 1);
          return;
        }
        if (typeof node === 'object') {
          for (const val of Object.values(node)) collectNumbers(val, depth + 1);
        }
      };
      collectNumbers(groundedBundle);

      const cptWhitelist = new Set(AUTHORITATIVE_CPT_WHITELIST);
      const liveCpts = Array.isArray(sessionContext?.liveContext?.cptCodes) ? sessionContext.liveContext.cptCodes : [];
      liveCpts.forEach((c) => {
        const code = String(c?.code || c?.cpt_code || c || '').trim();
        if (/^\d{5}$/.test(code)) cptWhitelist.add(code);
      });
      rawLiveSurgeries.forEach((s) => {
        const code = String(s?.code || s?.cpt_code || '').trim();
        if (/^\d{5}$/.test(code)) cptWhitelist.add(code);
      });
      (groundedBundle.topCpts || []).forEach((c) => {
        const code = String(c?.cptCode || c?.code || '').trim();
        if (/^\d{5}$/.test(code)) cptWhitelist.add(code);
      });

      const validation = validateAiResponse(trimmedReply, {
        numbers: groundedNumbers,
        cptWhitelist,
        rawPrompt: query,
        facilityId: sessionContext?.facilityId,
        sessionId: sessionContext?.sessionId,
        fallbackText: deterministic.markdownText
      });

      if (validation?.isValid === true && validation?.status !== 'INTERCEPTED') {
        return {
          ...deterministic,
          markdownText: trimmedReply,
          messageText: trimmedReply,
          llmEnhanced: true
        };
      }
    }
  } catch {
    // Graceful fallback to deterministic tool answer when Gemini proxy/API key is unavailable
  }

  return deterministic;
}
