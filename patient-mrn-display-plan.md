# Patient MRN, Patient Name & Surgeon Name Display Plan

> **Orchestration Mode:** `/orchestrate` — **Phase 1 Complete (Awaiting Approval for Phase 2 Parallel Implementation)**
> **Security Boundary (HIPAA § 164.514):** Changes apply **only** to authenticated in-app clinical/operational UI views. All AI/LLM prompts, voice services, anonymized citation schemas, and PHI-gated report exports remain strictly Zero-PHI.

---

## 1. Shared Foundation (DRY Helper)
Create **`src/utils/caseIdentity.js`** exporting:
- `buildPatientLookup(patients)` → `Map<string, patient>`
- `resolveCaseIdentity(surgery, patientsOrMap)` → `{ mrn, patientName, surgeonName, hasRealMrn, displayTitle, displaySub }`
  - Checks `patientsById.get(String(s.patient_id))` **first**, then `s.patients?.mrn` / `s.patient_mrn` / `s.patientMrn` (and equivalent `name` fields — never fabricating `MRN-1` or `Patient #123` when real data exists; falls back honestly to `'MRN Missing'` / `'Unknown Patient'` / `'Unassigned'`).
- `formatSurgeonLabel(name)` → normalizes `'Dr. ...'` prefix without doubling (`'Dr. Dr.'`).

---

## 2. Phase 2 Parallel Implementation Tracks (3 Specialist Agents + Verification)

### Track A — Foundation & Services (`backend-specialist`)
1. Create **`src/utils/caseIdentity.js`**.
2. **`src/services/liveCaseLogAnalyticsService.js`** (`4425, 4536, 4714, 4733, 4765, 4830`): Replace synthetic ``MRN-${idx + 1}`` with real `patRec?.mrn || rawSurg?.patients?.mrn || rawSurg?.patient_mrn` resolution.
3. **`buildLiveCpSatInputs`** (`liveCaseLogAnalyticsService.js:2264`): Accept optional `patients` argument for fallback MRN/name lookup.
4. **`src/App.jsx`**: Forward `patients={patients}` to:
   - `BusinessAnalysis` (`5526`)
   - `CaseFinancialLedgerView` (`7405`), `CaseCostModelView` (`7416`), `ContributionMarginEngineView` (`7437`), `ContributionPerOrHourView` (`7448`), `FinancialCompletenessView` (`7459`), `CalculationVersioningView` (`7470`)
   - `TurnoverMetricsView` (`7868`), `BookingAccuracyView` (`7861`), `DurationPredictionView` (`7875`), `OrUtilizationMetricsView` (`7827`), `NextBestCaseView` (`7889`), `CpSatSchedulerView` (`7896`)
   - `SurgeonPreferenceCards` (`9161`), `CaseImplantUsage` (`9175`)
   - `HstIntegrationView` (`8380`)

### Track B — P0 Core Scheduling, Modals & Operations (`frontend-specialist` #1)
1. **`src/components/BusinessAnalysis.jsx`** → forward `patients` to `OperationsCommandCenter`.
2. **`src/components/OperationsCommandCenter.jsx`** → replace raw `Case #443` / `#398` / `#373` / `#372` in **Next Best / Upcoming Case Readiness** with **`MRN · Patient Name`** and **`Dr. Surgeon Name`** (CPT secondary tag).
3. **`src/components/SurgeryScheduler.jsx`**:
   - Table View & Card View: add **`patientName`** beside **`patientMrn`** and **`Dr. Surgeon Name`**.
   - Billing & Payment modal + toast (`1850, 5555, 5563`): show **`MRN · Patient Name · Dr. Surgeon Name`**.
   - Estimate Breakdown modal (`5201, 5344, 5916, 5919`): stop mislabeling MRN as `Case #`; show **`MRN · Patient Name`** and **`Dr. Surgeon Name`**.
   - Pass `patients={patients}` to `CaseTimelineModal` (`5478`) & `PrebillCompletenessModal` (`5496`).
4. **`src/components/CaseTimelineModal.jsx` (`153`)** & **`src/components/PrebillCompletenessModal.jsx` (`217`)**: replace raw `Case #id • Patient #id` with **`MRN · Patient Name · Dr. Surgeon Name`**.

### Track C — P1/P2 Financial, Implant, Optimization & DQ Views (`frontend-specialist` #2)
Update case headers, dropdowns, table cells, and toasts using `resolveCaseIdentity()` in:
- Financial & Costing: `CaseCostModelView.jsx`, `CaseFinancialLedgerView.jsx`, `ContributionMarginEngineView.jsx`, `ContributionPerOrHourView.jsx`, `FinancialCompletenessView.jsx`, `CalculationVersioningView.jsx`
- Implants & Preference Cards: `CaseImplantUsage.jsx`, `SurgeonPreferenceCards.jsx`
- Scheduling & Optimization: `NextBestCaseView.jsx` (remove fake `MRN-${s.patient_id}` fallback), `CpSatSchedulerView.jsx`, `TurnoverMetricsView.jsx`, `BookingAccuracyView.jsx`, `DurationPredictionView.jsx`, `OrUtilizationMetricsView.jsx` (rename `Case #` ordinal header to `Seq`)
- RCM & Data Quality: `Edi837IngestionView.jsx`, `PaymentVarianceValidationView.jsx`, `RecoveryEvidenceTimelineView.jsx`, `CaseCompletenessView.jsx`, `DqFinancialCompletenessView.jsx`, `HstIntegrationView.jsx`

### Track D — Tests, Security Scan & Build (`test-engineer`)
1. Add **`tests/case-identity.test.js`** verifying MRN/Name/Surgeon resolution, `Dr.` de-duplication, fallback honesty, and zero fake `MRN-1` generation.
2. Verify any CSV export adding Patient Name lists it in `phiHeaders` passed to `secureCsvExport()`.
3. Confirm **Zero-PHI exclusions** were NOT touched (`Chatbot.jsx`, `AIAnalystView.jsx`, `ModuleOverviewAnalysisView.jsx`, `AIEvidenceCitationsView.jsx`, `AIHallucinationRulesView.jsx`, `AIToolDefinitionsView.jsx`, `gemini.js`, `phiMasking.js`, `assistant*Service.js`, `ReportCenterView.jsx`).
4. Run ESLint on modified files, relevant + full regression tests, `security_scan.py .`, and `npm run build`.

---

## 3. Strict Zero-PHI Exclusions (Will NOT Be Changed)
- `src/components/Chatbot.jsx`, `AIAnalystView.jsx`, `AIOperationsAnalyst.jsx`, `AIAnalystModal.jsx`, `ModuleOverviewAnalysisView.jsx`
- `src/components/AIEvidenceCitationsView.jsx`, `AIHallucinationRulesView.jsx`, `AIToolDefinitionsView.jsx`
- `src/lib/gemini.js`, `src/utils/phiMasking.js`, `src/services/assistant*Service.js`
- `src/components/ReportCenterView.jsx` & all `*ReportView.jsx` (PHI strictly gated behind `requestPhi` opt-in)

---

## 4. Target Display Standard
- **Primary line:** **`MRN 19110 — Jane Doe`** *(or `MRN Missing — Jane Doe` when truly absent)*
- **Secondary line:** **`Dr. Shell Masouras Troy`** *(plus date / CPT where relevant)*
- **Consistent across:** tables, cards, dropdowns, modals, and toasts.
