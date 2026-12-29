# Role-Based Experience Matrix

> Backed by [src/utils/roleExperience.js](src/utils/roleExperience.js) and [src/data/navigationConfig.js](src/data/navigationConfig.js).
> **Security Note:** UI navigation visibility never replaces server-side authorization. All data access and writes are enforced by Supabase Row-Level Security (RLS) and RPC authorization checks (`fn_authorize_report`, role triggers, facility tenant isolation).

| Role Persona | Internal Role Keys | Default Landing | Primary KPIs | Quick Actions |
|---|---|---|---|---|
| **Owner / Board** | `super_admin`, `org_admin` | `dashboard` | Net Revenue, Contribution Margin, Actual Cash Collections, OR Utilization, Revenue at Risk | Quarterly Board Report, P&L, 5-Year Forecast, Scenario Planning |
| **ASC Administrator** | `facility_admin` | `dashboard` | Completed Surgical Cases, OR Utilization, Contribution Margin, Avg Turnover Time, Revenue at Risk | Daily Admin Brief, Surgical Case Logs, OR Block Scheduling, Management Priorities |
| **CFO** | `cfo` (`finance`, `financial_analyst`) | `management_pnl` | Net Revenue, Contribution Margin, Actual Cash Collections, Outstanding A/R, Revenue at Risk | Monthly CFO Report, Cash Flow Forecast, Budget vs Actual, Revenue Recovery Worklist |
| **Scheduler** | `scheduler` | `or_block_schedule` | Scheduled Cases, OR Utilization, Available OR Time, Cancellations, Turnover Time | Surgery Calendar, Surgical Case Logs, Find Cases for Open Slots, Cancellations |
| **Billing Manager** | `biller` (`billing_rcm`), `coder` | `claims_model` | Unbilled Cases, Claims Pending, Denial Exposure, Underpayments, Actual Cash Collections | Unbilled Cases, Denials & Appeals, Accounts Receivable, Weekly Recovery Report |
| **Surgeon** | `surgeon` | `surgeon_intelligence` | My Cases, Block Utilization, Avg Duration, On-Time Start Rate | My Surgery Schedule, Surgeon Financial Scorecard, Preference Cards, Surgeon Report |
| **Clinical Manager** | `clinical_manager` (`director`, `clinical_director`) | `or_utilization` | Completed Cases, First-Case On-Time Start, Avg Turnover Time, Staffing Coverage, Data Readiness | Clinical Workforce, OR Staffing Schedules, Turnover & Delays, Surgical Case Logs |

Platform administration, QA consoles, AI governance, and security logs remain isolated in **`platform_administration`**, visible strictly to **`super_admin`**.
