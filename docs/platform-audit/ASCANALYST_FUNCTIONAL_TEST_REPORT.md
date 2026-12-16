# ASCANALYST — Functional Test & Verification Report

## 1. Verified Automated Test Baseline (Prior to Structural UX Changes)
- **Full Application & Reporting Suite (`npm test -- --run` at `1e66bc9`):** **3,296 / 3,296** passing (`0` failed, `0` skipped).
- **Independent Database Suite (`npm run test:db` at `b762e39` + `enterprise_consolidation_191.test.js`):** **138 + 3** passing in PGlite (`0` failed).
- **OR & Reporting Calculation Verification (`833e057`):** **278 / 278** passing across 38 suites (`or-utilization-metrics`, `live-case-log-analytics`, `block-utilization-metrics`, `surgeon-intelligence`, `scenario-modeling`, `or-block-report`, `recoverable-capacity`, `tests/reporting/*.test.js`).
- **Environment Security Guard (`npm run test:env`):** **12 / 12** passing.
- **Production Build (`npm run build`):** Passed (`3,454` modules).
- **Synthetic Browser Preview (`browser-preview-166.json`):** **166 / 166** report templates rendered OK (`0` failures, `0` console errors).
- **Cross-Format Export Reconciliation:** **498** sample files (`166` × PDF/XLSX/CSV), **546 / 546** reconciliation checks passing.

## 2. Live Hosted Staging Verification Status
- **Hosted Staging:** **Pending** operator designation of a non-production Supabase project in `.env.staging.local` (current `.env.staging.local` references `isutllqthmakvwgduaos` and is blocked by `verify-isolation.mjs` with exit code `3`).
