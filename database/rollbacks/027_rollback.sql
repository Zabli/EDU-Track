-- DO NOT RUN until the app uses the 026 RPCs and has been tested.
BEGIN;

-- Restore exact live privileges on both tables
GRANT ALL ON public.payments TO anon, authenticated;
GRANT ALL ON public.fee_invoices TO anon, authenticated;

-- Restore exact live policies on public.payments
DROP POLICY IF EXISTS "payments_select_owner" ON public.payments;

CREATE POLICY "payments_insert_owner" ON public.payments
    FOR INSERT WITH CHECK (
        is_owner() AND payment_type = 'payment' AND method = 'cash'
    );

CREATE POLICY "payments_insert_student" ON public.payments
    FOR INSERT WITH CHECK (
        is_active_user()
        AND verification_status = 'pending'
        AND (student_id IN (
            SELECT students.id FROM students
            WHERE students.linked_user_id = auth.uid() AND students.status = 'active'
        ))
    );

CREATE POLICY "payments_manage_owner" ON public.payments
    FOR ALL USING (
        is_platform_admin()
        OR (student_id IN (
            SELECT students.id FROM students
            WHERE students.academy_id = get_my_academy_id()
        ))
    );

CREATE POLICY "payments_select_staff" ON public.payments
    FOR SELECT USING (
        is_owner_or_teacher()
        AND (invoice_id IN (
            SELECT fee_invoices.id FROM fee_invoices
            WHERE fee_invoices.student_id IN (
                SELECT students.id FROM students
                WHERE students.academy_id = get_my_academy_id()
            )
        ))
    );

-- Restore exact live policies on public.fee_invoices
DROP POLICY IF EXISTS "fee_invoices_select_owner" ON public.fee_invoices;
DROP POLICY IF EXISTS "fee_invoices_insert_owner" ON public.fee_invoices;

CREATE POLICY "fee_invoices_insert_owner" ON public.fee_invoices
    FOR INSERT WITH CHECK (
        is_platform_admin()
        OR (is_owner() AND (student_id IN (
            SELECT get_academy_student_ids_for_user(get_my_academy_id()) AS get_academy_student_ids_for_user
        )))
    );

CREATE POLICY "fee_invoices_manage_owner" ON public.fee_invoices
    FOR ALL USING (
        is_platform_admin()
        OR (student_id IN (
            SELECT students.id FROM students
            WHERE students.academy_id = get_my_academy_id()
        ))
    );

CREATE POLICY "fee_invoices_select_staff" ON public.fee_invoices
    FOR SELECT USING (
        is_platform_admin()
        OR (is_owner_or_teacher() AND (student_id IN (
            SELECT get_academy_student_ids_for_user(get_my_academy_id()) AS get_academy_student_ids_for_user
        )))
    );

COMMIT;
