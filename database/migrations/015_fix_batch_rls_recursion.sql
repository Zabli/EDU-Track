-- ============================================================
-- EduTrack Migration 015: Fix RLS Recursion on batches & batch_students
-- Breaks mutual recursion between batches_select_parent and
-- batch_students_select_staff / batch_students_manage_owner.
-- ============================================================

CREATE OR REPLACE FUNCTION public.batch_in_my_academy(p_batch_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.batches b
    WHERE b.id = p_batch_id AND b.academy_id = public.get_my_academy_id()
  );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION public.parent_can_see_batch(p_batch_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.batch_students bs
    JOIN public.parent_students ps ON ps.student_id = bs.student_id
    WHERE bs.batch_id = p_batch_id
      AND ps.parent_id = auth.uid()
      AND ps.verified = TRUE
      AND bs.left_at IS NULL
  );
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION public.batch_in_my_academy(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.parent_can_see_batch(UUID) TO authenticated;

DROP POLICY IF EXISTS "batches_select_parent" ON public.batches;
CREATE POLICY "batches_select_parent" ON public.batches
  FOR SELECT USING (public.is_parent() AND public.parent_can_see_batch(id));

DROP POLICY IF EXISTS "batch_students_select_staff" ON public.batch_students;
CREATE POLICY "batch_students_select_staff" ON public.batch_students
  FOR SELECT USING (public.is_owner_or_teacher() AND public.batch_in_my_academy(batch_id));

DROP POLICY IF EXISTS "batch_students_manage_owner" ON public.batch_students;
CREATE POLICY "batch_students_manage_owner" ON public.batch_students
  FOR ALL USING (public.is_owner() AND public.batch_in_my_academy(batch_id));
