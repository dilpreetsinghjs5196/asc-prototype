# I0 MASTER QA PLAN

## Purpose
Master QA & Production Readiness governance framework unifying automated code checks, golden dataset reconciliation, financial invariants, payer contracts, RLS tenancy, RCM workflows, imports, AI safety, scheduling optimization, performance SLAs, security audits, and UAT sign-off (`I1–IC`).

## Scope
- Define production QA governance across all ASCANALYST modules (Modules 1–17, Phases A–H).
- Preserve compatibility with existing Node `--test` suites (`tests/**/*.test.js`), ESLint, Vite production builds, and Data Quality gates (`G0`, `G2`).
- Enforce deterministic Release Gate math (`P0` and `P1` defects strictly block production release authorization), facility tenancy, and RBAC.

---

## Current State
- `package.json` (`npm run build`, `npm run lint`, `node --test tests/**/*.test.js`): **KEEP / EXPAND** (active build, lint, and unit test scripts).
- `tests/*.test.js` (`135+` unit, migration, static security/RBAC, AI, financial, scheduling, and H0–H9 reporting test suites): **KEEP** (verified deterministic regression suites).
- `src/services/dataQualityFrameworkService.js` (`G0`) & `dqFinancialCompletenessService.js` (`G2`): **KEEP / INTEGRATE** (runtime DQ & financial trust-gate evidence).
- `src/services/aiBenchmarkService.js`: **KEEP** (AI tool accuracy & safety benchmarking).
- Centralized Phase 18 Master QA Registry, `I1–IC` Domain Gate Matrix, P0/P1 Release Blocker Tracker, Multi-Run Evidence Ledger, and Dual QA/Engineering Release Sign-Off Engine (`masterQaPlanService.js`, `MasterQaPlanView.jsx`, Migration `148`): **MISSING** (implemented in Phase I0).

---

## Target State
Provide QA Leads, VP Engineering, Security Officers, and Facility Administrators a central **Master QA & Release Readiness Command Center** coordinating all 12 QA domains (`I1`–`IC`) plus core build/lint checks:
1. **12-Domain QA Coverage Matrix**: Automated tracking across Code/Lint/Build, Golden Dataset (`I1`), Financial Invariants (`I2`), Payer Contracts (`I3`), RLS Tenant Isolation (`I4`), RCM Lifecycle (`I5`), Imports/EDI (`I6`), AI Governance (`I7`), CP-SAT Scheduler (`I8`), Performance SLAs (`I9`), UAT (`IA`), and Security/HIPAA (`IB`).
2. **Release Gate Evaluator**: Zero tolerance on `P0_CRITICAL` / `P1_HIGH` open defects, build/lint failures, or domain pass-rate drops below `100.00%`.
3. **Defect & Blocker Remediation Workflow**: Structured logging, reproduction capture, and verified resolution tracking before Go-Live sign-off.
4. **Immutable Sign-Off Certification**: Sequential `QA_LEAD_VERIFIED -> ENG_LEAD_VERIFIED -> PROD_RELEASE_AUTHORIZED` (`IC`) with SHA-256 audit seals (`sha256_mqa_`).

---

## Data Model / Schema
Implemented in `supabase/migrations/148_master_qa_plan.sql` (and `_down.sql`):
- `public.mqa_configs`: Facility release gate thresholds (`block_release_on_p0`, `block_release_on_p1`, `min_domain_pass_rate_pct`, `min_rls_coverage_pct`, `max_api_p95_ms`, `require_dual_qa_eng_signoff`), masked secret (`mqa_sec_****_...`).
- `public.mqa_qa_domains`: Tracks each QA domain (`CODE_LINT_BUILD`, `I1`–`IB`), test counts, pass rate %, open `P0/P1` blockers, and `PASS` / `FAIL_BLOCKED` / `PENDING` gate status.
- `public.mqa_test_runs`: Immutable snapshot runs (`run_code`, `git_branch`, `release_version`, `suites_executed`, `tests_passed`, `tests_failed`, `lint_errors`, `build_passed`, `release_readiness`, `sha256_run_seal`).
- `public.mqa_release_blockers`: Defect registry (`defect_code`, `qa_domain_code`, `severity` `P0_CRITICAL|P1_HIGH|P2_MEDIUM|P3_LOW`, `title`, `reproduction_steps`, `defect_status`, `blocks_release`, `sha256_defect_seal`).
- `public.mqa_environment_gates`: Verification matrix across `DEV_LOCAL`, `STAGING_SUPABASE`, `PREPROD_UAT`, and `PROD_LOCKED`.
- `public.mqa_signoff_decisions`: Sequential QA Lead & Engineering Lead release certification audit trail.
- `public.vw_mqa_telemetry`: Live facility QA readiness summary view.
- Idempotent RLS policies (`app.current_facility_id`) on all 6 tables.

---

## Business Rules
- **P0/P1 Hard Release Block**: If any `OPEN` or `IN_REMEDIATION` defect has severity `P0_CRITICAL` (when `block_release_on_p0=true`) or `P1_HIGH` (when `block_release_on_p1=true`), `release_readiness` MUST evaluate to `BLOCKED_P0_P1` and `authorizeProductionRelease` rejects with `ERR_MQA_RELEASE_BLOCKED`.
- **Domain Gate Rule (`evaluateDomainStatus`)**:
  - `pass_rate_pct = total_cases > 0 ? Number(((passed_cases / total_cases) * 100).toFixed(2)) : 0.00`
  - `gate_status = 'FAIL_BLOCKED'` if `p0_open > 0 || p1_open > 0 || failed_cases > 0 || pass_rate_pct < min_domain_pass_rate_pct`; `'PENDING'` if `total_cases === 0`; else `'PASS'`.
- **Sequential Release Certification**: `QA_LEAD_VERIFIED -> ENG_LEAD_VERIFIED -> PROD_RELEASE_AUTHORIZED`. Skipping steps rejects (`ERR_MQA_INVALID_TRANSITION`); rationale note `>= 5` chars required (`ERR_MQA_NOTE_REQUIRED`).

---

## Permissions / Security
- Viewable by `Facility Administrator`, `QA Lead`, `Engineering Lead`, and `CFO / Finance Director`.
- Defect creation/remediation by QA & Engineering roles; `PROD_RELEASE_AUTHORIZED` restricted to QA Lead + Engineering Lead dual-key sign-off.
- Tenant isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).

---

## API / Service Requirements
Exported identically from `src/services/masterQaPlanService.js` and `src/lib/masterQaPlanService.js`:
- `normalizeFacilityId`, `computeMqaProvenanceSeal`, `maskMqaSecret`, `evaluateDomainStatus`, `evaluateReleaseGate`
- `getMqaConfig`, `updateMqaConfig`, `getMqaTelemetry`, `getMqaDomains`, `getMqaTestRuns`, `getMqaReleaseBlockers`, `getMqaEnvironmentGates`, `getMqaSignoffs`
- `executeMasterQaRun`, `logReleaseBlocker`, `resolveReleaseBlocker`, `authorizeProductionRelease`

---

## UI / Workflow Requirements
Implemented in `src/components/MasterQaPlanView.jsx` & `.css`:
- **4-Card Telemetry Ribbon**: Active Branch & Latest Suite Pass Rate (`335/335`), Domains Passing (`12/12`), Open P0/P1 Release Blockers, and Go/No-Go Release Readiness + SHA-256 Seal.
- **4 Subtabs**:
  1. *QA Domain Gate Matrix*: Search/filter across all 12 QA pillars (`I1–IB` + Code/Build) with live domain gate badges & pass counts.
  2. *Release Blockers (P0–P3)*: Filterable defect table, *Log Blocker* form, and one-click *Verify Fixed* remediation flow demonstrating live unblocking of the release gate.
  3. *Environment & Run History*: CI/CD verification run ledger + Dev/Staging/Preprod/Prod environment gate matrix.
  4. *Release Certification (`IC`)*: Sequential `QA_LEAD_VERIFIED -> ENG_LEAD_VERIFIED -> PROD_RELEASE_AUTHORIZED` approval workflow + *Release Gate Policy Modal*.

---

## Audit / Provenance
Every executed QA run, logged/resolved defect blocker, and release sign-off records actor attribution, timestamp, and a 64-character `sha256_mqa_` provenance seal via browser-safe `sha256Hex`.

---

## QA / Test Cases
Defined in `tests/master-qa-plan.test.js` (12 automated tests):
1. Facility telemetry accuracy & `sha256_mqa_` seal check.
2. Facility UUID alias resolution across strings and objects.
3. Config retrieval, secret masking (`mqa_sec_****_...`), and invalid pass-rate/P95 SLA bounds check (`ERR_MQA_INVALID_CONFIG`).
4. `evaluateDomainStatus` & `evaluateReleaseGate` deterministically enforce P0/P1 release blocking, build failure blocking, and 0-case pending guard.
5. Domain gate status & blocker severity filtering work cleanly.
6. Executing a fresh QA verification run computes aggregate test counts, pass rate %, and seals `mqa_test_runs` row.
7. Logging an open `P1_HIGH` blocker flips release readiness to `BLOCKED_P0_P1` and rejects `authorizeProductionRelease` (`ERR_MQA_RELEASE_BLOCKED`); verifying the fix restores `GO_READY`.
8. Sequential release certification (`QA_LEAD_VERIFIED -> ENG_LEAD_VERIFIED -> PROD_RELEASE_AUTHORIZED`) enforces step order (`ERR_MQA_INVALID_TRANSITION`) & `>=5` char notes (`ERR_MQA_NOTE_REQUIRED`).
9. Environment readiness gates (`DEV_LOCAL` through `PROD_LOCKED`) return reconciled Naples status.
10. Dual facade parity between `src/services/masterQaPlanService.js` and `src/lib/masterQaPlanService.js`.
11. Migration 148 UP/DOWN SQL structural integrity (6 tables, view, RLS, idempotent seeds).
12. Zero prohibited color tokens (`purple`, `violet`, `indigo`, `magenta`, `fuchsia`), dark `<select>`/`<option>` + anti-clipping CSS, browser-safe crypto, and `App.jsx` shell wiring.

---

## Acceptance Criteria
- ESLint (`0 errors`), full regression suite, and `npm run build` pass cleanly.
- Responsive light & dark UI verified with zero horizontal clipping.

---

## Dependencies
- Upstream Modules: Full Phase 1–17 codebase, `tests/**/*.test.js`, Phase `G0` (`dataQualityFrameworkService`), Phase `G2` (`dqFinancialCompletenessService`), Phase `H0` (`reportingArchitectureService`).

---

## Definition of Done
Complete when Migration 148 UP/DOWN SQL, `masterQaPlanService.js` + `src/lib` facade, `MasterQaPlanView.jsx`/`.css`, `src/App.jsx` wiring (`master_qa_plan`), 12/12 I0 tests, full test suite, ESLint, Vite build, and spec updates are verified and committed cleanly to `qa-works`.

---

## Implementation Notes
- **Commit Target Branch:** `qa-works`
- **Database Migration:** `supabase/migrations/148_master_qa_plan.sql` & `148_master_qa_plan_down.sql`
- **Service & Facade:** `src/services/masterQaPlanService.js` & `src/lib/masterQaPlanService.js`
- **UI & Shell:** `src/components/MasterQaPlanView.jsx`, `src/components/MasterQaPlanView.css`, `src/App.jsx` (`master_qa_plan`)
- **Verification Test Suite:** `tests/master-qa-plan.test.js`
