import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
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
} from '../src/services/performanceTestPlanService.js';

test('I9.1 — Facility normalization & canonical suite/severity constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples_asc'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000099'), '00000000-0000-0000-0000-000000000099');
  assert.equal(CANONICAL_PERF_SUITES.length, 5);
  assert.ok(CANONICAL_PERF_SUITES.includes('SUITE_PERF_API_LATENCY'));
  assert.ok(CANONICAL_PERF_SUITES.includes('SUITE_PERF_SOLVER_SCALING'));
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_PERF_SIGNOFF_TRANSITIONS.PENDING, ['PERF_QA_VERIFIED']);
  assert.deepEqual(VALID_PERF_SIGNOFF_TRANSITIONS.PERF_QA_VERIFIED, ['SRE_LEAD_APPROVED']);
  assert.deepEqual(VALID_PERF_SIGNOFF_TRANSITIONS.SRE_LEAD_APPROVED, []);
});

test('I9.2 — Deterministic provenance seal & secret masking', () => {
  const sealA = computePerfProvenanceSeal({ suite: 'SUITE_PERF_API_LATENCY', p95_ms: 142 });
  const sealB = computePerfProvenanceSeal({ suite: 'SUITE_PERF_API_LATENCY', p95_ms: 142 });
  const sealC = computePerfProvenanceSeal({ suite: 'SUITE_PERF_API_LATENCY', p95_ms: 999 });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_prf_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  const masked = maskPerfSecret('prf_live_9876543210abcdef');
  assert.match(masked, /^prf_sec_\*\*\*\*_cdef$/);
  assert.equal(maskPerfSecret(''), 'prf_sec_****_unset');
});

test('I9.3 — evaluateLatencyPercentiles passes within SLA and fails on p95/p99 breach', () => {
  const pass = evaluateLatencyPercentiles({
    samples_ms: [45, 70, 95, 110, 125, 140, 165, 180, 210, 320],
    p95_sla_ms: 350,
    p99_sla_ms: 850,
  });
  assert.equal(pass.within_sla, true);
  assert.equal(pass.outcome, 'WITHIN_SLA');
  assert.ok(pass.p95_ms <= 350);
  assert.ok(pass.p99_ms <= 850);

  const fail = evaluateLatencyPercentiles({
    samples_ms: [100, 200, 400, 600, 950],
    p95_sla_ms: 350,
    p99_sla_ms: 850,
  });
  assert.equal(fail.within_sla, false);
  assert.equal(fail.outcome, 'ERR_PERF_LATENCY_BREACH');
});

test('I9.4 — evaluateThroughputAndErrorRate enforces min RPS and max error rate', () => {
  const ok = evaluateThroughputAndErrorRate({
    total_requests: 5000,
    failed_requests: 10,
    duration_sec: 10,
    min_rps: 250,
    max_error_rate_pct: 0.5,
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'THROUGHPUT_OK');
  assert.equal(ok.rps, 500);
  assert.equal(ok.error_rate_pct, 0.2);

  const highError = evaluateThroughputAndErrorRate({
    total_requests: 5000,
    failed_requests: 50,
    duration_sec: 10,
    min_rps: 250,
    max_error_rate_pct: 0.5,
  });
  assert.equal(highError.passed, false);
  assert.equal(highError.outcome, 'ERR_PERF_ERROR_RATE_EXCEEDED');

  const lowRps = evaluateThroughputAndErrorRate({
    total_requests: 1000,
    failed_requests: 0,
    duration_sec: 10,
    min_rps: 250,
    max_error_rate_pct: 0.5,
  });
  assert.equal(lowRps.passed, false);
  assert.equal(lowRps.outcome, 'ERR_PERF_LOW_THROUGHPUT');
});

test('I9.5 — evaluateDataVolumeScaling detects sub-linear vs degraded scaling', () => {
  const ok = evaluateDataVolumeScaling({
    row_count: 100000,
    query_ms: 185,
    max_ms_per_10k_rows: 25,
  });
  assert.equal(ok.scaling_ok, true);
  assert.equal(ok.outcome, 'SCALING_OK');
  assert.equal(ok.ms_per_10k_rows, 18.5);

  const degraded = evaluateDataVolumeScaling({
    row_count: 100000,
    query_ms: 420,
    max_ms_per_10k_rows: 25,
  });
  assert.equal(degraded.scaling_ok, false);
  assert.equal(degraded.outcome, 'ERR_PERF_DEGRADATION');
});

test('I9.6 — evaluateSolverConvergenceLatency enforces CP-SAT latency cap', () => {
  const ok = evaluateSolverConvergenceLatency({
    case_count: 250,
    solve_ms: 1420,
    max_solver_latency_ms: 2500,
  });
  assert.equal(ok.within_sla, true);
  assert.equal(ok.outcome, 'SOLVER_WITHIN_SLA');

  const timeout = evaluateSolverConvergenceLatency({
    case_count: 250,
    solve_ms: 3100,
    max_solver_latency_ms: 2500,
  });
  assert.equal(timeout.within_sla, false);
  assert.equal(timeout.outcome, 'ERR_PERF_SOLVER_TIMEOUT');
});

test('I9.7 — evaluateSoakMemoryStability enforces heap growth budget', () => {
  const stable = evaluateSoakMemoryStability({
    start_heap_mb: 256,
    end_heap_mb: 268,
    max_growth_pct: 10,
  });
  assert.equal(stable.stable, true);
  assert.equal(stable.outcome, 'MEMORY_STABLE');
  assert.ok(stable.growth_pct <= 10);

  const leak = evaluateSoakMemoryStability({
    start_heap_mb: 256,
    end_heap_mb: 320,
    max_growth_pct: 10,
  });
  assert.equal(leak.stable, false);
  assert.equal(leak.outcome, 'ERR_PERF_MEMORY_LEAK');
});

test('I9.8 — Config retrieval & validation rejects out-of-range SLA thresholds', async () => {
  const cfg = await getPerfConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.ok(cfg.p95_api_sla_ms >= 50);

  await assert.rejects(
    () => updatePerfConfig(NAPLES_FACILITY_ID, { p95_api_sla_ms: 0 }),
    /ERR_PERF_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updatePerfConfig(NAPLES_FACILITY_ID, { p95_api_sla_ms: 900, p99_api_sla_ms: 500 }),
    /ERR_PERF_INVALID_CONFIG/,
  );

  const updated = await updatePerfConfig(NAPLES_FACILITY_ID, { max_solver_latency_ms: 2800 });
  assert.equal(updated.max_solver_latency_ms, 2800);
});

test('I9.9 — executePerfSuiteRun generates PASS telemetry, 5 suites, 10 cases, and 2 SLA proofs', async () => {
  const run = await executePerfSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'perf-ci@ascanalyst.local',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.cases_passed, 10);
  assert.equal(run.cases_failed, 0);
  assert.match(run.sha256_run_seal, /^sha256_prf_[0-9a-f]{53}$/);

  const telemetry = await getPerfTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.cases_total, 10);
  assert.equal(telemetry.cases_passing, 10);
  assert.equal(telemetry.cases_failed, 0);
  assert.equal(telemetry.gate_result, 'PASS');

  const suites = await getPerfSuites(NAPLES_FACILITY_ID);
  const cases = await getPerfCases(NAPLES_FACILITY_ID);
  const proofs = await getPerfProofs(NAPLES_FACILITY_ID);
  const runs = await getPerfRuns(NAPLES_FACILITY_ID);

  assert.equal(suites.length, 5);
  assert.equal(cases.length, 10);
  assert.equal(proofs.length, 2);
  assert.ok(runs.length >= 1);
});

test('I9.10 — injectPerfRegressionProbe flips case to FAIL, blocks signoff, and restores baseline', async () => {
  const cases = await getPerfCases(NAPLES_FACILITY_ID);
  const targetCase = cases.find((c) => c.case_code === 'PERF-API-01');
  assert.ok(targetCase);

  const probed = await injectPerfRegressionProbe(NAPLES_FACILITY_ID, targetCase.id, 780);
  assert.equal(probed.case_status, 'FAIL');
  assert.equal(probed.measured_value, 780);

  const runAfterProbe = await executePerfSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'perf-ci@ascanalyst.local',
  });
  assert.equal(runAfterProbe.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approvePerfSignoff(NAPLES_FACILITY_ID, runAfterProbe.id, 'PERF_QA_VERIFIED', {
      actor_email: 'qa-lead@ascanalyst.local',
      notes: 'Attempting signoff with regression active',
    }),
    /ERR_PERF_BLOCKED_BY_FAILURE/,
  );

  // Restore baseline so subsequent clean suite run can certify
  const restored = await injectPerfRegressionProbe(NAPLES_FACILITY_ID, targetCase.id, 165);
  assert.equal(restored.case_status, 'PASS');
});

test('I9.11 — Sequential signoff FSM (PENDING -> PERF_QA_VERIFIED -> SRE_LEAD_APPROVED) after clean run', async () => {
  const cleanRun = await executePerfSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'perf-ci@ascanalyst.local',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approvePerfSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SRE_LEAD_APPROVED', {
      actor_email: 'sre@ascanalyst.local',
      notes: 'Skipping PERF_QA_VERIFIED step',
    }),
    /ERR_PERF_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approvePerfSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'PERF_QA_VERIFIED', {
      actor_email: 'qa@ascanalyst.local',
      notes: 'ok',
    }),
    /ERR_PERF_NOTE_REQUIRED/,
  );

  const step1 = await approvePerfSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'PERF_QA_VERIFIED', {
    actor_email: 'qa-lead@ascanalyst.local',
    notes: 'Verified all p95/p99 latency, throughput, scaling, solver & soak proofs.',
  });
  assert.equal(step1.approval_stage, 'PERF_QA_VERIFIED');

  const step2 = await approvePerfSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SRE_LEAD_APPROVED', {
    actor_email: 'sre-lead@ascanalyst.local',
    notes: 'SRE signoff granted for production load envelope and zero memory leak.',
  });
  assert.equal(step2.approval_stage, 'SRE_LEAD_APPROVED');

  const signoffs = await getPerfSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('I9.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/159_performance_test_plan.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/159_performance_test_plan_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/performanceTestPlanService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/PerformanceTestPlanView.css'), 'utf8');

  for (const tbl of [
    'perf_qa_configs',
    'perf_test_suites',
    'perf_test_cases',
    'perf_sla_proofs',
    'perf_execution_runs',
    'perf_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_perf_qa_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.prf-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});
