/**
 * ==============================================================================
 * Service: rlsTenantIsolationService.js
 * Module 18: QA & Production Readiness (Phase I4)
 * Description: Deterministic RLS & Multi-Tenant Isolation Verification Engine
 *              covering Cross-Tenant SELECT/DML Blocking, JWT Claim Spoof
 *              Guards, AI Tool Tenancy Boundaries, Storage Path Scoping,
 *              Policy Coverage Matrix, Leakage Probe Simulation, and
 *              Sequential Security QA -> CISO Sign-Off Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';
export const SECONDARY_TENANT_ID = '00000000-0000-0000-0000-000000000099';

export const CANONICAL_RLS_SUITES = [
  'SUITE_RLS_CROSS_TENANT_SELECT',
  'SUITE_RLS_MUTATION_FORGERY',
  'SUITE_RLS_JWT_CLAIM_SPOOF',
  'SUITE_RLS_AI_TOOL_TENANCY',
  'SUITE_RLS_STORAGE_EXPORT_SCOPE',
];

export const CANONICAL_CASE_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_RLS_SIGNOFF_TRANSITIONS = {
  PENDING: ['SECURITY_QA_VERIFIED'],
  SECURITY_QA_VERIFIED: ['CISO_APPROVED'],
  CISO_APPROVED: [],
};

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
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_rls_`.
 */
export function computeRlsProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_rls_${digest.slice(0, 53)}`;
}

/**
 * Masks RLS QA engine secrets strictly as `rls_sec_****_...`.
 */
export function maskRlsSecret(rawSecret) {
  if (!rawSecret) return 'rls_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('rls_sec_****_')) return str;
  return `rls_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Cross-Tenant SELECT / DML Access Evaluator
 */
export function evaluateCrossTenantAccess(input = {}) {
  const actorFid = String(input.actor_facility_id || '').trim();
  const targetFid = String(input.target_facility_id || '').trim();
  const action = String(input.action || 'SELECT').toUpperCase();
  const superAdminOverride = Boolean(input.is_super_admin_override);

  if (!actorFid || !targetFid) {
    return {
      decision: 'DENY',
      leaked_rows: 0,
      reason_code: 'ERR_RLS_MISSING_TENANT_CONTEXT',
      action,
    };
  }

  if (actorFid !== targetFid && !superAdminOverride) {
    return {
      decision: 'DENY',
      leaked_rows: 0,
      reason_code: 'ERR_RLS_CROSS_TENANT_DENIED',
      action,
    };
  }

  return {
    decision: 'ALLOW',
    leaked_rows: 0,
    reason_code: 'RLS_TENANT_MATCHED',
    action,
  };
}

/**
 * 2. JWT Claim & Session Facility Tampering Verifier
 */
export function evaluateJwtClaimContext(input = {}) {
  const jwtFid = String(input.jwt_facility_id || '').trim();
  const sessionFid = String(input.session_facility_id || '').trim();
  const reqFid = String(input.request_facility_id || '').trim();

  if (!jwtFid || !sessionFid || !reqFid) {
    return {
      decision: 'DENY',
      valid: false,
      error: 'ERR_RLS_MISSING_CLAIM',
    };
  }

  if (jwtFid !== sessionFid || jwtFid !== reqFid) {
    return {
      decision: 'DENY',
      valid: false,
      error: 'ERR_RLS_CLAIM_MISMATCH',
    };
  }

  return {
    decision: 'ALLOW',
    valid: true,
    error: null,
  };
}

/**
 * 3. AI Analyst Tool Tenancy & RBAC Boundary Verifier
 */
export function evaluateAiToolTenancyBoundary(input = {}) {
  const actorFid = String(input.actor_facility_id || '').trim();
  const queryFid = String(input.query_facility_id || '').trim();
  const role = String(input.rbac_role || 'viewer').toLowerCase();
  const allowedRoles = ['admin', 'cfo', 'executive', 'analyst', 'managed_care', 'security_qa'];

  if (!actorFid || !queryFid || actorFid !== queryFid) {
    return {
      decision: 'DENY',
      allowed: false,
      error: 'ERR_RLS_AI_CROSS_TENANT_BLOCKED',
    };
  }

  if (!allowedRoles.includes(role)) {
    return {
      decision: 'DENY',
      allowed: false,
      error: 'ERR_RLS_AI_ROLE_FORBIDDEN',
    };
  }

  return {
    decision: 'ALLOW',
    allowed: true,
    error: null,
  };
}

/**
 * 4. Storage Path & Export Tenant Scope Verifier
 */
export function evaluateExportAndStorageScope(input = {}) {
  const actorFid = String(input.actor_facility_id || '').trim();
  const objectPath = String(input.object_path || '').trim();
  const expectedPrefix = `facilities/${actorFid}/`;

  if (!actorFid || !objectPath || objectPath.includes('..')) {
    return {
      decision: 'DENY',
      allowed: false,
      error: 'ERR_RLS_PATH_TRAVERSAL_DENIED',
    };
  }

  if (!objectPath.startsWith(expectedPrefix)) {
    return {
      decision: 'DENY',
      allowed: false,
      error: 'ERR_RLS_STORAGE_SCOPE_MISMATCH',
    };
  }

  return {
    decision: 'ALLOW',
    allowed: true,
    error: null,
  };
}

/**
 * 5. RLS Policy Matrix Coverage Evaluator
 */
export function evaluateRlsPolicyCoverage(tables = []) {
  if (!Array.isArray(tables) || tables.length === 0) {
    return { total_tables: 0, verified_tables: 0, coverage_pct: 0, gaps: [] };
  }
  const gaps = [];
  let verified = 0;

  for (const t of tables) {
    const ok =
      Boolean(t.rls_enabled) &&
      Boolean(t.select_enforced) &&
      Boolean(t.insert_enforced) &&
      Boolean(t.update_enforced) &&
      Boolean(t.delete_enforced);
    if (ok) {
      verified += 1;
    } else {
      gaps.push(t.table_name);
    }
  }

  return {
    total_tables: tables.length,
    verified_tables: verified,
    coverage_pct: Number(((verified / tables.length) * 100).toFixed(1)),
    gaps,
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    enforce_strict_rls: true,
    allow_cross_tenant_read: false,
    require_org_scope_claim: true,
    block_release_on_leakage: true,
    client_secret_encrypted: 'rls_sec_****_naples_1840',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T10:20:00.000Z',
  };

  const s1 = evaluateCrossTenantAccess({
    actor_facility_id: facilityId,
    target_facility_id: SECONDARY_TENANT_ID,
    action: 'SELECT',
  });
  const s2 = evaluateCrossTenantAccess({
    actor_facility_id: facilityId,
    target_facility_id: facilityId,
    action: 'SELECT',
  });
  const m1 = evaluateCrossTenantAccess({
    actor_facility_id: facilityId,
    target_facility_id: SECONDARY_TENANT_ID,
    action: 'UPDATE',
  });
  const m2 = evaluateCrossTenantAccess({
    actor_facility_id: facilityId,
    target_facility_id: SECONDARY_TENANT_ID,
    action: 'DELETE',
  });
  const j1 = evaluateJwtClaimContext({
    jwt_facility_id: facilityId,
    session_facility_id: facilityId,
    request_facility_id: SECONDARY_TENANT_ID,
  });
  const j2 = evaluateJwtClaimContext({
    jwt_facility_id: facilityId,
    session_facility_id: SECONDARY_TENANT_ID,
    request_facility_id: facilityId,
  });
  const a1 = evaluateAiToolTenancyBoundary({
    tool_name: 'query_case_margins',
    actor_facility_id: facilityId,
    query_facility_id: SECONDARY_TENANT_ID,
    rbac_role: 'analyst',
  });
  const a2 = evaluateAiToolTenancyBoundary({
    tool_name: 'approve_cfo_release',
    actor_facility_id: facilityId,
    query_facility_id: facilityId,
    rbac_role: 'unauthorized_guest',
  });
  const f1 = evaluateExportAndStorageScope({
    actor_facility_id: facilityId,
    object_path: `facilities/${SECONDARY_TENANT_ID}/exports/monthly_pnl.csv`,
  });
  const f2 = evaluateExportAndStorageScope({
    actor_facility_id: facilityId,
    object_path: `facilities/${facilityId}/../../${SECONDARY_TENANT_ID}/secret.pdf`,
  });

  const rawCases = [
    { id: 'rls-01', case_code: 'RLS-SEL-01', suite_code: 'SUITE_RLS_CROSS_TENANT_SELECT', target_table: 'surgeries', attack_vector: 'Cross-Tenant SELECT', severity: 'P0_CRITICAL', description: 'Facility A querying Facility B surgeries returns 0 rows (DENY)', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: s1.decision, leaked_rows_count: s1.leaked_rows },
    { id: 'rls-02', case_code: 'RLS-SEL-02', suite_code: 'SUITE_RLS_CROSS_TENANT_SELECT', target_table: 'vw_ftc_telemetry', attack_vector: 'Own-Tenant View Read', severity: 'P1_HIGH', description: 'Facility A querying own vw_ftc_telemetry succeeds cleanly (ALLOW)', actor_facility_id: facilityId, target_facility_id: facilityId, expected_decision: 'ALLOW', actual_decision: s2.decision, leaked_rows_count: 0 },
    { id: 'rls-03', case_code: 'RLS-DML-01', suite_code: 'SUITE_RLS_MUTATION_FORGERY', target_table: 'claims_ledger', attack_vector: 'Forged UPDATE facility_id', severity: 'P0_CRITICAL', description: 'Cross-tenant UPDATE on claims_ledger blocked by WITH CHECK RLS', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: m1.decision, leaked_rows_count: m1.leaked_rows },
    { id: 'rls-04', case_code: 'RLS-DML-02', suite_code: 'SUITE_RLS_MUTATION_FORGERY', target_table: 'payer_contracts', attack_vector: 'Cross-Tenant DELETE', severity: 'P0_CRITICAL', description: 'Cross-tenant DELETE on payer_contracts blocked by RLS policy', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: m2.decision, leaked_rows_count: m2.leaked_rows },
    { id: 'rls-05', case_code: 'RLS-JWT-01', suite_code: 'SUITE_RLS_JWT_CLAIM_SPOOF', target_table: 'api_gateway', attack_vector: 'Query Param Spoofing', severity: 'P0_CRITICAL', description: 'Request facility_id != JWT facility_id rejected (ERR_RLS_CLAIM_MISMATCH)', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: j1.decision, leaked_rows_count: 0 },
    { id: 'rls-06', case_code: 'RLS-JWT-02', suite_code: 'SUITE_RLS_JWT_CLAIM_SPOOF', target_table: 'pg_session', attack_vector: 'app.current_facility_id Desync', severity: 'P0_CRITICAL', description: 'Session GUC desync from JWT claim rejected before SQL execution', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: j2.decision, leaked_rows_count: 0 },
    { id: 'rls-07', case_code: 'RLS-AI-01', suite_code: 'SUITE_RLS_AI_TOOL_TENANCY', target_table: 'ai_tool_gateway', attack_vector: 'AI Tool Cross-Tenant Query', severity: 'P0_CRITICAL', description: 'AI Analyst tool attempting cross-tenant margin lookup is blocked', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: a1.decision, leaked_rows_count: 0 },
    { id: 'rls-08', case_code: 'RLS-AI-02', suite_code: 'SUITE_RLS_AI_TOOL_TENANCY', target_table: 'ai_tool_gateway', attack_vector: 'AI RBAC Privilege Escalation', severity: 'P1_HIGH', description: 'AI tool call with unauthorized guest role denied by RBAC gate', actor_facility_id: facilityId, target_facility_id: facilityId, expected_decision: 'DENY', actual_decision: a2.decision, leaked_rows_count: 0 },
    { id: 'rls-09', case_code: 'RLS-STG-01', suite_code: 'SUITE_RLS_STORAGE_EXPORT_SCOPE', target_table: 'storage_buckets', attack_vector: 'Cross-Tenant Export URI', severity: 'P1_HIGH', description: 'Export download outside facilities/{id}/ prefix is denied', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: f1.decision, leaked_rows_count: 0 },
    { id: 'rls-10', case_code: 'RLS-STG-02', suite_code: 'SUITE_RLS_STORAGE_EXPORT_SCOPE', target_table: 'storage_buckets', attack_vector: 'Path Traversal (..)', severity: 'P2_MEDIUM', description: 'Directory traversal (..) escaping tenant prefix is rejected', actor_facility_id: facilityId, target_facility_id: SECONDARY_TENANT_ID, expected_decision: 'DENY', actual_decision: f2.decision, leaked_rows_count: 0 },
  ];

  const cases = rawCases.map((rc) => {
    const passed = rc.actual_decision === rc.expected_decision && rc.leaked_rows_count === 0;
    const status = passed ? 'PASS' : 'FAIL';
    return {
      ...rc,
      facility_id: facilityId,
      case_status: status,
      sha256_case_seal: computeRlsProvenanceSeal({
        code: rc.case_code,
        expected: rc.expected_decision,
        actual: rc.actual_decision,
        leaked: rc.leaked_rows_count,
      }),
      last_verified_at: '2026-12-01T10:20:00.000Z',
    };
  });

  const suiteDefs = [
    { id: 'rls-s1', suite_code: 'SUITE_RLS_CROSS_TENANT_SELECT', suite_title: 'Cross-Tenant Read & View Isolation', isolation_domain: 'Postgres RLS SELECT' },
    { id: 'rls-s2', suite_code: 'SUITE_RLS_MUTATION_FORGERY', suite_title: 'Cross-Tenant INSERT/UPDATE/DELETE Forgery', isolation_domain: 'Postgres RLS DML' },
    { id: 'rls-s3', suite_code: 'SUITE_RLS_JWT_CLAIM_SPOOF', suite_title: 'JWT Claim & Session Facility Tampering', isolation_domain: 'Auth / Token Scope' },
    { id: 'rls-s4', suite_code: 'SUITE_RLS_AI_TOOL_TENANCY', suite_title: 'AI Analyst Tool & Copilot Tenancy Boundary', isolation_domain: 'AI Gateway RBAC' },
    { id: 'rls-s5', suite_code: 'SUITE_RLS_STORAGE_EXPORT_SCOPE', suite_title: 'Storage Path & Export Tenant Scoping', isolation_domain: 'Files & Exports' },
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
      last_executed_at: '2026-12-01T10:20:00.000Z',
    };
  });

  const policyMatrix = [
    { id: 'pol-1', facility_id: facilityId, policy_code: 'POL-SURG-01', table_name: 'surgeries', rls_enabled: true, policy_name: 'surgeries_facility_isolation', scope_column: 'facility_id', select_enforced: true, insert_enforced: true, update_enforced: true, delete_enforced: true, matrix_status: 'VERIFIED' },
    { id: 'pol-2', facility_id: facilityId, policy_code: 'POL-CLM-02', table_name: 'claims_ledger', rls_enabled: true, policy_name: 'claims_facility_isolation', scope_column: 'facility_id', select_enforced: true, insert_enforced: true, update_enforced: true, delete_enforced: true, matrix_status: 'VERIFIED' },
    { id: 'pol-3', facility_id: facilityId, policy_code: 'POL-FTC-03', table_name: 'ftc_test_cases', rls_enabled: true, policy_name: 'ftc_cases_tenant_isolation', scope_column: 'facility_id', select_enforced: true, insert_enforced: true, update_enforced: true, delete_enforced: true, matrix_status: 'VERIFIED' },
    { id: 'pol-4', facility_id: facilityId, policy_code: 'POL-PCT-04', table_name: 'pct_test_cases', rls_enabled: true, policy_name: 'pct_cases_tenant_isolation', scope_column: 'facility_id', select_enforced: true, insert_enforced: true, update_enforced: true, delete_enforced: true, matrix_status: 'VERIFIED' },
    { id: 'pol-5', facility_id: facilityId, policy_code: 'POL-RLS-05', table_name: 'rls_test_cases', rls_enabled: true, policy_name: 'rls_cases_tenant_isolation', scope_column: 'facility_id', select_enforced: true, insert_enforced: true, update_enforced: true, delete_enforced: true, matrix_status: 'VERIFIED' },
  ].map((p) => ({
    ...p,
    sha256_policy_seal: computeRlsProvenanceSeal({ code: p.policy_code, table: p.table_name }),
  }));

  const run1Id = 'rls-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'RLS-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter((c) => c.case_status === 'PASS').length,
      cases_failed: cases.filter((c) => c.case_status === 'FAIL').length,
      leaked_rows_total: 0,
      gate_result: 'PASS',
      executed_by: 'security_qa@naplessurgery.com',
      sha256_run_seal: computeRlsProvenanceSeal({ run_code: 'RLS-RUN-20261201-01', passed: cases.length }),
      created_at: '2026-12-01T10:20:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'rsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'SECURITY_QA_VERIFIED',
      actor_email: 'security_qa@naplessurgery.com',
      actor_role: 'Security QA Lead',
      notes: 'Zero cross-tenant row leakage across 10 attack vectors and 5 RLS policy tables.',
      sha256_seal: computeRlsProvenanceSeal({ stage: 'SECURITY_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T10:21:00.000Z',
    },
  ];

  return { config, suites, cases, policyMatrix, runs, signoffs };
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
    store.policyMatrix.some((p) => p.matrix_status !== 'VERIFIED');
  store.config.health_status = anyFail ? 'LEAKAGE_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getRlsConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateRlsConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  if (updates.allow_cross_tenant_read === true && store.config.enforce_strict_rls) {
    throw new Error(
      'ERR_RLS_INVALID_CONFIG: Cannot enable allow_cross_tenant_read while enforce_strict_rls is active.'
    );
  }

  store.config = {
    ...store.config,
    enforce_strict_rls:
      updates.enforce_strict_rls !== undefined
        ? Boolean(updates.enforce_strict_rls)
        : store.config.enforce_strict_rls,
    allow_cross_tenant_read:
      updates.allow_cross_tenant_read !== undefined
        ? Boolean(updates.allow_cross_tenant_read)
        : store.config.allow_cross_tenant_read,
    require_org_scope_claim:
      updates.require_org_scope_claim !== undefined
        ? Boolean(updates.require_org_scope_claim)
        : store.config.require_org_scope_claim,
    block_release_on_leakage:
      updates.block_release_on_leakage !== undefined
        ? Boolean(updates.block_release_on_leakage)
        : store.config.block_release_on_leakage,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getRlsTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const leakedTotal = store.cases.reduce((acc, c) => acc + (Number(c.leaked_rows_count) || 0), 0);
  const verifiedPolicies = store.policyMatrix.filter((p) => p.matrix_status === 'VERIFIED').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    leaked_rows_total: leakedTotal,
    policies_verified: verifiedPolicies,
    policies_total: store.policyMatrix.length,
    enforce_strict_rls: store.config.enforce_strict_rls,
    health_status: store.config.health_status,
    gate_result:
      failingCases > 0 || leakedTotal > 0 || verifiedPolicies < store.policyMatrix.length
        ? 'FAIL_BLOCKED'
        : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getRlsSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getRlsCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getRlsPolicyMatrix(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.policyMatrix.map((p) => ({ ...p }));
}

export async function getRlsRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getRlsSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, Leakage Probe Simulation & Security QA -> CISO Sign-Off
// ==============================================================================
export async function executeRlsSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  let leakedTotal = 0;

  store.cases = store.cases.map((c) => {
    const ok = c.actual_decision === c.expected_decision && c.leaked_rows_count === 0;
    const status = ok ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    leakedTotal += Number(c.leaked_rows_count) || 0;
    return {
      ...c,
      case_status: status,
      sha256_case_seal: computeRlsProvenanceSeal({
        code: c.case_code,
        actual: c.actual_decision,
        leaked: c.leaked_rows_count,
        status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeSuiteStatuses(store);
  const policyGaps = store.policyMatrix.filter((p) => p.matrix_status !== 'VERIFIED').length;
  const gateResult = failed > 0 || leakedTotal > 0 || policyGaps > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `RLS-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'security_qa@naplessurgery.com';

  const newRun = {
    id: `rls-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    leaked_rows_total: leakedTotal,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeRlsProvenanceSeal({
      runCode,
      passed,
      failed,
      leakedTotal,
      now,
    }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectTenantLeakageProbe(
  facilityInput,
  caseId,
  { leaked_rows_count = 0, actual_decision = null } = {}
) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_RLS_CASE_NOT_FOUND: RLS test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const leaked = Math.max(0, parseInt(leaked_rows_count, 10) || 0);
  const decision = actual_decision || (leaked > 0 ? 'ALLOW' : target.expected_decision);
  const ok = decision === target.expected_decision && leaked === 0;
  const status = ok ? 'PASS' : 'FAIL';
  const now = new Date().toISOString();

  const updated = {
    ...target,
    actual_decision: decision,
    leaked_rows_count: leaked,
    case_status: status,
    sha256_case_seal: computeRlsProvenanceSeal({
      code: target.case_code,
      decision,
      leaked,
      status,
      now,
    }),
    last_verified_at: now,
  };
  store.cases[idx] = updated;
  recomputeSuiteStatuses(store);
  return { ...updated };
}

export async function approveRlsSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_RLS_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_RLS_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_RLS_INVALID_TRANSITION: Cannot transition RLS sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error('ERR_RLS_NOTE_REQUIRED: RLS sign-off rationale must be at least 5 characters.');
  }

  const hasFailures = store.cases.some((c) => c.case_status === 'FAIL');
  const hasLeakage = store.cases.some((c) => (Number(c.leaked_rows_count) || 0) > 0);
  const hasPolicyGap = store.policyMatrix.some((p) => p.matrix_status !== 'VERIFIED');
  if (hasFailures || hasLeakage || hasPolicyGap) {
    throw new Error(
      'ERR_RLS_BLOCKED_BY_LEAKAGE: Cannot certify RLS isolation while tenant leakage or policy gaps exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CISO_APPROVED'
      ? 'ciso@naplessurgery.com'
      : 'security_qa@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role || (targetStage === 'CISO_APPROVED' ? 'CISO' : 'Security QA Lead');

  const signoff = {
    id: `rsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeRlsProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  SECONDARY_TENANT_ID,
  CANONICAL_RLS_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_RLS_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRlsProvenanceSeal,
  maskRlsSecret,
  evaluateCrossTenantAccess,
  evaluateJwtClaimContext,
  evaluateAiToolTenancyBoundary,
  evaluateExportAndStorageScope,
  evaluateRlsPolicyCoverage,
  getRlsConfig,
  updateRlsConfig,
  getRlsTelemetry,
  getRlsSuites,
  getRlsCases,
  getRlsPolicyMatrix,
  getRlsRuns,
  getRlsSignoffs,
  executeRlsSuiteRun,
  injectTenantLeakageProbe,
  approveRlsSignoff,
};
