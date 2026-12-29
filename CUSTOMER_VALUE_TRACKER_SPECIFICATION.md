# Customer Value Tracker Specification

> **Reuse-First Audit:** ASCANALYST already contains three working value/ROI modules. **No duplicate module was created.**

## 1. Existing Modules Audited
| Module | Service | UI View | Current State |
|---|---|---|---|
| **Realized Value Calculation (Phase D6)** | [src/services/realizedValueService.js](src/services/realizedValueService.js) | [src/components/RealizedValueCalculationView.jsx](src/components/RealizedValueCalculationView.jsx) | 4-pillar deterministic engine (`RECOVERED_REVENUE`, `DIRECT_SAVINGS`, `CAPACITY_VALUE`, `AVOIDED_COST`) net of intervention labor, SHA-256 calculation hash. Uses `SEED_REALIZED_VALUE_*` in-memory defaults (`BASELINE_CM_PER_OR_HOUR = $1,975.00`, `BASELINE_HOURLY_LABOR_RATE = $65.00`). |
| **Customer Success & ROI (Phase J7)** | [src/services/customerSuccessRoiService.js](src/services/customerSuccessRoiService.js) | [src/components/CustomerSuccessRoiView.jsx](src/components/CustomerSuccessRoiView.jsx) | Adoption, outcome attribution, ROI multiple, payback months, composite health score, CSM→CFO sign-off workflow. **Honest audit warning:** `createSeedControls()` & `createSeedSnapshots()` currently contain hardcoded seed figures (`$118,400`, `$240,000`, `5.0x` ROI) and an in-memory `Map()`. |
| **ROI & Value Report** | [src/services/roiValueReportService.js](src/services/roiValueReportService.js) | [src/components/RoiValueReportView.jsx](src/components/RoiValueReportView.jsx) | Executive ROI reporting view; uses in-memory resettable state with explicit `??` zero-handling. |

## 2. Production Integrity Requirements Before Customer Pilot
1. **Separate Opportunity vs. Realized Value:** Label identified pipeline values with `DataConfidenceBadge status="estimated"` and **only** count `realized_savings_usd` when linked to a posted ERA/835 payment, verified vendor invoice, or closed action with CFO sign-off (`verified_actual`).
2. **Replace Seeded Maps with Supabase Persistence:** Back `customerSuccessRoiService.js` and `realizedValueService.js` by the tenant-isolated database tables so multi-facility customers never see static seed values (`$240,000` / `5.0x`).
3. **Deduplication Key:** Enforce unique attribution key `(facility_id, action_id, value_pillar)` so recovering a single claim denial cannot be counted simultaneously as `RECOVERED_REVENUE` and `CAPACITY_VALUE`.
4. **Configurable Subscription Fee:** Read `annual_subscription_usd` from approved tenant contract config rather than hardcoded `$48,000`.
5. **Customer Confirmation Gate:** Preserve the sequential `PENDING → CSM_VALUE_VERIFIED → EXECUTIVE_ROI_CERTIFIED` workflow already implemented in `customerSuccessRoiService.js`.
