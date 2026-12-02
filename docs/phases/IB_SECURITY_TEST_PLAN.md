# IB SECURITY TEST PLAN

## Purpose
Security testing, SAST/DAST/SCA scanning, penetration testing, and vulnerability remediation SLA process prior to production go-live.

## Scope
- Define production requirements for application security verification, pentest gating, and remediation SLAs.
- Preserve compatibility with the current ASCANALYST product and Phase 18 (`I0`–`IA`) QA console.
- Use deterministic, auditable rules and `sha256_sec_...` provenance seals for all security scans, findings, and approvals.
- Enforce organization/facility tenancy (`app.current_facility_id`) and RBAC.

## Current State
- **KEEP**: Phase 18 (`I0`–`IA`) QA infrastructure, `App.jsx` QA sidebar section, and `supabase/migrations/152`–`160` multi-tenant RLS patterns.
- **MISSING (Implemented in IB)**:
  - Database schema (`161_security_test_plan.sql` / `_down.sql`) for security SLA configs, 5 suites, 10 controls, vulnerability findings, scan runs, and CISO sign-offs.
  - Deterministic security evaluation engine (`src/services/securityTestPlanService.js` + `src/lib/securityTestPlanService.js`).
  - Interactive Security Test Plan Console (`src/components/SecurityTestPlanView.jsx` + `.css`) wired into `src/App.jsx`.
  - Automated 12-test verification suite (`tests/security-test-plan.test.js`).

## Target State
- Dedicated `Security Test Plan` console under `QA & Production (Phase 18)` in `App.jsx`.
- 5 canonical security suites (`SUITE_SEC_SAST_STATIC`, `SUITE_SEC_DAST_API`, `SUITE_SEC_DEPENDENCY_SCA`, `SUITE_SEC_PENTEST_EXPLOIT`, `SUITE_SEC_REMEDIATION_SLA`) covering 10 deterministic controls (`SEC-SAST-01`..`SEC-REM-02`).
- Live `Vulnerability & Pentest Probe` to verify fail-closed CISO gating when any P0/P1 finding is open.
- Sequential 2-stage release sign-off (`PENDING -> SEC_ENGINEER_VERIFIED -> CISO_GO_LIVE_APPROVED`).

## Data Model / Schema
Implemented in `supabase/migrations/161_security_test_plan.sql`:
- `public.sec_qa_configs`: Per-facility vulnerability caps (`max_critical_vulns`, `max_high_vulns`) and remediation SLAs (`critical_remediation_sla_hours`, `high_remediation_sla_hours`) with `chk_sec_qa_thresholds`.
- `public.sec_test_suites`: 5 domain suite summaries per facility.
- `public.sec_test_cases`: 10 OWASP/LLM security controls (`P0_CRITICAL`, `P1_HIGH`) with expected vs observed results and `sha256_case_seal`.
- `public.sec_vulnerability_findings`: Vulnerability & pentest findings with CVSS score, remediation status (`OPEN` / `REMEDIATED`), SLA hours elapsed, and `sha256_finding_seal`.
- `public.sec_execution_runs`: Historical scan runs with open critical/high counts and `sha256_run_seal`.
- `public.sec_signoff_approvals`: Immutable two-stage sign-off audit log (`SEC_ENGINEER_VERIFIED`, `CISO_GO_LIVE_APPROVED`).
- `public.vw_sec_qa_telemetry`: Aggregated facility-level telemetry view.
- All 6 tables enforce RLS via `current_setting('app.current_facility_id', true)::uuid`.

## Business Rules
1. **SAST & Secret Scan (`evaluateSastSecretScan`)**: Zero critical findings or unmasked secrets (`ERR_SEC_SAST_FINDING`).
2. **DAST & OWASP API Probe (`evaluateDastOwaspProbe`)**: Zero auth bypass, SQLi/XSS, or SSRF exploits (`ERR_SEC_DAST_EXPLOIT`).
3. **Dependency SCA (`evaluateDependencyCveAudit`)**: Enforces Critical/High CVE caps (`ERR_SEC_VULN_CVE_BLOCK`).
4. **Pentest Exploit Gate (`evaluatePentestExploitGate`)**: Zero privilege escalations or tenant escapes (`ERR_SEC_PENTEST_EXPLOIT`).
5. **Remediation SLA (`evaluateRemediationSla`)**: Enforces <= 24h for `P0_CRITICAL` and <= 72h for `P1_HIGH` (`ERR_SEC_REMEDIATION_SLA_BREACH`).
6. **Fail-Closed CISO Sign-off**: Any failing control or open P0/P1 vulnerability blocks sign-off (`ERR_SEC_BLOCKED_BY_VULNERABILITY`). Stage transitions must follow `PENDING -> SEC_ENGINEER_VERIFIED -> CISO_GO_LIVE_APPROVED` (`ERR_SEC_INVALID_TRANSITION`) with rationale >= 5 chars (`ERR_SEC_NOTE_REQUIRED`).

## Permissions / Security
- Facility-scoped RLS (`app.current_facility_id`) isolates all security configs, suites, cases, findings, runs, and sign-offs per ASC.
- Secret tokens are masked via `maskSecSecret` (`sec_sec_****_xxxx`).
- Browser-safe `sha256Hex` (`src/utils/isomorphicSha256.js`) generates `sha256_sec_...` provenance seals without `node:crypto`.

## API / Service Requirements
Exported by `src/services/securityTestPlanService.js` (re-exported by `src/lib/securityTestPlanService.js`):
- Evaluators: `evaluateSastSecretScan`, `evaluateDastOwaspProbe`, `evaluateDependencyCveAudit`, `evaluatePentestExploitGate`, `evaluateRemediationSla`.
- Workflow & Queries: `getSecConfig`, `updateSecConfig`, `getSecTelemetry`, `getSecSuites`, `getSecCases`, `getSecFindings`, `getSecRuns`, `getSecSignoffs`, `executeSecScanRun`, `injectSecVulnerabilityProbe`, `approveSecSignoff`.

## UI / Workflow Requirements
- `src/components/SecurityTestPlanView.jsx` & `.css`:
  - KPI Telemetry Strip (Suites Passing, Controls Passing, Open Crit/High, Gate Status, Security Health).
  - 5-Domain Security & Pentest Coverage cards.
  - Filterable Security Test Cases table (by Suite and Status).
  - Vulnerability & Pentest Probe, Remediation SLA Policy editor, 2-Stage CISO Sign-Off panel, and Findings & Remediation Log.
  - Full dark-mode support (`[data-theme='dark']`), zero prohibited purple/violet/indigo tokens, and responsive `minmax(0, 1.45fr)` split grid.

## Audit / Provenance
- Every control, finding, scan run, and sign-off records `sha256_...` provenance seal, timestamp, actor email/role, and outcome.

## QA / Test Cases
- `tests/security-test-plan.test.js` (12 tests): `IB.1`–`IB.12` covering SAST, DAST, SCA, pentest gate, remediation SLA, config validation, scan execution, filtering, vulnerability probe, sequential sign-off FSM, and static SQL/CSS hygiene.

## Acceptance Criteria
- `npx eslint` passes with 0 errors.
- `node --test` passes all 12 IB tests and all Phase 18 (`I0`–`IB`) regression suites.
- `npm run build` succeeds cleanly.
- Tenant isolation (`app.current_facility_id`) verified in migration `161_security_test_plan.sql`.

## Dependencies
- Upstream: `I0`–`IA` Phase 18 QA modules (`150`–`160`), `src/App.jsx`.

## Definition of Done
All 9 Phase IB files (migration up/down, service, facade, JSX, CSS, `App.jsx` wiring, 12-test suite, and documentation) are implemented, linted, tested, built, and committed.
