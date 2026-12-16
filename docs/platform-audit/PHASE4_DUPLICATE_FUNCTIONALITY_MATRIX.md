# Phase 4 Duplicate Functionality Matrix

Overlap areas verified against `src/data/navigationConfig.js` and `src/App.jsx`:

- **Surgeon Performance (`surgeon_intelligence`) vs. Surgeon Financials (`surgeon_financial_scorecard`) vs. Formal Report (`surgeon_scorecard_report`):** Shared data with distinct workflows (operational 5-pillar scoring vs. financial ledger vs. certified PDF/XLSX report).
- **OR Performance vs. Room Utilization (`or_utilization`):** Summary KPIs in `CommandCenter` vs. deterministic 9-hour active-day suite matrix & breakdown modal in `OrUtilizationMetricsView`.
- **Block Calendar (`block_schedule`) vs. OR Schedule (`or_block_schedule`):** Consolidated as `Surgery Calendar` with `block_schedule` subtab and linked to `Block Management` (`block_utilization`).
- **CPT Economics (`cpt_economics`) vs. CPT Intelligence (`cpt_intelligence`):** Consolidated under `Procedure Profitability`.
- **Scenario Planning vs. Software ROI (`roi_value_report`):** Separated — `Scenario Planning` now routes to `scenario_modeling` (financial what-if simulator), while `roi_value_report` stays in `Platform Administration`.
- **Vendor Directory (`implant_vendors`) vs. Supplier Contracts (`facility_vendor_contracts`):** Separated — `Supplier Contracts` now routes directly to `facility_vendor_contracts`.
