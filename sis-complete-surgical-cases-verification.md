# SIS Complete ↔ Surgical Cases Verification Architecture (Phase 2)

## Overview
Phase 2 closes the end-to-end extraction, parsing, matching, and verification gaps between **SIS Complete (`https://*.siscomplete.cloud`)**, **ASC Command Center (`public.surgeries` + 1NF child tables)**, and **Assistant SHA** (Text Chat + Live AI Voice), while keeping **Zero-PHI** to Gemini, read-only SIS clicks only, no credential/MFA/CAPTCHA bypass, and human-in-the-loop staging only.

---

## 1. Surgical Cases Field Matrix (`public.surgeries` + 1NF Tables)

| Domain | Required Fields | Authoritative Source |
| :--- | :--- | :--- |
| **Identity & Scheduling** | `date`, `case_number` / `source_case_id`, `status`, `case_classification`, `or_room` + `operating_room_id`, `start_time`, `duration_minutes`, `turnover_time`, `actual_start_time`, `actual_end_time`, `actual_duration_minutes`, `cancelled_at` / `cancellation_reason_code` | Schedule Grid + Case Details + Facesheet + Intra-Op Case Log |
| **Clinical & Provider** | `surgeon_id`, `doctor_name`, `specialty`, `cpt_codes` + `surgery_procedures`, `pre_op_diagnosis`, `hp_cleared`, `labs_cleared`, `prior_auth_status`, `anesthesia_records`, `case_staff_assignments` | Case Details + Patient Ledger PDF + `coding_queue` + `financial_clearance` |
| **Financial & Billing** | `primary_payer_id`, `payment_model`, `is_probono`, `billed_amount`, `expected_reimbursement`, `write_off`, `claim_status`, `payment_status`, `insurance_paid`, `insurance_pending`, `patient_prepayment` (+ date/method/ref), `patient_paid`, `patient_balance`, `remittance_date`, `paid_at`, `statement_date`, `carc_codes`, direct costs | Patient Ledger PDF + `insurance_billing` + `remittance` + `patient_statements` + `reconciliation` + `charge_queue` |
| **ASC-Internal Only** | `actual_labor_cost`, `actual_room_cost`, `cosmetic_facility_fee`, `cosmetic_anesthesia_fee`, `or_staff_ids`, `payment_model` | Maintained in ASC Command Center (not flagged as SIS mismatches) |
| **PHI (Local Only — NEVER to Gemini)** | `patients.name`/`firstname`/`lastname`, `mrn`, `dob`, `phone`, `email`, `address`, `ssn`, `insurance_policy_number`, `insurance_group_number`, raw `clinical_notes`, `title` | Browser memory / `sessionStorage` / Supabase RLS only |

---

## 2. Five Pipeline Breaks Fixed in Phase 2

1. **Schedule Grid Extraction & Parsing**: `bookingGridProbe` / `shaParseGridRows` now capture `orRoom` (from FullCalendar `[data-resource-id]` column mapping), `startTime`, `endTime`, `durationMinutes`, `mrn`, `patientName`, `surgeon`, `procedure`, and `status`. `parseSisCompleteRawPayload()` parses both structured `cases` and `title` lines.
2. **Case & Patient Ledger Batch Format**: `shaHandleGetLedgerBatchStatus()` now emits completed batches under `records` with per-case `dayISO` + `scheduleDate`, `caseDetails`, `invoice`, `anesthesia`, `orRoom`, `orTimeBooked`, `deposit`, and status fields. `mapV65UnifiedRecordIntoDatasets()` now supports plural `tx.charges`, `tx.adjustments`, `tx.balances`, and `tx.dxCode`, classifying charges, payer payments, patient prepayments, and contractual write-offs.
3. **`rawTables` & `block_schedule` Fallback**: `parseSisCompleteRawPayload()` now parses 2D `rawTables` (`{ headers, rows }`) when `records` is empty or unavailable (e.g., `block_schedule` or header-variant trackers). `adapters.js` now captures `check_number` on `remittance` and optional `patient_name` on patient-grain trackers.
4. **Full Facility Context & Empty Window Guard**: `src/App.jsx` now passes `patients`, `orBlockSchedule`, `orBlockDefinitions`, and explicit `dateRange` into `runAutoMatchOnStagedPayload()`. `buildMissingInSisItems()` returns `[]` when no date window is known (instead of flagging the entire DB).
5. **Currency Conflict Bug**: `extractStagingExceptions()` now parses `$`-prefixed strings using `parseCurrencyNumber()` so `$0 → $1,200` is recognized as a clean fill instead of a false `HIGH FIELD_CONFLICT`.

---

## 3. 4-Tier Deterministic Matching Hierarchy (Local Browser)

1. **Tier 1 (`CASE_NUMBER`)**: Exact normalized `case_number` / `source_case_id` match.
2. **Tier 2 (`PATIENT_DATE_SURGEON`)**: Same `date` + matched `patient_id` (or local normalized `mrn`) + same `surgeon` — **catches OR Room & Start Time mismatches without false missing pairs**.
3. **Tier 3 (`DATE_SURGEON_ROOM_TIME`)**: Same `date` + `surgeon` + `or_room` + `start_time`.
4. **Tier 4 (`DATE_SURGEON_SLOT`)**: Unique unmatched surgery for `(date, surgeon)` on that date.

---

## 4. Zero-PHI `verificationReport` Schema

Projected strictly by `buildDeidentifiedVerificationReport()` inside `src/services/sisLiveAgentBridge.js`:
- **`verdict`**: `VERIFIED_MATCH | DISCREPANCIES_FOUND | INCOMPLETE_DATA | INCOMPLETE_EXTRACTION | NO_DATA`
- **`sourceCoverage`**: `{ sourcesChecked, domainsVerified, domainsNotExtractedYet, extractionQuality }`
- **`totals`**: `{ sisCasesCount, ascCasesCount, verifiedMatchCount, fieldMismatchCount, missingInAscCount, missingInSisCount, incompleteInAscCount, unmappedReferenceCount, verifiedPct }`
- **`fieldMismatchBreakdown`**, **`missingFieldBreakdown`**, **`unmappedEntities`** (providers/payers/rooms only)
- **`caseFindings[]`** (max 40 prioritized items): `{ caseSlot, date, orRoom, surgeon, sisCaseRef, ascCaseId, matchMethod, status, severity, patientLinkStatus, fieldDiffs, missingInAscFields, exceptions }`
- Zero patient names, MRNs, DOBs, policy numbers, raw titles, SSNs, emails, or phone numbers are ever emitted.

---

## 5. Verification Checklist
- [x] Unit & integration tests (`tests/sis-live-agent-bridge.test.js`, `tests/assistant-app-control.test.js`, `tests/sis-auto-match-pipeline.test.js`, `tests/assistant-speech.test.js`)
- [x] Extension syntax checks (`node --check` on `batch.js`, `ledger-cloud.js`, `sha-bridge-worker.js`, `adapters.js`)
- [x] ESLint on modified JS services
- [x] Security scan (`security_scan.py`)
- [x] Production Vite build (`npm run build`) & preview server restarted on `http://localhost:4173/`
