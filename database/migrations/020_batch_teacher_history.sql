BEGIN;

-- ============================================================
-- EduTrack Migration 020: Phase 3.4 Batch Teacher History (Insert-Only)
-- Tracks historical teacher assignments per batch with effective dates.
-- Code rule: Always pass effective_from explicitly (Asia/Karachi date).
-- ============================================================

-- 1. Helper: verify target teacher belongs to academy AND is active
CREATE OR REPLACE FUNCTION public.is_active_teacher_in_academy(
    p_academy_id UUID,
    p_teacher_id UUID
)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.academy_memberships am
        JOIN public.profiles p ON p.id = am.user_id
        WHERE am.academy_id = p_academy_id
          AND am.user_id = p_teacher_id
          AND am.role = 'teacher'
          AND am.status = 'active'
          AND p.account_status = 'active'
    ) OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = p_teacher_id
          AND p.academy_id = p_academy_id
          AND p.role = 'teacher'
          AND p.account_status = 'active'
          AND NOT EXISTS (
              SELECT 1 FROM public.academy_memberships am2
              WHERE am2.academy_id = p_academy_id
                AND am2.user_id = p.id
                AND am2.role = 'teacher'
          )
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION public.is_active_teacher_in_academy(UUID, UUID) TO authenticated;

-- 2. Insert-only batch teacher assignment history table
--    NULL teacher_id represents "no teacher assigned" (Principal Managed).
CREATE TABLE IF NOT EXISTS public.batch_teacher_history (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    academy_id      UUID NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
    batch_id        UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
    teacher_id      UUID REFERENCES public.profiles(id) ON DELETE NO ACTION,
    effective_from  DATE NOT NULL DEFAULT CURRENT_DATE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batch_teacher_history_batch
    ON public.batch_teacher_history(academy_id, batch_id, effective_from DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_batch_teacher_history_teacher
    ON public.batch_teacher_history(teacher_id);

-- Backfill initial teacher assignments ONLY for existing batches that have a teacher assigned
INSERT INTO public.batch_teacher_history (academy_id, batch_id, teacher_id, effective_from, created_at)
SELECT
    b.academy_id,
    b.id,
    b.teacher_id,
    b.created_at::date,
    b.created_at
FROM public.batches b
WHERE b.teacher_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.batch_teacher_history h
      WHERE h.batch_id = b.id AND h.teacher_id = b.teacher_id
  );

-- Insert-only protection for normal authenticated users
REVOKE UPDATE, DELETE ON public.batch_teacher_history FROM authenticated;

ALTER TABLE public.batch_teacher_history ENABLE ROW LEVEL SECURITY;

-- Owners & Platform Admin read all academy rows;
-- Active teachers read only their own assignment history rows.
DROP POLICY IF EXISTS "batch_teacher_history_select_staff" ON public.batch_teacher_history;
CREATE POLICY "batch_teacher_history_select_staff" ON public.batch_teacher_history
    FOR SELECT USING (
        public.is_platform_admin()
        OR public.is_academy_owner(academy_id)
        OR (
            teacher_id = auth.uid()
            AND public.user_has_academy_role(academy_id, 'teacher')
        )
    );

-- Only Owners & Platform Admin can insert, and only for a batch in that academy.
-- If teacher_id is provided, that teacher must be active in that academy.
DROP POLICY IF EXISTS "batch_teacher_history_insert_owner" ON public.batch_teacher_history;
CREATE POLICY "batch_teacher_history_insert_owner" ON public.batch_teacher_history
    FOR INSERT WITH CHECK (
        (
            public.is_platform_admin()
            OR public.is_academy_owner(academy_id)
        )
        AND created_by = auth.uid()
        AND (
            teacher_id IS NULL
            OR public.is_active_teacher_in_academy(academy_id, teacher_id)
        )
        AND EXISTS (
            SELECT 1 FROM public.batches b
            WHERE b.id = batch_teacher_history.batch_id
              AND b.academy_id = batch_teacher_history.academy_id
        )
    );

COMMIT;
