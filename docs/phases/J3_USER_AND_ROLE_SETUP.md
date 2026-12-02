# J3 USER AND ROLE SETUP

## Purpose
User invitation, least-privilege role assignment, Segregation of Duties (SoD), MFA enforcement, and periodic access-review certification process.

## Scope
- Define production requirements for user onboarding/invitations, RBAC role assignments, and quarterly access reviews.
- Preserve compatibility with the current ASCANALYST product and Phase 18–19 (`I0`–`J2`) architecture.
- Use deterministic, auditable rules and `sha256_urs_...` provenance seals for all user invitations, role changes, and CISO access certifications.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Existing `UserManagement.jsx`, `RoleManagement.jsx`, `rbacService.js`, and `supabase/migrations/150`–`165` multi-tenant RLS patterns.
- **MISSING (Implemented in J3)**:
  - Database schema (`166_user_and_role_setup.sql` / `_down.sql`) for IAM governance policies, 5 access domains, user/role assignments, access-review audit logs, review runs, and CISO certification sign-offs.
  - Deterministic IAM & access-review engine (`src/services/userAndRoleSetupService.js` + `src/lib/userAndRoleSetupService.js`).
  - Interactive User & Role Setup Console (`src/components/UserRoleSetupView.jsx` + `.css`) wired into `src/App.jsx` under `OPERATIONS (PHASE 19)`.
  - Automated 12-test verification suite (`tests/user-and-role-setup.test.js`).

## Target State
- Dedicated `User & Role Setup (J3)` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical IAM domains (`IAM_USER_INVITATION`, `IAM_ROLE_ASSIGNMENT`, `IAM_SEGREGATION_OF_DUTIES`, `IAM_ACCESS_REVIEW_CERT`, `IAM_OFFBOARDING_AUDIT`) covering 10 canonical RBAC roles (`org_admin`, `facility_admin`, `scheduler`, `billing_specialist`, `coder`, `finance_cfo`, `clinical_director`, `surgeon`, `auditor_readonly`, `ai_ops_reviewer`).
- Live user invitation form, access violation probe, and sequential 2-stage certification (`PENDING -> IAM_ADMIN_REVIEWED -> CISO_ACCESS_CERTIFIED`).

## Data Model / Schema
Implemented in `supabase/migrations/166_user_and_role_setup.sql`:
- `public.urs_configs`: Per-facility IAM policy (`invite_expiry_hours`, `require_mfa_all_roles`, `access_review_cadence_days`, `stale_account_days`, `enforce_sod_rules`) with `chk_urs_thresholds`.
- `public.urs_domain_tracks`: 5 IAM domain summaries per facility.
- `public.urs_user_assignments`: User & role assignments with `invite_status`, `mfa_enabled`, `last_login_days_ago`, `sod_conflict`, `review_status`, and `sha256_assignment_seal`.
- `public.urs_access_review_logs`: Immutable IAM invitation, violation & recertification audit log with `sha256_event_seal`.
- `public.urs_review_runs`: Historical access review runs with `mfa_compliance_pct` and `sha256_run_seal`.
- `public.urs_signoff_approvals`: Immutable two-stage certification log (`IAM_ADMIN_REVIEWED`, `CISO_ACCESS_CERTIFIED`).
- `public.vw_urs_telemetry`: Aggregated facility-level IAM telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Invitation Policy (`evaluateUserInvitationPolicy`)**: Valid email, canonical RBAC role, 1..168h expiry, and MFA required (`ERR_URS_INVALID_INVITE`).
2. **Least Privilege (`evaluateRoleLeastPrivilege`)**: Facility-scoped and MFA enabled (`ERR_URS_PRIVILEGE_VIOLATION`).
3. **Segregation of Duties (`evaluateSegregationOfDuties`)**: Blocks `coder` + `billing_specialist` and `facility_admin` + `finance_cfo` (`ERR_URS_SOD_CONFLICT`).
4. **Access Staleness (`evaluateAccessReviewStaleness`)**: Flags accounts inactive > `stale_account_days` or uncertified (`ERR_URS_STALE_OR_UNREVIEWED`).
5. **Fail-Closed CISO Certification**: Any flagged user, MFA gap, or SoD conflict blocks certification (`ERR_URS_BLOCKED_BY_VIOLATION`). Stage transitions must follow `PENDING -> IAM_ADMIN_REVIEWED -> CISO_ACCESS_CERTIFIED` (`ERR_URS_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_URS_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all IAM configs, domains, assignments, logs, runs, and sign-offs per ASC.
- IAM tokens are masked via `maskUrsSecret` (`urs_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_urs_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/userAndRoleSetupService.js` (re-exported by `src/lib/userAndRoleSetupService.js`):
- Evaluators: `evaluateUserInvitationPolicy`, `evaluateRoleLeastPrivilege`, `evaluateSegregationOfDuties`, `evaluateAccessReviewStaleness`, `evaluateIamCertificationReadiness`.
- Workflow & Queries: `getUrsConfig`, `updateUrsConfig`, `getUrsTelemetry`, `getUrsDomains`, `getUrsAssignments`, `getUrsLogs`, `getUrsRuns`, `getUrsSignoffs`, `inviteUrsUser`, `executeUrsAccessReviewRun`, `injectUrsViolationProbe`, `approveUrsSignoff`.

## UI / Workflow Requirements
- `src/components/UserRoleSetupView.jsx` & `.css`:
  - KPI Telemetry Strip (IAM Domains, Users Certified, MFA Compliance %, Flagged Users, IAM Health).
  - 5-Domain Access Governance cards.
  - Filterable User & Role Assignments table (by Role and Review Status).
  - Invite User & Assign Role form, Access Violation Probe, IAM Governance Policy editor, 2-Stage Access Certification panel, and Audit Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every invitation, assignment, violation, review run, and certification records `sha256_urs_...` provenance seal, timestamp, and actor email/role.

## QA / Test Cases
- `tests/user-and-role-setup.test.js` (12 tests): `J3.1`–`J3.12` covering invitation policy, least privilege, SoD conflicts, staleness, config validation, user invitation + review run, filtering, violation probe, sequential certification FSM, multi-tenant isolation, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J3 tests and all Phase 18–19 (`I0`–`J3`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `166_user_and_role_setup.sql`.

## Dependencies
- Upstream: `J0`–`J2` (`163`–`165`), `rbacService.js`, `src/App.jsx`.

## Definition of Done
All 9 Phase J3 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
