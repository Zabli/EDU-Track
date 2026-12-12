-- WARNING: Only safe to run BEFORE item 3.4 application code is deployed.
BEGIN;

DELETE FROM public.fee_plans
WHERE is_manual = FALSE;

DROP POLICY IF EXISTS "fee_plans_select_student" ON public.fee_plans;
DROP POLICY IF EXISTS "fee_plans_select_owner" ON public.fee_plans;

DROP INDEX IF EXISTS public.idx_fee_plans_one_active_per_student;

ALTER TABLE public.fee_plans
    DROP COLUMN IF EXISTS is_manual,
    DROP COLUMN IF EXISTS batch_id;

COMMIT;
