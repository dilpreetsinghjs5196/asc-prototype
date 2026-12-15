# Continuum Surgery Center — Required Data & Integration Checklist

This checklist separates **configurable internal inputs** (enterable today via **Financial Inputs Center** / **Operational Inputs**) from **external system integrations** (`NOT_CAPTURED`).

## 1. Internal Inputs Required from Continuum Surgery Center
| Group | Input Key / Table | Responsible Role | Unlocks / Completes |
|---|---|---|---|
| **Operating expenses** | `OPEX_MONTHLY` (`fin_input_values`, 183) | `finance` (entry) -> `cfo` (approve) | `PR-19`, `PR-45`, `PR-71`, `PR-22`, `PR-34`, `PR-72`, `PR-125`, `PR-21` |
| **Budgets** | `BUDGET_MONTHLY` (`fin_input_values`, 183) | `finance` -> `cfo` | `PR-20`, `PR-42`, `PR-48`, `PR-02` |
| **Cash & bank balances** | `CASH_BANK_BALANCE` (`fin_input_values`, 183) | `finance` -> `cfo` | `PR-23`, `PR-35`, `PR-36`, `PR-128` |
| **Debt schedules** | `DEBT_SCHEDULE` (`fin_input_values`, 183) | `cfo` / `finance` | `PR-24`, `PR-25`, `INV-H16` |
| **Forecast assumptions** | `PROFORMA_ASSUMPTIONS` (`fin_input_values`, 183) | `cfo` (approve) | `PR-24`, `PR-25`, `PR-49`, `PR-50`, `PR-127`, `PR-136`, `PR-143` |
| **OR block & staffing schedules** | `or_block_schedule`, `room_staffing_windows` (184) | `scheduler` -> `director` | `PR-18`, `PR-27`, `PR-134`, `PR-135` |

## 2. External System Feeds (`PENDING_AUTHORIZED_SOURCE`)
| Group | Missing Source / Fields | Responsible Role | Unlocks |
|---|---|---|---|
| **EDI 835 Remittances** | Allowed amounts, CARC/RARC denial codes, implant carve-out paid | `rcm_biller` | `PR-09`, `PR-51`, `PR-26`, `PR-56`, `PR-57`, `PR-59`, `PR-126`, `PR-31`, `G7` |
| **General Ledger (GAAP)** | Depreciation, amortization, interest expense, corporate taxes | `cfo` / accounting | GAAP P&L & EBITDA (`PR-19`, `PR-45`) |
| **Payer Contracts** | Contractual fee-schedule rate tables | `rcm_biller` / `admin` | `PR-89`, `INV-B20` |
| **Implants & Supplies** | Vendor AP invoice lines, UDI par counts, preference-card costs | `materials_mgr` / `clinical_director` | `PR-70`, `PR-145`, `PR-146`, `PR-147` |
| **Clinical Quality (QAPI)** | Complications, SSI, unplanned transfers, adverse events, satisfaction | `clinical_director` | `I1`–`I6`, `I8`, `PR-137` |
| **SIS / EHR Timestamps** | `actual_start_time`, `turnover_time`, `sis_sync_batches`, `case_events` | `admin` / integration | `PR-62`, `PR-106`, `PR-133`, `PR-141`, `PR-142` |
