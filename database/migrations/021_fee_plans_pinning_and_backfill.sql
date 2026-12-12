BEGIN;

ALTER TABLE public.fee_plans
    ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES public.batches(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;

-- Pre-existing active plans from before 021 must be treated as manual.
UPDATE public.fee_plans
SET is_manual = TRUE
WHERE active = TRUE;

-- Enforces at most one active plan per student.
-- Fails and rolls back the transaction if duplicate active plans already exist.
CREATE UNIQUE INDEX IF NOT EXISTS idx_fee_plans_one_active_per_student
    ON public.fee_plans(student_id)
    WHERE active = TRUE;

-- One-time idempotent backfill using the exact same candidate selection order as
-- resolveStudentClassDefaultFee (no > 0 filter during candidate selection;
-- inserts a plan only if the chosen first candidate has amount > 0).
INSERT INTO public.fee_plans (
    student_id,
    batch_id,
    amount,
    billing_freq,
    due_day,
    active,
    effective_from,
    is_manual
)
SELECT
    s.id,
    resolved.batch_id,
    resolved.amount,
    'monthly',
    10,
    TRUE,
    (NOW() AT TIME ZONE 'Asia/Karachi')::date,
    FALSE
FROM public.students s
CROSS JOIN LATERAL (
    SELECT batch_id, amount
    FROM (
        SELECT
            1 AS priority,
            b.id AS batch_id,
            b.default_monthly_fee AS amount,
            bs.id AS sort_id
        FROM public.batch_students bs
        JOIN public.batches b ON b.id = bs.batch_id
        WHERE bs.student_id = s.id
          AND bs.left_at IS NULL
          AND b.academy_id = s.academy_id
          AND b.status = 'active'
          AND b.default_monthly_fee IS NOT NULL

        UNION ALL

        SELECT
            2 AS priority,
            b.id AS batch_id,
            b.default_monthly_fee AS amount,
            b.id AS sort_id
        FROM public.batches b
        WHERE b.academy_id = s.academy_id
          AND b.status = 'active'
          AND LOWER(TRIM(b.class_name)) = LOWER(TRIM(s.class_name))
          AND b.default_monthly_fee IS NOT NULL
    ) candidates
    ORDER BY priority ASC, sort_id ASC
    LIMIT 1
) resolved
WHERE s.status = 'active'
  AND resolved.amount > 0
  AND NOT EXISTS (
      SELECT 1 FROM public.fee_plans fp
      WHERE fp.student_id = s.id
        AND fp.active = TRUE
  );

-- Minimum SELECT-only RLS policies (all writes go through server-side admin client).
DROP POLICY IF EXISTS "fee_plans_select_owner" ON public.fee_plans;
CREATE POLICY "fee_plans_select_owner" ON public.fee_plans
    FOR SELECT USING (
        public.is_platform_admin()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = fee_plans.student_id
              AND public.is_academy_owner(s.academy_id)
        )
    );

DROP POLICY IF EXISTS "fee_plans_select_student" ON public.fee_plans;
CREATE POLICY "fee_plans_select_student" ON public.fee_plans
    FOR SELECT USING (
        public.is_active_user()
        AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = fee_plans.student_id
              AND s.linked_user_id = auth.uid()
              AND s.status = 'active'
        )
    );

COMMIT;
