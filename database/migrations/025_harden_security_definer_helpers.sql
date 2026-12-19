BEGIN;

-- 1. get_parent_verified_student_ids: only for p_parent_id = auth.uid() or platform admin
CREATE OR REPLACE FUNCTION public.get_parent_verified_student_ids(p_parent_id UUID)
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT student_id
    FROM public.parent_students
    WHERE parent_id = p_parent_id
      AND verified = TRUE
      AND (
          p_parent_id = auth.uid()
          OR public.is_platform_admin()
      );
$$;

-- 2. is_academy_active: only for platform admin, owner of that academy, or active member of that academy
CREATE OR REPLACE FUNCTION public.is_academy_active(p_academy_id UUID)
RETURNS BOOLEAN AS $$
    SELECT (
        public.is_platform_admin()
        OR public.is_academy_owner(p_academy_id)
        OR public.user_in_academy(p_academy_id)
    ) AND EXISTS (
        SELECT 1 FROM public.academies
        WHERE id = p_academy_id
          AND status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- 3. is_user_active: only for p_user_id = auth.uid() or platform admin (also revoke anon/PUBLIC)
CREATE OR REPLACE FUNCTION public.is_user_active(p_user_id UUID)
RETURNS BOOLEAN AS $$
    SELECT (
        p_user_id = auth.uid()
        OR public.is_platform_admin()
    ) AND EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_user_id
          AND account_status = 'active'
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.is_user_active(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_user_active(UUID) TO authenticated;

-- 4. is_teacher_in_academy: only for platform admin, owner of p_academy_id, or p_teacher_id = auth.uid()
CREATE OR REPLACE FUNCTION public.is_teacher_in_academy(p_academy_id UUID, p_teacher_id UUID)
RETURNS BOOLEAN AS $$
    SELECT (
        public.is_platform_admin()
        OR public.is_academy_owner(p_academy_id)
        OR p_teacher_id = auth.uid()
    ) AND (
        EXISTS (
            SELECT 1 FROM public.academy_memberships
            WHERE academy_id = p_academy_id
              AND user_id = p_teacher_id
              AND role = 'teacher'
        ) OR EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = p_teacher_id
              AND academy_id = p_academy_id
              AND role = 'teacher'
        )
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- 5. is_active_teacher_in_academy: only for platform admin, owner of p_academy_id, or p_teacher_id = auth.uid()
CREATE OR REPLACE FUNCTION public.is_active_teacher_in_academy(
    p_academy_id UUID,
    p_teacher_id UUID
)
RETURNS BOOLEAN AS $$
    SELECT (
        public.is_platform_admin()
        OR public.is_academy_owner(p_academy_id)
        OR p_teacher_id = auth.uid()
    ) AND (
        EXISTS (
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
        )
    );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- 6. Revoke PUBLIC and anon from provision_academy_with_owner (for any matching signature)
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
            'REVOKE ALL ON FUNCTION public.provision_academy_with_owner(%s) FROM PUBLIC, anon;',
            fn.args
        );
        EXECUTE format(
            'GRANT EXECUTE ON FUNCTION public.provision_academy_with_owner(%s) TO authenticated;',
            fn.args
        );
    END LOOP;
END;
$$;

COMMIT;
