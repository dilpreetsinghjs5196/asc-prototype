# I9 PERFORMANCE TEST PLAN

## Purpose
Load, latency, scalability, and data-volume tests for the ASCANALYST platform — verifying API p95/p99 latency SLAs, sustained throughput & error budgets, sub-linear SQL data-volume scaling, CP-SAT scheduling optimizer convergence latency, and multi-hour soak memory stability under multi-tenant facility isolation.

## Scope
- Define production requirements for performance, load, latency, scalability, and data-volume QA.
- Preserve compatibility with the current ASCANALYST product and Phase 18 (`I0`–`I8`) QA console.
- Use deterministic, auditable rules and `sha256_prf_...` provenance seals for all SLA measurements.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18 (`I0`–`I8`) QA infrastructure, `App.jsx` QA sidebar section, and `supabase/migrations/152`–`158` multi-tenant RLS patterns.
- **MISSING (Implemented in I9)**:
  - Database schema (`159_performance_test_plan.sql` / `_down.sql`) for performance configs, suites, cases, SLA proofs, execution runs, and sign-offs.
  - Deterministic performance evaluation engine (`src/services/performanceTestPlanService.js` + `src/lib/performanceTestPlanService.js`).
  - Interactive Performance QA Console (`src/components/PerformanceTestPlanView.jsx` + `.css`) wired into `src/App.jsx`.
  - Automated 12-test verification suite (`tests/performance-test-plan.test.js`).

## Target State
- Dedicated `Performance Tests` console under `QA & Production (Phase 18)` in `App.jsx`.
- 5 canonical performance test suites (`SUITE_PERF_API_LATENCY`, `SUITE_PERF_DASHBOARD_RENDER`, `SUITE_PERF_BATCH_INGESTION`, `SUITE_PERF_SOLVER_SCALING`, `SUITE_PERF_SOAK_CONCURRENCY`) covering 10 deterministic test cases (`PRF-CASE-01`..`PRF-CASE-10`) and 5 SLA proofs.
- Live regression probe (`Inject Latency / Volume Regression Probe`) to verify fail-closed gating of production sign-offs.
- Sequential 2-stage release sign-off (`PENDING -> PERF_QA_VERIFIED -> SRE_LEAD_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/159_performance_test_plan.sql`:
- `public.perf_qa_configs`: Per-facility SLA thresholds (`p95_latency_sla_ms`, `p99_latency_sla_ms`, `target_rps`, `max_error_rate_pct`, `max_solver_latency_ms`, `max_memory_growth_pct`, `max_ms_per_10k_rows`) with `chk_perf_qa_thresholds`.
- `public.perf_test_suites`: Canonical suite catalog per facility with pass/fail counts and execution timing.
- `public.perf_test_cases`: Individual benchmark assertions (`P0_CRITICAL`, `P1_HIGH`, `P2_MEDIUM`) with baseline vs actual metrics.
- `public.perf_sla_proofs`: Auditable SLA proof records with `sha256_prf_...` provenance seals.
- `public.perf_execution_runs`: Historical benchmark runs with concurrency level, total/passed/failed counts, and `provenance_seal`.
- `public.perf_signoff_approvals`: Immutable two-stage sign-off audit log (`PERF_QA_VERIFIED`, `SRE_LEAD_APPROVED`).
- `public.vw_perf_qa_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Latency Percentiles (`evaluateLatencyPercentiles`)**: Computes deterministic `p50_ms`, `p95_ms`, `p99_ms`; fails with `ERR_PERF_LATENCY_BREACH` if `p95_ms > p95_sla_ms` or `p99_ms > p99_sla_ms`.
2. **Throughput & Error Rate (`evaluateThroughputAndErrorRate`)**: Fails with `ERR_PERF_ERROR_RATE_EXCEEDED` if `error_rate_pct > max_error_rate_pct`, or `ERR_PERF_LOW_THROUGHPUT` if `rps < min_rps`.
3. **Data-Volume Scaling (`evaluateDataVolumeScaling`)**: Normalizes query latency per 10k rows; fails with `ERR_PERF_DEGRADATION` if `ms_per_10k_rows > max_ms_per_10k_rows`.
4. **Solver Convergence (`evaluateSolverConvergenceLatency`)**: Fails with `ERR_PERF_SOLVER_TIMEOUT` if `solve_ms > max_solver_latency_ms`.
5. **Soak Memory Stability (`evaluateSoakMemoryStability`)**: Fails with `ERR_PERF_MEMORY_LEAK` if `growth_pct > max_growth_pct`.
6. **Fail-Closed Sign-off Gate**: Any failing case or non-`PASS` run blocks sign-off (`ERR_PERF_BLOCKED_BY_FAILURE`). Stage transitions must follow `PENDING -> PERF_QA_VERIFIED -> SRE_LEAD_APPROVED` (`ERR_PERF_INVALID_TRANSITION`) with a rationale of at least 8 characters (`ERR_PERF_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates configs, suites, cases, proofs, runs, and sign-offs per ASC.
- Secret values are masked via `maskPerfSecret` (`prf_sec_****_xxxx`).
- Browser-safe Web Crypto (`crypto.subtle.digest`) generates `sha256_prf_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/performanceTestPlanService.js` (re-exported by `src/lib/performanceTestPlanService.js`):
- Evaluators: `evaluateLatencyPercentiles`, `evaluateThroughputAndErrorRate`, `evaluateDataVolumeScaling`, `evaluateSolverConvergenceLatency`, `evaluateSoakMemoryStability`.
- Workflow & Queries: `getPerfConfig`, `updatePerfConfig`, `getPerfTelemetry`, `getPerfSuites`, `getPerfCases`, `getPerfProofs`, `getPerfRuns`, `getPerfSignoffs`, `executePerfSuiteRun`, `injectPerfRegressionProbe`, `approvePerfSignoff`.

## UI / Workflow Requirements
- `src/components/PerformanceTestPlanView.jsx` & `.css`:
  - KPI Telemetry Strip (Pass Rate, Cases Passing, Latest p95 Latency, Solver Latency, Run Status).
  - Run Benchmark Suite button, Concurrency selector, Regression Probe selector & trigger.
  - Suite & Case filterable grid + SLA Proofs & Evidence table.
  - Editable SLA Threshold Config panel + 2-Stage Release Sign-Off workflow.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every run and SLA proof records `provenance_seal` (`sha256_prf_...`), timestamp, actor/triggeredBy, and before/after metric values.

## QA / Test Cases
- `tests/performance-test-plan.test.js` (12 tests):
  - `I9.1` Facility normalization & constants
  - `I9.2` Provenance seal determinism & secret masking
  - `I9.3` Latency percentile evaluator
  - `I9.4` Throughput & error rate evaluator
  - `I9.5` Data-volume scaling evaluator
  - `I9.6` Solver convergence latency evaluator
  - `I9.7` Soak memory stability evaluator
  - `I9.8` SLA threshold config validation
  - `I9.9` Full benchmark suite execution & telemetry
  - `I9.10` Regression probe failure & fail-closed signoff block
  - `I9.11` Sequential 2-stage signoff FSM
  - `I9.12` Static SQL RLS, browser-safe crypto & CSS hygiene checks

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 I9 tests and all Phase 18 (`I0`–`I9`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `159_performance_test_plan.sql`.

## Dependencies
- Upstream: `I0` Master QA Plan (`150_master_qa_plan.sql`), `I8` Scheduling Optimizer Tests (`158_scheduling_optimizer_tests.sql`), `src/App.jsx`.
