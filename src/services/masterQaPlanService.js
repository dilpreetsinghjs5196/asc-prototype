/**
 * ==============================================================================
 * Service: masterQaPlanService.js
 * Module 18: QA & Production Readiness (Phase I0)
 * Description: Master QA Plan Orchestrator, 12-Domain Gate Evaluator,
 *              P0/P1 Release Blocker Enforcement, Multi-Environment Readiness,
 *              Sequential QA -> Engineering -> Production Sign-Off Certification,
 *              and SHA-256 Provenance Seals.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_DEFECT_SEVERITIES = [
  'P0_CRITICAL',
  'P1_HIGH',
  'P2_MEDIUM',
  'P3_LOW'
];

export const CANONICAL_DEFECT_STATUSES = [
  'OPEN',
  'IN_REMEDIATION',
  'VERIFIED_FIXED',
  'WAIVED_BY_CTO'
];

export const VALID_CERTIFICATION_TRANSITIONS = {
  PENDING: ['QA_LEAD_VERIFIED'],
  QA_LEAD_VERIFIED: ['ENG_LEAD_VERIFIED'],
  ENG_LEAD_VERIFIED: ['PROD_RELEASE_AUTHORIZED'],
  PROD_RELEASE_AUTHORIZED: []
};

/**
 * Normalizes facility identifier across strings, aliases, and facility objects.
 */
export function normalizeFacilityId(facilityInput) {
  if (!facilityInput) return NAPLES_FACILITY_ID;
  if (typeof facilityInput === 'object') {
    const rawId = facilityInput.id || facilityInput.facility_id || facilityInput.facilityId || facilityInput.uuid;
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
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_mqa_`.
 */
export function computeMqaProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_mqa_${digest.slice(0, 53)}`;
}

/**
 * Masks Master QA engine secrets strictly as `mqa_sec_****_...`.
 */
export function maskMqaSecret(rawSecret) {
  if (!rawSecret) return 'mqa_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('mqa_sec_****_')) return str;
  return `mqa_sec_****_${str.slice(-4)}`;
}

/**
 * Deterministically evaluates a single QA domain gate (`PASS`, `FAIL_BLOCKED`, or `PENDING`).
 */
export function evaluateDomainStatus(domainInput = {}, config = {}) {
  const total = Math.max(0, Number(domainInput.total_cases ?? 0));
  const passed = Math.max(0, Number(domainInput.passed_cases ?? 0));
  const failed = Math.max(0, Number(domainInput.failed_cases ?? 0));
  const p0Open = Math.max(0, Number(domainInput.p0_open ?? 0));
  const p1Open = Math.max(0, Number(domainInput.p1_open ?? 0));
  const minPassRate = Number(config.min_domain_pass_rate_pct ?? 100.0);

  const passRatePct = total > 0 ? Number(((passed / total) * 100).toFixed(2)) : 0.00;

  let gateStatus = 'PASS';
  if (total === 0) {
    gateStatus = 'PENDING';
  } else if (p0Open > 0 || p1Open > 0 || failed > 0 || passRatePct < minPassRate) {
    gateStatus = 'FAIL_BLOCKED';
  }

  return {
    total_cases: total,
    passed_cases: passed,
    failed_cases: failed,
    pass_rate_pct: passRatePct,
    p0_open: p0Open,
    p1_open: p1Open,
    gate_status: gateStatus
  };
}

/**
 * Deterministically evaluates overall Go/No-Go Release Readiness across build/lint,
 * domain pass rates, and open P0/P1 release blockers.
 */
export function evaluateReleaseGate(runMetrics = {}, defects = [], config = {}) {
  const blockP0 = config.block_release_on_p0 !== false;
  const blockP1 = config.block_release_on_p1 !== false;
  const minPassRate = Number(config.min_domain_pass_rate_pct ?? 100.0);

  const activeDefects = defects.filter(d => d.defect_status === 'OPEN' || d.defect_status === 'IN_REMEDIATION');
  const openP0 = activeDefects.filter(d => d.severity === 'P0_CRITICAL').length;
  const openP1 = activeDefects.filter(d => d.severity === 'P1_HIGH').length;

  const passed = Math.max(0, Number(runMetrics.tests_passed ?? 0));
  const failed = Math.max(0, Number(runMetrics.tests_failed ?? 0));
  const total = passed + failed;
  const passRatePct = total > 0 ? Number(((passed / total) * 100).toFixed(2)) : 0.00;
  const buildPassed = Boolean(runMetrics.build_passed !== false);
  const lintErrors = Math.max(0, Number(runMetrics.lint_errors ?? 0));

  const blockingReasons = [];
  let releaseReadiness = 'GO_READY';

  if ((blockP0 && openP0 > 0) || (blockP1 && openP1 > 0)) {
    blockingReasons.push(`Open release blockers detected (P0=${openP0}, P1=${openP1}).`);
    releaseReadiness = 'BLOCKED_P0_P1';
  }
  if (!buildPassed || lintErrors > 0) {
    blockingReasons.push(`Build/Lint verification failed (buildPassed=${buildPassed}, lintErrors=${lintErrors}).`);
    if (releaseReadiness === 'GO_READY') releaseReadiness = 'BLOCKED_BUILD_FAIL';
  }
  if (total === 0 || failed > 0 || passRatePct < minPassRate) {
    blockingReasons.push(`Suite pass rate ${passRatePct}% below required ${minPassRate}%.`);
    if (releaseReadiness === 'GO_READY') releaseReadiness = 'BLOCKED_PASS_RATE';
  }

  return {
    open_p0_count: openP0,
    open_p1_count: openP1,
    pass_rate_pct: passRatePct,
    is_release_blocked: blockingReasons.length > 0,
    blocking_reasons: blockingReasons,
    release_readiness: releaseReadiness
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const run1Id = 'mqa-run-1130';

  const config = {
    facility_id: facilityId,
    block_release_on_p0: true,
    block_release_on_p1: true,
    min_domain_pass_rate_pct: 100.00,
    min_rls_coverage_pct: 100.00,
    max_api_p95_ms: 400,
    require_dual_qa_eng_signoff: true,
    client_secret_encrypted: 'mqa_sec_****_naples_1800',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-11-30T09:55:00.000Z'
  };

  const domains = [
    { id: 'dom-build', facility_id: facilityId, domain_code: 'CODE_LINT_BUILD', phase_ref: 'I0', domain_title: 'ESLint, Vite Production Bundle & Static Hygiene', owner_role: 'Engineering Lead', total_cases: 24, passed_cases: 24, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i1', facility_id: facilityId, domain_code: 'GOLDEN_DATASET_I1', phase_ref: 'I1', domain_title: 'Reproducible Naples ASC Golden Dataset Integrity', owner_role: 'QA Lead', total_cases: 36, passed_cases: 36, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i2', facility_id: facilityId, domain_code: 'FINANCIAL_RECON_I2', phase_ref: 'I2', domain_title: 'GAAP P&L, Margin, Cash & Unit Economics Invariants', owner_role: 'CFO / Finance QA', total_cases: 48, passed_cases: 48, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i3', facility_id: facilityId, domain_code: 'PAYER_CONTRACTS_I3', phase_ref: 'I3', domain_title: 'Fee Schedule, MPPR, Carve-Out & Medicare Parity Rules', owner_role: 'RCM QA Analyst', total_cases: 32, passed_cases: 32, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i4', facility_id: facilityId, domain_code: 'RLS_TENANCY_I4', phase_ref: 'I4', domain_title: 'Multi-Tenant Facility Isolation & RBAC Policy Suite', owner_role: 'Security Architect', total_cases: 28, passed_cases: 28, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i5', facility_id: facilityId, domain_code: 'RCM_LIFECYCLE_I5', phase_ref: 'I5', domain_title: '837/835 EDI, Denials, Appeals & 6-Bucket AR Aging', owner_role: 'RCM Billing Lead', total_cases: 40, passed_cases: 40, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i6', facility_id: facilityId, domain_code: 'IMPORTS_INGESTION_I6', phase_ref: 'I6', domain_title: 'SIS/HST/CSV Connectors, Idempotency & Exception Replay', owner_role: 'Data Engineering', total_cases: 45, passed_cases: 45, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i7', facility_id: facilityId, domain_code: 'AI_GOVERNANCE_I7', phase_ref: 'I7', domain_title: 'AI Tool Permissions, Hallucination Guards & Approvals', owner_role: 'AI Safety Lead', total_cases: 30, passed_cases: 30, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i8', facility_id: facilityId, domain_code: 'SCHEDULER_OR_I8', phase_ref: 'I8', domain_title: 'CP-SAT Optimizer, OR Block Utilization & Release Cutoffs', owner_role: 'OR Operations QA', total_cases: 26, passed_cases: 26, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-i9', facility_id: facilityId, domain_code: 'PERFORMANCE_SLA_I9', phase_ref: 'I9', domain_title: 'API P95 <= 400ms & Large Portfolio Load Benchmarks', owner_role: 'SRE / Perf Lead', total_cases: 12, passed_cases: 12, failed_cases: 0, p0_open: 0, p1_open: 0 },
    { id: 'dom-ib', facility_id: facilityId, domain_code: 'SECURITY_HIPAA_IB', phase_ref: 'IB', domain_title: 'PHI Masking, Secret Redaction & SHA-256 Audit Seals', owner_role: 'Security Officer', total_cases: 14, passed_cases: 14, failed_cases: 0, p0_open: 0, p1_open: 0 }
  ].map(d => ({ ...d, ...evaluateDomainStatus(d, config), last_run_at: '2026-11-30T09:50:00.000Z' }));

  const testRuns = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'MQA-RUN-2026-1130-01',
      git_branch: 'qa-works',
      release_version: 'v1.18.0-rc1',
      suites_executed: 32,
      tests_passed: 335,
      tests_failed: 0,
      lint_errors: 0,
      build_passed: true,
      release_readiness: 'GO_READY',
      triggered_by: 'qa_lead@naplessurgery.com',
      sha256_run_seal: computeMqaProvenanceSeal({ run_code: 'MQA-RUN-2026-1130-01', tests_passed: 335 }),
      created_at: '2026-11-30T09:50:00.000Z'
    }
  ];

  const releaseBlockers = [
    {
      id: 'blk-1704',
      facility_id: facilityId,
      defect_code: 'BUG-1704',
      qa_domain_code: 'CODE_LINT_BUILD',
      severity: 'P1_HIGH',
      title: 'Surgeon Scorecard right-edge horizontal clipping at 1280px',
      reproduction_steps: 'Open Surgeon Scorecard on 1280px laptop with sidebar expanded.',
      defect_status: 'VERIFIED_FIXED',
      owner_email: 'frontend@naplessurgery.com',
      blocks_release: false,
      sha256_defect_seal: computeMqaProvenanceSeal({ defect_code: 'BUG-1704', status: 'VERIFIED_FIXED' }),
      created_at: '2026-11-27T11:36:00.000Z'
    },
    {
      id: 'blk-1701',
      facility_id: facilityId,
      defect_code: 'BUG-1701',
      qa_domain_code: 'CODE_LINT_BUILD',
      severity: 'P0_CRITICAL',
      title: 'Browser Vite crypto.createHash runtime error on Reporting Architecture',
      reproduction_steps: 'Open H0 Reporting Architecture in Chrome client bundle.',
      defect_status: 'VERIFIED_FIXED',
      owner_email: 'platform@naplessurgery.com',
      blocks_release: false,
      sha256_defect_seal: computeMqaProvenanceSeal({ defect_code: 'BUG-1701', status: 'VERIFIED_FIXED' }),
      created_at: '2026-11-27T08:10:00.000Z'
    }
  ];

  const environmentGates = [
    { id: 'env-dev', facility_id: facilityId, env_code: 'DEV_LOCAL', migration_version: '148_master_qa_plan', rls_enforced: true, secrets_masked: true, gate_result: 'PASS', last_verified_at: '2026-11-30T09:50:00.000Z' },
    { id: 'env-stg', facility_id: facilityId, env_code: 'STAGING_SUPABASE', migration_version: '148_master_qa_plan', rls_enforced: true, secrets_masked: true, gate_result: 'PASS', last_verified_at: '2026-11-30T09:50:00.000Z' },
    { id: 'env-uat', facility_id: facilityId, env_code: 'PREPROD_UAT', migration_version: '148_master_qa_plan', rls_enforced: true, secrets_masked: true, gate_result: 'PASS', last_verified_at: '2026-11-30T09:50:00.000Z' },
    { id: 'env-prd', facility_id: facilityId, env_code: 'PROD_LOCKED', migration_version: '147_board_package_report', rls_enforced: true, secrets_masked: true, gate_result: 'WARNING', last_verified_at: '2026-11-30T09:50:00.000Z' }
  ];

  const signoffs = [
    {
      id: 'msgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      certification_stage: 'QA_LEAD_VERIFIED',
      actor_email: 'qa_lead@naplessurgery.com',
      actor_role: 'QA Lead',
      notes: 'All 32 suites (335/335 tests), ESLint, and Vite production bundle verified clean with zero open P0/P1 blockers.',
      sha256_seal: computeMqaProvenanceSeal({ stage: 'QA_LEAD_VERIFIED', run_id: run1Id }),
      created_at: '2026-11-30T09:52:00.000Z'
    }
  ];

  return {
    config,
    domains,
    testRuns,
    releaseBlockers,
    environmentGates,
    signoffs
  };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

// ==============================================================================
// Read Accessors
// ==============================================================================
export async function getMqaConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateMqaConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const minPass = Number(updates.min_domain_pass_rate_pct ?? store.config.min_domain_pass_rate_pct);
  const maxP95 = Number(updates.max_api_p95_ms ?? store.config.max_api_p95_ms);

  if (!Number.isFinite(minPass) || minPass < 50 || minPass > 100) {
    throw new Error('ERR_MQA_INVALID_CONFIG: min_domain_pass_rate_pct must be between 50 and 100.');
  }
  if (!Number.isFinite(maxP95) || maxP95 < 50) {
    throw new Error('ERR_MQA_INVALID_CONFIG: max_api_p95_ms must be >= 50.');
  }

  store.config = {
    ...store.config,
    block_release_on_p0:
      updates.block_release_on_p0 !== undefined
        ? Boolean(updates.block_release_on_p0)
        : store.config.block_release_on_p0,
    block_release_on_p1:
      updates.block_release_on_p1 !== undefined
        ? Boolean(updates.block_release_on_p1)
        : store.config.block_release_on_p1,
    min_domain_pass_rate_pct: Number(minPass.toFixed(2)),
    min_rls_coverage_pct: Number(updates.min_rls_coverage_pct ?? store.config.min_rls_coverage_pct),
    max_api_p95_ms: maxP95,
    require_dual_qa_eng_signoff:
      updates.require_dual_qa_eng_signoff !== undefined
        ? Boolean(updates.require_dual_qa_eng_signoff)
        : store.config.require_dual_qa_eng_signoff,
    updated_at: new Date().toISOString()
  };

  return { ...store.config };
}

export async function getMqaTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.testRuns[0];
  const gateEval = evaluateReleaseGate(latest || {}, store.releaseBlockers, store.config);
  const domainsPassing = store.domains.filter(d => d.gate_status === 'PASS').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    git_branch: latest?.git_branch || 'qa-works',
    release_version: latest?.release_version || null,
    suites_executed: latest?.suites_executed ?? 0,
    tests_passed: latest?.tests_passed ?? 0,
    tests_failed: latest?.tests_failed ?? 0,
    pass_rate_pct: gateEval.pass_rate_pct,
    domains_total: store.domains.length,
    domains_passing: domainsPassing,
    open_blocker_count: gateEval.open_p0_count + gateEval.open_p1_count,
    release_readiness: gateEval.release_readiness,
    is_release_blocked: gateEval.is_release_blocked,
    sync_status: store.config.sync_status,
    health_status: store.config.health_status,
    latest_sync_seal: latest?.sha256_run_seal || null
  };
}

export async function getMqaDomains(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { gate_status: status } = options;
  return store.domains
    .filter(d => !status || status === 'ALL' || d.gate_status === status)
    .map(d => ({ ...d }));
}

export async function getMqaTestRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.testRuns.map(r => ({ ...r }));
}

export async function getMqaReleaseBlockers(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { severity, defect_status: status } = options;
  return store.releaseBlockers
    .filter(b => !severity || severity === 'ALL' || b.severity === severity)
    .filter(b => !status || status === 'ALL' || b.defect_status === status)
    .map(b => ({ ...b }));
}

export async function getMqaEnvironmentGates(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.environmentGates.map(e => ({ ...e }));
}

export async function getMqaSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  const targetRunId = runId || store.testRuns[0]?.id;
  return store.signoffs.filter(s => s.run_id === targetRunId).map(s => ({ ...s }));
}

// ==============================================================================
// Write / Mutation Endpoints
// ==============================================================================

/**
 * Executes a fresh Master QA Verification Suite Run across all active domains.
 */
export async function executeMasterQaRun(facilityInput, params = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();
  const runCode = params.run_code || `MQA-RUN-${Date.now()}`;
  const suitesExecuted = Number(params.suites_executed ?? 33);
  const totalPassed = Number(
    params.tests_passed ?? store.domains.reduce((s, d) => s + d.passed_cases, 0)
  );
  const totalFailed = Number(
    params.tests_failed ?? store.domains.reduce((s, d) => s + d.failed_cases, 0)
  );
  const lintErrors = Number(params.lint_errors ?? 0);
  const buildPassed = params.build_passed !== undefined ? Boolean(params.build_passed) : true;

  const gateEval = evaluateReleaseGate(
    { tests_passed: totalPassed, tests_failed: totalFailed, lint_errors: lintErrors, build_passed: buildPassed },
    store.releaseBlockers,
    store.config
  );

  const newRun = {
    id: `mqa-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    git_branch: params.git_branch || 'qa-works',
    release_version: params.release_version || 'v1.18.0-rc2',
    suites_executed: suitesExecuted,
    tests_passed: totalPassed,
    tests_failed: totalFailed,
    lint_errors: lintErrors,
    build_passed: buildPassed,
    release_readiness: gateEval.release_readiness,
    triggered_by: params.actor_email || 'qa_lead@naplessurgery.com',
    sha256_run_seal: computeMqaProvenanceSeal({ runCode, totalPassed, totalFailed, release_readiness: gateEval.release_readiness, now }),
    created_at: now
  };

  store.testRuns.unshift(newRun);
  return newRun;
}

/**
 * Logs a new QA defect / release blocker and recalculates latest run readiness.
 */
export async function logReleaseBlocker(facilityInput, payload = {}) {
  const store = ensureFacilityStore(facilityInput);
  const severity = payload.severity || 'P1_HIGH';
  if (!CANONICAL_DEFECT_SEVERITIES.includes(severity)) {
    throw new Error(`ERR_MQA_INVALID_SEVERITY: Unsupported severity "${severity}".`);
  }
  const title = String(payload.title || '').trim();
  if (title.length < 5) {
    throw new Error('ERR_MQA_NOTE_REQUIRED: Defect title must be at least 5 characters.');
  }

  const now = new Date().toISOString();
  const defectCode = payload.defect_code || `BUG-${Date.now().toString().slice(-4)}`;
  const blocksRelease =
    (severity === 'P0_CRITICAL' && store.config.block_release_on_p0) ||
    (severity === 'P1_HIGH' && store.config.block_release_on_p1);

  const blocker = {
    id: `blk-${Date.now()}`,
    facility_id: store.config.facility_id,
    defect_code: defectCode,
    qa_domain_code: payload.qa_domain_code || 'FINANCIAL_RECON_I2',
    severity,
    title,
    reproduction_steps: String(payload.reproduction_steps || 'Automated QA assertion detected failure.'),
    defect_status: 'OPEN',
    owner_email: payload.owner_email || 'eng_lead@naplessurgery.com',
    blocks_release: blocksRelease,
    sha256_defect_seal: computeMqaProvenanceSeal({ defectCode, severity, title, now }),
    created_at: now
  };

  store.releaseBlockers.unshift(blocker);

  if (store.testRuns[0]) {
    const gateEval = evaluateReleaseGate(store.testRuns[0], store.releaseBlockers, store.config);
    store.testRuns[0].release_readiness = gateEval.release_readiness;
  }

  return blocker;
}

/**
 * Marks a blocker defect as VERIFIED_FIXED (or WAIVED_BY_CTO) and refreshes release gate.
 */
export async function resolveReleaseBlocker(facilityInput, blockerId, payload = {}) {
  const store = ensureFacilityStore(facilityInput);
  const blocker = store.releaseBlockers.find(b => b.id === blockerId || b.defect_code === blockerId);
  if (!blocker) {
    throw new Error(`ERR_MQA_DEFECT_NOT_FOUND: Blocker "${blockerId}" not found.`);
  }

  const targetStatus = payload.defect_status || 'VERIFIED_FIXED';
  if (!CANONICAL_DEFECT_STATUSES.includes(targetStatus)) {
    throw new Error(`ERR_MQA_INVALID_STATUS: Unsupported defect_status "${targetStatus}".`);
  }

  blocker.defect_status = targetStatus;
  blocker.blocks_release = false;
  blocker.sha256_defect_seal = computeMqaProvenanceSeal({
    defect_code: blocker.defect_code,
    targetStatus,
    now: new Date().toISOString()
  });

  if (store.testRuns[0]) {
    const gateEval = evaluateReleaseGate(store.testRuns[0], store.releaseBlockers, store.config);
    store.testRuns[0].release_readiness = gateEval.release_readiness;
  }

  return { ...blocker };
}

/**
 * Advances sequential Release Certification (`QA_LEAD_VERIFIED -> ENG_LEAD_VERIFIED -> PROD_RELEASE_AUTHORIZED`),
 * blocking immediately if any open P0/P1 release blocker exists.
 */
export async function authorizeProductionRelease(facilityInput, runId, targetStage, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.testRuns.find(r => r.id === runId || r.run_code === runId);
  if (!run) {
    throw new Error(`ERR_MQA_RUN_NOT_FOUND: Verification run "${runId}" not found.`);
  }

  const gateEval = evaluateReleaseGate(run, store.releaseBlockers, store.config);
  if (gateEval.is_release_blocked) {
    throw new Error(
      `ERR_MQA_RELEASE_BLOCKED: ${gateEval.blocking_reasons.join(' ')}`
    );
  }

  const runSignoffs = store.signoffs.filter(s => s.run_id === run.id);
  const currentStage = runSignoffs[0]?.certification_stage || 'PENDING';
  const allowedNext = VALID_CERTIFICATION_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_MQA_INVALID_TRANSITION: Cannot advance certification ${currentStage} -> ${targetStage}.`
    );
  }

  const notes = String(options.notes || '').trim();
  if (notes.length < 5) {
    throw new Error('ERR_MQA_NOTE_REQUIRED: Release certification rationale must be at least 5 characters.');
  }

  const now = new Date().toISOString();
  const actorEmail = options.actor_email || (targetStage === 'ENG_LEAD_VERIFIED' ? 'eng_lead@naplessurgery.com' : 'release_mgr@naplessurgery.com');
  const actorRole = options.actor_role || (targetStage === 'ENG_LEAD_VERIFIED' ? 'Engineering Lead' : 'VP Release Governance');
  const seal = computeMqaProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now });

  const entry = {
    id: `msgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    certification_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: seal,
    created_at: now
  };

  store.signoffs.unshift(entry);
  return entry;
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_DEFECT_SEVERITIES,
  CANONICAL_DEFECT_STATUSES,
  VALID_CERTIFICATION_TRANSITIONS,
  normalizeFacilityId,
  computeMqaProvenanceSeal,
  maskMqaSecret,
  evaluateDomainStatus,
  evaluateReleaseGate,
  getMqaConfig,
  updateMqaConfig,
  getMqaTelemetry,
  getMqaDomains,
  getMqaTestRuns,
  getMqaReleaseBlockers,
  getMqaEnvironmentGates,
  getMqaSignoffs,
  executeMasterQaRun,
  logReleaseBlocker,
  resolveReleaseBlocker,
  authorizeProductionRelease
};
