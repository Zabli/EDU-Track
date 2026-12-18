BEGIN;

REVOKE EXECUTE ON FUNCTION public.save_batch_with_pinning(UUID, TEXT, TEXT, TEXT, TEXT, UUID, NUMERIC) FROM authenticated;

DROP FUNCTION IF EXISTS public.save_batch_with_pinning(UUID, TEXT, TEXT, TEXT, TEXT, UUID, NUMERIC);

COMMIT;
