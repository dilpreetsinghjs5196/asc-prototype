-- 178 down: remove export authorization RPC.
DROP FUNCTION IF EXISTS public.fn_authorize_export(UUID, TEXT, BOOLEAN);
