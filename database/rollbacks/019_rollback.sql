BEGIN;

-- ============================================================
-- EduTrack Migration 019 Rollback
-- ============================================================

DROP POLICY IF EXISTS "teacher_pay_terms_insert_owner" ON public.teacher_pay_terms;
DROP POLICY IF EXISTS "teacher_pay_terms_select_owner_or_self" ON public.teacher_pay_terms;

DROP TABLE IF EXISTS public.teacher_pay_terms;

DROP FUNCTION IF EXISTS public.is_teacher_in_academy(UUID, UUID);

COMMIT;
