# Duplicate Functionality Review

## Summary of Identified Overlaps & Consolidation Strategy

All historical route IDs are preserved via `TAB_ALIASES` and `WORKSPACES` in [src/data/navigationConfig.js](src/data/navigationConfig.js) so zero links, bookmarks, or automated tests break.

| Domain | Overlapping / Alias Routes | Canonical Primary | Status |
|---|---|---|---|
| **AI Assistant** | `ai_agent`, `ai_ops_analyst`, `ai_analyst` | `ai_analyst` (sub-tab `ai_ops_analyst`) | Consolidated via alias + workspace tabs |
| **Financial Summary / Overview** | `overview`, `business_analysis`, `dashboard`, `financial` | `dashboard` (Executive Overview) / `management_pnl` (`financial` alias) | Consolidated under `Executive Overview` & `Financial Intelligence` |
| **OR Schedule / Blocks** | `block_schedule`, `or_block_schedule`, `or_util_metrics`, `or_utilization`, `block_metrics`, `block_utilization` | `or_block_schedule`, `or_utilization`, `block_utilization` | Unified inside `Surgical Operations` |
| **Procedure / CPT** | `cpt`, `profitability`, `cpt_economics`, `cpt_intelligence`, `cpt_denial_payment` | `cpt_economics` | Consolidated under `Financial Intelligence` |
| **Case Costing & Ledger** | `case_financial_ledger`, `case_ledger`, `case_cost_model`, `contribution_margin_engine`, `contribution_per_or_hour` | `case_ledger` | Grouped into `Case Profitability` sub-tabs |
| **Surgeons** | `surgeon_management`, `surgeons_manage`, `surgeons`, `surgeon_intelligence`, `surgeon_scorecards`, `surgeon_financial_scorecard` | `surgeons_manage`, `surgeon_intelligence`, `surgeon_financial_scorecard` | Unified in `Surgeons & Workforce` |
| **Data Quality** | `data`, `dq_financial_completeness`, `financial_completeness`, `case_completeness_score`, `data_quality_framework` | `data_quality_framework` | Unified under `Data & Settings` |
| **Reports** | `reports`, `report_center`, `board_reporting`, `board_package_report` | `report_center`, `board_package_report` | Unified under `Reports & Analytics` |
| **Voice & Targets** | `voice_command`, `assistant_commands`, `sha_commands`, `targets_hub`, `management_targets`, `clinical_quality_log` | `voice_commands`, `targets_governance` | Aliased + registered in `MODULE_CATALOG` |
| **Chrome Extension Bridge** | `chrome-extension/asc_bridge.js` (v1.0.0) vs `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/asc_bridge.js` (v6.5.1) | `v6.5.1` Unified Connector | Guarded against hijacking targeted pings; v1.0 deprecated |

## Recommendations for Future Major Version (Not Deleted Now)
- Keep all 18 aliases active for backward compatibility; add deprecation telemetry before ever removing legacy tab IDs.
- Keep `CLEAN_MODE_NAV` aligned with the 8 business areas for new-user onboarding.
