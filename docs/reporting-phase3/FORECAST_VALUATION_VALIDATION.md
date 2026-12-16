# Forecast and Valuation Validation (PR-24 / PR-25)

Date: 2026-12-14. Code: `src/reporting/forecast/`, `src/reporting/providers/finance.js`. Tests: `forecast.test.js`, `forecastValuation.test.js` (9), `providers.test.js`.

## Method

- **Cash flow basis: FCFF** (unlevered free cash flow to the firm) = EBITDA − cash taxes − capex − change in net working capital, **before interest and debt service**.
- **Discount rate:** WACC-type rates approved as inputs (default comparison scenarios 10 % and 15 %, plus any configured rates). Matching FCFF with a WACC-type rate is consistent; an FCFE model (after interest and debt flows, at the cost of equity) is **not** produced, and the report says so.
- **Debt and cash:** enterprise value → equity value = EV − debt + cash, applied **once**, at the valuation date. Interest is shown in a financing table but never deducted from FCFF (no double counting).
- **Discounting:** end-of-year, from the valuation date (report as-of date); the annual value schedule uses the same convention, and year 0 equals the DCF enterprise value (tested), with V_t = V_{t−1}·(1+r) − FCF_t (tested).
- **Terminal value:** Gordon growth (undefined when r ≤ g → unavailable) or exit multiple.
- **Taxes:** cash tax rate applied to positive EBITDA (simplification: no depreciation tax shield; documented in assumptions).

## Content (brief §6)

| Item | Where | Basis |
|---|---|---|
| Historical performance | PR-24 `historical` (three trailing 12-month windows) | ACTUAL |
| Surgeon-wise forecast | PR-24 `surgeonForecast` (engine allocation for multi-surgeon cases; pro-rata growth) | ACTUAL base / PROJECTED |
| Payer mix | PR-24 `payerMix` (base share actual; planned share only from approved inputs) | ACTUAL / ASSUMPTION |
| Annual volume | PR-24 `volume` (actual windows; planned = approved surgeon monthly cases × 12) | ACTUAL / ASSUMPTION |
| Revenue, direct costs, opex, EBITDA, capex, working capital, taxes, FCF | PR-24 `annual` | ACTUAL base / PROJECTED |
| Debt, interest | PR-24 `financing` | APPROVED_INPUT / ASSUMPTION |
| Conservative / base / optimistic | PR-24 `scenarios`, PR-25 `scenarioValues` | each scenario from its own approved, separately versioned adjustment |
| DCF at 10 % / 15 % + configurable | PR-25 `dcf`, `sensitivity` | PROJECTED |
| Annual EV and equity | PR-25 `annualValue` (equity at the valuation date only; year-end debt/cash are not inputs) | PROJECTED |
| EV / EBITDA | PR-25 `snapshots`, implied multiple | suppressed when base EBITDA ≤ 0 or missing |

## Guards (tested)

| Guard | Test |
|---|---|
| Missing inputs → valuation UNAVAILABLE, every KPI null, no tables of values | › missing inputs |
| Scenario without approved adjustment → not projected, listed as missing | › scenario without an approved adjustment |
| Negative EBITDA → no multiples, warning, no positive value created | › negative EBITDA |
| Incomplete forecast years stay null (not filled) | `financialInputs.test.js` (years 4–5 missing stay missing) |
| Equity = EV − debt + cash exactly (cents) | `providers.test.js`, › annual value schedule |
| Surgeon and payer tables reconcile to the base-year revenue (cents) | › surgeon forecast |

## Scope

The valuation covers the **surgery center** (the facility operating business) only. It is **not** a valuation of ASCANALYST or any software business, and not an appraisal or fairness opinion. This text appears in the PR-25 assumptions and executive summary.

## Synthetic sample observation

With the fixture's operating expenses, synthetic EBITDA is negative; PR-25 therefore shows negative values, two warnings and no multiples. This is the intended behaviour, not a defect.
