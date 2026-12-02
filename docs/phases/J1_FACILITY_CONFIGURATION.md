# J1 FACILITY CONFIGURATION

## Purpose
Centralized facility settings, financial assumptions, Operating Rooms (ORs), users/RBAC, payers, and vendors governance.

## Scope
- Define production requirements for facility-level configuration, financial parameter bounds, and auditability.
- Preserve compatibility with the current ASCANALYST product and Phase 18–19 (`I0`–`J0`) architecture.
- Use deterministic, auditable rules and `sha256_fcfg_...` provenance seals for all configuration items, changes, and CFO sign-offs.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Existing `FacilityManagement.jsx`, `OperatingRoomMaster.jsx`, `UserManagement.jsx`, `PayerMaster.jsx`, and `supabase/migrations/150`–`163` multi-tenant RLS patterns.
- **MISSING (Implemented in J1)**:
  - Database schema (`164_facility_configuration.sql` / `_down.sql`) for unified facility configuration profiles, 5 domain audits, 10 baseline config items, immutable change logs, validation runs, and CFO sign-offs.
  - Deterministic configuration validation engine (`src/services/facilityConfigurationService.js` + `src/lib/facilityConfigurationService.js`).
  - Interactive Facility Configuration Console (`src/components/FacilityConfigurationView.jsx` + `.css`) wired into `src/App.jsx` under `OPERATIONS (PHASE 19)`.
  - Automated 12-test verification suite (`tests/facility-configuration.test.js`).

## Target State
- Dedicated `Facility Config (J1)` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical configuration domains (`DOMAIN_FACILITY_SETTINGS`, `DOMAIN_FINANCIAL_ASSUMPTIONS`, `DOMAIN_OPERATING_ROOMS`, `DOMAIN_USERS_RBAC`, `DOMAIN_PAYERS_VENDORS`) covering 10 deterministic baseline checks (`FCFG-SET-01`..`FCFG-PVN-02`).
- Immutable before/after audit log on every financial assumption or OR parameter update.
- Sequential 2-stage configuration sign-off (`PENDING -> FACILITY_ADMIN_VERIFIED -> CFO_CONFIG_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/164_facility_configuration.sql`:
- `public.fcfg_profiles`: Facility identity (NPI, CCN, timezone), financial assumptions (`or_overhead_per_min_usd`, `labor_burden_pct`, `target_net_margin_pct`, `target_dso_days`), and OR parameters (`default_turnover_min`, `active_or_count`) with `chk_fcfg_bounds`.
- `public.fcfg_domain_audits`: 5 domain readiness summaries per facility.
- `public.fcfg_config_items`: 10 configuration baseline items (`P0_CRITICAL`, `P1_HIGH`) with configured values, validation rules, and `sha256_item_seal`.
- `public.fcfg_change_logs`: Immutable before/after audit trail with actor email and `sha256_change_seal`.
- `public.fcfg_validation_runs`: Historical configuration validation runs with `sha256_run_seal`.
- `public.fcfg_signoff_approvals`: Immutable two-stage sign-off audit log (`FACILITY_ADMIN_VERIFIED`, `CFO_CONFIG_APPROVED`).
- `public.vw_fcfg_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Identity & NPI/CCN (`evaluateFacilityIdentityNpi`)**: Validates 10-digit NPI, >= 6-char CCN, and IANA timezone (`ERR_FCFG_INVALID_IDENTITY`).
2. **Financial Assumptions (`evaluateFinancialAssumptions`)**: Enforces `or_overhead_per_min_usd > 0`, `labor_burden_pct` 0..100%, `target_net_margin_pct` 0..100%, and `target_dso_days` 1..180 (`ERR_FCFG_INVALID_ASSUMPTION`).
3. **OR Capacity (`evaluateOrRoomCapacityConfig`)**: Enforces >= 1 active OR and 5..120m turnover buffer (`ERR_FCFG_INVALID_OR_CONFIG`).
4. **Users & RBAC (`evaluateUserRbacProvisioning`)**: Requires >= 1 active Facility Admin and MFA enforced (`ERR_FCFG_RBAC_UNSAFE`).
5. **Payers & Vendors (`evaluatePayerVendorReadiness`)**: Requires >= 1 active payer/vendor and 0 unmapped payers (`ERR_FCFG_UNMAPPED_PAYER_VENDOR`).
6. **Fail-Closed CFO Sign-Off**: Any invalid item or config drift blocks approval (`ERR_FCFG_BLOCKED_BY_INVALID_ITEM`). Stage transitions must follow `PENDING -> FACILITY_ADMIN_VERIFIED -> CFO_CONFIG_APPROVED` (`ERR_FCFG_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_FCFG_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all facility profiles, domain audits, items, change logs, runs, and sign-offs per ASC.
- Secret tokens are masked via `maskFcfgSecret` (`fcfg_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_fcfg_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/facilityConfigurationService.js` (re-exported by `src/lib/facilityConfigurationService.js`):
- Evaluators: `evaluateFacilityIdentityNpi`, `evaluateFinancialAssumptions`, `evaluateOrRoomCapacityConfig`, `evaluateUserRbacProvisioning`, `evaluatePayerVendorReadiness`.
- Workflow & Queries: `getFcfgProfile`, `updateFcfgProfile`, `getFcfgTelemetry`, `getFcfgDomains`, `getFcfgItems`, `getFcfgChangeLogs`, `getFcfgRuns`, `getFcfgSignoffs`, `executeFcfgValidationRun`, `injectFcfgDriftProbe`, `approveFcfgSignoff`.

## UI / Workflow Requirements
- `src/components/FacilityConfigurationView.jsx` & `.css`:
  - KPI Telemetry Strip (Domains Valid, Items Valid, OR Overhead/Min, Active ORs, Config Health).
  - 5-Domain Facility Configuration Audit cards.
  - Filterable Configuration Baseline Items table (by Domain and Status).
  - Financial & OR Assumptions editor, Config Drift Probe, 2-Stage Config Sign-Off panel, and Audit Change Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every config item, change log entry, validation run, and sign-off records `sha256_fcfg_...` provenance seal, timestamp, actor email/role, and before/after state.

## QA / Test Cases
- `tests/facility-configuration.test.js` (12 tests): `J1.1`–`J1.12` covering identity/NPI, financial assumptions, OR capacity, RBAC provisioning, payer/vendor readiness, profile update + audit log, validation run, filtering, drift probe, sequential sign-off FSM, multi-tenant isolation, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J1 tests and all Phase 18–19 (`I0`–`J1`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `164_facility_configuration.sql`.

## Dependencies
- Upstream: `J0` Customer Onboarding (`163_customer_onboarding.sql`), Phase 18 (`I0`–`IC`), `src/App.jsx`.

## Definition of Done
All 9 Phase J1 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
