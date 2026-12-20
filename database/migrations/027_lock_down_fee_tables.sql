-- Run in Supabase on 2026-12-20 after the app switched to the 026 RPCs.
BEGIN;

-- 1. Lock down public.payments (SELECT only for owner, student, parent; no teacher access)
DROP POLICY IF EXISTS "payments_manage_owner" ON public.payments;
DROP POLICY IF EXISTS "payments_insert_owner" ON public.payments;
DROP POLICY IF EXISTS "payments_insert_student" ON public.payments;
DROP POLICY IF EXISTS "payments_select_staff" ON public.payments;

CREATE POLICY "payments_select_owner" ON public.payments
    FOR SELECT USING (
        public.is_platform_admin()
        OR EXISTS (
            SELECT 1 FROM public.fee_invoices fi
            JOIN public.students s ON s.id = fi.student_id
            WHERE fi.id = payments.invoice_id
              AND public.is_academy_owner(s.academy_id)
        )
    );

REVOKE ALL ON public.payments FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.payments FROM authenticated;

-- 2. Lock down public.fee_invoices (SELECT for owner/student/parent; INSERT for owner; no teacher access)
DROP POLICY IF EXISTS "fee_invoices_manage_owner" ON public.fee_invoices;
DROP POLICY IF EXISTS "fee_invoices_select_staff" ON public.fee_invoices;
DROP POLICY IF EXISTS "fee_invoices_insert_owner" ON public.fee_invoices;

CREATE POLICY "fee_invoices_select_owner" ON public.fee_invoices
    FOR SELECT USING (
        public.is_platform_admin()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = fee_invoices.student_id
              AND public.is_academy_owner(s.academy_id)
        )
    );

CREATE POLICY "fee_invoices_insert_owner" ON public.fee_invoices
    FOR INSERT WITH CHECK (
        public.is_platform_admin()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = fee_invoices.student_id
              AND public.is_academy_owner(s.academy_id)
        )
    );

REVOKE ALL ON public.fee_invoices FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.fee_invoices FROM authenticated;

COMMIT;
