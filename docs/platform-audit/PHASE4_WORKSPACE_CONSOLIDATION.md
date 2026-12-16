# Phase 4 Workspace Consolidation

The 15 consolidated workspaces (`WORKSPACES` in `src/data/navigationConfig.js`) preserve all 122 unique `tabId`s and 16 legacy `TAB_ALIASES` while eliminating clipped horizontal tab bars via `WorkspaceTabBar.css` pill-tray wrapping and instant tab filtering (`Filter tabs...`) for workspaces with `10+` tabs.

- **10 Customer Business Areas:** `Home`, `Cases & Scheduling`, `OR Operations`, `Surgeons & Staff`, `Financial Performance`, `Billing & Collections`, `Contracts & Supplies`, `Reports`, `Data & Integrations`, `Settings`.
- **Restricted Admin Area:** `Platform Administration` (`super_admin` only), containing `facility_management`, `user_management`, `audit_logs`, `master_qa_plan`, and `ai_tool_gateway` / AI benchmark & testing tools.
