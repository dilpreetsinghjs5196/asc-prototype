# J5 BACKUP AND DISASTER RECOVERY

## Purpose
Automated encrypted backups, point-in-time recovery (PITR), RPO (`<= 15m`) / RTO (`<= 60m`) SLA enforcement, and quarterly isolated DR testing.

## Scope
- Define production requirements for backup integrity, cross-region replication, RPO/RTO targets, and DR failover certification.
- Preserve compatibility with the current ASCANALYST product and Phase 18–19 (`I0`–`J4`) architecture.
- Use deterministic, auditable rules and `sha256_bdr_...` provenance seals for all controls, restore drills, and CISO certifications.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18–19 (`I0`–`J4`) QA & Operations infrastructure, `App.jsx` `OPERATIONS (PHASE 19)` sidebar, and `supabase/migrations/150`–`167` multi-tenant RLS patterns.
- **MISSING (Implemented in J5)**:
  - Database schema (`168_backup_and_disaster_recovery.sql` / `_down.sql`) for RPO/RTO policies, 5 BDR domains, 10 recovery controls, DR drill logs, audit runs, and CISO DR certifications.
  - Deterministic BDR verification engine (`src/services/backupAndDisasterRecoveryService.js` + `src/lib/backupAndDisasterRecoveryService.js`).
  - Interactive Backup & Disaster Recovery Console (`src/components/BackupDisasterRecoveryView.jsx` + `.css`) wired into `src/App.jsx` under `OPERATIONS (PHASE 19)`.
  - Automated 12-test verification suite (`tests/backup-and-disaster-recovery.test.js`).

## Target State
- Dedicated `Backup & DR (J5)` console under `OPERATIONS (PHASE 19)` in `App.jsx`.
- 5 canonical BDR domains (`BDR_AUTOMATED_BACKUPS`, `BDR_CROSS_REGION_REPLICA`, `BDR_RPO_RTO_SLA`, `BDR_RESTORE_DRILL`, `BDR_FAILOVER_RUNBOOK`) covering 10 controls (`BDR-BAK-01`..`BDR-FLV-02`).
- Live `DR Breach & Restore Probe` to verify fail-closed CISO certification when RPO or RTO breaches occur.
- Sequential 2-stage certification (`PENDING -> SRE_DR_VERIFIED -> CISO_DR_CERTIFIED`).

## Data Model / Schema
Implemented in `supabase/migrations/168_backup_and_disaster_recovery.sql`:
- `public.bdr_configs`: Per-facility RPO/RTO targets (`rpo_target_minutes`, `rto_target_minutes`, `backup_retention_days`, `require_kms_encryption`, `require_quarterly_dr_drill`) with `chk_bdr_thresholds`.
- `public.bdr_domain_tracks`: 5 BDR domain summaries per facility.
- `public.bdr_recovery_controls`: 10 recovery controls with `rpo_measured_min`, `rto_measured_min`, `encrypted`, `checksum_verified`, `control_status`, and `sha256_control_seal`.
- `public.bdr_drill_logs`: Immutable DR restore drill & failover probe log with `sha256_drill_seal`.
- `public.bdr_execution_runs`: Historical DR audit runs with `max_rpo_min`, `max_rto_min`, and `sha256_run_seal`.
- `public.bdr_signoff_approvals`: Immutable two-stage certification log (`SRE_DR_VERIFIED`, `CISO_DR_CERTIFIED`).
- `public.vw_bdr_telemetry`: Aggregated facility-level BDR telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **RPO Compliance (`evaluateRpoCompliance`)**: Enforces `rpo_measured_min <= rpo_target_minutes` (`ERR_BDR_RPO_BREACH`).
2. **RTO Compliance (`evaluateRtoCompliance`)**: Enforces `rto_measured_min <= rto_target_minutes` (`ERR_BDR_RTO_BREACH`).
3. **Backup Integrity (`evaluateBackupEncryptionAndChecksum`)**: Requires KMS encryption, checksum verification, and >= 30d retention (`ERR_BDR_BACKUP_INTEGRITY_FAIL`).
4. **Restore Drill Recency (`evaluateRestoreDrillRecency`)**: Enforces passing drill <= 90 days (`ERR_BDR_DRILL_OVERDUE_OR_FAILED`).
5. **Fail-Closed CISO DR Certification**: Any failing control or RPO/RTO breach blocks certification (`ERR_BDR_BLOCKED_BY_FAILURE`). Stage transitions must follow `PENDING -> SRE_DR_VERIFIED -> CISO_DR_CERTIFIED` (`ERR_BDR_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_BDR_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all BDR configs, domains, controls, drills, runs, and sign-offs per ASC.
- KMS tokens are masked via `maskBdrSecret` (`bdr_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_bdr_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/backupAndDisasterRecoveryService.js` (re-exported by `src/lib/backupAndDisasterRecoveryService.js`):
- Evaluators: `evaluateRpoCompliance`, `evaluateRtoCompliance`, `evaluateBackupEncryptionAndChecksum`, `evaluateRestoreDrillRecency`, `evaluateDrFailoverReadiness`.
- Workflow & Queries: `getBdrConfig`, `updateBdrConfig`, `getBdrTelemetry`, `getBdrDomains`, `getBdrControls`, `getBdrDrills`, `getBdrRuns`, `getBdrSignoffs`, `executeBdrAuditRun`, `injectBdrDrillProbe`, `approveBdrSignoff`.

## UI / Workflow Requirements
- `src/components/BackupDisasterRecoveryView.jsx` & `.css`:
  - KPI Telemetry Strip (BDR Domains, Controls Passing, Max Measured RPO, Max Measured RTO, DR Health).
  - 5-Domain Backup & Recovery Posture cards.
  - Filterable Backup & DR Controls table (by Domain and Status).
  - DR Breach & Restore Probe, RPO/RTO SLA Policy editor, 2-Stage DR Certification panel, and DR Drill History.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every control, drill, audit run, and certification records `sha256_bdr_...` provenance seal, timestamp, and actor email/role.

## QA / Test Cases
- `tests/backup-and-disaster-recovery.test.js` (12 tests): `J5.1`–`J5.12` covering RPO/RTO compliance, encryption/checksum integrity, drill recency, failover readiness, config validation, DR audit run, filtering, breach probe, sequential certification FSM, multi-tenant isolation, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 J5 tests and all Phase 18–19 (`I0`–`J5`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `168_backup_and_disaster_recovery.sql`.

## Dependencies
- Upstream: `J0`–`J4` (`163`–`167`), Phase 18 (`I0`–`IC`), `src/App.jsx`.

## Definition of Done
All 9 Phase J5 files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
