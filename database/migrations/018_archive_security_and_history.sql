BEGIN;

-- 1. Active profile check helper
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid()
          AND account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

-- 2. Harden latest RLS helper functions (preserving exact signatures & return types)
--    Source: 002_rls_policies.sql
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT AS $$
    SELECT role FROM public.profiles
    WHERE id = auth.uid()
      AND account_status = 'active';
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 002_rls_policies.sql
CREATE OR REPLACE FUNCTION public.get_my_academy_id()
RETURNS UUID AS $$
    SELECT academy_id FROM public.profiles
    WHERE id = auth.uid()
      AND account_status = 'active';
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 003_multi_academy_upgrade.sql
CREATE OR REPLACE FUNCTION public.user_has_academy_role(p_academy_id UUID, p_role TEXT)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.academy_memberships am
        JOIN public.profiles p ON p.id = am.user_id
        WHERE am.academy_id = p_academy_id
          AND am.user_id = auth.uid()
          AND am.role = p_role
          AND am.status = 'active'
          AND p.account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 003_multi_academy_upgrade.sql
CREATE OR REPLACE FUNCTION public.user_in_academy(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT public.is_platform_admin() OR EXISTS (
        SELECT 1 FROM public.academy_memberships am
        JOIN public.profiles p ON p.id = am.user_id
        WHERE am.academy_id = p_academy_id
          AND am.user_id = auth.uid()
          AND am.status = 'active'
          AND p.account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 007_teacher_invitations.sql
CREATE OR REPLACE FUNCTION public.is_academy_owner(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT public.is_platform_admin() OR EXISTS (
        SELECT 1 FROM public.academy_memberships am
        JOIN public.profiles p ON p.id = am.user_id
        WHERE am.academy_id = p_academy_id
          AND am.user_id = auth.uid()
          AND am.role = 'owner'
          AND am.status = 'active'
          AND p.account_status = 'active'
    ) OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid()
          AND academy_id = p_academy_id
          AND role = 'owner'
          AND account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 006_edutrack_v2_features.sql
CREATE OR REPLACE FUNCTION public.is_student_owner_of_record(p_student_id UUID)
RETURNS BOOLEAN AS $$
    SELECT public.is_active_user() AND EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.id = p_student_id
          AND s.status = 'active'
          AND (
              s.linked_user_id = auth.uid()
              OR s.email = (
                  SELECT email FROM public.profiles
                  WHERE id = auth.uid() AND account_status = 'active'
              )
          )
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- 3. Harden policies that checked auth.uid() directly without active checks

--    Source: 011_teacher_workload_and_reports.sql
DROP POLICY IF EXISTS "teacher_att_select" ON public.teacher_attendance;
CREATE POLICY "teacher_att_select" ON public.teacher_attendance
    FOR SELECT USING (
        public.is_platform_admin()
        OR public.is_academy_owner(academy_id)
        OR (teacher_id = auth.uid() AND public.user_has_academy_role(academy_id, 'teacher'))
    );

--    Source: 006_edutrack_v2_features.sql
DROP POLICY IF EXISTS "removal_select" ON public.student_removal_requests;
CREATE POLICY "removal_select" ON public.student_removal_requests
    FOR SELECT USING (
        public.is_platform_admin()
        OR public.is_academy_owner(academy_id)
        OR (teacher_id = auth.uid() AND public.user_has_academy_role(academy_id, 'teacher'))
    );

--    Source: 004_fix_rls_recursion.sql
DROP POLICY IF EXISTS "parent_students_select_parent" ON public.parent_students;
CREATE POLICY "parent_students_select_parent" ON public.parent_students
    FOR SELECT USING (
        public.is_active_user() AND parent_id = auth.uid()
    );

--    Source: 008_attendance_audit_and_status.sql
DROP POLICY IF EXISTS "attendance_select_student" ON public.attendance;
CREATE POLICY "attendance_select_student" ON public.attendance
    FOR SELECT USING (
        public.is_active_user()
        AND student_id IN (
            SELECT id FROM public.students
            WHERE linked_user_id = auth.uid() AND status = 'active'
        )
    );

--    Source: 009_tests_and_marks.sql
DROP POLICY IF EXISTS "tests_select_student" ON public.tests;
CREATE POLICY "tests_select_student" ON public.tests
    FOR SELECT USING (
        public.is_active_user()
        AND status = 'published'
        AND batch_id IN (
            SELECT bs.batch_id FROM public.batch_students bs
            JOIN public.students s ON s.id = bs.student_id
            WHERE s.linked_user_id = auth.uid()
              AND s.status = 'active'
              AND bs.left_at IS NULL
        )
    );

--    Source: 009_tests_and_marks.sql
DROP POLICY IF EXISTS "test_results_select_student" ON public.test_results;
CREATE POLICY "test_results_select_student" ON public.test_results
    FOR SELECT USING (
        public.is_active_user()
        AND student_id IN (
            SELECT id FROM public.students
            WHERE linked_user_id = auth.uid() AND status = 'active'
        )
        AND test_id IN (
            SELECT id FROM public.tests WHERE status = 'published'
        )
    );

--    Source: 010_fees_and_payment_proofs.sql
DROP POLICY IF EXISTS "fee_invoices_select_student" ON public.fee_invoices;
CREATE POLICY "fee_invoices_select_student" ON public.fee_invoices
    FOR SELECT USING (
        public.is_active_user()
        AND student_id IN (
            SELECT id FROM public.students
            WHERE linked_user_id = auth.uid() AND status = 'active'
        )
    );

--    Source: 010_fees_and_payment_proofs.sql
DROP POLICY IF EXISTS "payments_select_student" ON public.payments;
CREATE POLICY "payments_select_student" ON public.payments
    FOR SELECT USING (
        public.is_active_user()
        AND student_id IN (
            SELECT id FROM public.students
            WHERE linked_user_id = auth.uid() AND status = 'active'
        )
    );

--    Source: 010_fees_and_payment_proofs.sql
DROP POLICY IF EXISTS "payments_insert_student" ON public.payments;
CREATE POLICY "payments_insert_student" ON public.payments
    FOR INSERT WITH CHECK (
        public.is_active_user()
        AND verification_status = 'pending'
        AND student_id IN (
            SELECT id FROM public.students
            WHERE linked_user_id = auth.uid() AND status = 'active'
        )
    );

-- 4. Convert history foreign keys from ON DELETE CASCADE to ON DELETE NO ACTION
DO $$
DECLARE
    fk RECORD;
    v_conname TEXT;
    v_std_name TEXT;
BEGIN
    FOR fk IN
        SELECT * FROM (VALUES
            ('attendance',               'student_id', 'students'),
            ('attendance_audit_logs',    'student_id', 'students'),
            ('test_results',             'student_id', 'students'),
            ('leave_requests',           'student_id', 'students'),
            ('student_removal_requests', 'student_id', 'students'),
            ('student_removal_requests', 'teacher_id', 'profiles'),
            ('homework_submissions',     'student_id', 'students'),
            ('teacher_attendance',       'teacher_id', 'profiles'),
            ('teacher_payments',         'teacher_id', 'profiles')
        ) AS t(tbl, col, ref_tbl)
    LOOP
        v_std_name := fk.tbl || '_' || fk.col || '_fkey';

        FOR v_conname IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class rel ON rel.oid = c.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(c.conkey)
            WHERE nsp.nspname = 'public'
              AND rel.relname = fk.tbl
              AND att.attname = fk.col
              AND c.contype = 'f'
        LOOP
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', fk.tbl, v_conname);
        END LOOP;

        EXECUTE format(
            'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE NO ACTION',
            fk.tbl, v_std_name, fk.col, fk.ref_tbl
        );
    END LOOP;
END $$;

COMMIT;
