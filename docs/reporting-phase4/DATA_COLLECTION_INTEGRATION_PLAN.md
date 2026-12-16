# ASCANALYST Data Collection & External Integration Plan (Step 5)

After completing **124 shared-engine templates (`PR-01`..`PR-124`)**, the remaining partial/blocked metrics map cleanly to specific missing source fields rather than code gaps. No values are invented for any item below.

| Data Gap | Already Exists in Schema/Imports? | Target Table / Pipeline | Blocked Reports | Actionable Next Integration |
|---|---|---|---|---|
| **EDI 835 Remittance & Allowed Amounts** | Partial (`edi_835_remittance.sql` 056, UI `Edi835RemittanceView.jsx`) | `edi_835_claims` -> `surgeries.allowed_amount` | `PR-02, PR-31, PR-56, PR-57, PR-59` | Connect 835 parser output to `fn_post_case_payment` (180) and expose `allowed_amount` on `vw_case_financials_base` |
| **CARC & RARC Denial Codes** | Schema exists (`058_carc_rarc_model.sql`) | `claim_denials` / `surgeries.carc_codes` | `PR-09, PR-26, PR-51` | Populate `carc_codes` during 835 ERA posting and denial entry |
| **Payer Contract Fee Schedules** | Schema exists (`payer_contracts`, `medicare_asc_rates`) | `payer_contracts` | `PR-89` (`F14`), `B20` | Link contracted rate lookup by CPT + modifier to `expected_reimbursement` |
| **Facility OpEx, Budget, Opening Cash** | **LIVE** (`183_financial_inputs.sql` + `FinancialInputsCenter.jsx`) | `fin_input_values` | `PR-19, PR-20, PR-21, PR-23, PR-24, PR-25, PR-34..36, PR-42, PR-45, PR-48..50, PR-71, PR-72` | Authorized finance/CFO users enter & approve monthly facility inputs in Financial Inputs Center |
| **GL Expenses, D&A, Interest, Taxes** | Not integrated | External GL / accounting feed (QuickBooks/NetSuite) | `PR-19, PR-24, PR-25, PR-45` | Add approved GL summary import adapter feeding `fin_input_values` (`DEBT_INTEREST_EXPENSE` already in 183) |
| **Bank Transactions / Treasury Feed** | Manual balance in 183 (`CASH_BANK_BALANCE`) | Bank feed / statement import | `PR-23, PR-36` | Add CSV/OFX bank statement import candidate review into 183 |
| **Implant Vendor SKUs & Carve-Outs** | Schema exists (`055–059` implant tables, `CaseImplantUsage.jsx`) | `case_implant_usage` + `facility_vendor_contracts` | `PR-16, PR-33, PR-70`, `G5, G7, G10` | Link UDI barcode scan totals & vendor contract pricing to `vw_case_financials_base` |
| **Actual Surgery Start/End & Turnover Timestamps** | SIS Extractor captures `start_time` / `duration_minutes`; `actual_start_time` / `turnover_time` optional | `surgeries` + SIS Extractor | `PR-62, PR-106`, `D10` | Map SIS OR Tracker `Wheels In` / `Wheels Out` / `Turnover` fields in SIS Extractor |
| **External Clinical Quality / Safety** | Not captured (no adverse-event/infection tables) | Clinical incident / QAPI system | `I1`–`I6`, `I8` | Requires clinical QAPI data-sharing agreement & schema before implementation |
