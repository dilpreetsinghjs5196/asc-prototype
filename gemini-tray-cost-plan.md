# Gemini AI Tray Cost Estimation Plan (from CPT Codes)

**Status:** Phase 1 Complete — Awaiting User Approval (`Y/N`) before editing any code  
**Branch:** `feat/enterprise-ux-presentation-redesign`  
**Audit Source:** Phase 1 `Tray Cost & Gemini Pipeline Explorer` (`research` subagent)

---

## Answer: Can We Use Gemini to Estimate Tray Cost from CPT Codes?

**Yes — as an opt-in benchmark / starting estimate, NOT as accounting actuals.**

- **Important finding:** You **already** have `public.ot_extra_cost` (per-CPT `tray_cost`, `supply_cost`, `implant_cost`, `medication_cost`, `labour_cost`, `or_room_cost`) managed in **`OTCostManagement.jsx`**. Cases in `12/2026` show `$0.00` because SIS schedule imports don't include tray reprocessing costs, `surgeries.tray_cost` defaults to `0.00`, and `Monthly Case Logs` doesn't fall back to `ot_extra_cost` on display.
- **Safety hierarchy (Zero Silent Overwrites):**
  1. **Actual Entered / Invoice (`tray_cost > 0`)** — locked; AI never overwrites.
  2. **Facility CPT Cost Catalog (`ot_extra_cost`)** — deterministic facility rule checked **before** calling Gemini.
  3. **Opt-in Gemini Benchmark Estimate** — triggered only on explicit click, deduplicates unique CPTs (so 40 cases sharing 10 CPTs = **1 API call**), displays **`Low–High Range`, `Confidence`, `Line Items`, and disclaimer**, requires **human Review & Apply**, and is permanently tagged **`AI Est.`** (stored in `cpt_expenses._cost_provenance` — zero breaking DB migration!).
- **Strict HIPAA Zero-PHI:** Only **`{ cptCode, description, specialty }`** is ever sent to Gemini — **NO** patient name, MRN, DOB, SSN, DOS, clinical notes, or surgeon name.

---

## Phase 2 Implementation Tracks (Parallel After Approval)

### Track A — Secure Edge Proxy, Service Layer & Tenant-Scope Fix (`backend-specialist`)
- **Files:**
  - `supabase/functions/gemini-proxy/index.ts` (add `mode: 'cpt-tray-cost-estimate'` with strict CPT allowlist regex `/^[A-Z0-9]{4,5}$/`, server-built Zero-PHI prompt, `responseMimeType: "application/json"`, `temperature: 0.1`, max 15 CPTs/batch, numeric clamping `>= 0`, forced `source: 'AI_ESTIMATED'`, zero-PHI audit log; keep existing `'chat'` and `'cpt-coding-assistant'` modes untouched!)
  - `src/services/trayCostEstimateService.js` (new pure + client wrapper):
    - `validateZeroPhiCptPayload(procedures)` — strips/rejects anything other than `{ cptCode, description, specialty }`
    - `deduplicateMissingTrayCpts(surgeries, cptCodes, otExtraCosts)` — separates cases already having actuals vs `ot_extra_cost` catalog hits vs CPTs needing Gemini
    - `estimateCptTrayCosts(procedures, { facilityId, invokeFn })` — calls `gemini-proxy` mode `'cpt-tray-cost-estimate'` cleanly (with dev-only `deidentifyTextForAI` fallback when running locally without deployed Edge Function)
    - `buildApprovedTrayCostPatch(surgery, estimate, { actor })` — blocks overwriting non-zero actuals unless `allowOverride: true`, updates `tray_cost` + `cpt_expenses._cost_provenance` (`{ source: 'AI_ESTIMATED', lowEstimate, highEstimate, confidence, rationale, items, estimatedAt, approvedBy, approvedAt }`), never silently modifies frozen/unrelated fields
  - `src/lib/supabase.js` (fix multi-tenant bug in `upsertOTExtraCosts`: scope lookup `.eq('cpt_codes', ...)` by `.eq('facility_id', ...)`!)

### Track B — Opt-In Review & Apply UI (`frontend-specialist`)
- **Files:**
  - `src/components/TrayCostEstimateModal.jsx` + `src/components/TrayCostEstimateModal.css` (new reusable modal — Maestro Zero-Purple, light & dark mode, accessible, responsive):
    - Shows summary counts: **Actuals Kept**, **From Facility Catalog (`ot_extra_cost`)**, **AI Estimated (Gemini)**.
    - Displays table with checkbox selection, CPT code, description, current value, proposed tray cost, `Low–High` range, `Confidence` pill (`HIGH` / `MEDIUM` / `LOW`), expandable item breakdown + rationale, and clear amber disclaimer: *"National ASC benchmark estimate only — review before saving; not an invoice actual."*
    - One-click **"Apply Selected"** button (disabled if nothing selected).
  - `src/components/SurgeryScheduler.jsx`:
    - Add compact **`AI Est.`** button next to the Tray Cost input in the Add/Edit Surgery form (warns/protects if manual `tray_cost > 0` exists).
    - Add **`AI Est.`** pill badge (amber/slate, Zero-Purple) next to `TRAY COST` in **Monthly Case Logs** (both table and card view) whenever `cpt_expenses._cost_provenance?.source === 'AI_ESTIMATED'`.
    - Add subtle **`Catalog: $X`** hint (no silent overwrite) when `tray_cost === 0` but `ot_extra_cost` already has a value.
    - Add **`Estimate Missing Tray Costs`** toolbar button in Monthly Case Logs opening `TrayCostEstimateModal` (checks `ot_extra_cost` first, calls Gemini only for CPTs missing from catalog).
  - `src/components/OTCostManagement.jsx`:
    - Add **`Estimate Missing with AI`** button for CPT rows where `tray_cost === 0`, reusing `TrayCostEstimateModal` so saved benchmarks auto-fill future surgeries.

### Track C — Regression & Security Tests (`test-engineer`)
- **File:** `tests/tray-cost-estimate.test.js` (new)
- **Assertions:**
  - `validateZeroPhiCptPayload` strictly strips patient names, MRNs, SSNs, DOBs, DOS, surgeon names, and invalid CPT codes.
  - `deduplicateMissingTrayCpts` checks actuals first → `ot_extra_cost` catalog second → deduplicates remaining CPTs (40 cases sharing 10 CPTs → 10 unique CPTs).
  - `buildApprovedTrayCostPatch` refuses to overwrite non-zero actual tray costs without explicit `allowOverride`, clamps negatives/NaN to `0`, and stamps `source: 'AI_ESTIMATED'`.
  - `upsertOTExtraCosts` in `src/lib/supabase.js` scopes by `facility_id`.
  - `gemini-proxy/index.ts` preserves `'cpt-coding-assistant'` and enforces `mode === 'cpt-tray-cost-estimate'` Zero-PHI allowlist.
  - Zero-Purple check on `TrayCostEstimateModal.jsx` / `.css`.
  - Keep existing suites green: `tests/cpt-coding-assistant.test.js`, `tests/security-hipaa-audit.test.js`, `tests/assistant-optimization.test.js`, `tests/case-cost-model.test.js`, `tests/realtime-agents.test.js`.

---

## Out of Scope / Safety Guardrails
- **No silent auto-fill** of `surgeries.tray_cost` on page load or import (all AI estimates require explicit human click + Review & Apply).
- **No destructive DB migration** (uses existing `surgeries.tray_cost` + `surgeries.cpt_expenses._cost_provenance` JSONB).
- **Edge Function deploy note:** `supabase/functions/gemini-proxy/index.ts` is updated in repo; deploying it to live Supabase still requires your authorized CLI deploy (`supabase functions deploy gemini-proxy`). Local dev works via the existing dev-only fallback.
- **No commits / merges to `main` / production deploys** without explicit approval.
