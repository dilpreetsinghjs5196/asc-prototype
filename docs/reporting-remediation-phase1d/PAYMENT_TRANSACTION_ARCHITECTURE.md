# Payment Transaction Architecture

## Reused objects
- `public.case_financial_ledger_entries` (047): immutable ledger, idempotency index `idx_ledger_source_unq (surgery_id, entry_type, source_reference_id)`, `reversal_of_entry_id`.
- `public.surgeries` balance columns, which `src/utils/financialMetricEngine.js` reads.
- `public.audit_logs` (003).

## Added (migration 180)
| Object | Purpose |
|---|---|
| `payment_correction_requests` | Reversal / refund / adjustment requests; `PENDING → APPROVED / REJECTED`; unique `(facility_id, idempotency_key)`; RLS: facility members SELECT only |
| `fn_post_case_payment` | Posting RPC (kinds: `INSURANCE_PRIMARY`, `INSURANCE_SECONDARY`, `REMITTANCE`, `PATIENT`, `PATIENT_PREPAYMENT`) |
| `fn_request_payment_correction` | Creates a correction request (no money moves) |
| `fn_decide_payment_correction` | Approver applies or rejects; reversal writes a linked reversing entry |
| `fn_payment_member_role`, `fn_payment_apply_cash`, `fn_payment_recalculate_status`, `fn_payment_audit` | Internal helpers |
| `vw_case_financial_summaries` (replaced) | Excludes reversed and reversing entries. The 047 definition summed amounts without `entry_sign`, so a reversal would have **added** cash |

## Posting sequence (single transaction)
1. `auth.uid()` must be set, otherwise `AUTHENTICATION_REQUIRED`.
2. Validate the payment kind, amount > 0, payment date, reference, idempotency key, and the remittance date for `REMITTANCE`.
3. `SELECT … FROM surgeries … FOR UPDATE` serializes concurrent posts on a case.
4. Check facility membership and role. A non-member gets `CASE_NOT_FOUND_OR_NOT_AUTHORIZED`, which does not reveal whether the case exists.
5. Check the case status and the claim↔case relationship.
6. Idempotency: the same key with the same payload returns the original result; the same key with a different payload raises `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`; the same reference under a new key raises `DUPLICATE_PAYMENT_REFERENCE`.
7. Insert the ledger entry, apply cash to the balance columns, recalculate payment and claim status, and write the audit row with the real `auth.uid()`.

## Corrections
Entries are never deleted. A reversal inserts a reversing entry that points at the original with `reversal_of_entry_id`, and the original stays. A second reversal raises `ENTRY_ALREADY_REVERSED`.

## Client
- `db.postCasePayment` in `src/lib/supabase.js` generates the idempotency key (`newIdempotencyKey`) and calls the RPC.
- `assertPaymentConfirmed` (`src/utils/paymentPostingResult.js`) throws unless the server returned a confirmed entry. `PaymentAdjustmentView.jsx` shows success only after that check passes.
