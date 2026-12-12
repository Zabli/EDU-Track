BEGIN;

-- 1. Restore exact pre-018 RLS helper functions
--    Source: 002_rls_policies.sql:28-36
CREATE OR REPLACE FUNCTION get_my_role()
RETURNS TEXT AS $$
    SELECT role FROM profiles WHERE id = auth.uid();
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION get_my_academy_id()
RETURNS UUID AS $$
    SELECT academy_id FROM profiles WHERE id = auth.uid();
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

--    Source: 003_multi_academy_upgrade.sql:138-157
CREATE OR REPLACE FUNCTION user_has_academy_role(p_academy_id UUID, p_role TEXT)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM academy_memberships 
        WHERE academy_id = p_academy_id 
          AND user_id = auth.uid() 
          AND role = p_role 
          AND status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION user_in_academy(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT is_platform_admin() OR EXISTS (
        SELECT 1 FROM academy_memberships 
        WHERE academy_id = p_academy_id 
          AND user_id = auth.uid() 
          AND status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

--    Source: 007_teacher_invitations.sql:15-30
CREATE OR REPLACE FUNCTION is_academy_owner(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT is_platform_admin() OR EXISTS (
        SELECT 1 FROM academy_memberships 
        WHERE academy_id = p_academy_id 
          AND user_id = auth.uid() 
          AND role = 'owner' 
          AND status = 'active'
    ) OR EXISTS (
        SELECT 1 FROM profiles
        WHERE id = auth.uid()
          AND academy_id = p_academy_id
          AND role = 'owner'
          AND account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

--    Source: 006_edutrack_v2_features.sql:140-147
CREATE OR REPLACE FUNCTION is_student_owner_of_record(p_student_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM students 
        WHERE id = p_student_id 
          AND (linked_user_id = auth.uid() OR email = (SELECT email FROM profiles WHERE id = auth.uid()))
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- 2. Restore exact pre-018 RLS policies (before dropping is_active_user)
--    Source: 011_teacher_workload_and_reports.sql:54-60
DROP POLICY IF EXISTS "teacher_att_select" ON teacher_attendance;
CREATE POLICY "teacher_att_select" ON teacher_attendance
    FOR SELECT USING (
        is_platform_admin() 
        OR is_academy_owner(academy_id) 
        OR teacher_id = auth.uid()
    );

--    Source: 006_edutrack_v2_features.sql:166-171
DROP POLICY IF EXISTS "removal_select" ON student_removal_requests;
CREATE POLICY "removal_select" ON student_removal_requests
    FOR SELECT USING (
        is_platform_admin() 
        OR is_academy_owner(academy_id) 
        OR (teacher_id = auth.uid())
    );

--    Source: 004_fix_rls_recursion.sql:123-126
DROP POLICY IF EXISTS "parent_students_select_parent" ON parent_students;
CREATE POLICY "parent_students_select_parent" ON parent_students
    FOR SELECT USING (
        parent_id = auth.uid()
    );

--    Source: 008_attendance_audit_and_status.sql:13-19
DROP POLICY IF EXISTS "attendance_select_student" ON attendance;
CREATE POLICY "attendance_select_student" ON attendance
    FOR SELECT USING (
        student_id IN (
            SELECT id FROM students WHERE linked_user_id = auth.uid()
        )
    );

--    Source: 009_tests_and_marks.sql:40-49
DROP POLICY IF EXISTS "tests_select_student" ON tests;
CREATE POLICY "tests_select_student" ON tests
    FOR SELECT USING (
        status = 'published' AND
        batch_id IN (
            SELECT batch_id FROM student_batches sb
            JOIN students s ON s.id = sb.student_id
            WHERE s.linked_user_id = auth.uid()
        )
    );

--    Source: 009_tests_and_marks.sql:52-61
DROP POLICY IF EXISTS "test_results_select_student" ON test_results;
CREATE POLICY "test_results_select_student" ON test_results
    FOR SELECT USING (
        student_id IN (
            SELECT id FROM students WHERE linked_user_id = auth.uid()
        )
        AND test_id IN (
            SELECT id FROM tests WHERE status = 'published'
        )
    );

--    Source: 010_fees_and_payment_proofs.sql:19-25
DROP POLICY IF EXISTS "fee_invoices_select_student" ON fee_invoices;
CREATE POLICY "fee_invoices_select_student" ON fee_invoices
    FOR SELECT USING (
        student_id IN (
            SELECT id FROM students WHERE linked_user_id = auth.uid()
        )
    );

--    Source: 010_fees_and_payment_proofs.sql:36-42
DROP POLICY IF EXISTS "payments_select_student" ON payments;
CREATE POLICY "payments_select_student" ON payments
    FOR SELECT USING (
        student_id IN (
            SELECT id FROM students WHERE linked_user_id = auth.uid()
        )
    );

--    Source: 010_fees_and_payment_proofs.sql:44-51
DROP POLICY IF EXISTS "payments_insert_student" ON payments;
CREATE POLICY "payments_insert_student" ON payments
    FOR INSERT WITH CHECK (
        verification_status = 'pending' AND
        student_id IN (
            SELECT id FROM students WHERE linked_user_id = auth.uid()
        )
    );

-- 3. Drop helper added in 018 (now that zero objects depend on it)
DROP FUNCTION IF EXISTS public.is_active_user();

-- 4. Restore original ON DELETE CASCADE on the 9 foreign keys
ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS attendance_student_id_fkey;
ALTER TABLE public.attendance ADD CONSTRAINT attendance_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.attendance_audit_logs DROP CONSTRAINT IF EXISTS attendance_audit_logs_student_id_fkey;
ALTER TABLE public.attendance_audit_logs ADD CONSTRAINT attendance_audit_logs_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.test_results DROP CONSTRAINT IF EXISTS test_results_student_id_fkey;
ALTER TABLE public.test_results ADD CONSTRAINT test_results_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.leave_requests DROP CONSTRAINT IF EXISTS leave_requests_student_id_fkey;
ALTER TABLE public.leave_requests ADD CONSTRAINT leave_requests_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.student_removal_requests DROP CONSTRAINT IF EXISTS student_removal_requests_student_id_fkey;
ALTER TABLE public.student_removal_requests ADD CONSTRAINT student_removal_requests_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.student_removal_requests DROP CONSTRAINT IF EXISTS student_removal_requests_teacher_id_fkey;
ALTER TABLE public.student_removal_requests ADD CONSTRAINT student_removal_requests_teacher_id_fkey
    FOREIGN KEY (teacher_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.homework_submissions DROP CONSTRAINT IF EXISTS homework_submissions_student_id_fkey;
ALTER TABLE public.homework_submissions ADD CONSTRAINT homework_submissions_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;

ALTER TABLE public.teacher_attendance DROP CONSTRAINT IF EXISTS teacher_attendance_teacher_id_fkey;
ALTER TABLE public.teacher_attendance ADD CONSTRAINT teacher_attendance_teacher_id_fkey
    FOREIGN KEY (teacher_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.teacher_payments DROP CONSTRAINT IF EXISTS teacher_payments_teacher_id_fkey;
ALTER TABLE public.teacher_payments ADD CONSTRAINT teacher_payments_teacher_id_fkey
    FOREIGN KEY (teacher_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

COMMIT;
