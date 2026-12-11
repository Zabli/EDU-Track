-- ============================================================
-- EduTrack Migration 017: Phase 3.1 Student Enrollment Fields &
-- Private B-Form / CNIC Storage (Owner & Platform Admin Only)
-- ============================================================

-- 1. Add optional Student Phone and Documents Status to students
--    Keep parent_name, parent_phone, parent_phone2, student_phone nullable
--    so legacy student records continue to load without migration errors.
ALTER TABLE public.students
    ADD COLUMN IF NOT EXISTS student_phone TEXT,
    ADD COLUMN IF NOT EXISTS documents_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (documents_status IN ('complete', 'pending'));

UPDATE public.students
SET documents_status = 'complete'
WHERE cnic IS NOT NULL
  AND length(regexp_replace(cnic, '[^0-9]', '', 'g')) = 13;

-- 2. Separate owner-only table for B-Form / CNIC
CREATE TABLE IF NOT EXISTS public.student_private_records (
    student_id  UUID PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
    academy_id  UUID NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
    bform_cnic  TEXT CHECK (bform_cnic IS NULL OR bform_cnic ~ '^[0-9]{13}$'),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_private_records_academy
    ON public.student_private_records(academy_id);

-- Unique B-Form / CNIC within the same academy only
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_private_records_academy_cnic
    ON public.student_private_records(academy_id, bform_cnic)
    WHERE bform_cnic IS NOT NULL;

-- 3. Move existing valid 13-digit CNICs out of public.students into student_private_records
INSERT INTO public.student_private_records (student_id, academy_id, bform_cnic)
SELECT
    id,
    academy_id,
    regexp_replace(cnic, '[^0-9]', '', 'g')
FROM public.students
WHERE cnic IS NOT NULL
  AND length(regexp_replace(cnic, '[^0-9]', '', 'g')) = 13
ON CONFLICT (student_id) DO NOTHING;

-- Clear old cnic values from students once migrated into student_private_records
UPDATE public.students
SET cnic = NULL
WHERE id IN (SELECT student_id FROM public.student_private_records);

-- 4. Strict RLS on student_private_records: Academy Owner & Platform Admin ONLY
--    Teachers and students have zero access to read or modify this table.
ALTER TABLE public.student_private_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_private_select_owner" ON public.student_private_records;
CREATE POLICY "student_private_select_owner" ON public.student_private_records
    FOR SELECT USING (
        is_platform_admin()
        OR (academy_id = get_my_academy_id() AND is_owner())
        OR user_has_academy_role(academy_id, 'owner')
    );

DROP POLICY IF EXISTS "student_private_insert_owner" ON public.student_private_records;
CREATE POLICY "student_private_insert_owner" ON public.student_private_records
    FOR INSERT WITH CHECK (
        (
            is_platform_admin()
            OR (academy_id = get_my_academy_id() AND is_owner())
            OR user_has_academy_role(academy_id, 'owner')
        )
        AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_private_records.student_id
              AND s.academy_id = student_private_records.academy_id
        )
    );

DROP POLICY IF EXISTS "student_private_update_owner" ON public.student_private_records;
CREATE POLICY "student_private_update_owner" ON public.student_private_records
    FOR UPDATE USING (
        is_platform_admin()
        OR (academy_id = get_my_academy_id() AND is_owner())
        OR user_has_academy_role(academy_id, 'owner')
    )
    WITH CHECK (
        (
            is_platform_admin()
            OR (academy_id = get_my_academy_id() AND is_owner())
            OR user_has_academy_role(academy_id, 'owner')
        )
        AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_private_records.student_id
              AND s.academy_id = student_private_records.academy_id
        )
    );

DROP POLICY IF EXISTS "student_private_delete_owner" ON public.student_private_records;
CREATE POLICY "student_private_delete_owner" ON public.student_private_records
    FOR DELETE USING (
        is_platform_admin()
        OR (academy_id = get_my_academy_id() AND is_owner())
        OR user_has_academy_role(academy_id, 'owner')
    );
