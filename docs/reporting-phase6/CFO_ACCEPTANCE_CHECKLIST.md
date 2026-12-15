# Continuum Surgery Center — CFO Acceptance Checklist (Release Candidate 1)

**Target Checkpoint:** `fix/reporting-remediation-phase1` (`1e66bc9+`)  
**Release Flag:** `VITE_ENABLE_REPORT_CENTER=false` in production until all gates below are signed off.

## 1. Input-to-Report Unlock Mapping (Verified via Data Readiness Center)
| Approved Input | Source / Workflow | Reports Whose `CONFIG_REQUIRED` Limitation Resolves |
|---|---|---|
| `OPEX_MONTHLY` | Financial Inputs Center (`183`, `finance` -> `cfo`) | `PR-21` (Break-Even -> `AVAILABLE`); `PR-19`, `PR-45`, `PR-71`, `PR-22`, `PR-34`, `PR-72`, `PR-125` (OpEx populated; GL D&A/tax/interest remain `UNAVAILABLE`) |
| `BUDGET_MONTHLY` | Financial Inputs Center (`183`, `finance` -> `cfo`) | `PR-20`, `PR-42`, `PR-48` (-> `AVAILABLE`); `PR-02` (Budget populated; 835 allowed remains `NOT_CAPTURED`) |
| `CASH_BANK_BALANCE` | Financial Inputs Center (`183`, `finance` -> `cfo`) | `PR-35` (with OpEx), `PR-23`, `PR-36`, `PR-128` (with forecast assumptions) |
| `DEBT_SCHEDULE` | Financial Inputs Center (`183`, `cfo` / `finance`) | `PR-24`, `PR-25` (debt & equity value), `INV-H16` |
| `PROFORMA_ASSUMPTIONS` | Financial Inputs Center (`183`, `cfo`) | `PR-24`, `PR-25`, `PR-49`, `PR-50`, `PR-127`, `PR-136`, `PR-143` |
| `or_block_schedule` + `room_staffing_windows` | Operational Inputs (`184`, `scheduler` -> `director`) | `PR-18`, `PR-27` (-> `AVAILABLE`); `PR-17`, `PR-131`, `PR-134` |

> **Verification Separation:** Completing approved inputs updates runtime availability in the Data Readiness Center, while `validationStatus` (`LOCALLY_VALIDATED` -> `STAGING_VALIDATED` -> `PRODUCTION_VERIFIED`) remains strictly separate.

## 2. CFO Sign-Off Gates
- [ ] **Hosted Staging Execution:** All available reports verified against the isolated hosted staging Supabase project (`STAGING_RUNBOOK.md`).
- [ ] **Financial Inputs Approved:** Continuum `OPEX_MONTHLY`, `BUDGET_MONTHLY`, `CASH_BANK_BALANCE`, `DEBT_SCHEDULE`, and `PROFORMA_ASSUMPTIONS` entered and CFO-approved.
- [ ] **Core Report Reconciliation:** Totals on `PR-38` (Monthly Revenue), `PR-05` (Expected vs Actual), `PR-11` (Underpayments), `PR-08` (AR Aging), `PR-19` (Management P&L), `PR-20` (Budget vs Actual), `PR-24` (5-Year Pro Forma), and `PR-25` (Valuation at **10%** & **15%** discount rates) reconciled against facility accounting records.
- [ ] **Export & Audit Trail:** PDF, XLSX, CSV, and Print outputs verified for confidentiality notices, matching totals, and `rpt_export_audit` logging.
- [ ] **Authorization:** CFO & Facility Admin sign-off recorded prior to enabling `VITE_ENABLE_REPORT_CENTER=true` in production.
