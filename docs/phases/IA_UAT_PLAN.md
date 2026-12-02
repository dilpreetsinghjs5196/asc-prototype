# IA UAT PLAN

## Purpose
End-to-end User Acceptance Testing (UAT) by **Admin, Scheduler, Billing, Coder, Finance, Clinical, and Surgeon** personas prior to production go-live.

## Scope
- Define production requirements for multi-persona UAT execution, defect gating, and release sign-off.
- Preserve compatibility with the current ASCANALYST product and Phase 18 (`I0`–`I9`) QA console.
- Use deterministic, auditable rules and `sha256_uat_...` provenance seals for all UAT scenarios, defect logs, and approvals.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18 (`I0`–`I9`) QA infrastructure, `App.jsx` QA sidebar section, and `supabase/migrations/152`–`159` multi-tenant RLS patterns.
- **MISSING (Implemented in IA)**:
  - Database schema (`160_uat_plan.sql` / `_down.sql`) for UAT configs, 7 persona tracks, 14 scenarios, defect logs, execution runs, and sign-off approvals.
  - Deterministic UAT evaluation engine (`src/services/uatPlanService.js` + `src/lib/uatPlanService.js`).
  - Interactive UAT Plan Console (`src/components/UatPlanView.jsx` + `.css`) wired into `src/App.jsx`.
  - Automated 12-test verification suite (`tests/uat-plan.test.js`).

## Target State
- Dedicated `UAT Plan` console under `QA & Production (Phase 18)` in `App.jsx`.
- 7 canonical ASC persona tracks (`PERSONA_ADMIN`, `PERSONA_SCHEDULER`, `PERSONA_BILLING`, `PERSONA_CODER`, `PERSONA_FINANCE`, `PERSONA_CLINICAL`, `PERSONA_SURGEON`) covering 14 deterministic end-to-end UAT scenarios (`UAT-ADM-01`..`UAT-SRG-02`).
- Live `UAT Blocker Probe` to verify fail-closed go-live gating when any scenario fails or a P0/P1 defect is open.
- Sequential 2-stage release sign-off (`PENDING -> UAT_LEAD_VERIFIED -> EXECUTIVE_GO_LIVE_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/160_uat_plan.sql`:
- `public.uat_qa_configs`: Per-facility UAT gate thresholds (`min_persona_coverage_pct`, `max_open_p0_defects`, `max_open_p1_defects`, `require_all_7_personas_signed`) with `chk_uat_qa_thresholds`.
- `public.uat_persona_tracks`: 7 persona track summaries per facility with scenario counts and gate status.
- `public.uat_scenarios`: Individual UAT workflow assertions (`P0_CRITICAL`, `P1_HIGH`, `P2_MEDIUM`) with expected vs actual outcomes and `sha256_scenario_seal`.
- `public.uat_defect_logs`: UAT defect/blocker log with `OPEN` / `RESOLVED` lifecycle and `sha256_defect_seal`.
- `public.uat_execution_runs`: Historical UAT cycle runs with persona coverage, open P0/P1 counts, and `sha256_run_seal`.
- `public.uat_signoff_approvals`: Immutable two-stage sign-off audit log (`UAT_LEAD_VERIFIED`, `EXECUTIVE_GO_LIVE_APPROVED`).
- `public.vw_uat_qa_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Persona Coverage (`evaluatePersonaCoverage`)**: Verifies all 7 canonical ASC personas have passing scenarios with zero failures/blocks (`ERR_UAT_INCOMPLETE_PERSONA_COVERAGE`).
2. **P0/P1 Defect Gate (`evaluateDefectGate`)**: Fails with `ERR_UAT_P0_P1_BLOCKER` if open P0 or P1 defects exceed configured thresholds.
3. **Scenario Readiness (`evaluateScenarioSignoffReadiness`)**: Fails with `ERR_UAT_SCENARIO_FAILURE` if any scenario is `FAIL` or `BLOCKED`.
4. **Persona RBAC Boundary (`evaluateRbacPersonaBoundary`)**: Verifies persona authorization (`ERR_UAT_UNAUTHORIZED_PERSONA`).
5. **Fail-Closed Go-Live Sign-off**: Any failing scenario or open P0/P1 defect blocks sign-off (`ERR_UAT_BLOCKED_BY_DEFECT`). Stage transitions must follow `PENDING -> UAT_LEAD_VERIFIED -> EXECUTIVE_GO_LIVE_APPROVED` (`ERR_UAT_INVALID_TRANSITION`) with a rationale of at least 5 characters (`ERR_UAT_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all UAT configs, tracks, scenarios, defects, runs, and sign-offs per ASC.
- Secret values are masked via `maskUatSecret` (`uat_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_uat_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/uatPlanService.js` (re-exported by `src/lib/uatPlanService.js`):
- Evaluators: `evaluatePersonaCoverage`, `evaluateDefectGate`, `evaluateScenarioSignoffReadiness`, `evaluateRbacPersonaBoundary`, `evaluateExecutiveGoLiveReadiness`.
- Workflow & Queries: `getUatConfig`, `updateUatConfig`, `getUatTelemetry`, `getUatPersonaTracks`, `getUatScenarios`, `getUatDefects`, `getUatRuns`, `getUatSignoffs`, `executeUatCycleRun`, `injectUatDefectProbe`, `approveUatSignoff`.

## UI / Workflow Requirements
- `src/components/UatPlanView.jsx` & `.css`:
  - KPI Telemetry Strip (Personas Passing, Scenarios Passing, Open P0/P1 Defects, Gate Status, Health).
  - 7-Persona UAT Track Coverage cards.
  - Filterable Scenarios table (by Persona and Status).
  - UAT Blocker Probe, Gate Policy editor, 2-Stage Go-Live Sign-Off panel, and Defect Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every scenario, defect, cycle run, and sign-off records `sha256_...` provenance seal, timestamp, actor email/role, and outcome.

## QA / Test Cases
- `tests/uat-plan.test.js` (12 tests): `IA.1`–`IA.12` covering persona coverage, defect gate, scenario readiness, RBAC boundary, go-live gate, config validation, cycle execution, filtering, blocker probe, sequential sign-off FSM, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 IA tests and all Phase 18 (`I0`–`IA`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `160_uat_plan.sql`.

## Dependencies
- Upstream: `I0`–`I9` Phase 18 QA modules (`150`–`159`), `src/App.jsx`.

## Definition of Done
All 9 Phase IA files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
