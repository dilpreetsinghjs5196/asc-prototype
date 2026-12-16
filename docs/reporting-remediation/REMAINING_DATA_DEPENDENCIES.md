# Remaining Data Dependencies

Reports depending on these are marked DATA BLOCKED or PARTIALLY IMPLEMENTED; values are returned as `UNAVAILABLE` rather than fabricated.

| Dependency | Needed for | Current state | Owner action |
|---|---|---|---|
| 835 remittance (allowed amount, paid date, CARC/RARC) | Allowed amount, underpayment, days-to-pay, ACTUAL contractual adj | `edi_835_*` tables exist; feed not live | Connect clearinghouse 835 ingestion |
| Claim submission history | First-pass denial rate, CPT denial rate | Not captured | Store claim submissions/resubmissions |
| Payer contract terms incl. multiple-procedure ladder | Expected reimbursement by CPT, B21 | `payer_contracts` partially populated; ladder not modelled | Load contract terms; set method per payer |
| Facility OpEx per facility | EBITDA, P&L, break-even | `facilityOpexConfig` in localStorage, defaults 0 | Persist server-side per facility |
| Opening cash / bank balances | Cash flow ending cash, 13-week forecast | `openingCashBalance` default 0 → UNAVAILABLE | Enter or integrate bank feed |
| Budget by GL line | Budget vs actual | Only 3 scalars | Load line-level budget |
| Wheels-in / incision timestamps | FCOTS, turnover | Sparse | Capture from SIS / OR system |
| Labor and room cost per case | Full direct cost, contribution margin | Sparse | Cost model or payroll integration |
| Edge Functions (ingest-sis-staging, ingest-cases, export-cases, sync-bookings) | SIS Live DOM Bridge | Missing from repo | Implement with auth + idempotent upsert |
| Facility timezone wiring | SIS dates, "today" | Default America/New_York | Pass `facilities.timezone` to extractor and analytics |
| Deployed migrations: management_pnl_statements, import_pipeline_batches (123) | P&L persistence, import pipeline | 404 in prod | Fix 123 width; deploy after approval |
