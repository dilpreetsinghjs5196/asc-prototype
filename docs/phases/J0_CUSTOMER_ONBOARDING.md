# J0 CUSTOMER ONBOARDING

## Purpose
Customer onboarding workflow, RACI responsibilities (`ASC_CUSTOMER`, `ASCANALYST_IMPL`, `SHARED`), and 30-day go-live milestones.

## Scope
- Define production requirements for onboarding new ASC facilities onto ASCANALYST.
- Preserve compatibility with the current ASCANALYST product and Phase 18 (`I0`–`IC`) QA/Release framework.
- Use deterministic, auditable rules and `sha256_onb_...` provenance seals for all onboarding tasks, blockers, and go-live acceptances.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18 (`I0`–`IC`) QA & Release infrastructure, `App.jsx` sidebar navigation, and `supabase/migrations/150`–`162` multi-tenant RLS patterns.
- **MISSING (Implemented in J0)**:
  - Database schema (`163_customer_onboarding.sql` / `_down.sql`) for onboarding SLA configs, 5 milestone phases, 10 RACI tasks, blocker logs, readiness runs, and customer acceptance sign-offs.
  - Deterministic onboarding workflow engine (`src/services/customerOnboardingService.js` + `src/lib/customerOnboardingService.js`).
  - Interactive Customer Onboarding Console (`src/components/CustomerOnboardingView.jsx` + `.css`) wired into `src/App.jsx` under `Operations (Phase 19)`.
  - Automated 12-test verification suite (`tests/customer-onboarding.test.js`).

## Target State
- Dedicated `Customer Onboarding` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical 30-day onboarding milestones (`MILESTONE_CONTRACT_KICKOFF`, `MILESTONE_DATA_CONNECTORS`, `MILESTONE_MASTER_DATA_FEE_LOAD`, `MILESTONE_PARALLEL_RUN_UAT`, `MILESTONE_GO_LIVE_HANDOFF`) covering 10 deterministic tasks (`ONB-KCK-01`..`ONB-GOL-02`).
- Live `Onboarding Blocker Probe` to verify fail-closed go-live gating when any task is blocked.
- Sequential 2-stage go-live handoff sign-off (`PENDING -> IMPL_LEAD_VERIFIED -> CUSTOMER_GO_LIVE_ACCEPTED`).

## Data Model / Schema
Implemented in `supabase/migrations/163_customer_onboarding.sql`:
- `public.onb_configs`: Per-facility onboarding SLA policy (`target_go_live_days`, `require_baa_signed`, `require_parallel_reconciliation`, `max_open_p0_blockers`) with `chk_onb_thresholds`.
- `public.onb_milestone_phases`: 5 milestone phase summaries per facility with owner party and target day.
- `public.onb_checklist_tasks`: 10 RACI tasks (`ASC_CUSTOMER`, `ASCANALYST_IMPL`, `SHARED`) with deliverable specs, evidence notes, and `sha256_task_seal`.
- `public.onb_blocker_logs`: Onboarding blocker log (`OPEN` / `RESOLVED`) with `sha256_blocker_seal`.
- `public.onb_execution_runs`: Historical readiness audit runs with `completion_pct`, open P0 counts, and `sha256_run_seal`.
- `public.onb_signoff_approvals`: Immutable two-stage sign-off audit log (`IMPL_LEAD_VERIFIED`, `CUSTOMER_GO_LIVE_ACCEPTED`).
- `public.vw_onb_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Milestone Timeline (`evaluateMilestoneTimeline`)**: Verifies current day <= `target_go_live_days` (`ERR_ONB_TIMELINE_SLIPPAGE`).
2. **Responsibility Readiness (`evaluateResponsibilityReadiness`)**: Tracks completion per RACI party (`ERR_ONB_PARTY_TASK_INCOMPLETE`).
3. **BAA & Connectors Gate (`evaluateConnectorAndBaaGate`)**: Requires signed BAA, EHR feed, and Clearinghouse 837/835 (`ERR_ONB_PREREQUISITE_MISSING`).
4. **Parallel Run Reconciliation (`evaluateParallelRunReconciliation`)**: Enforces <= \$0.01 ledger variance and UAT sign-off (`ERR_ONB_RECONCILIATION_VARIANCE`).
5. **Fail-Closed Go-Live Handoff**: Any blocked task or open P0/P1 blocker prevents acceptance (`ERR_ONB_BLOCKED_BY_INCOMPLETE_TASKS`). Stage transitions must follow `PENDING -> IMPL_LEAD_VERIFIED -> CUSTOMER_GO_LIVE_ACCEPTED` (`ERR_ONB_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_ONB_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all onboarding configs, milestones, tasks, blockers, runs, and sign-offs per ASC.
- Workspace tokens are masked via `maskOnbSecret` (`onb_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_onb_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/customerOnboardingService.js` (re-exported by `src/lib/customerOnboardingService.js`):
- Evaluators: `evaluateMilestoneTimeline`, `evaluateResponsibilityReadiness`, `evaluateConnectorAndBaaGate`, `evaluateParallelRunReconciliation`, `evaluateGoLiveHandoffGate`.
- Workflow & Queries: `getOnbConfig`, `updateOnbConfig`, `getOnbTelemetry`, `getOnbMilestones`, `getOnbTasks`, `getOnbBlockers`, `getOnbRuns`, `getOnbSignoffs`, `executeOnbReadinessRun`, `injectOnbBlockerProbe`, `approveOnbSignoff`.

## UI / Workflow Requirements
- `src/components/CustomerOnboardingView.jsx` & `.css`:
  - KPI Telemetry Strip (Milestones Complete, Tasks Completed, Completion %, Open P0 Blockers, Track Health).
  - 5-Stage 30-Day Onboarding Milestone cards.
  - Filterable Onboarding Tasks & RACI table (by Milestone and Responsibility Party).
  - Onboarding Blocker Probe, Onboarding SLA Policy editor, 2-Stage Go-Live Handoff Sign-Off panel, and Blocker Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every task, blocker, readiness run, and sign-off records `sha256_...` provenance seal, timestamp, actor email/role, and outcome.

## QA / Test Cases
- `tests/customer-onboarding.test.js` (12 tests): `J0.1`–`J0.12` covering milestone timeline, RACI party readiness, BAA/connector gate, parallel run reconciliation, go-live gate, config validation, audit execution, filtering, blocker probe, sequential sign-off FSM, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J0 tests and all Phase 18 (`I0`–`IC`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `163_customer_onboarding.sql`.

## Dependencies
- Upstream: Phase 18 (`I0`–`IC`), `src/App.jsx`.

## Definition of Done
All 9 Phase J0 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
