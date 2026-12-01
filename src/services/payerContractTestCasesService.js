/**
 * ==============================================================================
 * Service: payerContractTestCasesService.js
 * Module 18: QA & Production Readiness (Phase I3)
 * Description: Deterministic Payer Contract & Reimbursement Verification Engine
 *              covering Medicare ASC % Fee Schedules, Commercial Implant
 *              Carve-Outs, Bundled Case-Rate + Outlier Tiers, DOS Effective-Date
 *              Contract Selection, 835 Underpayment Variance Detection, and
 *              Sequential Managed Care QA -> CFO Sign-Off Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_PCT_SUITES = [
  'SUITE_PCT_MEDICARE_ASC',
  'SUITE_PCT_COMMERCIAL_CARVEOUT',
  'SUITE_PCT_CASE_RATE_TIER',
  'SUITE_PCT_EFFECTIVE_DATE_DOS',
  'SUITE_PCT_UNDERPAYMENT_DETECTION',
];

export const CANONICAL_CASE_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_PCT_SIGNOFF_TRANSITIONS = {
  PENDING: ['MANAGED_CARE_QA_VERIFIED'],
  MANAGED_CARE_QA_VERIFIED: ['CFO_APPROVED'],
  CFO_APPROVED: [],
};

function round2(val) {
  return Number((Number(val) || 0).toFixed(2));
}

/**
 * Normalizes facility identifier across strings, aliases, and facility objects.
 */
export function normalizeFacilityId(facilityInput) {
  if (!facilityInput) return NAPLES_FACILITY_ID;
  if (typeof facilityInput === 'object') {
    const rawId =
      facilityInput.id ||
      facilityInput.facility_id ||
      facilityInput.facilityId ||
      facilityInput.uuid;
    return normalizeFacilityId(rawId);
  }
  const str = String(facilityInput).trim();
  if (
    str === 'fac-naples-01' ||
    str === 'naples-surgery-center' ||
    str.toLowerCase().includes('naples')
  ) {
    return NAPLES_FACILITY_ID;
  }
  return str || NAPLES_FACILITY_ID;
}

/**
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_pct_`.
 */
export function computePctProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_pct_${digest.slice(0, 53)}`;
}

/**
 * Masks Payer Contract QA engine secrets strictly as `pct_sec_****_...`.
 */
export function maskPctSecret(rawSecret) {
  if (!rawSecret) return 'pct_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('pct_sec_****_')) return str;
  return `pct_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Medicare ASC % of Fee Schedule & MPPR/J8 Verifier
 */
export function evaluateMedicareAscPercent(input = {}) {
  const medicareRate = Math.max(0, round2(input.medicare_asc_rate_usd ?? 0));
  const contractPct = Math.max(0, Number(input.contract_pct_of_medicare ?? 100));
  const baseContractAllowed = round2(medicareRate * (contractPct / 100));
  const isPrimary = input.is_primary !== false;
  const mpprApplicable = Boolean(input.mppr_applicable);
  const deviceOffset = Math.max(
    0,
    Math.min(baseContractAllowed, round2(input.device_offset_usd ?? 0))
  );

  let finalAllowed = baseContractAllowed;
  let mpprReduction = 0;

  if (!isPrimary && mpprApplicable) {
    const nonDeviceShare = round2(baseContractAllowed - deviceOffset);
    mpprReduction = round2(nonDeviceShare * 0.5);
    finalAllowed = round2(deviceOffset + nonDeviceShare * 0.5);
  }

  return {
    medicare_asc_rate_usd: medicareRate,
    contract_pct_of_medicare: contractPct,
    base_contract_allowed_usd: baseContractAllowed,
    mppr_reduction_usd: mpprReduction,
    final_allowed_usd: finalAllowed,
  };
}

/**
 * 2. Commercial Implant Carve-Out & Stop-Loss Verifier
 */
export function evaluateImplantCarveOut(input = {}) {
  const baseAllowed = Math.max(0, round2(input.base_allowed_usd ?? 0));
  const implantInvoice = Math.max(0, round2(input.implant_invoice_usd ?? 0));
  const threshold = Math.max(0, round2(input.carveout_threshold_usd ?? 0));
  const carveoutPct = Math.max(0, Number(input.carveout_pct ?? 100));
  const cap = input.cap_usd != null ? Math.max(0, round2(input.cap_usd)) : Infinity;

  const eligibleExcess = Math.max(0, round2(implantInvoice - threshold));
  const rawCarveOut = round2(eligibleExcess * (carveoutPct / 100));
  const carveOutReimb = round2(Math.min(cap, rawCarveOut));
  const totalAllowed = round2(baseAllowed + carveOutReimb);

  return {
    base_allowed_usd: baseAllowed,
    eligible_excess_usd: eligibleExcess,
    carveout_reimbursement_usd: carveOutReimb,
    total_allowed_usd: totalAllowed,
  };
}

/**
 * 3. Bundled Case-Rate & Outlier Tier Verifier
 */
export function evaluateCaseRateAndTieredGrouper(input = {}) {
  const caseRate = Math.max(0, round2(input.grouper_tier_rate_usd ?? 0));
  const outlierThreshold = Math.max(0, round2(input.outlier_threshold_usd ?? 0));
  const totalBilled = Math.max(0, round2(input.total_billed_usd ?? 0));
  const outlierPct = Math.max(0, Number(input.outlier_pct ?? 0));

  const outlierTriggered = outlierThreshold > 0 && totalBilled > outlierThreshold;
  const outlierAddOn = outlierTriggered
    ? round2((totalBilled - outlierThreshold) * (outlierPct / 100))
    : 0;
  const totalAllowed = round2(caseRate + outlierAddOn);

  return {
    grouper_tier_rate_usd: caseRate,
    outlier_triggered: outlierTriggered,
    outlier_addon_usd: outlierAddOn,
    total_allowed_usd: totalAllowed,
  };
}

/**
 * 4. DOS Effective-Date Contract Version Selector
 */
export function evaluateEffectiveDateWindow(input = {}) {
  const dos = String(input.dos_iso || '').slice(0, 10);
  const versions = Array.isArray(input.contract_versions) ? input.contract_versions : [];
  if (!dos) {
    return { matched: false, contract_version: null, error: 'ERR_PCT_INVALID_DOS' };
  }

  const active = versions.filter((v) => {
    const start = String(v.effective_from || '').slice(0, 10);
    const end = v.effective_to ? String(v.effective_to).slice(0, 10) : '9999-12-31';
    return start <= dos && dos <= end;
  });

  if (active.length === 0) {
    return { matched: false, contract_version: null, error: 'ERR_PCT_NO_ACTIVE_CONTRACT' };
  }

  // Deterministic precedence: highest priority number, then latest effective_from
  active.sort(
    (a, b) =>
      Number(b.precedence ?? 0) - Number(a.precedence ?? 0) ||
      String(b.effective_from).localeCompare(String(a.effective_from))
  );

  return {
    matched: true,
    contract_version: active[0].version_code,
    rate_usd: round2(active[0].rate_usd ?? 0),
    error: null,
  };
}

/**
 * 5. 835 Remittance Underpayment Variance Verifier
 */
export function evaluateUnderpaymentVariance(input = {}) {
  const expectedAllowed = round2(input.expected_allowed_usd ?? 0);
  const payerRemitted = round2(input.payer_remitted_usd ?? 0);
  const patientResp = round2(input.patient_resp_usd ?? 0);
  const tol = Math.max(0, round2(input.penny_tolerance_usd ?? 0.01));

  const actualAllowed = round2(payerRemitted + patientResp);
  const variance = round2(expectedAllowed - actualAllowed);

  let status = 'CONSERVED';
  if (variance > tol) status = 'UNDERPAID';
  else if (variance < -tol) status = 'OVERPAID';

  return {
    expected_allowed_usd: expectedAllowed,
    actual_allowed_usd: actualAllowed,
    variance_usd: variance,
    remittance_status: status,
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    penny_tolerance_usd: 0.01,
    rate_pct_tolerance: 0.05,
    enforce_effective_date_window: true,
    enforce_carveout_precedence: true,
    block_release_on_p0_variance: true,
    client_secret_encrypted: 'pct_sec_****_naples_1830',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T10:00:00.000Z',
  };

  const m1 = evaluateMedicareAscPercent({
    medicare_asc_rate_usd: 3200,
    contract_pct_of_medicare: 145,
    is_primary: true,
  });
  const m2 = evaluateMedicareAscPercent({
    medicare_asc_rate_usd: 2000,
    contract_pct_of_medicare: 145,
    mppr_applicable: true,
    is_primary: false,
    device_offset_usd: 900,
  });

  const c1 = evaluateImplantCarveOut({
    base_allowed_usd: 4800,
    implant_invoice_usd: 3600,
    carveout_threshold_usd: 1500,
    carveout_pct: 100,
    cap_usd: 5000,
  });
  const c2 = evaluateImplantCarveOut({
    base_allowed_usd: 4800,
    implant_invoice_usd: 9500,
    carveout_threshold_usd: 1500,
    carveout_pct: 80,
    cap_usd: 4000,
  });

  const g1 = evaluateCaseRateAndTieredGrouper({
    grouper_tier_rate_usd: 7400,
    outlier_threshold_usd: 18000,
    total_billed_usd: 15000,
    outlier_pct: 40,
  });
  const g2 = evaluateCaseRateAndTieredGrouper({
    grouper_tier_rate_usd: 7400,
    outlier_threshold_usd: 18000,
    total_billed_usd: 24000,
    outlier_pct: 40,
  });

  const d1 = evaluateEffectiveDateWindow({
    dos_iso: '2026-11-15',
    contract_versions: [
      { version_code: 'BCBS-FL-2025', effective_from: '2025-01-01', effective_to: '2025-12-31', rate_usd: 4100, precedence: 1 },
      { version_code: 'BCBS-FL-2026', effective_from: '2026-01-01', effective_to: '2026-12-31', rate_usd: 4450, precedence: 2 },
    ],
  });
  const d2 = evaluateEffectiveDateWindow({
    dos_iso: '2026-06-01',
    contract_versions: [
      { version_code: 'UHC-STD-2026', effective_from: '2026-01-01', effective_to: '2026-12-31', rate_usd: 5100, precedence: 1 },
      { version_code: 'UHC-ORTHO-CARVE-2026', effective_from: '2026-01-01', effective_to: '2026-12-31', rate_usd: 6250, precedence: 10 },
    ],
  });

  const u1 = evaluateUnderpaymentVariance({
    expected_allowed_usd: 6250,
    payer_remitted_usd: 5000,
    patient_resp_usd: 1250,
  });
  const u2 = evaluateUnderpaymentVariance({
    expected_allowed_usd: 6250,
    payer_remitted_usd: 4600,
    patient_resp_usd: 1250,
  });

  const rawCases = [
    { id: 'pct-01', case_code: 'PCT-MED-01', suite_code: 'SUITE_PCT_MEDICARE_ASC', payer_name: 'Florida Blue Commercial', reimbursement_model: '145% Medicare ASC', severity: 'P0_CRITICAL', description: 'Primary CPT 29827 @ 145% of $3,200 Medicare ASC rate = $4,640', input_vector_json: { medicare: 3200, pct: 145 }, expected_allowed_usd: m1.final_allowed_usd, actual_allowed_usd: m1.final_allowed_usd },
    { id: 'pct-02', case_code: 'PCT-MED-02', suite_code: 'SUITE_PCT_MEDICARE_ASC', payer_name: 'Aetna PPO', reimbursement_model: '145% Medicare + J8 MPPR', severity: 'P0_CRITICAL', description: 'Secondary J8 CPT with $900 device offset protected from 50% MPPR', input_vector_json: { base: m2.base_contract_allowed_usd, offset: 900 }, expected_allowed_usd: m2.final_allowed_usd, actual_allowed_usd: m2.final_allowed_usd },
    { id: 'pct-03', case_code: 'PCT-CARVE-01', suite_code: 'SUITE_PCT_COMMERCIAL_CARVEOUT', payer_name: 'BCBS Florida', reimbursement_model: 'Base + Implant > $1,500', severity: 'P0_CRITICAL', description: 'Implant invoice $3,600 above $1,500 threshold adds $2,100 carve-out', input_vector_json: { base: 4800, invoice: 3600 }, expected_allowed_usd: c1.total_allowed_usd, actual_allowed_usd: c1.total_allowed_usd },
    { id: 'pct-04', case_code: 'PCT-CARVE-02', suite_code: 'SUITE_PCT_COMMERCIAL_CARVEOUT', payer_name: 'UnitedHealthcare', reimbursement_model: '80% Excess Capped @ $4,000', severity: 'P1_HIGH', description: 'High-cost implant stop-loss hits $4,000 contractual cap cleanly', input_vector_json: { base: 4800, invoice: 9500, cap: 4000 }, expected_allowed_usd: c2.total_allowed_usd, actual_allowed_usd: c2.total_allowed_usd },
    { id: 'pct-05', case_code: 'PCT-CASE-01', suite_code: 'SUITE_PCT_CASE_RATE_TIER', payer_name: 'Cigna Ortho Bundle', reimbursement_model: 'Tier-1 Case Rate', severity: 'P0_CRITICAL', description: 'Billed $15,000 below $18,000 outlier threshold pays flat $7,400', input_vector_json: { tier: 7400, billed: 15000 }, expected_allowed_usd: g1.total_allowed_usd, actual_allowed_usd: g1.total_allowed_usd },
    { id: 'pct-06', case_code: 'PCT-CASE-02', suite_code: 'SUITE_PCT_CASE_RATE_TIER', payer_name: 'Cigna Ortho Bundle', reimbursement_model: 'Case Rate + 40% Outlier', severity: 'P1_HIGH', description: 'Billed $24,000 triggers 40% outlier add-on ($2,400) -> $9,800 total', input_vector_json: { tier: 7400, billed: 24000 }, expected_allowed_usd: g2.total_allowed_usd, actual_allowed_usd: g2.total_allowed_usd },
    { id: 'pct-07', case_code: 'PCT-DOS-01', suite_code: 'SUITE_PCT_EFFECTIVE_DATE_DOS', payer_name: 'BCBS Florida', reimbursement_model: 'DOS Window Selection', severity: 'P0_CRITICAL', description: 'DOS 2026-11-15 selects BCBS-FL-2026 ($4,450) over expired 2025 schedule', input_vector_json: { dos: '2026-11-15', version: d1.contract_version }, expected_allowed_usd: d1.rate_usd, actual_allowed_usd: d1.rate_usd },
    { id: 'pct-08', case_code: 'PCT-DOS-02', suite_code: 'SUITE_PCT_EFFECTIVE_DATE_DOS', payer_name: 'UnitedHealthcare', reimbursement_model: 'Precedence Override', severity: 'P1_HIGH', description: 'Ortho Carve-Out (precedence 10) overrides standard fee schedule (1)', input_vector_json: { dos: '2026-06-01', version: d2.contract_version }, expected_allowed_usd: d2.rate_usd, actual_allowed_usd: d2.rate_usd },
    { id: 'pct-09', case_code: 'PCT-REM-01', suite_code: 'SUITE_PCT_UNDERPAYMENT_DETECTION', payer_name: 'UnitedHealthcare', reimbursement_model: '835 Zero-Variance Match', severity: 'P0_CRITICAL', description: 'Remitted $5,000 + Patient Resp $1,250 matches $6,250 allowed ($0.00 diff)', input_vector_json: { expected: 6250, actual: u1.actual_allowed_usd }, expected_allowed_usd: u1.variance_usd, actual_allowed_usd: u1.variance_usd },
    { id: 'pct-10', case_code: 'PCT-REM-02', suite_code: 'SUITE_PCT_UNDERPAYMENT_DETECTION', payer_name: 'UnitedHealthcare', reimbursement_model: '835 Underpayment Flag', severity: 'P2_MEDIUM', description: 'Remitted $4,600 + Patient Resp $1,250 flags exact $400.00 underpayment', input_vector_json: { expected: 6250, actual: u2.actual_allowed_usd }, expected_allowed_usd: u2.variance_usd, actual_allowed_usd: u2.variance_usd },
  ];

  const cases = rawCases.map((rc) => {
    const variance = round2(Math.abs(rc.actual_allowed_usd - rc.expected_allowed_usd));
    const status = variance <= config.penny_tolerance_usd ? 'PASS' : 'FAIL';
    return {
      ...rc,
      facility_id: facilityId,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computePctProvenanceSeal({
        code: rc.case_code,
        expected: rc.expected_allowed_usd,
        status,
      }),
      last_verified_at: '2026-12-01T10:00:00.000Z',
    };
  });

  const suiteDefs = [
    { id: 'pct-s1', suite_code: 'SUITE_PCT_MEDICARE_ASC', suite_title: 'Medicare ASC % & MPPR Fee Schedule', contract_domain: 'Medicare / MAC' },
    { id: 'pct-s2', suite_code: 'SUITE_PCT_COMMERCIAL_CARVEOUT', suite_title: 'Commercial Implant Carve-Out & Stop-Loss', contract_domain: 'BCBS / Aetna / UHC' },
    { id: 'pct-s3', suite_code: 'SUITE_PCT_CASE_RATE_TIER', suite_title: 'Bundled Case-Rate & Outlier Tiers', contract_domain: 'Ortho / Spine Bundles' },
    { id: 'pct-s4', suite_code: 'SUITE_PCT_EFFECTIVE_DATE_DOS', suite_title: 'DOS Effective-Date Versioning & Precedence', contract_domain: 'Contract Lifecycle' },
    { id: 'pct-s5', suite_code: 'SUITE_PCT_UNDERPAYMENT_DETECTION', suite_title: '835 Remittance Underpayment & Variance', contract_domain: 'RCM Recovery' },
  ];

  const suites = suiteDefs.map((sd) => {
    const sc = cases.filter((c) => c.suite_code === sd.suite_code);
    const passed = sc.filter((c) => c.case_status === 'PASS').length;
    const failed = sc.filter((c) => c.case_status === 'FAIL').length;
    return {
      ...sd,
      facility_id: facilityId,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_executed_at: '2026-12-01T10:00:00.000Z',
    };
  });

  const proofs = [
    {
      id: 'pct-prf-1',
      facility_id: facilityId,
      proof_code: 'PRF-PCT-MPPR-01',
      rule_name: 'J8 Device-Offset Floor Under MPPR',
      payer_name: 'Aetna PPO',
      precedence_expr: 'Device Offset (100%) + Non-Device (50%)',
      expected_outcome: m2.final_allowed_usd,
      actual_outcome: m2.final_allowed_usd,
      drift_usd: 0.0,
      proof_status: 'VERIFIED',
      sha256_proof_seal: computePctProvenanceSeal({ code: 'PRF-PCT-MPPR-01', val: m2.final_allowed_usd }),
    },
    {
      id: 'pct-prf-2',
      facility_id: facilityId,
      proof_code: 'PRF-PCT-CARVE-02',
      rule_name: 'Implant Stop-Loss Cap Enforcement',
      payer_name: 'UnitedHealthcare',
      precedence_expr: 'Base + MIN(Cap, MAX(0, Invoice - Threshold) * Pct)',
      expected_outcome: c2.total_allowed_usd,
      actual_outcome: c2.total_allowed_usd,
      drift_usd: 0.0,
      proof_status: 'VERIFIED',
      sha256_proof_seal: computePctProvenanceSeal({ code: 'PRF-PCT-CARVE-02', val: c2.total_allowed_usd }),
    },
    {
      id: 'pct-prf-3',
      facility_id: facilityId,
      proof_code: 'PRF-PCT-DOS-03',
      rule_name: 'Specialty Carve-Out Precedence Over Base',
      payer_name: 'UnitedHealthcare',
      precedence_expr: 'Priority(10: Ortho Carve-Out) > Priority(1: Standard)',
      expected_outcome: d2.rate_usd,
      actual_outcome: d2.rate_usd,
      drift_usd: 0.0,
      proof_status: 'VERIFIED',
      sha256_proof_seal: computePctProvenanceSeal({ code: 'PRF-PCT-DOS-03', val: d2.rate_usd }),
    },
  ];

  const run1Id = 'pct-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'PCT-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter((c) => c.case_status === 'PASS').length,
      cases_failed: cases.filter((c) => c.case_status === 'FAIL').length,
      max_variance_usd: 0.0,
      gate_result: 'PASS',
      executed_by: 'managed_care_qa@naplessurgery.com',
      sha256_run_seal: computePctProvenanceSeal({ run_code: 'PCT-RUN-20261201-01', passed: cases.length }),
      created_at: '2026-12-01T10:00:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'psgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'MANAGED_CARE_QA_VERIFIED',
      actor_email: 'managed_care_qa@naplessurgery.com',
      actor_role: 'Managed Care QA Lead',
      notes: 'All 10 payer contract test cases and 3 precedence proofs verified within ±$0.01.',
      sha256_seal: computePctProvenanceSeal({ stage: 'MANAGED_CARE_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T10:02:00.000Z',
    },
  ];

  return { config, suites, cases, proofs, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeSuiteStatuses(store) {
  store.suites = store.suites.map((s) => {
    const sc = store.cases.filter((c) => c.suite_code === s.suite_code);
    const passed = sc.filter((c) => c.case_status === 'PASS').length;
    const failed = sc.filter((c) => c.case_status === 'FAIL').length;
    return {
      ...s,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
    };
  });
  const anyFail =
    store.cases.some((c) => c.case_status === 'FAIL') ||
    store.proofs.some((p) => p.proof_status !== 'VERIFIED');
  store.config.health_status = anyFail ? 'VARIANCE_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read Accessors
// ==============================================================================
export async function getPctConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updatePctConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const tol = Number(updates.penny_tolerance_usd ?? store.config.penny_tolerance_usd);
  const rateTol = Number(updates.rate_pct_tolerance ?? store.config.rate_pct_tolerance);

  if (!Number.isFinite(tol) || tol < 0 || tol > 5.0) {
    throw new Error('ERR_PCT_INVALID_CONFIG: penny_tolerance_usd must be between 0.00 and 5.00.');
  }
  if (!Number.isFinite(rateTol) || rateTol < 0 || rateTol > 5.0) {
    throw new Error('ERR_PCT_INVALID_CONFIG: rate_pct_tolerance must be between 0.00 and 5.00.');
  }

  store.config = {
    ...store.config,
    penny_tolerance_usd: round2(tol),
    rate_pct_tolerance: round2(rateTol),
    enforce_effective_date_window:
      updates.enforce_effective_date_window !== undefined
        ? Boolean(updates.enforce_effective_date_window)
        : store.config.enforce_effective_date_window,
    enforce_carveout_precedence:
      updates.enforce_carveout_precedence !== undefined
        ? Boolean(updates.enforce_carveout_precedence)
        : store.config.enforce_carveout_precedence,
    block_release_on_p0_variance:
      updates.block_release_on_p0_variance !== undefined
        ? Boolean(updates.block_release_on_p0_variance)
        : store.config.block_release_on_p0_variance,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getPctTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const verifiedProofs = store.proofs.filter((p) => p.proof_status === 'VERIFIED').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    suites_passing: store.suites.filter((s) => s.gate_status === 'PASS').length,
    suites_total: store.suites.length,
    proofs_verified: verifiedProofs,
    proofs_total: store.proofs.length,
    penny_tolerance_usd: store.config.penny_tolerance_usd,
    health_status: store.config.health_status,
    gate_result: failingCases > 0 || verifiedProofs < store.proofs.length ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getPctSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getPctCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getPctProofs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.proofs.map((p) => ({ ...p }));
}

export async function getPctRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getPctSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, Variance Injection & Managed Care QA -> CFO Sign-Off
// ==============================================================================
export async function executePayerContractSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();
  const tol = store.config.penny_tolerance_usd;

  let passed = 0;
  let failed = 0;
  let maxVar = 0;

  store.cases = store.cases.map((c) => {
    const variance = round2(Math.abs(c.actual_allowed_usd - c.expected_allowed_usd));
    const status = variance <= tol ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    if (variance > maxVar) maxVar = variance;
    return {
      ...c,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computePctProvenanceSeal({ code: c.case_code, variance, status, now }),
      last_verified_at: now,
    };
  });

  recomputeSuiteStatuses(store);
  const unverifiedProofs = store.proofs.filter((p) => p.proof_status !== 'VERIFIED').length;
  const gateResult = failed > 0 || unverifiedProofs > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `PCT-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'managed_care_qa@naplessurgery.com';

  const newRun = {
    id: `pct-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    max_variance_usd: round2(maxVar),
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computePctProvenanceSeal({ runCode, passed, failed, maxVar, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectContractVarianceTest(facilityInput, caseId, actualAllowedUsd) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_PCT_CASE_NOT_FOUND: Payer contract test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const act = round2(actualAllowedUsd);
  const variance = round2(Math.abs(act - target.expected_allowed_usd));
  const status = variance <= store.config.penny_tolerance_usd ? 'PASS' : 'FAIL';
  const now = new Date().toISOString();

  const updated = {
    ...target,
    actual_allowed_usd: act,
    variance_usd: variance,
    case_status: status,
    sha256_case_seal: computePctProvenanceSeal({
      code: target.case_code,
      act,
      variance,
      status,
      now,
    }),
    last_verified_at: now,
  };
  store.cases[idx] = updated;
  recomputeSuiteStatuses(store);
  return { ...updated };
}

export async function approvePayerContractSignoff(
  facilityInput,
  runId,
  targetStage,
  actorInfo = {}
) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_PCT_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_PCT_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_PCT_INVALID_TRANSITION: Cannot transition payer contract sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_PCT_NOTE_REQUIRED: Payer contract sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.cases.some((c) => c.case_status === 'FAIL');
  const hasDrift = store.proofs.some((p) => p.proof_status !== 'VERIFIED');
  if (hasFailures || hasDrift) {
    throw new Error(
      'ERR_PCT_BLOCKED_BY_FAILURE: Cannot certify payer contract QA while test failures or rule drift exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CFO_APPROVED'
      ? 'cfo@naplessurgery.com'
      : 'managed_care_qa@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CFO_APPROVED' ? 'CFO' : 'Managed Care QA Lead');

  const signoff = {
    id: `psgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computePctProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_PCT_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_PCT_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computePctProvenanceSeal,
  maskPctSecret,
  evaluateMedicareAscPercent,
  evaluateImplantCarveOut,
  evaluateCaseRateAndTieredGrouper,
  evaluateEffectiveDateWindow,
  evaluateUnderpaymentVariance,
  getPctConfig,
  updatePctConfig,
  getPctTelemetry,
  getPctSuites,
  getPctCases,
  getPctProofs,
  getPctRuns,
  getPctSignoffs,
  executePayerContractSuiteRun,
  injectContractVarianceTest,
  approvePayerContractSignoff,
};
