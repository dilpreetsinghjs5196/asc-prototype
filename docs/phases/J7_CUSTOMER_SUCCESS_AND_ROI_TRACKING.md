# J7 CUSTOMER SUCCESS AND ROI TRACKING

## Purpose
Customer value validation, adoption, outcomes, and ROI tracking.

## Scope
- Define production requirements for **Phase J7: Customer Success and ROI Tracking** under **Module 19: Operations**.
- Preserve compatibility with the current ASCANALYST product where appropriate (e.g., `realizedValueService` / `roiValueReportService` patterns).
- Use deterministic, auditable rules for financial ROI attribution, adoption thresholds, payback period calculations, and health scoring.
- Enforce organization/facility tenancy (`facility_id` + PostgreSQL RLS) and RBAC (`Customer_Success_Manager`, `Facility_CFO`, `Facility_Admin`, `Executive_Sponsor`).

## Current State
| Component | Classification | Notes |
| --- | --- | --- |
| Operations-level Customer Success & ROI governance console | **MISSING** | No unified Phase 19 Operations view tying adoption, outcome attribution, ROI multiple, and QBR sign-off together. |
| Deterministic ROI & payback period evaluator | **REFACTOR** | Needs standardized facility-scoped ROI multiple (`>= 3.0x`), net benefit, and payback-month calculation with provenance seals. |
| Adoption & QBR health score tracking | **MISSING** | No multi-tenant table tracking active seat %, brief open rate, and weighted customer health score. |
| Sequential CSM -> Executive ROI sign-off workflow | **MISSING** | No dual-gate sign-off FSM (`PENDING -> CSM_VALUE_VERIFIED -> EXECUTIVE_ROI_CERTIFIED`). |
| Facility navigation & `App.jsx` shell | **KEEP** | Reuse `App.jsx` sidebar under `OPERATIONS (PHASE 19)` (`customer_success_roi`). |

## Target State
- Dedicated **Customer Success & ROI (J7)** operational command center inside `App.jsx` (`activeTab === 'customer_success_roi'`).
- 5 canonical domains (`CSR_VALUE_VALIDATION`, `CSR_ADOPTION_METRICS`, `CSR_OUTCOME_ATTRIBUTION`, `CSR_ROI_CALCULATION`, `CSR_QBR_GOVERNANCE`) and 10 verifiable controls (`CSR-VAL-01`..`CSR-QBR-02`).
- Deterministic evaluators for adoption readiness, outcome attribution confidence, ROI multiple & payback months, weighted customer health score, and QBR certification readiness.
- Multi-quarter ROI value snapshots (`csr_roi_snapshots`), sealed audit runs (`csr_execution_runs`), and sequential CSM -> Executive ROI certification (`csr_signoff_approvals`).

## Data Model / Schema
Migration `170_customer_success_roi_tracking.sql` (`170_customer_success_roi_tracking_down.sql` for rollback) creates 6 multi-tenant RLS-protected tables scoped by `facility_id` (`app.current_facility_id`):
1. `csr_configs`: facility thresholds (`min_adoption_pct`, `min_roi_multiple`, `annual_subscription_usd`, `require_evidence_attribution`, `csr_secret_masked`, `health_status`), constrained by `chk_csr_thresholds`.
2. `csr_domain_tracks`: 5 domain readiness summaries per facility.
3. `csr_controls`: 10 value/adoption/ROI controls (`CSR-VAL-01`..`CSR-QBR-02`) with adoption %, realized savings USD, ROI multiple, and status (`PASS`, `FAIL`).
4. `csr_roi_snapshots`: quarterly realized value & ROI ledger (`quarter_code`, `realized_savings_usd`, `annual_subscription_usd`, `net_benefit_usd`, `roi_multiple`, `payback_months`, `adoption_pct`, `health_score`, `provenance_seal`).
5. `csr_execution_runs`: immutable audit runs with `sha256_csr_*` provenance seals.
6. `csr_signoff_approvals`: sequential sign-off records (`PENDING -> CSM_VALUE_VERIFIED -> EXECUTIVE_ROI_CERTIFIED`).
- View `vw_csr_telemetry`: facility-level aggregated readiness metrics.

## Business Rules
- `min_adoption_pct` must be in `[20, 100]`; `min_roi_multiple` must be in `[1.0, 50.0]`; `annual_subscription_usd > 0`.
- `evaluateAdoptionReadiness`: requires `active_user_pct >= min_adoption_pct` and `weekly_brief_open_rate >= 70`.
- `evaluateOutcomeAttribution`: requires `realized_savings_usd > 0`, `verified_evidence_count >= 1`, and `attribution_confidence_pct >= 90`.
- `evaluateDeterministicRoi`: computes `net_benefit_usd = realized_savings_usd - annual_subscription_usd`, `roi_multiple = Number((realized_savings_usd / annual_subscription_usd).toFixed(2))`, `payback_months = Number((annual_subscription_usd / (realized_savings_usd / 12)).toFixed(1))`.
- `evaluateCustomerHealthScore`: weighted deterministic score (`0..100`) returning `HEALTHY` (`>= 80`) or `AT_RISK` (`< 80`).
- Sequential sign-off FSM strictly enforces `PENDING -> CSM_VALUE_VERIFIED -> EXECUTIVE_ROI_CERTIFIED`.

## Permissions / Security
- Tenant isolation enforced via `facility_id` + PostgreSQL RLS (`app.current_facility_id`).
- Secret references masked (`csr_sec_****_<last4>`).
- CSM verification requires `Customer_Success_Manager`; Executive ROI certification requires `Facility_CFO` or `Executive_Sponsor`.

## API / Service Requirements
- `src/services/customerSuccessRoiService.js` (re-exported via `src/lib/customerSuccessRoiService.js`):
  - `getCsrConfig`, `updateCsrConfig`, `getCsrTelemetry`, `getCsrDomains`, `getCsrControls`, `getCsrRoiSnapshots`, `getCsrRuns`, `getCsrSignoffs`
  - `executeCsrAuditRun`, `injectCsrValueProbe`, `approveCsrSignoff`
  - Deterministic evaluators: `evaluateAdoptionReadiness`, `evaluateOutcomeAttribution`, `evaluateDeterministicRoi`, `evaluateCustomerHealthScore`, `evaluateQbrCertificationReadiness`

## UI / Workflow Requirements
- Component: `src/components/CustomerSuccessRoiView.jsx` + `src/components/CustomerSuccessRoiView.css`
- Displays KPI strip (QBR Gate, Controls Passing, Adoption Rate, Realized Value & ROI Multiple, Health Score, Sign-off Stage), Domain Tracks grid, Controls table with domain/status filters, Quarterly ROI Ledger, Threshold Config editor, Value/Adoption Probe simulator, and Sequential Sign-off workflow.

## Audit / Provenance
- Every audit run, ROI snapshot, probe injection, and sign-off transition computes a deterministic browser-safe `sha256_csr_*` provenance seal via `sha256Hex` from `src/utils/isomorphicSha256.js`.

## QA / Test Cases
- `tests/customer-success-roi.test.js` (`J7.1`–`J7.12`) covering facility normalization, provenance seal & secret masking, all 5 deterministic evaluators, config validation, audit execution, filtering, probe injection/recovery, sequential FSM, multi-tenant isolation, and static SQL/CSS/crypto hygiene.

## Acceptance Criteria
- Build passes (`npm run build`).
- Lint passes (`npx eslint`).
- All Phase 18–19 Node tests pass (`node --test`).
- No mock/placeholder values presented as production truth.
- Multi-tenant isolation verified.

## Dependencies
- `supabase/migrations/170_customer_success_roi_tracking.sql`
- `src/utils/isomorphicSha256.js`
- `src/App.jsx` (`OPERATIONS (PHASE 19)` navigation section)

## Definition of Done
Data model, deterministic evaluators, RBAC/RLS boundaries, UI states, spec docs, unit/integration tests, lint, build, and commit on `qa-works` are all complete and verified.

## Implementation Notes
- Migration: `supabase/migrations/170_customer_success_roi_tracking.sql` (+ `_down.sql`).
- Service: `src/services/customerSuccessRoiService.js` + `src/lib/customerSuccessRoiService.js`.
- UI: `src/components/CustomerSuccessRoiView.jsx` + `src/components/CustomerSuccessRoiView.css` wired into `src/App.jsx`.
- Tests: `tests/customer-success-roi.test.js` (`J7.1`–`J7.12`).
