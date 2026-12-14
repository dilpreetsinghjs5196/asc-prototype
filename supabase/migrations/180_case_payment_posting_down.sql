-- ==============================================================================
-- ROLLBACK: 180_case_payment_posting_down.sql
-- Removes the payment posting RPCs. Ledger entries and correction requests are financial
-- records and are NEVER deleted: the request table is kept if it holds rows.
-- The direct client INSERT policy on case_financial_ledger_entries is NOT restored (writes
-- stay server-side); restoring it would let any facility member forge ledger entries.
-- ==============================================================================
BEGIN;
DROP FUNCTION IF EXISTS public.fn_decide_payment_correction(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.fn_request_payment_correction(BIGINT, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_post_case_payment(BIGINT, TEXT, NUMERIC, DATE, TEXT, TEXT, UUID, TEXT, TEXT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.fn_payment_audit(UUID, TEXT, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.fn_payment_apply_cash(BIGINT, TEXT, NUMERIC, DATE);
DROP FUNCTION IF EXISTS public.fn_payment_recalculate_status(BIGINT);
-- pcr_select depends on fn_payment_member_role. Dropping it leaves RLS enabled with no policy,
-- so a retained payment_correction_requests table is deny-all to clients (fails closed).
DO $$
BEGIN
    IF to_regclass('public.payment_correction_requests') IS NOT NULL THEN
        DROP POLICY IF EXISTS pcr_select ON public.payment_correction_requests;
    END IF;
END $$;
DROP FUNCTION IF EXISTS public.fn_payment_member_role(UUID);
DO $$
BEGIN
    IF to_regclass('public.payment_correction_requests') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.payment_correction_requests) THEN
        DROP TABLE public.payment_correction_requests;
    END IF;
END $$;
-- vw_case_financial_summaries keeps the reversal-aware definition: the 047 definition counted
-- reversal entries as additional cash and must not be restored.
COMMIT;
