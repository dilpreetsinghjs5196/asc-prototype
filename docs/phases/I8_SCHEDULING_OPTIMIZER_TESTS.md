# I8 SCHEDULING OPTIMIZER TESTS

## Purpose
Constraint validity and objective-quality test cases for the CP-SAT OR Scheduling Optimizer.

## Scope
- Define production requirements for OR scheduling optimizer QA and constraint verification.
- Preserve compatibility with ASCANALYST CP-SAT Schedule Optimizer, Block Schedule, and Next Best Case Matcher modules.
- Enforce deterministic hard-constraint verification, monotonic NOI objective uplift, and immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual OR QA → Medical Director release sign-off.

## Current State
- **KEEP:** Existing Phase 17/18 CP-SAT Schedule Optimizer and OR Block Schedule services.
- **KEEP:** Phase I0–I7 multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated Scheduling Optimizer Tests & CP-SAT QA suite (`158_scheduling_optimizer_tests.sql`, `schedulingOptimizerTestsService.js`, `SchedulingOptimizerTestsView.jsx`).

## Target State
- Facility-scoped Optimizer QA configuration (`opt_qa_configs`) governing min turnover buffer (`25m`), max overtime (`30m`), min NOI uplift (`5.00%`), surgeon no-overlap enforcement, and P0 release-blocking.
- 5 canonical optimizer suites (`SUITE_OPT_ROOM_NO_OVERLAP`, `SUITE_OPT_SURGEON_CONFLICT`, `SUITE_OPT_TURNOVER_BUFFER`, `SUITE_OPT_BLOCK_CAPACITY`, `SUITE_OPT_OBJECTIVE_QUALITY`) with 10 seeded P0/P1/P2 assertions and 2 hard-constraint invariant proofs.
- Interactive UI with KPI strip, Constraint Suites & Probe table, Hard Constraint Proofs grid, CP-SAT Feasibility Sandbox, and sequential OR QA → Medical Director sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/158_scheduling_optimizer_tests.sql` (rollback: `158_scheduling_optimizer_tests_down.sql`)
- `opt_qa_configs`, `opt_test_suites`, `opt_test_cases`, `opt_constraint_proofs`, `opt_execution_runs`, `opt_signoff_approvals`, and view `vw_opt_qa_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **Room Disjointness & Turnover:** Consecutive cases in the same OR room must satisfy `next.start_min - prev.end_min >= min_turnover_minutes` (`CONFLICT_FREE` vs `ERR_OPT_ROOM_OVERLAP`).
- **Surgeon No-Overlap:** A surgeon cannot be assigned to overlapping `[start_min, end_min]` intervals across rooms (`ERR_OPT_SURGEON_DOUBLE_BOOKED`).
- **Overtime Horizon:** `MAX(0, last_case_end_min - block_end_min) <= max_overtime_minutes` (`ERR_OPT_OVERTIME_EXCEEDED`).
- **Resource Feasibility:** Required equipment trays and anesthesia slots must be satisfied (`ERR_OPT_RESOURCE_SHORTAGE`).
- **Objective Uplift:** Optimized NOI uplift % `>= min_uplift_pct` and `optimized_util_pct >= baseline_util_pct` (`OBJECTIVE_IMPROVED` vs `ERR_OPT_OBJECTIVE_REGRESSION`).
- **Release Gate FSM:** `PENDING → OR_QA_VERIFIED → MEDICAL_DIR_APPROVED`, blocked on open constraint failures or invariant violations.

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on sign-off transitions.
- Browser-safe `sha256Hex` provenance seals (`sha256_opt_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/schedulingOptimizerTestsService.js` (facade: `src/lib/schedulingOptimizerTestsService.js`):
- Evaluators: `evaluateRoomNoOverlapAndTurnover`, `evaluateSurgeonDoubleBooking`, `evaluateBlockCapacityAndOvertime`, `evaluateEquipmentAndAnesthesiaConstraint`, `evaluateObjectiveUpliftQuality`
- Queries/Mutations: `getOptConfig`, `updateOptConfig`, `getOptTelemetry`, `getOptSuites`, `getOptCases`, `getOptProofs`, `getOptRuns`, `getOptSignoffs`, `executeOptSuiteRun`, `injectOptConstraintProbe`, `approveOptSignoff`

## UI / Workflow Requirements
- Component: `src/components/SchedulingOptimizerTestsView.jsx` & `SchedulingOptimizerTestsView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'scheduling_optimizer_tests'`).

## Audit / Provenance
- 64-character `sha256_opt_...` provenance seals on test cases, invariant proofs, execution runs, and sign-offs.

## QA / Test Cases
- `tests/scheduling-optimizer-tests.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/scheduling-optimizer-tests.test.js` and Phase I0–I7 suites).
- Tenant isolation and hard constraint feasibility verified.

## Dependencies
- Phase I0–I7 (`148`, `150`, `152`, `153`, `154`, `155`, `156`, `157`).

## Definition of Done
Data model, deterministic optimizer evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/158_scheduling_optimizer_tests.sql` & `_down.sql`
- `src/services/schedulingOptimizerTestsService.js` & `src/lib/schedulingOptimizerTestsService.js`
- `src/components/SchedulingOptimizerTestsView.jsx` & `.css`
- `src/App.jsx`
- `tests/scheduling-optimizer-tests.test.js`
- `docs/phases/I8_SCHEDULING_OPTIMIZER_TESTS.md`
