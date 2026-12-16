# Biller Permission Decision (WF-1C-01)

**Decision (business owner, Phase 1D):** Authorized billers may post insurance and patient payments against `Completed` and `Billed` surgical cases. They do **not** receive UPDATE access to surgical records.

## Implementation
- Billers post payments only through the SECURITY DEFINER RPC `public.fn_post_case_payment` (migration 180).
- The RPC writes only: a `case_financial_ledger_entries` row, the payment/balance columns of `surgeries` (via `fn_payment_apply_cash` / `fn_payment_recalculate_status`), and an `audit_logs` row.
- No table-level UPDATE grant or RLS policy was added for billers on `surgeries`. Clinical fields, procedure details, operational timestamps, case ownership and unrelated financial fields remain unwritable (test 11).
- The direct client INSERT policy on the ledger (`case_ledger_insert_policy`, migration 047) was removed: ledger writes are server-side only.

## Role matrix
| Action | Roles |
|---|---|
| Post payment (`fn_post_case_payment`) | super_admin, org_admin, facility_admin, cfo, finance, billing_rcm, biller |
| Request reversal / refund / adjustment | same as above |
| Approve / reject correction | super_admin, org_admin, facility_admin, cfo, and never the requester (segregation of duties) |
| Viewer, clinical roles, anonymous | none |

## Case status rules
- `Void` / `Cancelled` (or `cancelled_at` set): every posting is rejected.
- `Completed`, `Billed`: all payment kinds allowed.
- Any other status: only `PATIENT_PREPAYMENT`.
