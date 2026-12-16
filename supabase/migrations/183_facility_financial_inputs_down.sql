-- Rollback for 183 (facility financial inputs). Removes the store, its functions and history.
-- Run only before production use: rolling back after inputs are entered discards approved
-- financial inputs and their audit history. Export fn_fin_inputs_list / fn_fin_input_history first.
DROP FUNCTION IF EXISTS public.fn_fin_input_import(UUID, TEXT, TEXT, JSONB, JSONB);
DROP FUNCTION IF EXISTS public.fn_fin_input_history(UUID, UUID);
DROP FUNCTION IF EXISTS public.fn_fin_inputs_list(UUID);
DROP FUNCTION IF EXISTS public.fn_fin_inputs_effective(UUID, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.fn_fin_input_review(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_fin_input_submit(UUID);
DROP FUNCTION IF EXISTS public.fn_fin_input_save(UUID, JSONB);
DROP FUNCTION IF EXISTS public.fn_fin_input__insert(UUID, JSONB, UUID, TEXT, UUID);
DROP FUNCTION IF EXISTS public.fn_fin_input_can_read(UUID);
DROP FUNCTION IF EXISTS public.fn_fin_input_role(UUID);
DROP TABLE IF EXISTS public.fin_input_events;
DROP TABLE IF EXISTS public.facility_financial_inputs;
DROP TABLE IF EXISTS public.fin_input_import_batches;
DROP TABLE IF EXISTS public.fin_input_catalog;
