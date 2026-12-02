# J2 DATA MIGRATION CHECKLIST

## Purpose
Historical data migration and financial reconciliation checklist ensuring 100% row-count parity, `<= $0.01` ledger tie-out, and zero referential integrity violations before cutover.

## Scope
- Define production requirements for migrating legacy EHR, clearinghouse, and accounting datasets into ASCANALYST.
- Preserve compatibility with the current ASCANALYST product and Phase 18–19 (`I0`–`J1`) architecture.
- Use deterministic, auditable rules and `sha256_dmig_...` provenance seals for all reconciliation checks, exceptions, and CFO approvals.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 16 (`Import Validation`, `Duplicate Matching Rules`, `Source Provenance`) and `supabase/migrations/150`–`164` multi-tenant RLS patterns.
- **MISSING (Implemented in J2)**:
  - Database schema (`165_data_migration_checklist.sql` / `_down.sql`) for migration tolerance configs, 5 domain tracks, 10 reconciliation checks, exception logs, audit runs, and CFO sign-offs.
  - Deterministic reconciliation engine (`src/services/dataMigrationChecklistService.js` + `src/lib/dataMigrationChecklistService.js`).
  - Interactive Data Migration Checklist Console (`src/components/DataMigrationChecklistView.jsx` + `.css`) wired into `src/App.jsx` under `OPERATIONS (PHASE 19)`.
  - Automated 12-test verification suite (`tests/data-migration-checklist.test.js`).

## Target State
- Dedicated `Data Migration (J2)` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical migration domains (`MIG_PATIENTS_PROVIDERS`, `MIG_CASES_OR_SCHEDULE`, `MIG_CLAIMS_REMITTANCE_AR`, `MIG_PAYERS_VENDORS_COSTS`, `MIG_RECONCILIATION_CUTOVER`) covering 10 deterministic checks (`DMIG-PAT-01`..`DMIG-REC-02`).
- Live `Reconciliation Variance Probe` to verify fail-closed CFO gating on row-count or dollar tie-out mismatches.
- Sequential 2-stage cutover sign-off (`PENDING -> DATA_ENG_RECONCILED -> CFO_MIGRATION_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/165_data_migration_checklist.sql`:
- `public.dmig_configs`: Per-facility reconciliation tolerances (`max_financial_variance_usd`, `max_row_count_variance`, `min_match_rate_pct`, `require_dual_reconciliation`) with `chk_dmig_thresholds`.
- `public.dmig_domain_tracks`: 5 migration domain summaries per facility.
- `public.dmig_checklist_items`: 10 reconciliation checks (`source_count`, `target_count`, `financial_variance_usd`, `reconciliation_rule`) with `sha256_item_seal`.
- `public.dmig_exception_logs`: Variance & exception log (`OPEN` / `RESOLVED`) with `sha256_exception_seal`.
- `public.dmig_execution_runs`: Historical reconciliation runs with `total_source_rows`, `total_target_rows`, `net_variance_usd`, and `sha256_run_seal`.
- `public.dmig_signoff_approvals`: Immutable two-stage sign-off audit log (`DATA_ENG_RECONCILED`, `CFO_MIGRATION_APPROVED`).
- `public.vw_dmig_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **Row-Count Parity (`evaluateRowCountParity`)**: Enforces `|source_count - target_count| <= max_variance` (`ERR_DMIG_ROW_COUNT_MISMATCH`).
2. **Financial Tie-Out (`evaluateFinancialTieOut`)**: Enforces `|source_total_usd - target_total_usd| <= max_variance_usd` (`ERR_DMIG_FINANCIAL_VARIANCE`).
3. **Referential Integrity (`evaluateDuplicateAndFkIntegrity`)**: Enforces 0 duplicate keys and 0 orphan FKs (`ERR_DMIG_INTEGRITY_VIOLATION`).
4. **Entity Match Rate (`evaluateMatchRateThreshold`)**: Enforces match rate `>= min_match_rate_pct` (`ERR_DMIG_LOW_MATCH_RATE`).
5. **Fail-Closed Cutover Sign-Off**: Any failed check or open P0/P1 exception blocks cutover (`ERR_DMIG_BLOCKED_BY_VARIANCE`). Stage transitions must follow `PENDING -> DATA_ENG_RECONCILED -> CFO_MIGRATION_APPROVED` (`ERR_DMIG_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_DMIG_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all migration configs, domains, checks, exceptions, runs, and sign-offs per ASC.
- ETL tokens are masked via `maskDmigSecret` (`dmig_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_dmig_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/dataMigrationChecklistService.js` (re-exported by `src/lib/dataMigrationChecklistService.js`):
- Evaluators: `evaluateRowCountParity`, `evaluateFinancialTieOut`, `evaluateDuplicateAndFkIntegrity`, `evaluateMatchRateThreshold`, `evaluateMigrationCutoverReadiness`.
- Workflow & Queries: `getDmigConfig`, `updateDmigConfig`, `getDmigTelemetry`, `getDmigDomains`, `getDmigItems`, `getDmigExceptions`, `getDmigRuns`, `getDmigSignoffs`, `executeDmigReconciliationRun`, `injectDmigVarianceProbe`, `approveDmigSignoff`.

## UI / Workflow Requirements
- `src/components/DataMigrationChecklistView.jsx` & `.css`:
  - KPI Telemetry Strip (Domains Reconciled, Checks Passing, Target/Source Rows, Net Variance, Migration Health).
  - 5-Domain Data Migration & Tie-Out cards.
  - Filterable Reconciliation Checklist table (by Domain and Status).
  - Reconciliation Variance Probe, Reconciliation Policy editor, 2-Stage Cutover Sign-Off panel, and Exception Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every check, exception, reconciliation run, and sign-off records `sha256_dmig_...` provenance seal, timestamp, actor email/role, and dollar/row variance.

## QA / Test Cases
- `tests/data-migration-checklist.test.js` (12 tests): `J2.1`–`J2.12` covering row-count parity, financial tie-out, duplicate/FK integrity, match rate, cutover readiness, config validation, reconciliation run, filtering, variance probe, sequential sign-off FSM, multi-tenant isolation, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J2 tests and all Phase 18–19 (`I0`–`J2`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `165_data_migration_checklist.sql`.

## Dependencies
- Upstream: `J0` Customer Onboarding (`163`), `J1` Facility Configuration (`164`), Phase 16 Import Validation, `src/App.jsx`.

## Definition of Done
All 9 Phase J2 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
