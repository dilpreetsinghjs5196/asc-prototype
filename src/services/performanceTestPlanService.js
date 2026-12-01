/**
 * ==============================================================================
 * Service: performanceTestPlanService.js
 * Module 18: QA & Production Readiness (Phase I9)
 * Description: Deterministic Performance, Load, Latency, Scalability &
 *              Data-Volume Verification Engine covering P95/P99 Latency SLAs,
 *              Throughput & Error-Rate Gates, Data-Volume Scaling, CP-SAT Solver
 *              Convergence, Soak Memory Stability, Regression Probes, and
 *              Sequential Performance QA -> SRE Lead Sign-Off Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_PERF_SUITES = [
  'SUITE_PERF_API_LATENCY',
  'SUITE_PERF_DASHBOARD_RENDER',
  'SUITE_PERF_BATCH_INGESTION',
  'SUITE_PERF_SOLVER_SCALING',
  'SUITE_PERF_SOAK_CONCURRENCY',
];

export const CANONICAL_CASE_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_PERF_SIGNOFF_TRANSITIONS = {
  PENDING: ['PERF_QA_VERIFIED'],
  PERF_QA_VERIFIED: ['SRE_LEAD_APPROVED'],
  SRE_LEAD_APPROVED: [],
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
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_prf_`.
 */
export function computePerfProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_prf_${digest.slice(0, 53)}`;
}

/**
 * Masks Performance QA engine secrets strictly as `prf_sec_****_...`.
 */
export function maskPerfSecret(rawSecret) {
  if (!rawSecret) return 'prf_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('prf_sec_****_')) return str;
  return `prf_sec_****_${str.slice(-4)}`;
}

/**
 * 1. P50 / P95 / P99 Latency Percentile Verifier
 */
export function evaluateLatencyPercentiles(input = {}) {
  const raw = Array.isArray(input.samples_ms) ? input.samples_ms : [];
  const p95Sla = Math.max(1, Number(input.p95_sla_ms ?? 250));
  const p99Sla = Math.max(p95Sla, Number(input.p99_sla_ms ?? 500));

  if (raw.length === 0) {
    return {
      p50_ms: 0,
      p95_ms: 0,
      p99_ms: 0,
      within_sla: true,
      outcome: 'WITHIN_SLA',
    };
  }

  const sorted = [...raw].map(Number).sort((a, b) => a - b);
  const pick = (pct) => sorted[Math.min(sorted.length - 1, Math.ceil(pct * sorted.length) - 1)];
  const p50 = round2(pick(0.5));
  const p95 = round2(pick(0.95));
  const p99 = round2(pick(0.99));
  const withinSla = p95 <= p95Sla && p99 <= p99Sla;

  return {
    p50_ms: p50,
    p95_ms: p95,
    p99_ms: p99,
    within_sla: withinSla,
    outcome: withinSla ? 'WITHIN_SLA' : 'ERR_PERF_LATENCY_BREACH',
  };
}

/**
 * 2. Throughput & Error-Rate Verifier
 */
export function evaluateThroughputAndErrorRate(input = {}) {
  const totalReq = Math.max(0, Number(input.total_requests ?? 0));
  const failedReq = Math.max(0, Number(input.failed_requests ?? 0));
  const durationSec = Math.max(1, Number(input.duration_sec ?? 1));
  const minRps = Math.max(0, Number(input.min_rps ?? 50));
  const maxErrPct = Math.max(0, Number(input.max_error_rate_pct ?? 0.5));

  const rps = round2(totalReq / durationSec);
  const errPct = totalReq > 0 ? round2((failedReq / totalReq) * 100) : 0;

  let outcome = 'THROUGHPUT_OK';
  if (errPct > maxErrPct) outcome = 'ERR_PERF_ERROR_RATE_EXCEEDED';
  else if (rps < minRps) outcome = 'ERR_PERF_LOW_THROUGHPUT';

  return {
    rps,
    error_rate_pct: errPct,
    passed: outcome === 'THROUGHPUT_OK',
    outcome,
  };
}

/**
 * 3. Data-Volume Scaling Verifier
 */
export function evaluateDataVolumeScaling(input = {}) {
  const rows = Math.max(1, Number(input.row_count ?? 10000));
  const queryMs = Math.max(0, Number(input.query_ms ?? 0));
  const budgetPer10k = Math.max(1, Number(input.max_ms_per_10k_rows ?? 400));

  const normalizedMsPer10k = round2((queryMs / rows) * 10000);
  const scalingOk = normalizedMsPer10k <= budgetPer10k;

  return {
    row_count: rows,
    query_ms: round2(queryMs),
    ms_per_10k_rows: normalizedMsPer10k,
    scaling_ok: scalingOk,
    outcome: scalingOk ? 'SCALING_OK' : 'ERR_PERF_DEGRADATION',
  };
}

/**
 * 4. CP-SAT Solver Convergence Latency Verifier
 */
export function evaluateSolverConvergenceLatency(input = {}) {
  const caseCount = Math.max(1, Number(input.case_count ?? 100));
  const solveMs = Math.max(0, Number(input.solve_ms ?? 0));
  const maxSolverMs = Math.max(1, Number(input.max_solver_latency_ms ?? 2500));

  const withinSla = solveMs <= maxSolverMs;
  return {
    case_count: caseCount,
    solve_ms: round2(solveMs),
    max_solver_latency_ms: maxSolverMs,
    within_sla: withinSla,
    outcome: withinSla ? 'SOLVER_WITHIN_SLA' : 'ERR_PERF_SOLVER_TIMEOUT',
  };
}

/**
 * 5. Soak Memory Stability Verifier
 */
export function evaluateSoakMemoryStability(input = {}) {
  const startMb = Math.max(1, Number(input.start_heap_mb ?? 128));
  const endMb = Math.max(0, Number(input.end_heap_mb ?? 136));
  const maxGrowthPct = Math.max(0, Number(input.max_growth_pct ?? 15.0));

  const growthPct = round2(((endMb - startMb) / startMb) * 100);
  const stable = growthPct <= maxGrowthPct;

  return {
    start_heap_mb: startMb,
    end_heap_mb: endMb,
    growth_pct: growthPct,
    stable,
    outcome: stable ? 'MEMORY_STABLE' : 'ERR_PERF_MEMORY_LEAK',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    p95_api_sla_ms: 250,
    p99_api_sla_ms: 500,
    max_error_rate_pct: 0.5,
    max_solver_latency_ms: 2500,
    block_release_on_p0_regression: true,
    client_secret_encrypted: 'prf_sec_****_naples_1890',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T13:15:00.000Z',
  };

  const l1 = evaluateLatencyPercentiles({
    samples_ms: [42, 55, 68, 74, 88, 95, 110, 125, 140, 165],
    p95_sla_ms: 250,
    p99_sla_ms: 500,
  });
  const t1 = evaluateThroughputAndErrorRate({
    total_requests: 12000,
    failed_requests: 12,
    duration_sec: 60,
    min_rps: 100,
    max_error_rate_pct: 0.5,
  });

  const d1 = evaluateDataVolumeScaling({
    row_count: 10000,
    query_ms: 185,
    max_ms_per_10k_rows: 400,
  });
  const d2 = evaluateDataVolumeScaling({
    row_count: 50000,
    query_ms: 1450,
    max_ms_per_10k_rows: 400,
  });

  const b1 = evaluateDataVolumeScaling({
    row_count: 10000,
    query_ms: 310,
    max_ms_per_10k_rows: 400,
  });
  const b2 = evaluateThroughputAndErrorRate({
    total_requests: 5000,
    failed_requests: 0,
    duration_sec: 25,
    min_rps: 150,
    max_error_rate_pct: 0.5,
  });

  const s1 = evaluateSolverConvergenceLatency({
    case_count: 250,
    solve_ms: 680,
    max_solver_latency_ms: 2500,
  });
  const s2 = evaluateSolverConvergenceLatency({
    case_count: 500,
    solve_ms: 1420,
    max_solver_latency_ms: 2500,
  });

  const m1 = evaluateSoakMemoryStability({
    start_heap_mb: 140,
    end_heap_mb: 152,
    max_growth_pct: 15.0,
  });
  const m2 = evaluateLatencyPercentiles({
    samples_ms: [60, 72, 85, 90, 102, 118, 134, 150, 178, 195],
    p95_sla_ms: 250,
    p99_sla_ms: 500,
  });

  const rawCases = [
    { id: 'prf-01', case_code: 'PERF-API-01', suite_code: 'SUITE_PERF_API_LATENCY', workload_profile: '200 RPS API Read', sla_metric: 'P95 <= 250ms', severity: 'P0_CRITICAL', description: 'Case & P&L endpoints hold P95=165ms (SLA <= 250ms) under 200 RPS', input_vector_json: { p95: l1.p95_ms }, threshold_value: 250, measured_value: l1.p95_ms },
    { id: 'prf-02', case_code: 'PERF-API-02', suite_code: 'SUITE_PERF_API_LATENCY', workload_profile: '12k Req / 60s Burst', sla_metric: 'Error Rate <= 0.50%', severity: 'P0_CRITICAL', description: 'API burst maintains 200 RPS with 0.10% error rate (SLA <= 0.50%)', input_vector_json: { rps: t1.rps }, threshold_value: 0.5, measured_value: t1.error_rate_pct },
    { id: 'prf-03', case_code: 'PERF-UI-01', suite_code: 'SUITE_PERF_DASHBOARD_RENDER', workload_profile: '10k Case Dashboard', sla_metric: 'Query <= 400ms / 10k', severity: 'P1_HIGH', description: 'Executive Dashboard aggregation over 10k cases completes in 185ms', input_vector_json: { ms: d1.query_ms }, threshold_value: 400, measured_value: d1.ms_per_10k_rows },
    { id: 'prf-04', case_code: 'PERF-UI-02', suite_code: 'SUITE_PERF_DASHBOARD_RENDER', workload_profile: '50k Case Drill-Down', sla_metric: 'Normalized <= 400ms', severity: 'P1_HIGH', description: '50k-row drill-down scales sublinearly at 290ms per 10k rows', input_vector_json: { ms: d2.query_ms }, threshold_value: 400, measured_value: d2.ms_per_10k_rows },
    { id: 'prf-05', case_code: 'PERF-ING-01', suite_code: 'SUITE_PERF_BATCH_INGESTION', workload_profile: '10k-Row CSV Batch', sla_metric: 'Ingest <= 400ms / 10k', severity: 'P0_CRITICAL', description: '10k-row SIS CSV validation & hash check completes in 310ms', input_vector_json: { ms: b1.query_ms }, threshold_value: 400, measured_value: b1.ms_per_10k_rows },
    { id: 'prf-06', case_code: 'PERF-ING-02', suite_code: 'SUITE_PERF_BATCH_INGESTION', workload_profile: '5k 835 CLP Stream', sla_metric: 'Error Rate <= 0.50%', severity: 'P1_HIGH', description: '835 remittance stream sustains 200 RPS with 0.00% error rate', input_vector_json: { rps: b2.rps }, threshold_value: 0.5, measured_value: b2.error_rate_pct },
    { id: 'prf-07', case_code: 'PERF-OPT-01', suite_code: 'SUITE_PERF_SOLVER_SCALING', workload_profile: '250-Case CP-SAT', sla_metric: 'Solve <= 2,500ms', severity: 'P0_CRITICAL', description: 'CP-SAT optimizer converges on 250 surgical cases in 680ms', input_vector_json: { solve_ms: s1.solve_ms }, threshold_value: 2500, measured_value: s1.solve_ms },
    { id: 'prf-08', case_code: 'PERF-OPT-02', suite_code: 'SUITE_PERF_SOLVER_SCALING', workload_profile: '500-Case CP-SAT', sla_metric: 'Solve <= 2,500ms', severity: 'P1_HIGH', description: 'CP-SAT optimizer converges on 500 surgical cases in 1,420ms', input_vector_json: { solve_ms: s2.solve_ms }, threshold_value: 2500, measured_value: s2.solve_ms },
    { id: 'prf-09', case_code: 'PERF-SOK-01', suite_code: 'SUITE_PERF_SOAK_CONCURRENCY', workload_profile: '4-Hour Soak Heap', sla_metric: 'Heap Growth <= 15%', severity: 'P0_CRITICAL', description: '4-hour soak test shows +8.57% heap growth with zero leak', input_vector_json: { growth: m1.growth_pct }, threshold_value: 15, measured_value: m1.growth_pct },
    { id: 'prf-10', case_code: 'PERF-SOK-02', suite_code: 'SUITE_PERF_SOAK_CONCURRENCY', workload_profile: 'Multi-Tenant Contention', sla_metric: 'P95 <= 250ms', severity: 'P2_MEDIUM', description: 'Concurrent 10-facility RLS queries hold P95=195ms', input_vector_json: { p95: m2.p95_ms }, threshold_value: 250, measured_value: m2.p95_ms },
  ];

  const cases = rawCases.map((rc) => {
    const status = rc.measured_value <= rc.threshold_value ? 'PASS' : 'FAIL';
    const variancePct =
      rc.threshold_value > 0
        ? round2(((rc.measured_value - rc.threshold_value) / rc.threshold_value) * 100)
        : 0;
    return {
      ...rc,
      facility_id: facilityId,
      variance_pct: variancePct,
      case_status: status,
      sha256_case_seal: computePerfProvenanceSeal({
        code: rc.case_code,
        measured: rc.measured_value,
        threshold: rc.threshold_value,
        status,
      }),
      last_verified_at: '2026-12-01T13:15:00.000Z',
    };
  });

  const suiteDefs = [
    { id: 'prf-s1', suite_code: 'SUITE_PERF_API_LATENCY', suite_title: 'REST & RPC P95/P99 Latency Under Load', perf_domain: 'API Latency' },
    { id: 'prf-s2', suite_code: 'SUITE_PERF_DASHBOARD_RENDER', suite_title: 'Executive Dashboard & Analytics Render SLA', perf_domain: 'Frontend & Queries' },
    { id: 'prf-s3', suite_code: 'SUITE_PERF_BATCH_INGESTION', suite_title: 'High-Volume 10k-Row CSV/835 Ingestion Throughput', perf_domain: 'Data Volume' },
    { id: 'prf-s4', suite_code: 'SUITE_PERF_SOLVER_SCALING', suite_title: 'CP-SAT Optimizer Convergence Under 500 Cases', perf_domain: 'Compute Scaling' },
    { id: 'prf-s5', suite_code: 'SUITE_PERF_SOAK_CONCURRENCY', suite_title: 'Multi-Tenant Soak & Memory Stability', perf_domain: 'Endurance & Heap' },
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
      last_executed_at: '2026-12-01T13:15:00.000Z',
    };
  });

  const proofs = [
    {
      id: 'prf-sla-1',
      facility_id: facilityId,
      proof_code: 'PRF-SLA-API-01',
      proof_name: 'API P95 Latency Headroom Proof',
      perf_domain: 'API Latency',
      sla_expr: 'P95 (165ms) <= Target SLA (250ms)',
      target_sla_ms: 250,
      measured_p95_ms: l1.p95_ms,
      headroom_ms: round2(250 - l1.p95_ms),
      proof_status: l1.within_sla ? 'WITHIN_SLA' : 'SLA_BREACH',
      sha256_proof_seal: computePerfProvenanceSeal({ code: 'PRF-SLA-API-01', p95: l1.p95_ms }),
    },
    {
      id: 'prf-sla-2',
      facility_id: facilityId,
      proof_code: 'PRF-SLA-OPT-02',
      proof_name: 'CP-SAT 500-Case Convergence Headroom',
      perf_domain: 'Compute Scaling',
      sla_expr: 'Solve (1,420ms) <= Target SLA (2,500ms)',
      target_sla_ms: 2500,
      measured_p95_ms: s2.solve_ms,
      headroom_ms: round2(2500 - s2.solve_ms),
      proof_status: s2.within_sla ? 'WITHIN_SLA' : 'SLA_BREACH',
      sha256_proof_seal: computePerfProvenanceSeal({ code: 'PRF-SLA-OPT-02', solve: s2.solve_ms }),
    },
  ];

  const run1Id = 'prf-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'PERF-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter((c) => c.case_status === 'PASS').length,
      cases_failed: cases.filter((c) => c.case_status === 'FAIL').length,
      p95_latency_ms: l1.p95_ms,
      gate_result: 'PASS',
      executed_by: 'perf_qa@naplessurgery.com',
      sha256_run_seal: computePerfProvenanceSeal({ run_code: 'PERF-RUN-20261201-01', p95: l1.p95_ms }),
      created_at: '2026-12-01T13:15:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'prfsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'PERF_QA_VERIFIED',
      actor_email: 'perf_qa@naplessurgery.com',
      actor_role: 'Performance QA Lead',
      notes: 'All 10 load, latency, volume scaling, and soak tests within SLA.',
      sha256_seal: computePerfProvenanceSeal({ stage: 'PERF_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T13:16:00.000Z',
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
    store.proofs.some((p) => p.proof_status !== 'WITHIN_SLA');
  store.config.health_status = anyFail ? 'SLA_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getPerfConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updatePerfConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const p95 = Number(updates.p95_api_sla_ms ?? store.config.p95_api_sla_ms);
  const p99 = Number(updates.p99_api_sla_ms ?? store.config.p99_api_sla_ms);

  if (!Number.isFinite(p95) || p95 <= 0 || !Number.isFinite(p99) || p99 < p95) {
    throw new Error('ERR_PERF_INVALID_CONFIG: p95_api_sla_ms must be > 0 and <= p99_api_sla_ms.');
  }

  store.config = {
    ...store.config,
    p95_api_sla_ms: Math.round(p95),
    p99_api_sla_ms: Math.round(p99),
    max_error_rate_pct: round2(updates.max_error_rate_pct ?? store.config.max_error_rate_pct),
    max_solver_latency_ms: Math.round(
      Number(updates.max_solver_latency_ms ?? store.config.max_solver_latency_ms)
    ),
    block_release_on_p0_regression:
      updates.block_release_on_p0_regression !== undefined
        ? Boolean(updates.block_release_on_p0_regression)
        : store.config.block_release_on_p0_regression,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getPerfTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const withinSlaProofs = store.proofs.filter((p) => p.proof_status === 'WITHIN_SLA').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    p95_latency_ms: latest?.p95_latency_ms ?? 165,
    proofs_within_sla: withinSlaProofs,
    proofs_total: store.proofs.length,
    p95_api_sla_ms: store.config.p95_api_sla_ms,
    health_status: store.config.health_status,
    gate_result:
      failingCases > 0 || withinSlaProofs < store.proofs.length ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getPerfSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getPerfCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getPerfProofs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.proofs.map((p) => ({ ...p }));
}

export async function getPerfRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getPerfSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, Regression Probe & Performance QA -> SRE Lead Sign-Off
// ==============================================================================
export async function executePerfSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;

  store.cases = store.cases.map((c) => {
    const status = c.measured_value <= c.threshold_value ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    const variancePct =
      c.threshold_value > 0
        ? round2(((c.measured_value - c.threshold_value) / c.threshold_value) * 100)
        : 0;
    return {
      ...c,
      variance_pct: variancePct,
      case_status: status,
      sha256_case_seal: computePerfProvenanceSeal({
        code: c.case_code,
        measured: c.measured_value,
        status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeSuiteStatuses(store);
  const breachProofs = store.proofs.filter((p) => p.proof_status !== 'WITHIN_SLA').length;
  const gateResult = failed > 0 || breachProofs > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `PERF-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'perf_qa@naplessurgery.com';
  const apiCase = store.cases.find((c) => c.case_code === 'PERF-API-01');
  const p95 = apiCase ? apiCase.measured_value : 165;

  const newRun = {
    id: `prf-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    p95_latency_ms: p95,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computePerfProvenanceSeal({ runCode, passed, failed, p95, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectPerfRegressionProbe(facilityInput, caseId, measuredValue) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_PERF_CASE_NOT_FOUND: Performance test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const measured = round2(measuredValue);
  const status = measured <= target.threshold_value ? 'PASS' : 'FAIL';
  const variancePct =
    target.threshold_value > 0
      ? round2(((measured - target.threshold_value) / target.threshold_value) * 100)
      : 0;
  const now = new Date().toISOString();

  const updated = {
    ...target,
    measured_value: measured,
    variance_pct: variancePct,
    case_status: status,
    sha256_case_seal: computePerfProvenanceSeal({
      code: target.case_code,
      measured,
      status,
      now,
    }),
    last_verified_at: now,
  };
  store.cases[idx] = updated;
  recomputeSuiteStatuses(store);
  return { ...updated };
}

export async function approvePerfSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_PERF_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_PERF_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_PERF_INVALID_TRANSITION: Cannot transition performance sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_PERF_NOTE_REQUIRED: Performance sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.cases.some((c) => c.case_status === 'FAIL');
  const hasBreach = store.proofs.some((p) => p.proof_status !== 'WITHIN_SLA');
  if (hasFailures || hasBreach) {
    throw new Error(
      'ERR_PERF_BLOCKED_BY_FAILURE: Cannot certify performance QA while SLA breaches or regressions exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'SRE_LEAD_APPROVED' ? 'sre_lead@naplessurgery.com' : 'perf_qa@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'SRE_LEAD_APPROVED' ? 'SRE Lead' : 'Performance QA Lead');

  const signoff = {
    id: `prfsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computePerfProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_PERF_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_PERF_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computePerfProvenanceSeal,
  maskPerfSecret,
  evaluateLatencyPercentiles,
  evaluateThroughputAndErrorRate,
  evaluateDataVolumeScaling,
  evaluateSolverConvergenceLatency,
  evaluateSoakMemoryStability,
  getPerfConfig,
  updatePerfConfig,
  getPerfTelemetry,
  getPerfSuites,
  getPerfCases,
  getPerfProofs,
  getPerfRuns,
  getPerfSignoffs,
  executePerfSuiteRun,
  injectPerfRegressionProbe,
  approvePerfSignoff,
};
