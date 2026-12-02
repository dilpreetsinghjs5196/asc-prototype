# J6 CHANGE MANAGEMENT

## Purpose
Change control, communication, training, and release notes.

## Scope
- Define production requirements for **Phase J6: Change Management** under **Module 19: Operations**.
- Preserve compatibility with the current ASCANALYST product where appropriate.
- Use deterministic, auditable rules for change-control gating, communication lead-time checks, training completion thresholds, and release-note completeness.
- Enforce organization/facility tenancy (`facility_id` + PostgreSQL RLS) and RBAC (`Change_Manager`, `CAB_Chair`, `Release_Lead`, `Facility_Admin`).

## Current State
| Component | Classification | Notes |
| --- | --- | --- |
| Formal CAB & change-request registry | **MISSING** | No multi-tenant table for tracking Normal/Standard/Emergency changes, rollback plans, or PIR closure. |
| Communication lead-time & notice verification | **MISSING** | No deterministic check ensuring advance stakeholder notice prior to maintenance windows. |
| Role-based training & SOP readiness gate | **MISSING** | No tracked training completion percentage (`>= 95%`) before releasing workflow-impacting changes. |
| Release notes & changelog registry | **MISSING** | No structured release-note completeness check (version, summary, breaking changes, rollback link). |
| Sequential Change Manager -> CAB sign-off workflow | **MISSING** | No dual-gate sign-off FSM (`PENDING -> CHANGE_MANAGER_APPROVED -> CAB_RELEASE_CERTIFIED`). |
| Facility navigation & `App.jsx` shell | **KEEP** | Reuse `App.jsx` sidebar under `OPERATIONS (PHASE 19)` (`change_management`). |

## Target State
- Dedicated **Change Management (J6)** operational command center inside `App.jsx` (`activeTab === 'change_management'`).
- 5 canonical change-management domains (`CHM_CAB_GOVERNANCE`, `CHM_COMMUNICATION_PLAN`, `CHM_TRAINING_READINESS`, `CHM_RELEASE_NOTES`, `CHM_POST_IMPLEMENTATION`) and 10 verifiable controls (`CHM-CAB-01`..`CHM-PIR-02`).
- Deterministic evaluators for risk/CAB approval, communication lead time, training completion threshold, release-notes completeness, and overall release readiness.
- Full change-request log (`chm_change_requests`), sealed audit runs (`chm_execution_runs`), and sequential Change Manager -> CAB Release certification (`chm_signoff_approvals`).

## Data Model / Schema
Migration `169_change_management.sql` (`169_change_management_down.sql` for rollback) creates 6 multi-tenant RLS-protected tables scoped by `facility_id` (`app.current_facility_id`):
1. `chm_configs`: facility-level thresholds (`min_notice_hours`, `min_training_pct`, `require_cab_for_high_risk`, `require_release_notes`, `require_pir_closure`, `chm_secret_masked`, `health_status`), constrained by `chk_chm_thresholds`.
2. `chm_domain_tracks`: 5 domain readiness summaries per facility.
3. `chm_controls`: 10 change-control checks (`CHM-CAB-01`..`CHM-PIR-02`) with evidence, notice hours, training %, and status (`PASS`, `FAIL`, `WARN`).
4. `chm_change_requests`: tracked change records (`change_code`, `title`, `change_type`, `risk_tier`, `release_version`, `notice_hours`, `training_completion_pct`, `release_notes_complete`, `rollback_verified`, `cab_approved`, `pir_status`, `status`).
5. `chm_execution_runs`: immutable audit runs with `sha256_chm_*` provenance seals.
6. `chm_signoff_approvals`: sequential sign-off records (`PENDING -> CHANGE_MANAGER_APPROVED -> CAB_RELEASE_CERTIFIED`).
- View `vw_chm_telemetry`: facility-level aggregated readiness metrics.

## Business Rules
- `min_notice_hours` must be in `[1, 720]`; `min_training_pct` must be in `[50, 100]`.
- `evaluateChangeRiskAndApproval`: `HIGH` and `CRITICAL` changes require both CAB approval and a verified rollback plan (`ERR_CHM_CAB_UNAPPROVED` / `ERR_CHM_ROLLBACK_MISSING`).
- `evaluateCommunicationLeadTime`: `NORMAL`/`STANDARD` changes require `notice_hours >= min_notice_hours`; `EMERGENCY` changes require `post_notice_within_1h === true`.
- `evaluateTrainingCompletionGate`: user-facing/workflow changes require `training_completion_pct >= min_training_pct`.
- `evaluateReleaseNotesCompleteness`: requires `release_version`, `summary`, `breaking_changes_disclosed`, and `rollback_link`.
- `evaluateChangeReleaseReadiness`: blocks certification if any control fails, CAB approval is missing, notice lead time is insufficient, training is below threshold, or release notes are incomplete.
- Sequential sign-off FSM strictly enforces `PENDING -> CHANGE_MANAGER_APPROVED -> CAB_RELEASE_CERTIFIED`.

## Permissions / Security
- Tenant isolation enforced via `facility_id` + PostgreSQL RLS (`app.current_facility_id`).
- Secret references masked (`chm_sec_****_<last4>`).
- Change Manager approval requires `Change_Manager` or `Release_Lead` role; CAB Release certification requires `CAB_Chair` or `Facility_Admin` role.

## API / Service Requirements
- `src/services/changeManagementService.js` (re-exported via `src/lib/changeManagementService.js`):
  - `getChmConfig`, `updateChmConfig`, `getChmTelemetry`, `getChmDomains`, `getChmControls`, `getChmChangeRequests`, `getChmRuns`, `getChmSignoffs`
  - `executeChmAuditRun`, `injectChmChangeProbe`, `approveChmSignoff`
  - Deterministic evaluators: `evaluateChangeRiskAndApproval`, `evaluateCommunicationLeadTime`, `evaluateTrainingCompletionGate`, `evaluateReleaseNotesCompleteness`, `evaluateChangeReleaseReadiness`

## UI / Workflow Requirements
- Component: `src/components/ChangeManagementView.jsx` + `src/components/ChangeManagementView.css`
- Displays KPI summary strip (Overall Readiness, Controls Passing, Notice Lead-Time Target, Training Threshold, Release Notes Gate, Sign-off Stage), Domain Tracks grid, Controls table with domain/status filters, Change Request & Release Notes Log, Policy Config editor, Violation Probe simulator, and Sequential Sign-off workflow.

## Audit / Provenance
- Every audit run, probe injection, and sign-off transition computes a deterministic browser-safe `sha256_chm_*` provenance seal via `sha256Hex` from `src/utils/isomorphicSha256.js`.

## QA / Test Cases
- `tests/change-management.test.js` (`J6.1`–`J6.12`) covering facility normalization, provenance seal & secret masking, all 5 deterministic evaluators, config validation, audit execution, filtering, probe injection/recovery, sequential FSM, multi-tenant isolation, and static SQL/CSS/crypto hygiene.

## Acceptance Criteria
- Build passes (`npm run build`).
- Lint passes (`npx eslint`).
- All Phase 18–19 Node tests pass (`node --test`).
- No mock/placeholder values presented as production truth.
- Multi-tenant isolation verified.

## Dependencies
- `supabase/migrations/169_change_management.sql`
- `src/utils/isomorphicSha256.js`
- `src/App.jsx` (`OPERATIONS (PHASE 19)` navigation section)

## Definition of Done
Data model, deterministic evaluators, RBAC/RLS boundaries, UI states, spec docs, unit/integration tests, lint, build, and commit on `qa-works` are all complete and verified.

## Implementation Notes
- Migration: `supabase/migrations/169_change_management.sql` (+ `_down.sql`).
- Service: `src/services/changeManagementService.js` + `src/lib/changeManagementService.js`.
- UI: `src/components/ChangeManagementView.jsx` + `src/components/ChangeManagementView.css` wired into `src/App.jsx`.
- Tests: `tests/change-management.test.js` (`J6.1`–`J6.12`).
