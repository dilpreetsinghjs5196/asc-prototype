# Phase 4 Role-Based Navigation

Both `NAVIGATION_GROUPS` and `CLEAN_MODE_NAV` enforce role visibility via `canRoleSeeNavItem(role, item, group)` in `src/data/navigationConfig.js` and `src/App.jsx`:

- **Facility Administrator (`facility_admin` / `org_admin`):** Full facility access across the 10 customer business areas (`Home`, `Cases & Scheduling`, `OR Operations`, `Surgeons & Staff`, `Financial Performance`, `Billing & Collections`, `Contracts & Supplies`, `Reports`, `Data & Integrations`, `Settings`) without `Platform Administration` multi-tenant/engineering tools.
- **Scheduler (`scheduler`):** `Home` (Overview, Operational Summary, Ask ASCANALYST), `Cases & Scheduling`, `OR Operations`, `Reports` (All Reports, Daily Brief), `Settings` (Help, Profile).
- **Billing Staff (`biller` / `coder`):** `Home` (Overview, Priority Actions, Ask ASCANALYST), `Cases & Scheduling` (`Patients`), `Billing & Collections`, `Contracts & Supplies`, `Reports` (All Reports, Daily Brief, Weekly Revenue Recovery), `Data & Integrations`, `Settings` (Help, Profile).
- **Clinical Staff (`clinical_manager`):** `Home`, `Cases & Scheduling`, `OR Operations`, `Surgeons & Staff` (Directory, Performance, Supply Variance, Clinical Staff), `Contracts & Supplies`, `Reports` (All Reports, Daily Brief, Surgeon Report), `Settings`.
- **Surgeon (`surgeon`):** `Home` (Overview), `Cases & Scheduling` (Surgical Cases, Surgery Calendar), `OR Operations` (Operating Rooms, Room Utilization), `Surgeons & Staff` (Surgeon Performance, Surgeon Financials, Supply Variance), `Reports` (All Reports, Daily Brief, Surgeon Report), `Settings` (Help, Profile).
- **CFO / Finance Manager (`cfo`):** Full access to `Home`, `OR Operations` (`Available Capacity`), `Surgeons & Staff`, `Financial Performance`, `Billing & Collections`, `Contracts & Supplies`, `Reports`, `Data & Integrations`, `Settings` (`Facility Settings`).
- **Platform Administrator (`super_admin`):** Unlocks the restricted `Platform Administration` group (`facility_management`, `user_management`, `audit_logs`, `master_qa_plan`, `ai_tool_gateway` / testing).
