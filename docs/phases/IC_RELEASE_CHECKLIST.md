# IC RELEASE CHECKLIST

## Purpose
Production release checklist and go-live gating criteria consolidating Build/Lint/Tests, Migrations/RLS, Financial/RCM/AI sign-offs, Performance/UAT/Security certifications, and Rollback Runbook readiness.

## Scope
- Define production release gating criteria and cutover sign-off requirements.
- Preserve compatibility with the current ASCANALYST product and Phase 18 (`I0`–`IB`) QA console.
- Use deterministic, auditable rules and `sha256_rel_...` provenance seals for all checklist items, blockers, runs, and approvals.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18 (`I0`–`IB`) QA infrastructure, `App.jsx` QA sidebar section, and `supabase/migrations/150`–`161` multi-tenant RLS patterns.
- **MISSING (Implemented in IC)**:
  - Database schema (`162_release_checklist.sql` / `_down.sql`) for release policy configs, 5 gate domains, 10 checklist items, blocker logs, release audit runs, and production go-live sign-offs.
  - Deterministic release evaluation engine (`src/services/releaseChecklistService.js` + `src/lib/releaseChecklistService.js`).
  - Interactive Release Checklist Console (`src/components/ReleaseChecklistView.jsx` + `.css`) wired into `src/App.jsx`.
  - Automated 12-test verification suite (`tests/release-checklist.test.js`).

## Target State
- Dedicated `Release Checklist` console under `QA & Production (Phase 18)` in `App.jsx`.
- 5 canonical release gate domains (`GATE_BUILD_LINT_TESTS`, `GATE_DB_MIGRATIONS_RLS`, `GATE_FINANCIAL_RCM_AI`, `GATE_PERF_UAT_SECURITY`, `GATE_ROLLBACK_RUNBOOK`) covering 10 deterministic checklist items (`REL-BLD-01`..`REL-RUN-02`).
- Live `Release Blocker Probe` to verify fail-closed go-live gating when any checklist item fails or a P0/P1 blocker is open.
- Sequential 2-stage release sign-off (`PENDING -> RELEASE_MANAGER_VERIFIED -> PRODUCTION_GO_LIVE_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/162_release_checklist.sql`:
- `public.rel_qa_configs`: Per-facility release policy (`require_zero_p0_p1`, `require_all_phase18_gates`, `rollback_window_minutes`, `min_test_pass_rate_pct`) with `chk_rel_qa_thresholds`.
- `public.rel_gate_domains`: 5 release gate domain summaries per facility.
- `public.rel_checklist_items`: 10 release readiness items (`P0_CRITICAL`, `P1_HIGH`) with acceptance criteria, verification evidence, and `sha256_item_seal`.
- `public.rel_blocker_logs`: Release blocker log (`OPEN` / `RESOLVED`) with `sha256_blocker_seal`.
- `public.rel_execution_runs`: Historical release audit runs with `release_version`, open blocker counts, and `sha256_run_seal`.
- `public.rel_signoff_approvals`: Immutable two-stage sign-off audit log (`RELEASE_MANAGER_VERIFIED`, `PRODUCTION_GO_LIVE_APPROVED`).
- `public.vw_rel_qa_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Build/Lint/Test Gate (`evaluateBuildLintTestGate`)**: Requires green Vite build, 0 ESLint errors, and >= `min_pass_rate_pct` (`ERR_REL_BUILD_TEST_FAILED`).
2. **Migration & RLS Gate (`evaluateMigrationRollbackGate`)**: Verifies paired up/down migrations and RLS enabled (`ERR_REL_MIGRATION_OR_RLS_GAP`).
3. **Phase 18 Sign-Off Matrix (`evaluatePhase18SignoffMatrix`)**: Verifies all upstream Phase 18 gates (`I0`–`IB`) are signed (`ERR_REL_UPSTREAM_GATE_MISSING`).
4. **Rollback Readiness (`evaluateRollbackReadiness`)**: Verifies cutover runbook and rollback drill <= 15 minutes (`ERR_REL_ROLLBACK_UNREADY`).
5. **Fail-Closed Go-Live Gate**: Any failing item or open P0/P1 blocker holds production go-live (`ERR_REL_BLOCKED_BY_GATE_FAILURE`). Stage transitions must follow `PENDING -> RELEASE_MANAGER_VERIFIED -> PRODUCTION_GO_LIVE_APPROVED` (`ERR_REL_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_REL_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all release configs, gate domains, items, blockers, runs, and sign-offs per ASC.
- Secret tokens are masked via `maskRelSecret` (`rel_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_rel_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/releaseChecklistService.js` (re-exported by `src/lib/releaseChecklistService.js`):
- Evaluators: `evaluateBuildLintTestGate`, `evaluateMigrationRollbackGate`, `evaluatePhase18SignoffMatrix`, `evaluateRollbackReadiness`, `evaluateReleaseGoLiveGate`.
- Workflow & Queries: `getRelConfig`, `updateRelConfig`, `getRelTelemetry`, `getRelGateDomains`, `getRelChecklistItems`, `getRelBlockers`, `getRelRuns`, `getRelSignoffs`, `executeRelChecklistRun`, `injectRelBlockerProbe`, `approveRelSignoff`.

## UI / Workflow Requirements
- `src/components/ReleaseChecklistView.jsx` & `.css`:
  - KPI Telemetry Strip (Gate Domains, Checklist Items, Open P0/P1 Blockers, Gate Result, Release Status).
  - 5-Domain Release Readiness Gate cards.
  - Filterable Release Checklist Items table (by Gate Domain and Status).
  - Release Blocker Probe, Release Gate Policy editor, 2-Stage Production Go-Live Sign-Off panel, and Release Blocker Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every checklist item, blocker, audit run, and sign-off records `sha256_...` provenance seal, timestamp, actor email/role, and outcome.

## QA / Test Cases
- `tests/release-checklist.test.js` (12 tests): `IC.1`–`IC.12` covering build/lint/test gate, migration/RLS gate, Phase 18 sign-off matrix, rollback readiness, go-live gate, config validation, audit execution, filtering, blocker probe, sequential sign-off FSM, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 IC tests and all Phase 18 (`I0`–`IC`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `162_release_checklist.sql`.

## Dependencies
- Upstream: `I0`–`IB` Phase 18 QA modules (`150`–`161`), `src/App.jsx`.

## Definition of Done
All 9 Phase IC files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
