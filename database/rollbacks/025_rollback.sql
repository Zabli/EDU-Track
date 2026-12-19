BEGIN;

-- Source: 004_fix_rls_recursion.sql
CREATE OR REPLACE FUNCTION get_parent_verified_student_ids(p_parent_id UUID)
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT student_id 
    FROM parent_students 
    WHERE parent_id = p_parent_id 
      AND verified = TRUE;
$$;

-- Source: 005_owner_teacher_password_management.sql
CREATE OR REPLACE FUNCTION is_academy_active(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM academies 
        WHERE id = p_academy_id 
          AND status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- Source: 005_owner_teacher_password_management.sql
CREATE OR REPLACE FUNCTION is_user_active(p_user_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles 
        WHERE id = p_user_id 
          AND account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION is_user_active(UUID) TO PUBLIC, anon, authenticated;

-- Source: 019_teacher_pay_terms.sql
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

-- Source: 020_batch_teacher_history.sql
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

-- Source: 005_owner_teacher_password_management.sql (default PUBLIC/anon grant restored for any matching signature)
DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT
            p.oid,
            pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'provision_academy_with_owner'
    LOOP
        EXECUTE format(
            'GRANT EXECUTE ON FUNCTION public.provision_academy_with_owner(%s) TO PUBLIC, anon, authenticated;',
            fn.args
        );
    END LOOP;
END;
$$;

COMMIT;
