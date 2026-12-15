# First Release Candidate — Continuum Surgery Center (Not Deployed)

**Release Gate:** `VITE_ENABLE_REPORT_CENTER=false` in production until hosted staging validation and CFO acceptance sign-off.
**Enterprise Consolidation (`H10` / `H11`):** Disabled by default (`enterprise_feature_flags.consolidated_reporting_enabled = FALSE`).

## 1. Priority Scope & Independent Calculation Evidence
All priority reports below are backed by `financialMetricEngine.js` (cent-exact integer math), Migration `187` RLS views, and `546/546` cross-format reconciliation checks across PDF, XLSX, CSV, and Print:
- **Monthly Case Logs:** `PR-03` (`C3`), `PR-152`–`PR-154`
- **Revenue & Reimbursement:** `PR-37` (`A1`), `PR-38` (`A3`), `PR-05` (`A17`), `PR-44` (`A16`), `PR-31` (`F13`)
- **Surgeon & Payer Profitability:** `PR-12` (`E2`), `PR-13` (`E1`), `PR-65` (`E4`), `PR-66` (`E5`), `PR-14` (`F1`), `PR-30` (`F12`)
- **RCM, AR & Underpayments:** `PR-06` (`A15`), `PR-07` (`B19`), `PR-08` (`A14`), `PR-11` (`A18`), `PR-10` (`A20`)
- **Profit & Loss, Implants & Budget Variance:** `PR-19` (`A21`, mgmt basis; D&A/interest/taxes marked `UNAVAILABLE`), `PR-16` (`A27`), `PR-32` (`G2`), `PR-20` (`A29`), `PR-48` (`A28`)
- **Cash Flow, 5-Year Pro Forma & Valuation:** `PR-23` (`A23`), `PR-24` (`A30`), `PR-25` (`H15`, verified **10%** and **15%** discount-rate comparison scenarios; surgery center valuation only)
- **Operating Room Utilization:** `PR-17` (`D1`), `PR-18` (`D4`), `PR-27` (`D5`), `PR-131` (`D16`), `PR-132` (`D19`)

## 2. CFO Financial Acceptance Requirements
1. **Hosted Staging Sign-Off:** Complete `STAGING_RUNBOOK.md` on an approved non-production hosted Supabase project with Continuum-representative synthetic/sanitized test data.
2. **Input Approval:** Enter and CFO-approve `OPEX_MONTHLY`, `BUDGET_MONTHLY`, `CASH_BANK_BALANCE`, `DEBT_SCHEDULE`, and `PROFORMA_ASSUMPTIONS` in Financial Inputs Center (`183`).
3. **Reconciliation Sign-Off:** Reconcile `PR-38` (Monthly Revenue), `PR-19` (Management P&L), `PR-08` (AR Aging), `PR-11` (Underpayments), and `PR-25` (10%/15% Valuation) against facility accounting records.
4. **Security Release Gate:** Deploy `176`–`191` containment & reporting migrations only after `pg_dump` backup and PITR snapshot verification.
