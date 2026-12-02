/**
 * ==============================================================================
 * Service: releaseChecklistService.js
 * Module 18: QA & Production Readiness (Phase IC)
 * Description: Deterministic Production Release Checklist & Go-Live Gating
 *              Engine aggregating Build/Lint/Test, Migrations/RLS, Financial/
 *              RCM/AI, Performance/UAT/Security, and Rollback Runbook gates
 *              with sequential Release Manager -> Production Go-Live Sign-Off.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_REL_DOMAINS = [
  'GATE_BUILD_LINT_TESTS',
  'GATE_DB_MIGRATIONS_RLS',
  'GATE_FINANCIAL_RCM_AI',
  'GATE_PERF_UAT_SECURITY',
  'GATE_ROLLBACK_RUNBOOK',
];

export const CANONICAL_REL_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_REL_SIGNOFF_TRANSITIONS = {
  PENDING: ['RELEASE_MANAGER_VERIFIED'],
  RELEASE_MANAGER_VERIFIED: ['PRODUCTION_GO_LIVE_APPROVED'],
  PRODUCTION_GO_LIVE_APPROVED: [],
};

function round2(val) {
  return Number((Number(val) || 0).toFixed(2));
}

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

export function computeRelProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_rel_${digest.slice(0, 53)}`;
}

export function maskRelSecret(rawSecret) {
  if (!rawSecret) return 'rel_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('rel_sec_****_')) return str;
  return `rel_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Build, Lint & Automated Test Pass-Rate Gate
 */
export function evaluateBuildLintTestGate(input = {}) {
  const buildOk = Boolean(input.build_ok);
  const lintErrors = Number(input.lint_errors ?? 0);
  const passRate = round2(input.test_pass_rate_pct ?? 0);
  const minPassRate = round2(input.min_pass_rate_pct ?? 100);
  const passed = buildOk && lintErrors === 0 && passRate >= minPassRate;
  return {
    build_ok: buildOk,
    lint_errors: lintErrors,
    test_pass_rate_pct: passRate,
    passed,
    outcome: passed ? 'BUILD_LINT_TESTS_OK' : 'ERR_REL_BUILD_TEST_FAILED',
  };
}

/**
 * 2. Database Migration & Rollback Pairing + RLS Gate
 */
export function evaluateMigrationRollbackGate(input = {}) {
  const upCount = Number(input.up_migrations_count ?? 0);
  const downCount = Number(input.down_migrations_count ?? 0);
  const rlsVerified = Boolean(input.rls_verified);
  const passed = upCount > 0 && downCount === upCount && rlsVerified;
  return {
    up_migrations_count: upCount,
    down_migrations_count: downCount,
    rls_verified: rlsVerified,
    passed,
    outcome: passed ? 'MIGRATIONS_RLS_READY' : 'ERR_REL_MIGRATION_OR_RLS_GAP',
  };
}

/**
 * 3. Upstream Phase 18 Sign-Off Matrix Gate (I0..IB)
 */
export function evaluatePhase18SignoffMatrix(input = {}) {
  const signed = new Set(Array.isArray(input.signed_phases) ? input.signed_phases : []);
  const required = Array.isArray(input.required_phases) ? input.required_phases : [];
  const missing = required.filter((p) => !signed.has(p));
  const passed = required.length > 0 && missing.length === 0;
  return {
    missing_phases: missing,
    passed,
    outcome: passed ? 'PHASE18_GATES_SIGNED' : 'ERR_REL_UPSTREAM_GATE_MISSING',
  };
}

/**
 * 4. Rollback SLA & Cutover Runbook Readiness Gate
 */
export function evaluateRollbackReadiness(input = {}) {
  const windowMin = Number(input.rollback_window_min ?? 0);
  const maxWindowMin = Number(input.max_window_min ?? 15);
  const runbookVerified = Boolean(input.runbook_verified);
  const passed = runbookVerified && windowMin > 0 && windowMin <= maxWindowMin;
  return {
    rollback_window_min: windowMin,
    runbook_verified: runbookVerified,
    passed,
    outcome: passed ? 'ROLLBACK_READY' : 'ERR_REL_ROLLBACK_UNREADY',
  };
}

/**
 * 5. Final Production Go-Live Readiness Gate
 */
export function evaluateReleaseGoLiveGate(input = {}) {
  const openP0 = Number(input.open_p0 ?? 0);
  const openP1 = Number(input.open_p1 ?? 0);
  const allItemsPass = Boolean(input.all_items_pass);
  const allGatesSigned = Boolean(input.all_gates_signed);
  const ready = openP0 === 0 && openP1 === 0 && allItemsPass && allGatesSigned;
  return {
    ready,
    outcome: ready ? 'RELEASE_GO_LIVE_READY' : 'ERR_REL_GO_LIVE_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `rel-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    require_zero_p0_p1: true,
    require_all_phase18_gates: true,
    rollback_window_minutes: 15,
    min_test_pass_rate_pct: 100,
    rel_secret_masked: maskRelSecret('rel_prod_deploy_8a1d'),
    health_status: 'READY',
    updated_at: '2026-12-02T09:40:00.000Z',
  };

  const itemDefs = [
    {
      id: 'rel-itm-1',
      item_code: 'REL-BLD-01',
      domain_code: 'GATE_BUILD_LINT_TESTS',
      item_title: 'Vite Production Bundle & Zero-Error ESLint Verification',
      upstream_phase: 'CI/CD Pipeline',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'npm run build succeeds & npx eslint reports 0 errors',
      verification_evidence: 'vite build clean (3325+ modules); eslint 0 errors',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-2',
      item_code: 'REL-BLD-02',
      domain_code: 'GATE_BUILD_LINT_TESTS',
      item_title: '100% Automated QA Suite Pass Rate (Phase I0-IC)',
      upstream_phase: 'Phase I0-IC',
      severity: 'P0_CRITICAL',
      acceptance_criterion: '100% pass rate across all Phase 18 node --test suites',
      verification_evidence: 'All 13 Phase 18 test suites (156 tests) green',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-3',
      item_code: 'REL-DBM-01',
      domain_code: 'GATE_DB_MIGRATIONS_RLS',
      item_title: 'Supabase Migration Up/Down Parity (150-162)',
      upstream_phase: 'Phase I0-IC SQL',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'Every Phase 18 up migration has an idempotent _down.sql',
      verification_evidence: '13/13 paired up/down migrations verified',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-4',
      item_code: 'REL-DBM-02',
      domain_code: 'GATE_DB_MIGRATIONS_RLS',
      item_title: 'Multi-Tenant RLS & Facility Isolation Sign-Off (I4)',
      upstream_phase: 'Phase I4',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'app.current_facility_id RLS enabled on all tenant tables',
      verification_evidence: 'Zero cross-tenant leakage in RLS policy matrix',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-5',
      item_code: 'REL-FIN-01',
      domain_code: 'GATE_FINANCIAL_RCM_AI',
      item_title: 'Financial Formulas, Payer Contracts & RCM Ledger Sign-Offs',
      upstream_phase: 'Phase I2, I3, I5',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'Gross-to-Net, MPPR/J8 & A/R roll-forward reconcile to $0.00',
      verification_evidence: 'CFO & Rev Cycle VP sign-off seals recorded',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-6',
      item_code: 'REL-FIN-02',
      domain_code: 'GATE_FINANCIAL_RCM_AI',
      item_title: 'Import Ingestion, AI Safety & CP-SAT Optimizer Gates',
      upstream_phase: 'Phase I6, I7, I8',
      severity: 'P1_HIGH',
      acceptance_criterion: 'Zero AI hallucinations; CP-SAT zero OR/surgeon conflicts',
      verification_evidence: 'CAIO & Medical Director sign-off seals recorded',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-7',
      item_code: 'REL-SEC-01',
      domain_code: 'GATE_PERF_UAT_SECURITY',
      item_title: 'Performance SLA (I9) & 7-Persona UAT Sign-Off (IA)',
      upstream_phase: 'Phase I9, IA',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'p95 <= 250ms; 7/7 ASC personas signed with 0 open P0/P1',
      verification_evidence: 'SRE Lead & Executive Sponsor sign-offs verified',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-8',
      item_code: 'REL-SEC-02',
      domain_code: 'GATE_PERF_UAT_SECURITY',
      item_title: 'SAST, DAST, SCA, Pentest & CISO Security Certification (IB)',
      upstream_phase: 'Phase IB',
      severity: 'P0_CRITICAL',
      acceptance_criterion: '0 open Critical/High CVEs or pentest findings',
      verification_evidence: 'CISO Go-Live seal recorded with 0 open vulns',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-9',
      item_code: 'REL-RUN-01',
      domain_code: 'GATE_ROLLBACK_RUNBOOK',
      item_title: '15-Minute Rollback Drill & Blue/Green Cutover Runbook',
      upstream_phase: 'Release Ops',
      severity: 'P0_CRITICAL',
      acceptance_criterion: 'Rollback drill completes <= 15 minutes with data intact',
      verification_evidence: 'Staging rollback completed in 6m 40s',
      item_status: 'PASS',
    },
    {
      id: 'rel-itm-10',
      item_code: 'REL-RUN-02',
      domain_code: 'GATE_ROLLBACK_RUNBOOK',
      item_title: 'Production Monitoring Alerts, On-Call Rotation & Audit Logging',
      upstream_phase: 'SRE Ops',
      severity: 'P1_HIGH',
      acceptance_criterion: 'Error-rate, latency & RLS alert hooks active in prod',
      verification_evidence: 'PagerDuty & telemetry dashboards verified',
      item_status: 'PASS',
    },
  ];

  const items = itemDefs.map((id) => ({
    ...id,
    facility_id: facilityId,
    sha256_item_seal: computeRelProvenanceSeal({
      code: id.item_code,
      domain: id.domain_code,
      status: id.item_status,
    }),
    last_verified_at: '2026-12-02T09:40:00.000Z',
  }));

  const domainMeta = [
    { id: 'rel-dom-1', domain_code: 'GATE_BUILD_LINT_TESTS', domain_name: 'Build, Lint & Tests', owner_role: 'Release Engineer' },
    { id: 'rel-dom-2', domain_code: 'GATE_DB_MIGRATIONS_RLS', domain_name: 'DB Migrations & RLS', owner_role: 'Database Architect' },
    { id: 'rel-dom-3', domain_code: 'GATE_FINANCIAL_RCM_AI', domain_name: 'Financial, RCM & AI Gates', owner_role: 'CFO / CAIO' },
    { id: 'rel-dom-4', domain_code: 'GATE_PERF_UAT_SECURITY', domain_name: 'Perf, UAT & CISO Security', owner_role: 'SRE / CISO' },
    { id: 'rel-dom-5', domain_code: 'GATE_ROLLBACK_RUNBOOK', domain_name: 'Rollback & Cutover Runbook', owner_role: 'Release Manager' },
  ];

  const domains = domainMeta.map((dm) => {
    const dc = items.filter((i) => i.domain_code === dm.domain_code);
    const passed = dc.filter((i) => i.item_status === 'PASS').length;
    const failed = dc.filter((i) => i.item_status === 'FAIL').length;
    return {
      ...dm,
      facility_id: facilityId,
      total_items: dc.length,
      passed_items: passed,
      failed_items: failed,
      gate_status: failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_verified_at: '2026-12-02T09:40:00.000Z',
    };
  });

  const blockers = [
    {
      id: 'rel-blk-1',
      facility_id: facilityId,
      blocker_code: 'REL-BLK-001',
      domain_code: 'GATE_ROLLBACK_RUNBOOK',
      item_code: 'REL-RUN-01',
      severity: 'P1_HIGH',
      blocker_status: 'RESOLVED',
      summary: 'Verified staging DB rollback script timing (6m 40s <= 15m target window).',
      reported_by: 'release_mgr@naplessurgery.com',
      sha256_blocker_seal: computeRelProvenanceSeal({ code: 'REL-BLK-001', status: 'RESOLVED' }),
      created_at: '2026-12-02T08:00:00.000Z',
      resolved_at: '2026-12-02T08:30:00.000Z',
    },
  ];

  const run1Id = 'rel-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'REL-RUN-20261202-01',
      release_version: 'v1.18.0-rc1',
      items_checked: items.length,
      items_passed: items.length,
      items_failed: 0,
      open_p0_p1_blockers: 0,
      gate_result: 'PASS',
      executed_by: 'release_mgr@naplessurgery.com',
      sha256_run_seal: computeRelProvenanceSeal({ run_code: 'REL-RUN-20261202-01', passed: 10 }),
      created_at: '2026-12-02T09:40:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'relsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'RELEASE_MANAGER_VERIFIED',
      actor_email: 'release_mgr@naplessurgery.com',
      actor_role: 'Release Manager',
      notes: 'All 5 release gate domains (10/10 checklist items) verified green for v1.18.0-rc1.',
      sha256_seal: computeRelProvenanceSeal({ stage: 'RELEASE_MANAGER_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T09:41:00.000Z',
    },
  ];

  return { config, domains, items, blockers, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeDomains(store) {
  store.domains = store.domains.map((d) => {
    const dc = store.items.filter((i) => i.domain_code === d.domain_code);
    const passed = dc.filter((i) => i.item_status === 'PASS').length;
    const failed = dc.filter((i) => i.item_status === 'FAIL').length;
    return {
      ...d,
      total_items: dc.length,
      passed_items: passed,
      failed_items: failed,
      gate_status: dc.length === 0 ? 'PENDING' : failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
    };
  });

  const anyFail = store.items.some((i) => i.item_status === 'FAIL');
  const openBlocker = store.blockers.some(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  );
  store.config.health_status = anyFail || openBlocker ? 'HOLD' : 'READY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getRelConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateRelConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const windowMin = Number(updates.rollback_window_minutes ?? store.config.rollback_window_minutes);
  const minPass = Number(updates.min_test_pass_rate_pct ?? store.config.min_test_pass_rate_pct);

  if (windowMin < 5 || windowMin > 120 || minPass <= 0 || minPass > 100) {
    throw new Error('ERR_REL_INVALID_CONFIG: Rollback window must be 5..120m and pass rate 1..100%.');
  }

  store.config = {
    ...store.config,
    rollback_window_minutes: Math.round(windowMin),
    min_test_pass_rate_pct: round2(minPass),
    require_zero_p0_p1:
      updates.require_zero_p0_p1 !== undefined
        ? Boolean(updates.require_zero_p0_p1)
        : store.config.require_zero_p0_p1,
    require_all_phase18_gates:
      updates.require_all_phase18_gates !== undefined
        ? Boolean(updates.require_all_phase18_gates)
        : store.config.require_all_phase18_gates,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getRelTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passing = store.items.filter((i) => i.item_status === 'PASS').length;
  const failing = store.items.filter((i) => i.item_status === 'FAIL').length;
  const openBlockers = store.blockers.filter(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  ).length;
  const domainsPassing = store.domains.filter((d) => d.gate_status === 'PASS').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    release_version: latest?.release_version || 'v1.18.0-rc1',
    domains_passing: domainsPassing,
    domains_total: store.domains.length,
    items_passing: passing,
    items_total: store.items.length,
    items_failed: failing,
    open_p0_p1_blockers: openBlockers,
    health_status: store.config.health_status,
    gate_result: failing > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getRelGateDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getRelChecklistItems(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { domain_code: domainCode, item_status: status } = options;
  return store.items
    .filter((i) => !domainCode || domainCode === 'ALL' || i.domain_code === domainCode)
    .filter((i) => !status || status === 'ALL' || i.item_status === status)
    .map((i) => ({ ...i }));
}

export async function getRelBlockers(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { blocker_status: status } = options;
  return store.blockers
    .filter((b) => !status || status === 'ALL' || b.blocker_status === status)
    .map((b) => ({ ...b }));
}

export async function getRelRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getRelSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Release Checklist Evaluation, Blocker Probe & Production Go-Live Sign-Off
// ==============================================================================
export async function executeRelChecklistRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  store.items = store.items.map((i) => {
    const ok = i.item_status === 'PASS';
    if (ok) passed += 1;
    else failed += 1;
    return {
      ...i,
      sha256_item_seal: computeRelProvenanceSeal({
        code: i.item_code,
        domain: i.domain_code,
        status: i.item_status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeDomains(store);
  const openBlockers = store.blockers.filter(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  ).length;
  const gateResult = failed > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `REL-RUN-${Date.now().toString().slice(-6)}`;
  const releaseVersion = options.release_version || 'v1.18.0-rc1';
  const actor = options.executed_by || 'release_mgr@naplessurgery.com';

  const newRun = {
    id: `rel-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    release_version: releaseVersion,
    items_checked: store.items.length,
    items_passed: passed,
    items_failed: failed,
    open_p0_p1_blockers: openBlockers,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeRelProvenanceSeal({ runCode, releaseVersion, passed, failed, openBlockers, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectRelBlockerProbe(facilityInput, itemId, targetStatus = 'FAIL', summary = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.items.findIndex((i) => i.id === itemId || i.item_code === itemId);
  if (idx === -1) {
    throw new Error(`ERR_REL_ITEM_NOT_FOUND: Release checklist item '${itemId}' not found.`);
  }

  const target = store.items[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'PASS' ? 'PASS' : 'FAIL';

  const updated = {
    ...target,
    item_status: normalizedStatus,
    verification_evidence:
      normalizedStatus === 'PASS'
        ? target.acceptance_criterion
        : summary || 'Release Blocker Probe: Pre-flight release gate failed verification.',
    sha256_item_seal: computeRelProvenanceSeal({
      code: target.item_code,
      status: normalizedStatus,
      now,
    }),
    last_verified_at: now,
  };
  store.items[idx] = updated;

  if (normalizedStatus === 'FAIL') {
    const newBlocker = {
      id: `rel-blk-${Date.now()}`,
      facility_id: store.config.facility_id,
      blocker_code: `REL-BLK-${String(store.blockers.length + 1).padStart(3, '0')}`,
      domain_code: target.domain_code,
      item_code: target.item_code,
      severity: target.severity === 'P0_CRITICAL' ? 'P0_CRITICAL' : 'P1_HIGH',
      blocker_status: 'OPEN',
      summary: updated.verification_evidence,
      reported_by: 'release-gate@ascanalyst.local',
      sha256_blocker_seal: computeRelProvenanceSeal({ item_code: target.item_code, status: 'OPEN', now }),
      created_at: now,
      resolved_at: null,
    };
    store.blockers.unshift(newBlocker);
  } else {
    store.blockers = store.blockers.map((b) =>
      b.item_code === target.item_code && b.blocker_status === 'OPEN'
        ? { ...b, blocker_status: 'RESOLVED', resolved_at: now }
        : b
    );
  }

  recomputeDomains(store);
  return { ...updated };
}

export async function approveRelSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_REL_RUN_NOT_FOUND: No release checklist run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_REL_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_REL_INVALID_TRANSITION: Cannot transition release sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_REL_NOTE_REQUIRED: Release sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.items.some((i) => i.item_status !== 'PASS');
  const openBlockers = store.blockers.some(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  );
  if (hasFailures || openBlockers) {
    throw new Error(
      'ERR_REL_BLOCKED_BY_GATE_FAILURE: Cannot approve production go-live while checklist items fail or P0/P1 blockers are open.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'PRODUCTION_GO_LIVE_APPROVED' ? 'vp_eng@naplessurgery.com' : 'release_mgr@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'PRODUCTION_GO_LIVE_APPROVED' ? 'VP Engineering / Go-Live Lead' : 'Release Manager');

  const signoff = {
    id: `relsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeRelProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_REL_DOMAINS,
  CANONICAL_REL_SEVERITIES,
  VALID_REL_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRelProvenanceSeal,
  maskRelSecret,
  evaluateBuildLintTestGate,
  evaluateMigrationRollbackGate,
  evaluatePhase18SignoffMatrix,
  evaluateRollbackReadiness,
  evaluateReleaseGoLiveGate,
  getRelConfig,
  updateRelConfig,
  getRelTelemetry,
  getRelGateDomains,
  getRelChecklistItems,
  getRelBlockers,
  getRelRuns,
  getRelSignoffs,
  executeRelChecklistRun,
  injectRelBlockerProbe,
  approveRelSignoff,
};
