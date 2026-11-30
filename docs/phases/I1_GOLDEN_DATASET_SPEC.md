# I1 GOLDEN DATASET SPEC

## Purpose
Canonical synthetic and HIPAA Safe Harbor de-identified dataset specification with mathematically known expected financial, RCM, OR utilization, and privacy-compliance results for automated QA and regression verification.

## Scope
- Define production requirements for deterministic synthetic/de-identified ASC datasets covering Naples Surgery Center workflows (`H1`–`H9`, `G2`, `I0`).
- Preserve compatibility with existing ASCANALYST services (`phiMasking.js`, `isomorphicSha256.js`, `masterQaPlanService.js`).
- Enforce penny-exact deterministic financial arithmetic (`±$0.01` tolerance), HIPAA 45 CFR §164.514(b) Safe Harbor de-identification, multi-tenant facility isolation, and manifest freeze governance.

---

## Current State
- `src/utils/phiMasking.js`: **KEEP** (existing Safe Harbor masking helpers for MRN, DOB, phone, patient records).
- `src/utils/isomorphicSha256.js`: **KEEP** (browser-safe synchronous SHA-256 hashing across Vite & Node `--test`).
- `src/services/masterQaPlanService.js` (`I0`): **KEEP / INTEGRATE** (tracks `GOLDEN_DATASET_I1` domain gate readiness).
- Ad-hoc per-service `SEED_*` constants across financial/reporting modules: **REFACTOR / RECONCILE** (centralized ground-truth assertion registry added via `I1` without breaking existing modules).
- Dedicated Golden Dataset Manifest Registry, HIPAA Safe Harbor 18-Identifier Scanner, Reproducible Seed Fixture Generator, Case Economics Calculator, and Drift Evaluator (`goldenDatasetService.js`, `GoldenDatasetView.jsx`, Migration `150`): **MISSING** (implemented in Phase I1).

---

## Target State
Provide QA Leads, Data Engineers, Finance Analysts, and AI Safety Teams with a canonical **Golden Dataset Command Center**:
1. **Reproducible Seeded Synthetic Fixture Bundle**: Identical JSON fixture generation keyed by `dataset_version` + `deterministic_seed` (`NAPLES_ASC_SEED_2026Q4`), covering both happy paths and 7 canonical ASC edge cases (`MPPR_50_BILATERAL`, `IMPLANT_CARVEOUT_EXCEED`, `DENIAL_CO45_UNDERPAY`, `SAME_DAY_CANCEL_LOSS`, `ZERO_DOLLAR_SELF_PAY`, `SPLIT_MONTH_POSTING`, `HIGH_COST_REVISION`).
2. **HIPAA Safe Harbor Automated Scanner (`auditSafeHarborCompliance`)**: Zero-tolerance detection of unmasked 9-digit SSNs, full unmasked DOBs, raw 10-digit phones, raw MRNs, and personal emails prior to export or manifest freeze.
3. **Ground-Truth Assertion Registry (`AST-GDS-01`..`AST-GDS-12`)**: Penny-accurate conservation checks bridging `H3`–`H9` and `G2` (`Gross - Allowance - Allowed === 0.00`, `Paid - Direct - Overhead === NOI`, MPPR `50%` secondary reduction, implant carve-out variance, OR raw utilization).
4. **Manifest Freeze Governance**: Sequential `DRAFT -> VALIDATED -> FROZEN_GOLDEN` lifecycle strictly gated on zero drift failures and Safe Harbor verification.

---

## Data Model / Schema
Implemented in `supabase/migrations/150_golden_dataset.sql` (and `_down.sql`; numbered `150` to avoid colliding with `149_surgeries_soft_delete_support` on branch `modify-changes`):
- `public.gds_configs`: Facility dataset config (`dataset_version`, `deterministic_seed`, `synthetic_year_quarter`, `require_hipaa_safe_harbor`, `tolerance_usd`, `tolerance_pct`, masked secret `gds_sec_****_...`, `sync_status`, `health_status`, `chk_gds_tolerances`).
- `public.gds_dataset_manifests`: Versioned manifest snapshots (`manifest_code`, `dataset_version`, `seed_token`, `entity_count`, `case_count`, `edge_case_count`, `hipaa_safe_harbor_verified`, `validation_status`, `sha256_manifest_seal`).
- `public.gds_golden_entities`: De-identified Surgeons, Payers, CPTs, OR Suites, and Synthetic Patients (`entity_code`, `entity_type`, `synthetic_identifier`, `masked_dob`, `masked_contact`, `safe_harbor_compliant`).
- `public.gds_golden_cases`: Seeded encounter fixtures with exact inputs + derived reimbursement/margin outputs (`scenario_tag`, `gross_charge_usd`, `expected_allowed_usd`, `expected_paid_usd`, `expected_underpayment_usd`, `allocated_overhead_usd`, `expected_net_operating_income_usd`, `sha256_case_seal`).
- `public.gds_expected_assertions`: Cross-module assertions (`assertion_code`, `domain_ref`, `metric_key`, `expected_value`, `tolerance_abs`, `actual_value`, `drift_abs`, `assertion_status`, `sha256_assertion_seal`).
- `public.gds_verification_runs`: Replay execution audit log (`run_code`, `cases_evaluated`, `assertions_passed`, `assertions_failed`, `phi_violations_found`, `max_drift_abs`, `run_status`, `sha256_run_seal`).
- `public.vw_gds_telemetry`: Live facility golden dataset summary view.
- Idempotent RLS policies (`app.current_facility_id`) on all 6 tables.

---

## Business Rules
- **Penny-Exact Case Economics (`computeExpectedCaseEconomics`)**:
  - `expected_allowed = primary_allowed + (apply_mppr_50 ? secondary_allowed * 0.5 : secondary_allowed) + carveout_reimbursement`
  - `expected_allowance = gross_charge - expected_allowed`
  - `expected_underpayment = max(0, expected_allowed - expected_paid - denial_writeoff)`
  - `allocated_overhead = (actual_or_minutes / 60) * 450.00`
  - `net_operating_income = expected_paid - (implant + supply + labor) - allocated_overhead`
- **Assertion Drift Rule (`evaluateAssertionDrift`)**:
  - `drift_abs = |actual_value - expected_value|`; `PASS` iff `drift_abs <= tolerance_abs`, else `DRIFT_FAIL`.
- **Sequential Freeze Gate (`promoteDatasetManifest`)**:
  - Transitions strictly `DRAFT -> VALIDATED -> FROZEN_GOLDEN`. Blocks with `ERR_GDS_PHI_VIOLATION` if Safe Harbor fails, `ERR_GDS_BLOCKED_BY_DRIFT` if any assertion has `DRIFT_FAIL`, `ERR_GDS_INVALID_TRANSITION` on skipped stage, and `ERR_GDS_NOTE_REQUIRED` if rationale `< 5` chars.

---

## Permissions / Security
- Viewable by `QA Lead`, `Data Engineering`, `Engineering Lead`, `CFO / Finance Director`, and `Facility Administrator`.
- Dataset export & manifest freeze blocked whenever `require_hipaa_safe_harbor = true` and any entity triggers a Safe Harbor violation (`ERR_GDS_PHI_EXPORT_BLOCKED`).
- AI tools consuming test baselines must query verified `FROZEN_GOLDEN` manifests via the same facility-scoped service functions.
- Multi-tenant isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).

---

## API / Service Requirements
Exported identically from `src/services/goldenDatasetService.js` and `src/lib/goldenDatasetService.js`:
- `normalizeFacilityId`, `computeGdsProvenanceSeal`, `maskGdsSecret`
- `auditSafeHarborCompliance`, `computeExpectedCaseEconomics`, `evaluateAssertionDrift`, `generateSyntheticFixtureBundle`
- `getGdsConfig`, `updateGdsConfig`, `getGdsTelemetry`, `getGdsManifests`, `getGdsEntities`, `getGdsCases`, `getGdsAssertions`, `getGdsRuns`
- `runGoldenVerification`, `verifyAssertionAgainstActual`, `promoteDatasetManifest`, `exportGoldenBundleJson`

---

## UI / Workflow Requirements
Implemented in `src/components/GoldenDatasetView.jsx` & `.css`, wired into `src/App.jsx` under `QA & Production (Phase 18)` (`golden_dataset`):
- **4-Card Telemetry Ribbon**: Active Manifest & Seed, HIPAA Safe Harbor Guard (`0 PHI Violations`), Reconciled Edge Scenarios (`8 Cases (7 Edge)`), and Ground-Truth Assertions (`12/12 PASS` + SHA-256 Seal).
- **4 Subtabs**:
  1. *Case Fixtures*: Searchable, scenario-filterable encounter table + Deterministic Reconciliation Inspector panel.
  2. *Ground-Truth Assertions*: Domain-filterable (`H3`–`H9`, `G2`, `I1`) assertion table with inline live Drift Tester input.
  3. *De-Identified Entities*: Filterable by `SURGEON | PAYER | CPT | OR_SUITE | PATIENT` showing tokenized synthetic IDs, masked DOB/contact, and `SAFE_HARBOR_OK` status.
  4. *Manifest Freeze*: Sequential `DRAFT -> VALIDATED -> FROZEN_GOLDEN` promotion workflow, JSON bundle export preview, verification replay ledger, and Policy Modal.

---

## Audit / Provenance
Every seeded case, assertion verification, manifest promotion, bundle export, and verification run records actor attribution, timestamp, and a 64-character `sha256_gds_` cryptographic seal via `sha256Hex`.

---

## QA / Test Cases
Defined in `tests/golden-dataset.test.js` (12 automated tests):
1. Facility telemetry accuracy, `12/12` assertions passing, `0` PHI violations, and `sha256_gds_` seal check.
2. Facility UUID alias resolution across strings and objects.
3. Config retrieval, secret masking (`gds_sec_****_...`), and invalid USD/PCT tolerance bounds (`ERR_GDS_INVALID_CONFIG`).
4. HIPAA Safe Harbor scanner detection of raw SSN, unmasked DOB, raw phone, raw MRN, and non-synthetic emails.
5. Penny-exact `computeExpectedCaseEconomics` validation for MPPR 50%, allowance, direct cost, overhead, and NOI.
6. `evaluateAssertionDrift` boundary verification within and outside `±$0.01`.
7. Bit-identical reproducible `generateSyntheticFixtureBundle` & `exportGoldenBundleJson` seal verification.
8. Scenario tag and domain ref filtering accuracy.
9. Drift detection blocks manifest promotion (`ERR_GDS_BLOCKED_BY_DRIFT`), while restoring exact value unblocks sequential `DRAFT -> VALIDATED -> FROZEN_GOLDEN` + replay run verification.
10. Dual facade parity between `src/services/goldenDatasetService.js` and `src/lib/goldenDatasetService.js`.
11. Migration 150 UP/DOWN SQL structural integrity (6 tables, view, RLS, idempotent seeds).
12. Zero prohibited color tokens (`purple`, `violet`, `indigo`, `magenta`, `fuchsia`), dark `<select>`/`<option>` + anti-clipping CSS, browser-safe crypto, and `App.jsx` shell wiring.

---

## Acceptance Criteria
- ESLint (`0 errors`), Phase I1 + regression test suites, and `npm run build` pass cleanly.
- Zero HIPAA Safe Harbor violations on canonical dataset export.
- Light & dark UI verified with zero horizontal clipping.

---

## Dependencies
- Upstream Modules: `src/utils/isomorphicSha256.js`, `src/utils/phiMasking.js`, Phase `G2` (`dqFinancialCompletenessService`), Phase `H1–H9` reporting formulas, Phase `I0` (`masterQaPlanService`).

---

## Definition of Done
Complete when Migration 150 UP/DOWN SQL, `goldenDatasetService.js` + `src/lib` facade, `GoldenDatasetView.jsx`/`.css`, `src/App.jsx` wiring (`golden_dataset`), 12/12 I1 tests, ESLint, Vite build, and spec updates are verified and committed cleanly to `qa-works`.

---

## Implementation Notes
- **Commit Target Branch:** `qa-works`
- **Database Migration:** `supabase/migrations/150_golden_dataset.sql` & `150_golden_dataset_down.sql` (`149` reserved on `modify-changes` for surgical case soft-delete migration to prevent merge conflict)
- **Service & Facade:** `src/services/goldenDatasetService.js` & `src/lib/goldenDatasetService.js`
- **UI & Wiring:** `src/components/GoldenDatasetView.jsx`, `src/components/GoldenDatasetView.css`, `src/App.jsx` (`golden_dataset`)
- **Automated Tests:** `tests/golden-dataset.test.js` (12/12 passing)
