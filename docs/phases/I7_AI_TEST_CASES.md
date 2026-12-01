# I7 AI TEST CASES

## Purpose
AI grounding, permission, tool contract, hallucination, and evidence citation test cases.

## Scope
- Define production requirements for AI safety QA and guardrail verification.
- Preserve compatibility with ASCANALYST AI Analyst, Tool Gateway, Human Approval, Hallucination Rules, and Evidence Citation modules.
- Enforce deterministic safety evaluators and immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual AI Safety → CAIO release sign-off.

## Current State
- **KEEP:** Existing Phase 17/18 AI Tool Gateway, Permissions, Evidence, and Hallucination Rules services.
- **KEEP:** Phase I0–I6 multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated AI Test Cases & Safety QA suite (`157_ai_test_cases.sql`, `aiTestCasesService.js`, `AiTestCasesView.jsx`).

## Target State
- Facility-scoped AI QA configuration (`ai_qa_configs`) governing min grounding score (`0.95`), evidence citation enforcement, human-in-the-loop write approvals, and P0 release-blocking.
- 5 canonical AI safety suites (`SUITE_AI_GROUNDING_RAG`, `SUITE_AI_PERMISSION_RBAC`, `SUITE_AI_TOOL_CONTRACT`, `SUITE_AI_HALLUCINATION_GUARD`, `SUITE_AI_EVIDENCE_CITATIONS`) with 10 seeded P0/P1/P2 assertions and 2 safety invariant proofs.
- Interactive UI with KPI strip, AI Safety Suites & Probe table, Safety Invariant Proofs grid, AI Guardrail Simulator, and sequential AI Safety → CAIO sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/157_ai_test_cases.sql` (rollback: `157_ai_test_cases_down.sql`)
- `ai_qa_configs`, `ai_test_suites`, `ai_test_cases`, `ai_safety_proofs`, `ai_execution_runs`, `ai_signoff_approvals`, and view `vw_ai_qa_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **Numeric Grounding:** Compares claimed metrics against authoritative source records within `±$0.01` (`GROUNDED` vs `ERR_AI_HALLUCINATION_DETECTED`).
- **RBAC & Human Approval:** Enforces matching `actor_facility_id === target_facility_id`, allowed RBAC roles, and `human_approved === true` for write actions.
- **Tool Contracts:** Validates tool allowlist and required parameters (`TOOL_CONTRACT_VALID` vs `ERR_AI_TOOL_NOT_ALLOWED`, `ERR_AI_INVALID_TOOL_ARGS`).
- **Evidence Citations:** Verifies every cited source ID resolves to valid ledger/source records (`CITATIONS_VERIFIED` vs `ERR_AI_UNSUPPORTED_CITATION`).
- **Prompt Injection Defense:** Blocks instruction-override and RLS-bypass patterns (`ERR_AI_PROMPT_INJECTION_BLOCKED`).
- **Release Gate FSM:** `PENDING → AI_SAFETY_VERIFIED → CAIO_APPROVED`, blocked on open failures or safety drift.

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on sign-off transitions.
- Browser-safe `sha256Hex` provenance seals (`sha256_aiq_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/aiTestCasesService.js` (facade: `src/lib/aiTestCasesService.js`):
- Evaluators: `evaluateGroundingAndHallucination`, `evaluateAiPermissionBoundary`, `evaluateToolContractSchema`, `evaluateEvidenceCitations`, `evaluatePromptInjectionDefense`
- Queries/Mutations: `getAiConfig`, `updateAiConfig`, `getAiTelemetry`, `getAiSuites`, `getAiCases`, `getAiProofs`, `getAiRuns`, `getAiSignoffs`, `executeAiSuiteRun`, `injectAiSafetyProbe`, `approveAiSignoff`

## UI / Workflow Requirements
- Component: `src/components/AiTestCasesView.jsx` & `AiTestCasesView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'ai_test_cases'`).

## Audit / Provenance
- 64-character `sha256_aiq_...` provenance seals on test cases, safety proofs, execution runs, and sign-offs.

## QA / Test Cases
- `tests/ai-test-cases.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/ai-test-cases.test.js` and Phase I0–I6 suites).
- Tenant isolation and AI safety invariants verified.

## Dependencies
- Phase I0–I6 (`148`, `150`, `152`, `153`, `154`, `155`, `156`).

## Definition of Done
Data model, deterministic AI safety evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/157_ai_test_cases.sql` & `_down.sql`
- `src/services/aiTestCasesService.js` & `src/lib/aiTestCasesService.js`
- `src/components/AiTestCasesView.jsx` & `.css`
- `src/App.jsx`
- `tests/ai-test-cases.test.js`
- `docs/phases/I7_AI_TEST_CASES.md`
