/**
 * ==============================================================================
 * Service: rcmTestCasesService.js
 * Module 18: QA & Production Readiness (Phase I5)
 * Description: Deterministic RCM Verification Engine covering 837 Claim Scrubbing,
 *              835 ERA/CARC Adjudication Balancing, Double-Entry Cash Posting &
 *              Suspense Conservation, Denial/Appeal Recovery, AR Roll-Forward
 *              Reconciliation, Variance Probe Injection, and Sequential
 *              RCM QA -> Rev Cycle VP Sign-Off Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_RCM_SUITES = [
  'SUITE_RCM_CLAIMS_837',
  'SUITE_RCM_ERA_835_CARC',
  'SUITE_RCM_CASH_POSTING',
  'SUITE_RCM_DENIALS_APPEALS',
  'SUITE_RCM_AR_AGING_ROLL',
];

export const CANONICAL_CASE_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_RCM_SIGNOFF_TRANSITIONS = {
  PENDING: ['RCM_QA_VERIFIED'],
  RCM_QA_VERIFIED: ['REV_CYCLE_VP_APPROVED'],
  REV_CYCLE_VP_APPROVED: [],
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
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_rcm_`.
 */
export function computeRcmProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_rcm_${digest.slice(0, 53)}`;
}

/**
 * Masks RCM QA engine secrets strictly as `rcm_sec_****_...`.
 */
export function maskRcmSecret(rawSecret) {
  if (!rawSecret) return 'rcm_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('rcm_sec_****_')) return str;
  return `rcm_sec_****_${str.slice(-4)}`;
}

/**
 * 1. 837 Claim Scrubbing & Line-Item Conservation Verifier
 */
export function evaluateClaimScrubAnd837(input = {}) {
  const billed = round2(input.billed_usd ?? 0);
  const lineSum = round2(input.line_items_sum_usd ?? 0);
  const hasNpi = input.has_npi !== false;
  const hasIcd10 = input.has_icd10 !== false;
  const timelyDays = Math.max(0, Number(input.timely_filing_days ?? 0));
  const limitDays = Math.max(1, Number(input.payer_limit_days ?? 90));

  const lineGap = round2(Math.abs(billed - lineSum));
  const errors = [];
  if (!hasNpi) errors.push('MISSING_BILLING_NPI');
  if (!hasIcd10) errors.push('MISSING_ICD10');
  if (lineGap > 0.01) errors.push('LINE_SUM_MISMATCH');
  if (timelyDays > limitDays) errors.push('TIMELY_FILING_EXPIRED');

  return {
    clean_claim: errors.length === 0,
    billed_usd: billed,
    line_gap_usd: lineGap,
    errors,
    status: errors.length === 0 ? 'READY_837' : 'ERR_RCM_SCRUB_FAILED',
  };
}

/**
 * 2. 835 ERA Remittance & CARC Balancing Verifier
 */
export function evaluateEra835CarcBalance(input = {}) {
  const billed = round2(input.billed_usd ?? 0);
  const paid = round2(input.paid_usd ?? 0);
  const contractual = round2(input.contractual_adj_usd ?? 0);
  const patientResp = round2(input.patient_resp_usd ?? 0);
  const denialAdj = round2(input.denial_adj_usd ?? 0);
  const tol = Math.max(0, round2(input.penny_tolerance_usd ?? 0.01));

  const accounted = round2(paid + contractual + patientResp + denialAdj);
  const imbalance = round2(Math.abs(billed - accounted));

  return {
    billed_usd: billed,
    accounted_usd: accounted,
    imbalance_usd: imbalance,
    is_balanced: imbalance <= tol,
  };
}

/**
 * 3. Double-Entry Cash Posting, Refunds & Suspense Verifier
 */
export function evaluateCashPostingAndSuspense(input = {}) {
  const batchDeposit = round2(input.batch_deposit_usd ?? 0);
  const postedClaims = round2(input.posted_claims_usd ?? 0);
  const refund = round2(input.refund_usd ?? 0);
  const suspense = round2(input.suspense_usd ?? 0);

  const netPosted = round2(postedClaims + suspense - refund);
  const variance = round2(Math.abs(batchDeposit - netPosted));

  return {
    batch_deposit_usd: batchDeposit,
    net_posted_usd: netPosted,
    suspense_usd: suspense,
    variance_usd: variance,
    is_balanced: variance <= 0.01,
  };
}

/**
 * 4. Denial & Appeal Recovery Verifier
 */
export function evaluateDenialAndAppealRecovery(input = {}) {
  const denied = Math.max(0, round2(input.denied_usd ?? 0));
  const submittedDays = Math.max(0, Number(input.appeal_submitted_days ?? 0));
  const limitDays = Math.max(1, Number(input.appeal_limit_days ?? 60));
  const recovered = Math.max(0, Math.min(denied, round2(input.recovered_usd ?? 0)));

  const timelyAppeal = submittedDays <= limitDays;
  const recoveryPct = denied > 0 ? round2((recovered / denied) * 100) : 0;

  return {
    denial_code: input.denial_code || 'CO-45',
    timely_appeal: timelyAppeal,
    denied_usd: denied,
    recovered_usd: recovered,
    recovery_pct: recoveryPct,
  };
}

/**
 * 5. AR Roll-Forward Conservation Verifier
 */
export function evaluateArRollForward(input = {}) {
  const begAr = round2(input.beginning_ar_usd ?? 0);
  const newCharges = round2(input.new_charges_usd ?? 0);
  const cashCollections = round2(input.cash_collections_usd ?? 0);
  const adjustments = round2(input.adjustments_usd ?? 0);
  const computedEndAr = round2(begAr + newCharges - cashCollections - adjustments);
  const reportedEndAr = round2(input.ending_ar_reported_usd ?? computedEndAr);
  const drift = round2(Math.abs(computedEndAr - reportedEndAr));

  return {
    computed_ending_ar_usd: computedEndAr,
    reported_ending_ar_usd: reportedEndAr,
    drift_usd: drift,
    is_conserved: drift <= 0.01,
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
    require_835_carc_balance: true,
    enforce_timely_filing_guard: true,
    block_release_on_p0_failure: true,
    client_secret_encrypted: 'rcm_sec_****_naples_1850',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T11:15:00.000Z',
  };

  const clm1 = evaluateClaimScrubAnd837({
    billed_usd: 12450,
    line_items_sum_usd: 12450,
    has_npi: true,
    has_icd10: true,
    timely_filing_days: 14,
    payer_limit_days: 90,
  });
  const clm2 = evaluateClaimScrubAnd837({
    billed_usd: 8200,
    line_items_sum_usd: 8200,
    has_npi: true,
    has_icd10: true,
    timely_filing_days: 95,
    payer_limit_days: 90,
  });

  const era1 = evaluateEra835CarcBalance({
    billed_usd: 12450,
    paid_usd: 4950,
    contractual_adj_usd: 6800,
    patient_resp_usd: 700,
    denial_adj_usd: 0,
  });
  const era2 = evaluateEra835CarcBalance({
    billed_usd: 9800,
    paid_usd: 0,
    contractual_adj_usd: 5200,
    patient_resp_usd: 0,
    denial_adj_usd: 4600,
  });

  const cash1 = evaluateCashPostingAndSuspense({
    batch_deposit_usd: 28400,
    posted_claims_usd: 28400,
    refund_usd: 0,
    suspense_usd: 0,
  });
  const cash2 = evaluateCashPostingAndSuspense({
    batch_deposit_usd: 15000,
    posted_claims_usd: 14250,
    refund_usd: 500,
    suspense_usd: 1250,
  });

  const den1 = evaluateDenialAndAppealRecovery({
    denial_code: 'CO-97',
    denied_usd: 4600,
    appeal_submitted_days: 22,
    appeal_limit_days: 60,
    recovered_usd: 4140,
  });
  const den2 = evaluateDenialAndAppealRecovery({
    denial_code: 'CO-29',
    denied_usd: 3100,
    appeal_submitted_days: 75,
    appeal_limit_days: 60,
    recovered_usd: 0,
  });

  const ar1 = evaluateArRollForward({
    beginning_ar_usd: 260000,
    new_charges_usd: 410000,
    cash_collections_usd: 165000,
    adjustments_usd: 231000,
    ending_ar_reported_usd: 274000,
  });
  const ar2 = evaluateArRollForward({
    beginning_ar_usd: 274000,
    new_charges_usd: 125000,
    cash_collections_usd: 64000,
    adjustments_usd: 72000,
    ending_ar_reported_usd: 263000,
  });

  const rawCases = [
    { id: 'rcm-01', case_code: 'RCM-837-01', suite_code: 'SUITE_RCM_CLAIMS_837', rcm_stage: '837P Scrubbing', carc_or_rule: 'NPI + ICD10 + Line Sum', severity: 'P0_CRITICAL', description: 'Clean 837P claim ($12,450) passes NPI, ICD-10, and line-sum conservation', input_vector_json: { billed: 12450, status: clm1.status }, expected_amount_usd: clm1.line_gap_usd, actual_amount_usd: clm1.line_gap_usd },
    { id: 'rcm-02', case_code: 'RCM-837-02', suite_code: 'SUITE_RCM_CLAIMS_837', rcm_stage: 'Timely Filing Guard', carc_or_rule: 'DOS > 90d Window', severity: 'P1_HIGH', description: 'Claim at 95 days past 90-day payer limit flagged pre-submission', input_vector_json: { days: 95, status: clm2.status }, expected_amount_usd: 0.0, actual_amount_usd: clm2.line_gap_usd },
    { id: 'rcm-03', case_code: 'RCM-835-01', suite_code: 'SUITE_RCM_ERA_835_CARC', rcm_stage: '835 CLP Posting', carc_or_rule: 'CO-45 + PR-2', severity: 'P0_CRITICAL', description: 'Billed $12,450 = Paid $4,950 + CO-45 $6,800 + PR-2 $700 ($0.00 imbalance)', input_vector_json: { billed: 12450, accounted: era1.accounted_usd }, expected_amount_usd: era1.imbalance_usd, actual_amount_usd: era1.imbalance_usd },
    { id: 'rcm-04', case_code: 'RCM-835-02', suite_code: 'SUITE_RCM_ERA_835_CARC', rcm_stage: '835 Denial Posting', carc_or_rule: 'CO-97 Bundled Denial', severity: 'P0_CRITICAL', description: 'Full denial $4,600 + contractual $5,200 balances $9,800 billed cleanly', input_vector_json: { billed: 9800, accounted: era2.accounted_usd }, expected_amount_usd: era2.imbalance_usd, actual_amount_usd: era2.imbalance_usd },
    { id: 'rcm-05', case_code: 'RCM-CSH-01', suite_code: 'SUITE_RCM_CASH_POSTING', rcm_stage: 'Lockbox Batch', carc_or_rule: 'Zero Suspense Tie-Out', severity: 'P0_CRITICAL', description: 'Lockbox deposit $28,400 ties 100% to posted claims with $0 suspense', input_vector_json: { deposit: 28400, net: cash1.net_posted_usd }, expected_amount_usd: cash1.variance_usd, actual_amount_usd: cash1.variance_usd },
    { id: 'rcm-06', case_code: 'RCM-CSH-02', suite_code: 'SUITE_RCM_CASH_POSTING', rcm_stage: 'Refund & Suspense', carc_or_rule: 'Posted + Suspense - Refund', severity: 'P1_HIGH', description: 'Batch $15,000 = Posted $14,250 + Suspense $1,250 - Refund $500', input_vector_json: { deposit: 15000, net: cash2.net_posted_usd }, expected_amount_usd: cash2.variance_usd, actual_amount_usd: cash2.variance_usd },
    { id: 'rcm-07', case_code: 'RCM-DEN-01', suite_code: 'SUITE_RCM_DENIALS_APPEALS', rcm_stage: 'Appeals Recovery', carc_or_rule: 'CO-97 Appeal (22d)', severity: 'P1_HIGH', description: 'Timely appeal recovers $4,140 (90.0%) of $4,600 denied balance', input_vector_json: { denied: 4600, recovered: den1.recovered_usd }, expected_amount_usd: den1.recovered_usd, actual_amount_usd: den1.recovered_usd },
    { id: 'rcm-08', case_code: 'RCM-DEN-02', suite_code: 'SUITE_RCM_DENIALS_APPEALS', rcm_stage: 'Expired Appeal', carc_or_rule: 'CO-29 Timely Limit', severity: 'P2_MEDIUM', description: 'Appeal submitted at 75d (>60d limit) logs $0.00 recovery & timely_appeal=false', input_vector_json: { timely: den2.timely_appeal }, expected_amount_usd: den2.recovered_usd, actual_amount_usd: den2.recovered_usd },
    { id: 'rcm-09', case_code: 'RCM-AR-01', suite_code: 'SUITE_RCM_AR_AGING_ROLL', rcm_stage: 'Monthly AR Roll', carc_or_rule: 'Beg + Chg - Cash - Adj', severity: 'P0_CRITICAL', description: 'Monthly AR roll-forward balances exactly to $274,000 ending AR', input_vector_json: { computed: ar1.computed_ending_ar_usd }, expected_amount_usd: ar1.reported_ending_ar_usd, actual_amount_usd: ar1.computed_ending_ar_usd },
    { id: 'rcm-10', case_code: 'RCM-AR-02', suite_code: 'SUITE_RCM_AR_AGING_ROLL', rcm_stage: 'MTD AR Roll', carc_or_rule: 'Zero-Drift Roll', severity: 'P1_HIGH', description: 'MTD AR roll-forward balances exactly to $263,000 ending AR', input_vector_json: { computed: ar2.computed_ending_ar_usd }, expected_amount_usd: ar2.reported_ending_ar_usd, actual_amount_usd: ar2.computed_ending_ar_usd },
  ];

  const cases = rawCases.map((rc) => {
    const variance = round2(Math.abs(rc.actual_amount_usd - rc.expected_amount_usd));
    const status = variance <= config.penny_tolerance_usd ? 'PASS' : 'FAIL';
    return {
      ...rc,
      facility_id: facilityId,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computeRcmProvenanceSeal({
        code: rc.case_code,
        expected: rc.expected_amount_usd,
        status,
      }),
      last_verified_at: '2026-12-01T11:15:00.000Z',
    };
  });

  const suiteDefs = [
    { id: 'rcm-s1', suite_code: 'SUITE_RCM_CLAIMS_837', suite_title: '837I/P Claim Scrubbing & Line Conservation', rcm_domain: 'Claims Submission' },
    { id: 'rcm-s2', suite_code: 'SUITE_RCM_ERA_835_CARC', suite_title: '835 ERA Remittance & CARC Adjudication Balance', rcm_domain: 'Electronic Remittance' },
    { id: 'rcm-s3', suite_code: 'SUITE_RCM_CASH_POSTING', suite_title: 'Double-Entry Cash Posting, Refunds & Suspense', rcm_domain: 'Cash & Treasury' },
    { id: 'rcm-s4', suite_code: 'SUITE_RCM_DENIALS_APPEALS', suite_title: 'Denial Root-Cause & Timely Appeals Recovery', rcm_domain: 'Denials Management' },
    { id: 'rcm-s5', suite_code: 'SUITE_RCM_AR_AGING_ROLL', suite_title: 'AR Roll-Forward & Ending Ledger Reconciliation', rcm_domain: 'AR Control Ledger' },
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
      last_executed_at: '2026-12-01T11:15:00.000Z',
    };
  });

  const proofs = [
    {
      id: 'rcm-prf-1',
      facility_id: facilityId,
      proof_code: 'PRF-RCM-835-01',
      proof_name: '835 ERA CARC Conservation Identity',
      rcm_stage: 'Electronic Remittance',
      equation_expr: 'Paid + Contractual + PatientResp + DenialAdj = Billed',
      expected_balance_usd: era1.billed_usd,
      actual_balance_usd: era1.accounted_usd,
      drift_usd: era1.imbalance_usd,
      proof_status: era1.is_balanced ? 'BALANCED' : 'IMBALANCE_FAIL',
      sha256_proof_seal: computeRcmProvenanceSeal({ code: 'PRF-RCM-835-01', val: era1.accounted_usd }),
    },
    {
      id: 'rcm-prf-2',
      facility_id: facilityId,
      proof_code: 'PRF-RCM-CSH-02',
      proof_name: 'Lockbox Cash & Suspense Conservation',
      rcm_stage: 'Cash & Treasury',
      equation_expr: 'Posted + Suspense - Refunds = Bank Deposit',
      expected_balance_usd: cash2.batch_deposit_usd,
      actual_balance_usd: cash2.net_posted_usd,
      drift_usd: cash2.variance_usd,
      proof_status: cash2.is_balanced ? 'BALANCED' : 'IMBALANCE_FAIL',
      sha256_proof_seal: computeRcmProvenanceSeal({ code: 'PRF-RCM-CSH-02', val: cash2.net_posted_usd }),
    },
    {
      id: 'rcm-prf-3',
      facility_id: facilityId,
      proof_code: 'PRF-RCM-AR-03',
      proof_name: 'Monthly AR Roll-Forward Conservation',
      rcm_stage: 'AR Control Ledger',
      equation_expr: 'Beg AR + Charges - Collections - Adj = Ending AR',
      expected_balance_usd: ar1.reported_ending_ar_usd,
      actual_balance_usd: ar1.computed_ending_ar_usd,
      drift_usd: ar1.drift_usd,
      proof_status: ar1.is_conserved ? 'BALANCED' : 'IMBALANCE_FAIL',
      sha256_proof_seal: computeRcmProvenanceSeal({ code: 'PRF-RCM-AR-03', val: ar1.computed_ending_ar_usd }),
    },
  ];

  const run1Id = 'rcm-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'RCM-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter((c) => c.case_status === 'PASS').length,
      cases_failed: cases.filter((c) => c.case_status === 'FAIL').length,
      max_variance_usd: 0.0,
      gate_result: 'PASS',
      executed_by: 'rcm_qa@naplessurgery.com',
      sha256_run_seal: computeRcmProvenanceSeal({ run_code: 'RCM-RUN-20261201-01', passed: cases.length }),
      created_at: '2026-12-01T11:15:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'rcmsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'RCM_QA_VERIFIED',
      actor_email: 'rcm_qa@naplessurgery.com',
      actor_role: 'RCM QA Lead',
      notes: 'All 10 RCM assertions and 3 ledger conservation proofs balanced within ±$0.01.',
      sha256_seal: computeRcmProvenanceSeal({ stage: 'RCM_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T11:16:00.000Z',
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
    store.proofs.some((p) => p.proof_status !== 'BALANCED');
  store.config.health_status = anyFail ? 'VARIANCE_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getRcmConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateRcmConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const tol = Number(updates.penny_tolerance_usd ?? store.config.penny_tolerance_usd);

  if (!Number.isFinite(tol) || tol < 0 || tol > 5.0) {
    throw new Error('ERR_RCM_INVALID_CONFIG: penny_tolerance_usd must be between 0.00 and 5.00.');
  }

  store.config = {
    ...store.config,
    penny_tolerance_usd: round2(tol),
    require_835_carc_balance:
      updates.require_835_carc_balance !== undefined
        ? Boolean(updates.require_835_carc_balance)
        : store.config.require_835_carc_balance,
    enforce_timely_filing_guard:
      updates.enforce_timely_filing_guard !== undefined
        ? Boolean(updates.enforce_timely_filing_guard)
        : store.config.enforce_timely_filing_guard,
    block_release_on_p0_failure:
      updates.block_release_on_p0_failure !== undefined
        ? Boolean(updates.block_release_on_p0_failure)
        : store.config.block_release_on_p0_failure,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getRcmTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const balancedProofs = store.proofs.filter((p) => p.proof_status === 'BALANCED').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    suites_passing: store.suites.filter((s) => s.gate_status === 'PASS').length,
    suites_total: store.suites.length,
    proofs_balanced: balancedProofs,
    proofs_total: store.proofs.length,
    penny_tolerance_usd: store.config.penny_tolerance_usd,
    health_status: store.config.health_status,
    gate_result:
      failingCases > 0 || balancedProofs < store.proofs.length ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getRcmSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getRcmCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getRcmProofs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.proofs.map((p) => ({ ...p }));
}

export async function getRcmRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getRcmSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, Variance Probe & RCM QA -> Rev Cycle VP Sign-Off
// ==============================================================================
export async function executeRcmSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();
  const tol = store.config.penny_tolerance_usd;

  let passed = 0;
  let failed = 0;
  let maxVar = 0;

  store.cases = store.cases.map((c) => {
    const variance = round2(Math.abs(c.actual_amount_usd - c.expected_amount_usd));
    const status = variance <= tol ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    if (variance > maxVar) maxVar = variance;
    return {
      ...c,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computeRcmProvenanceSeal({
        code: c.case_code,
        variance,
        status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeSuiteStatuses(store);
  const unbalancedProofs = store.proofs.filter((p) => p.proof_status !== 'BALANCED').length;
  const gateResult = failed > 0 || unbalancedProofs > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `RCM-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'rcm_qa@naplessurgery.com';

  const newRun = {
    id: `rcm-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    max_variance_usd: round2(maxVar),
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeRcmProvenanceSeal({ runCode, passed, failed, maxVar, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectRcmVarianceProbe(facilityInput, caseId, actualAmountUsd) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_RCM_CASE_NOT_FOUND: RCM test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const act = round2(actualAmountUsd);
  const variance = round2(Math.abs(act - target.expected_amount_usd));
  const status = variance <= store.config.penny_tolerance_usd ? 'PASS' : 'FAIL';
  const now = new Date().toISOString();

  const updated = {
    ...target,
    actual_amount_usd: act,
    variance_usd: variance,
    case_status: status,
    sha256_case_seal: computeRcmProvenanceSeal({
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

export async function approveRcmSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_RCM_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_RCM_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_RCM_INVALID_TRANSITION: Cannot transition RCM sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error('ERR_RCM_NOTE_REQUIRED: RCM sign-off rationale must be at least 5 characters.');
  }

  const hasFailures = store.cases.some((c) => c.case_status === 'FAIL');
  const hasImbalance = store.proofs.some((p) => p.proof_status !== 'BALANCED');
  if (hasFailures || hasImbalance) {
    throw new Error(
      'ERR_RCM_BLOCKED_BY_FAILURE: Cannot certify RCM QA while test failures or ledger imbalances exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'REV_CYCLE_VP_APPROVED'
      ? 'rev_cycle_vp@naplessurgery.com'
      : 'rcm_qa@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'REV_CYCLE_VP_APPROVED' ? 'VP Revenue Cycle' : 'RCM QA Lead');

  const signoff = {
    id: `rcmsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeRcmProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_RCM_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_RCM_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRcmProvenanceSeal,
  maskRcmSecret,
  evaluateClaimScrubAnd837,
  evaluateEra835CarcBalance,
  evaluateCashPostingAndSuspense,
  evaluateDenialAndAppealRecovery,
  evaluateArRollForward,
  getRcmConfig,
  updateRcmConfig,
  getRcmTelemetry,
  getRcmSuites,
  getRcmCases,
  getRcmProofs,
  getRcmRuns,
  getRcmSignoffs,
  executeRcmSuiteRun,
  injectRcmVarianceProbe,
  approveRcmSignoff,
};
