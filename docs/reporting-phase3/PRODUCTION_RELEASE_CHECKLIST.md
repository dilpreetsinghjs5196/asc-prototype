# Production Release Checklist (Phase 3)

Nothing in Phase 3 was pushed, merged or deployed. Every box below is **open** unless marked done with evidence.

## Code and tests

- [x] `npm test` 3,224 / 3,224 (local, 2026-12-14)
- [x] `npm run build` passes
- [x] Lint clean on all files changed in Phase 3 (repository-wide lint still reports pre-existing problems in untouched files)
- [ ] Code review of `feature/enterprise-reporting-engine` (31 commits ahead of `main`)
- [ ] Integration with `fix/reporting-remediation-phase1` and the developer's uncommitted work (PHASE2_BASELINE_VERIFICATION.md §4)

## Database

- [x] Migrations 182–184 apply on PGlite with the full chain (186 files)
- [ ] Applied and verified on staging (STAGING_SETUP_AND_VALIDATION.md)
- [ ] Backup / point-in-time recovery confirmed before production apply
- [ ] Order 176 → 182 → 183 → 184; re-apply 182 and 184 after any 176 re-run
- [ ] Post-apply checks: catalog = 45 keys; legacy operating-room policy absent; anon has no grants on schedule tables
- [ ] Emergency containment script: **not executed**; requires explicit authorization

## Security

- [x] Dependency review; 0 critical, 0 high remaining (5 moderate accepted, documented)
- [ ] Staging verification of RLS, export authorization and PHI gate with real Auth tokens
- [ ] Confirm production flags remain off: `VITE_ENABLE_PHI_EXPORTS=false`, `VITE_ENABLE_SQL_EXPORT=false`, Report Center disabled until approved
- [ ] Scheduled external delivery stays disabled (no secure delivery backend yet)

## Data and operations

- [ ] Facilities enter OR rooms, staffing windows, closures and blocks (PR-17 / PR-18 otherwise show UNAVAILABLE or ASSUMPTION)
- [ ] Finance enters and a CFO/admin approves opex, budget, cash, debt, forecast and valuation inputs
- [ ] Review of browser-stored legacy values by each facility (no automatic upload)
- [ ] User training using FINANCIAL_INPUT_USER_GUIDE.md

## Reports

- [x] 25 priority reports locally accepted on synthetic data (PRIORITY_REPORT_ACCEPTANCE_MATRIX.csv)
- [ ] Acceptance on staging with real-shaped synthetic data and finance sign-off
- [ ] 163 remaining reports: not templated (REMAINING_163_REPORT_BACKLOG.csv); must stay labelled not operational

## Sign-off

- [ ] Product owner  - [ ] Finance (CFO)  - [ ] Security  - [ ] Clinical operations
