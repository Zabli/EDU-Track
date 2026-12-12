BEGIN;

-- ============================================================
-- EduTrack Migration 020 Rollback
-- ============================================================

DROP POLICY IF EXISTS "batch_teacher_history_insert_owner" ON public.batch_teacher_history;
DROP POLICY IF EXISTS "batch_teacher_history_select_staff" ON public.batch_teacher_history;

DROP TABLE IF EXISTS public.batch_teacher_history;

DROP FUNCTION IF EXISTS public.is_active_teacher_in_academy(UUID, UUID);

COMMIT;
