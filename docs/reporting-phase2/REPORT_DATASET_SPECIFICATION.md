# Report Dataset Specification — `ascanalyst.report-document/1`

Produced by `createReportDocument()`; consumed unchanged by every renderer.

| Field | Content |
|---|---|
| `report` | reportId, inventoryId, name, category, reportVersion, calculationVersion, engineVersion, methodology, containsPatientLevelRows |
| `facility` | id, name, timezone |
| `period` | type (DAILY, WEEKLY Mon–Sun, MONTHLY, QUARTERLY, ANNUAL, YTD, CUSTOM), start, end (inclusive, facility-local dates), label, days |
| `comparison` | prior period where the report compares |
| `asOf`, `generatedAt` | as-of date for aging/maturity; generation timestamp |
| `filters` | only filters actually applied |
| `coverage` | cases in facility, after filters, in period, performed; exclusions by reason (CANCELLED, FUTURE, DELETED, NO_DATE_OF_SERVICE) |
| `completeness` | COMPLETE · PARTIAL · INCOMPLETE · ASSUMPTION_BASED · UNAVAILABLE |
| `kpis[]` | id, label, value (null = unavailable), format, basis (ACTUAL · EXPECTED · ESTIMATED · PROJECTED · UNAVAILABLE), note |
| `sections[]` | `table` (columns {key,label,format,total,phi}, rows, totals, subtotals, missingInTotals, note, detail, sheet) or `chart` (categories, series) |
| `dataQuality[]` | severity, code, message, count |
| `missingData[]` | metric, reason |
| `assumptions[]` | name, value, display, source (MANUAL · IMPORTED · HISTORICAL · DEFAULT) |
| `synthetic` | true for demonstration data; renderers stamp the banner on every page/sheet/row |
| `confidentiality` | text chosen by patient-level flag |
| `provenance` | calculation/engine versions, sourceCaseCount, sourceCaseSetHash (FNV-1a of case ids — no ids stored) |

## Rules
- Money is summed in integer cents; totals skip nulls and record how many were skipped (`missingInTotals`).
- Unavailable is `null`, rendered "Unavailable" — never 0.
- Columns flagged `phi` are dropped by every renderer unless the export is authorized for PHI.
- Payment states: FULLY_PAID (net collections ≥ expected and no balance), PARTIALLY_PAID, UNPAID, PAYMENT_INFO_UNAVAILABLE, NO_CHARGE (pro bono), NOT_APPLICABLE (not performed). A payer payment never implies settlement.
- Multi-surgeon: `allocateCaseToSurgeons` (cent-exact). Multi-CPT: economics on primary CPT only.
- `documentFingerprint()` gives row counts, totals and KPIs used to prove all formats share one dataset.
