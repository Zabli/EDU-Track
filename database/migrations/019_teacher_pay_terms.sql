BEGIN;

-- ============================================================
-- EduTrack Migration 019: Phase 3.3 Teacher Pay Terms (Insert-Only)
-- Stores versioned teacher compensation terms with effective dates.
-- ============================================================

-- 1. Helper: safely check whether a teacher belongs to an academy
CREATE OR REPLACE FUNCTION public.is_teacher_in_academy(p_academy_id UUID, p_teacher_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.academy_memberships
        WHERE academy_id = p_academy_id
          AND user_id = p_teacher_id
          AND role = 'teacher'
    ) OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_teacher_id
          AND academy_id = p_academy_id
          AND role = 'teacher'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION public.is_teacher_in_academy(UUID, UUID) TO authenticated;

-- 2. Insert-only teacher pay terms table
CREATE TABLE IF NOT EXISTS public.teacher_pay_terms (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    academy_id      UUID NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
    teacher_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE NO ACTION,
    pay_type        TEXT NOT NULL CHECK (
                        pay_type IN ('per_lecture', 'fixed_monthly', 'per_student', 'percent_of_batch_fee')
                    ),
    amount          NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    effective_from  DATE NOT NULL,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_teacher_pay_terms_percent
        CHECK (pay_type <> 'percent_of_batch_fee' OR (amount >= 0 AND amount <= 100))
);

CREATE INDEX IF NOT EXISTS idx_teacher_pay_terms_academy_teacher
    ON public.teacher_pay_terms(academy_id, teacher_id, effective_from DESC, created_at DESC);

-- Insert-only protection for normal authenticated users
REVOKE UPDATE, DELETE ON public.teacher_pay_terms FROM authenticated;

ALTER TABLE public.teacher_pay_terms ENABLE ROW LEVEL SECURITY;

-- Owners & Platform Admin can read all academy pay terms;
-- Active teachers can read only their own pay terms for academies where they are active.
DROP POLICY IF EXISTS "teacher_pay_terms_select_owner_or_self" ON public.teacher_pay_terms;
CREATE POLICY "teacher_pay_terms_select_owner_or_self" ON public.teacher_pay_terms
    FOR SELECT USING (
        public.is_platform_admin()
        OR public.is_academy_owner(academy_id)
        OR (
            teacher_id = auth.uid()
            AND public.user_has_academy_role(academy_id, 'teacher')
        )
    );

-- Only Owners & Platform Admin can insert new pay terms, and only for a teacher in that academy.
DROP POLICY IF EXISTS "teacher_pay_terms_insert_owner" ON public.teacher_pay_terms;
CREATE POLICY "teacher_pay_terms_insert_owner" ON public.teacher_pay_terms
    FOR INSERT WITH CHECK (
        (
            public.is_platform_admin()
            OR public.is_academy_owner(academy_id)
        )
        AND created_by = auth.uid()
        AND public.is_teacher_in_academy(academy_id, teacher_id)
    );

COMMIT;
