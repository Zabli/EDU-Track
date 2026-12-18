BEGIN;

CREATE OR REPLACE FUNCTION public.save_batch_with_pinning(
    p_batch_id UUID,
    p_name TEXT,
    p_class_name TEXT,
    p_subject TEXT,
    p_schedule TEXT,
    p_teacher_id UUID,
    p_default_monthly_fee NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_batch public.batches%ROWTYPE;
    v_name TEXT := NULLIF(TRIM(p_name), '');
    v_class_name TEXT := NULLIF(TRIM(p_class_name), '');
    v_subject TEXT := NULLIF(TRIM(p_subject), '');
    v_schedule TEXT := NULLIF(TRIM(p_schedule), '');
    v_new_fee NUMERIC(12, 2);
    v_teacher_name TEXT;
    v_effective_from DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::date;
    v_updated public.batches%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authentication required.';
    END IF;

    IF v_name IS NULL OR v_class_name IS NULL OR v_subject IS NULL THEN
        RAISE EXCEPTION 'Batch name, grade level / class, and subject are required.';
    END IF;

    IF p_default_monthly_fee IS NOT NULL AND p_default_monthly_fee < 0 THEN
        RAISE EXCEPTION 'Default monthly fee must be zero or a positive number.';
    END IF;

    v_new_fee := CASE
        WHEN p_default_monthly_fee IS NULL THEN NULL
        ELSE ROUND(p_default_monthly_fee, 2)
    END;

    -- Lock the target batch row so concurrent edits cannot race
    SELECT *
    INTO v_batch
    FROM public.batches
    WHERE id = p_batch_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Class/batch record not found.';
    END IF;

    IF NOT (public.is_platform_admin() OR public.is_academy_owner(v_batch.academy_id)) THEN
        RAISE EXCEPTION 'Forbidden: only the active academy owner can update this batch.';
    END IF;

    -- Validate teacher ONLY when p_teacher_id actually changes.
    -- If unchanged (even if archived), allow the save and keep existing teacher_name.
    IF p_teacher_id IS DISTINCT FROM v_batch.teacher_id THEN
        IF p_teacher_id IS NULL THEN
            v_teacher_name := NULL;
        ELSE
            IF NOT public.is_active_teacher_in_academy(v_batch.academy_id, p_teacher_id) THEN
                RAISE EXCEPTION 'Selected teacher is archived or not an active teacher in this academy.';
            END IF;

            SELECT p.name
            INTO v_teacher_name
            FROM public.profiles p
            WHERE p.id = p_teacher_id;
        END IF;
    ELSE
        v_teacher_name := v_batch.teacher_name;
    END IF;

    -- Pre-pin affected active students who do not already have an active fee plan:
    --   1) Students linked to this batch or matching its OLD class_name:
    --      pin resolved.amount if > 0, else v_new_fee if resolved.amount IS NULL and v_new_fee > 0.
    --   2) When class_name is renamed, students matching the NEW class_name:
    --      pin ONLY at their currently resolved amount (resolved.amount > 0);
    --      never use v_new_fee, and skip if resolved.amount is NULL or 0.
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
        CASE
            WHEN resolved.amount IS NOT NULL THEN resolved.batch_id
            ELSE v_batch.id
        END AS batch_id,
        pin_calc.pin_amount,
        'monthly',
        10,
        TRUE,
        v_effective_from,
        FALSE
    FROM public.students s
    LEFT JOIN LATERAL (
        SELECT candidates.batch_id, candidates.amount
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
        ORDER BY candidates.priority ASC, candidates.sort_id ASC
        LIMIT 1
    ) resolved ON TRUE
    CROSS JOIN LATERAL (
        SELECT CASE
            WHEN resolved.amount IS NOT NULL AND resolved.amount > 0 THEN resolved.amount
            WHEN resolved.amount IS NULL
                 AND (
                     EXISTS (
                         SELECT 1
                         FROM public.batch_students bs2
                         WHERE bs2.student_id = s.id
                           AND bs2.batch_id = v_batch.id
                           AND bs2.left_at IS NULL
                     )
                     OR LOWER(TRIM(s.class_name)) = LOWER(TRIM(v_batch.class_name))
                 )
                 AND v_new_fee IS NOT NULL
                 AND v_new_fee > 0
            THEN v_new_fee
            ELSE NULL
        END AS pin_amount
    ) pin_calc
    WHERE s.academy_id = v_batch.academy_id
      AND s.status = 'active'
      AND NOT EXISTS (
          SELECT 1
          FROM public.fee_plans fp
          WHERE fp.student_id = s.id
            AND fp.active = TRUE
      )
      AND (
          EXISTS (
              SELECT 1
              FROM public.batch_students bs2
              WHERE bs2.student_id = s.id
                AND bs2.batch_id = v_batch.id
                AND bs2.left_at IS NULL
          )
          OR LOWER(TRIM(s.class_name)) = LOWER(TRIM(v_batch.class_name))
          OR (
              LOWER(TRIM(v_class_name)) IS DISTINCT FROM LOWER(TRIM(v_batch.class_name))
              AND LOWER(TRIM(s.class_name)) = LOWER(TRIM(v_class_name))
          )
      )
      AND pin_calc.pin_amount IS NOT NULL
      AND pin_calc.pin_amount > 0;

    -- Save batch changes
    UPDATE public.batches
    SET
        name = v_name,
        class_name = v_class_name,
        subject = v_subject,
        schedule = v_schedule,
        teacher_id = p_teacher_id,
        teacher_name = v_teacher_name,
        default_monthly_fee = v_new_fee,
        updated_at = NOW()
    WHERE id = v_batch.id
      AND academy_id = v_batch.academy_id
    RETURNING * INTO v_updated;

    -- Record teacher history only if teacher actually changed (including to/from NULL)
    IF v_batch.teacher_id IS DISTINCT FROM p_teacher_id THEN
        INSERT INTO public.batch_teacher_history (
            academy_id,
            batch_id,
            teacher_id,
            effective_from,
            created_by
        )
        VALUES (
            v_batch.academy_id,
            v_batch.id,
            p_teacher_id,
            v_effective_from,
            v_uid
        );
    END IF;

    RETURN to_jsonb(v_updated);
END;
$$;

COMMIT;
