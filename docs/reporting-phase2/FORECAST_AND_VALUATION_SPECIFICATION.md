# Forecast and Valuation Specification (PR-23 13-week cash flow, PR-24 five-year pro forma, PR-25 DCF valuation)

**No assumption is invented.** Every forward-looking input comes from the user (MANUAL) or an import; anything missing makes the dependent line `UNAVAILABLE` and the report `ASSUMPTION_BASED` or `UNAVAILABLE`. Outputs are labeled PROJECTED and are not financial advice or a fairness opinion.

## Base year (actuals)
From the canonical engine over the trailing 12 months: recognized revenue, direct clinical cost, operating expenses (from configured OpEx), EBITDA. Marked ACTUAL / ESTIMATED according to engine basis.

## Pro forma — `src/reporting/forecast/proForma.js`
| Input (`config.proForma`) | Needed for | If missing |
|---|---|---|
| revenueGrowthPct | revenue | revenue and everything below UNAVAILABLE |
| directCostPctOfRevenue | direct cost | falls back to HISTORICAL base-year ratio, disclosed as such |
| opexGrowthPct | EBITDA | EBITDA, FCF UNAVAILABLE |
| capex | free cash flow | FCF UNAVAILABLE |
| workingCapitalPctOfRevenue | free cash flow | FCF UNAVAILABLE |
| taxRatePct | free cash flow | FCF UNAVAILABLE |

Year n: revenue = base × (1+g)^n; FCF = EBITDA − tax(EBITDA, floored at 0) − capex − ΔNWC.

## Valuation — `src/reporting/forecast/valuation.js`
- End-of-year discounting of years 1–5 FCF at each rate in `discountRatesPct` (user-supplied; demo default list shown as an assumption).
- Terminal value: `GORDON` (FCF₅ × (1+g)/(r−g), refused when r ≤ g) or `EXIT_MULTIPLE` (EBITDA₅ × multiple).
- Equity value = EV − debt + cash; debt and cash are required.
- Sensitivity grid: rate × terminal growth/multiple.
- Negative or zero EV/equity is reported as such with a `NON_POSITIVE_VALUE` warning — not clipped.

## 13-week cash flow (PR-23)
Uses `computeCashFlow` from the engine with `config.cashFlow13` (opening cash, weekly disbursements, expected receipts). Missing opening cash → UNAVAILABLE.

## Synthetic result
On the synthetic seed with the test-only assumptions, base-year EBITDA and EV are negative. That is the honest output of the inputs; it is not a defect.
