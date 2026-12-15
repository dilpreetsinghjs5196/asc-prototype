# Genuine Blockers Register (Phase 5 Step 6)

Only **9** reports remain `UNDER_DEVELOPMENT` (alongside `6` external clinical QAPI reports `I1`–`I6`, `I8`, and `G7` implant reimbursement), each blocked on missing external source systems, schema, or business authorization — never fabricated.

| Report ID | Name | Missing Dependency | Required Source System | Required Field(s) | Responsible Party | Exact Action Needed | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| `C8` | Rescheduled cases | Reschedule event history | SIS / Scheduling audit log | `rescheduled_from_date`, `rescheduled_at` | SIS Extractor / Engineering | Capture reschedule transitions before overwriting `surgeries.date` | Count & list of rescheduled cases match SIS schedule audit |
| `E14` | Surgeon production vs target | Surgeon production targets | Facility admin / Finance config | `surgeon_targets (cases, revenue)` | Facility Admin / CFO | Add surgeon target catalog key in `fin_input_catalog` (183) | Actual vs target variance reconciles to surgeon scorecard |
| `E15` | Surgeon revenue forecast | Surgeon-level growth rates | Finance planning inputs | `surgeon_growth_pct` | CFO / Finance | Extend `fin_input_catalog` or pro forma by surgeon | Projected surgeon revenue labeled `PROJECTED` |
| `G5` | Vendor expenditure | Vendor AP / invoice lines | Accounting / Implant Purchasing | `vendor_id`, `invoice_amount` | Materials Mgr / Finance | Connect vendor invoice import to `facility_vendor_contracts` | Vendor spend reconciles to GL AP total |
| `G10` | Inventory consumption | Par-level inventory ledger | Supply chain / UDI scanner | `opening_qty`, `used_qty`, `ending_qty` | Materials Manager | Persist SKU scan consumption into `case_implant_usage` | Consumption quantities balance opening + receipts - usage |
| `G13` | Actual vs estimated supply costs | Preference-card cost baseline | Surgeon preference cards | `estimated_supply_cost` | Clinical Director | Populate card unit costs and compare against `supplies_cost` | Variance = `actual - estimated` per case |
| `H5` | Investor performance report | Cap table & distributions | Treasury / Corporate Legal | `ownership_pct`, `distributions` | CFO / Ownership | Add equity & distribution ledger outside clinical DB | Investor distributions match bank statements |
| `H10` | Multi-facility comparison | Enterprise multi-tenant RLS | Supabase enterprise auth | Multi-facility `facility_memberships` | Security / Admin | Approve `enterprise_analyst` cross-facility read policy | Cross-facility totals match sum of facility reports |
| `H11` | Enterprise consolidated reporting | Enterprise consolidation | Supabase enterprise auth + IC elim | Multi-facility + intercompany rules | CFO / Security | Same as `H10` + elimination rules | Consolidated P&L eliminates intercompany transfers |
| `I1`–`I6`, `I8` | Clinical quality & QAPI (7) | Clinical incident / QAPI log | EHR / QAPI Incident System | Complication, transfer, SSI, satisfaction | Clinical Director | Data-sharing agreement + clinical schema migration | QAPI counts reconcile to clinical incident log |
| `G7` | Implant reimbursement | Payer implant carve-out feed | EDI 835 / Payer contracts | `implant_carve_out_paid` | RCM / Payer Contracting | Parse 835 carve-out lines into payment ledger | Carve-out revenue matches 835 remittance |
