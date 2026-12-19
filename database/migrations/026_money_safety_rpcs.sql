BEGIN;

-- 1. Single source of truth for invoice amount_paid & status (Asia/Karachi date)
CREATE OR REPLACE FUNCTION public.recompute_invoice_status(p_invoice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_amount_due NUMERIC(12, 2);
    v_due_date DATE;
    v_total_paid NUMERIC(12, 2);
    v_new_status TEXT;
    v_karachi_today DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::date;
BEGIN
    SELECT amount_due, due_date
    INTO v_amount_due, v_due_date
    FROM public.fee_invoices
    WHERE id = p_invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT
        GREATEST(
            0,
            COALESCE(SUM(CASE WHEN verification_status = 'verified' AND payment_type = 'payment' THEN amount ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN verification_status = 'verified' AND payment_type = 'reversal' THEN amount ELSE 0 END), 0)
        )
    INTO v_total_paid
    FROM public.payments
    WHERE invoice_id = p_invoice_id;

    IF v_total_paid >= v_amount_due THEN
        v_new_status := 'paid';
    ELSIF v_total_paid > 0 THEN
        v_new_status := 'partial';
    ELSIF v_karachi_today > v_due_date THEN
        v_new_status := 'overdue';
    ELSE
        v_new_status := 'unpaid';
    END IF;

    UPDATE public.fee_invoices
    SET
        amount_paid = v_total_paid,
        status = v_new_status,
        updated_at = NOW()
    WHERE id = p_invoice_id;
END;
$$;

REVOKE ALL ON FUNCTION public.recompute_invoice_status(UUID) FROM PUBLIC, anon, authenticated;

-- 2. Trigger on payments (AFTER INSERT OR UPDATE, SET search_path = public)
CREATE OR REPLACE FUNCTION public.update_invoice_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.recompute_invoice_status(NEW.invoice_id);
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.update_invoice_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_update_invoice_status ON public.payments;
CREATE TRIGGER trg_update_invoice_status
    AFTER INSERT OR UPDATE ON public.payments
    FOR EACH ROW
    EXECUTE FUNCTION public.update_invoice_status();

-- 3. Guard trigger: protect verified payments from edit or delete
--    (allows DELETE for service_role / platform_admin during deleteAcademyAction)
CREATE OR REPLACE FUNCTION public.guard_verified_payment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF auth.uid() IS NULL OR public.is_platform_admin() THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'Payments cannot be deleted. Use reverse_payment instead.';
    END IF;

    IF OLD.verification_status = 'verified' THEN
        RAISE EXCEPTION 'Verified payments are immutable and cannot be modified. Use reverse_payment instead.';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_verified_payment_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_verified_payment_mutation ON public.payments;
CREATE TRIGGER trg_guard_verified_payment_mutation
    BEFORE UPDATE OR DELETE ON public.payments
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_verified_payment_mutation();

-- 4a. record_manual_payment
CREATE OR REPLACE FUNCTION public.record_manual_payment(
    p_invoice_id UUID,
    p_amount NUMERIC,
    p_method TEXT,
    p_reference TEXT,
    p_notes TEXT,
    p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_invoice RECORD;
    v_existing RECORD;
    v_amount NUMERIC(12, 2);
    v_remaining NUMERIC(12, 2);
    v_receipt TEXT;
    v_payment_id UUID;
    v_key TEXT := NULLIF(TRIM(p_idempotency_key), '');
    v_karachi_today DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::date;
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user session required.';
    END IF;

    IF v_key IS NULL THEN
        RAISE EXCEPTION 'Idempotency key is required.';
    END IF;

    IF p_method NOT IN ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'other') THEN
        RAISE EXCEPTION 'Invalid payment method.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero.';
    END IF;
    v_amount := ROUND(p_amount, 2);

    SELECT fi.id, fi.student_id, fi.billing_month, fi.amount_due, fi.amount_paid,
           s.academy_id, s.name AS student_name
    INTO v_invoice
    FROM public.fee_invoices fi
    JOIN public.students s ON s.id = fi.student_id
    WHERE fi.id = p_invoice_id
    FOR UPDATE OF fi;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found.';
    END IF;

    IF NOT public.is_academy_owner(v_invoice.academy_id) THEN
        RAISE EXCEPTION 'Forbidden: only the academy owner can record payments.';
    END IF;

    SELECT id, invoice_id, recorded_by, receipt_number, amount
    INTO v_existing
    FROM public.payments
    WHERE idempotency_key = v_key;

    IF FOUND THEN
        IF v_existing.recorded_by = v_uid AND v_existing.invoice_id = p_invoice_id THEN
            RETURN jsonb_build_object(
                'payment_id', v_existing.id,
                'receipt_number', v_existing.receipt_number,
                'amount', v_existing.amount,
                'already_recorded', TRUE
            );
        END IF;
        RAISE EXCEPTION 'Idempotency key conflict: key belongs to another user or invoice.';
    END IF;

    v_remaining := ROUND(GREATEST(0, v_invoice.amount_due - v_invoice.amount_paid), 2);
    IF v_remaining <= 0 THEN
        RAISE EXCEPTION 'This invoice is already fully paid.';
    END IF;
    IF v_amount > v_remaining THEN
        RAISE EXCEPTION 'Payment amount (%) exceeds remaining balance (%).', v_amount, v_remaining;
    END IF;

    v_receipt := 'REC-' || UPPER(REPLACE(LEFT(gen_random_uuid()::text, 13), '-', ''));

    INSERT INTO public.payments (
        invoice_id, student_id, student_name, amount, method, transaction_ref,
        verification_status, verified_by, verified_at, recorded_by,
        receipt_number, notes, payment_type, idempotency_key
    ) VALUES (
        v_invoice.id, v_invoice.student_id, v_invoice.student_name, v_amount, p_method,
        COALESCE(NULLIF(TRIM(p_reference), ''), 'MANUAL-' || v_karachi_today::text),
        'verified', v_uid, NOW(), v_uid, v_receipt, NULLIF(TRIM(p_notes), ''), 'payment', v_key
    )
    RETURNING id INTO v_payment_id;

    RETURN jsonb_build_object(
        'payment_id', v_payment_id,
        'receipt_number', v_receipt,
        'amount', v_amount,
        'already_recorded', FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_payment(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_manual_payment(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4b. submit_payment_proof
CREATE OR REPLACE FUNCTION public.submit_payment_proof(
    p_invoice_id UUID,
    p_amount NUMERIC,
    p_method TEXT,
    p_transaction_ref TEXT,
    p_proof_image_url TEXT,
    p_notes TEXT,
    p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_invoice RECORD;
    v_existing RECORD;
    v_amount NUMERIC(12, 2);
    v_remaining NUMERIC(12, 2);
    v_receipt TEXT;
    v_payment_id UUID;
    v_key TEXT := NULLIF(TRIM(p_idempotency_key), '');
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user session required.';
    END IF;

    IF v_key IS NULL OR NULLIF(TRIM(p_transaction_ref), '') IS NULL THEN
        RAISE EXCEPTION 'Transaction reference and idempotency key are required.';
    END IF;

    IF p_method NOT IN ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'other') THEN
        RAISE EXCEPTION 'Invalid payment method.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero.';
    END IF;
    v_amount := ROUND(p_amount, 2);

    SELECT fi.id, fi.student_id, fi.amount_due, fi.amount_paid,
           s.name AS student_name, s.linked_user_id, s.status AS student_status
    INTO v_invoice
    FROM public.fee_invoices fi
    JOIN public.students s ON s.id = fi.student_id
    WHERE fi.id = p_invoice_id
    FOR UPDATE OF fi;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found.';
    END IF;

    IF v_invoice.student_status <> 'active' OR v_invoice.linked_user_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Forbidden: you can only submit payment proofs for your own active student account.';
    END IF;

    SELECT id, invoice_id, recorded_by, receipt_number, amount
    INTO v_existing
    FROM public.payments
    WHERE idempotency_key = v_key;

    IF FOUND THEN
        IF v_existing.recorded_by = v_uid AND v_existing.invoice_id = p_invoice_id THEN
            RETURN jsonb_build_object(
                'payment_id', v_existing.id,
                'receipt_number', v_existing.receipt_number,
                'amount', v_existing.amount,
                'already_recorded', TRUE
            );
        END IF;
        RAISE EXCEPTION 'Idempotency key conflict: key belongs to another user or invoice.';
    END IF;

    v_remaining := ROUND(GREATEST(0, v_invoice.amount_due - v_invoice.amount_paid), 2);
    IF v_remaining <= 0 THEN
        RAISE EXCEPTION 'This invoice is already fully paid.';
    END IF;
    IF v_amount > v_remaining THEN
        RAISE EXCEPTION 'Payment amount (%) exceeds remaining balance (%).', v_amount, v_remaining;
    END IF;

    v_receipt := 'REC-' || UPPER(REPLACE(LEFT(gen_random_uuid()::text, 13), '-', ''));

    INSERT INTO public.payments (
        invoice_id, student_id, student_name, amount, method, transaction_ref,
        verification_status, proof_image_url, recorded_by,
        receipt_number, notes, payment_type, idempotency_key
    ) VALUES (
        v_invoice.id, v_invoice.student_id, v_invoice.student_name, v_amount, p_method,
        TRIM(p_transaction_ref), 'pending', NULLIF(TRIM(p_proof_image_url), ''), v_uid,
        v_receipt, NULLIF(TRIM(p_notes), ''), 'payment', v_key
    )
    RETURNING id INTO v_payment_id;

    RETURN jsonb_build_object(
        'payment_id', v_payment_id,
        'receipt_number', v_receipt,
        'amount', v_amount,
        'already_recorded', FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_payment_proof(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_payment_proof(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4c. verify_payment_proof (locks invoice FIRST, then payment — matches record_manual_payment)
CREATE OR REPLACE FUNCTION public.verify_payment_proof(
    p_payment_id UUID,
    p_approve BOOLEAN,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_invoice_id UUID;
    v_invoice RECORD;
    v_payment RECORD;
    v_remaining NUMERIC(12, 2);
    v_reason TEXT := NULLIF(TRIM(p_reason), '');
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user session required.';
    END IF;

    SELECT invoice_id INTO v_invoice_id
    FROM public.payments
    WHERE id = p_payment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record not found.';
    END IF;

    -- Lock invoice FIRST, then payment (prevents lock-order deadlocks)
    SELECT fi.id, fi.amount_due, fi.amount_paid, fi.status, s.academy_id
    INTO v_invoice
    FROM public.fee_invoices fi
    JOIN public.students s ON s.id = fi.student_id
    WHERE fi.id = v_invoice_id
    FOR UPDATE OF fi;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Associated invoice not found.';
    END IF;

    IF NOT public.is_academy_owner(v_invoice.academy_id) THEN
        RAISE EXCEPTION 'Forbidden: only the academy owner can verify payment proofs.';
    END IF;

    SELECT id, amount, verification_status, notes
    INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF v_payment.verification_status <> 'pending' THEN
        RAISE EXCEPTION 'Payment has already been marked %.', v_payment.verification_status;
    END IF;

    IF p_approve THEN
        v_remaining := ROUND(GREATEST(0, v_invoice.amount_due - v_invoice.amount_paid), 2);
        IF v_payment.amount > v_remaining THEN
            RAISE EXCEPTION 'Cannot approve: payment amount (%) exceeds remaining balance (%).', v_payment.amount, v_remaining;
        END IF;

        UPDATE public.payments
        SET
            verification_status = 'verified',
            verified_by = v_uid,
            verified_at = NOW(),
            notes = CASE WHEN v_reason IS NOT NULL THEN COALESCE(notes || ' ', '') || '[Verified: ' || v_reason || ']' ELSE notes END
        WHERE id = v_payment.id;
    ELSE
        UPDATE public.payments
        SET
            verification_status = 'failed',
            verified_by = v_uid,
            verified_at = NOW(),
            notes = CASE WHEN v_reason IS NOT NULL THEN COALESCE(notes || ' ', '') || '[Rejected: ' || v_reason || ']' ELSE 'Payment rejected by principal' END
        WHERE id = v_payment.id;
    END IF;

    SELECT status, amount_paid INTO v_invoice FROM public.fee_invoices WHERE id = v_invoice_id;

    RETURN jsonb_build_object(
        'payment_id', v_payment.id,
        'verification_status', CASE WHEN p_approve THEN 'verified' ELSE 'failed' END,
        'invoice_status', v_invoice.status,
        'amount_paid', v_invoice.amount_paid
    );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_payment_proof(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_payment_proof(UUID, BOOLEAN, TEXT) TO authenticated;

-- 4d. reverse_payment (locks invoice FIRST, then payment; append-only reversal row)
CREATE OR REPLACE FUNCTION public.reverse_payment(
    p_payment_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_invoice_id UUID;
    v_invoice RECORD;
    v_payment RECORD;
    v_reason TEXT := NULLIF(TRIM(p_reason), '');
    v_rev_key TEXT;
    v_existing RECORD;
    v_rev_id UUID;
    v_rev_receipt TEXT;
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user session required.';
    END IF;

    IF v_reason IS NULL THEN
        RAISE EXCEPTION 'A reversal reason is required.';
    END IF;

    SELECT invoice_id INTO v_invoice_id
    FROM public.payments
    WHERE id = p_payment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment record not found.';
    END IF;

    SELECT fi.id, s.academy_id
    INTO v_invoice
    FROM public.fee_invoices fi
    JOIN public.students s ON s.id = fi.student_id
    WHERE fi.id = v_invoice_id
    FOR UPDATE OF fi;

    IF NOT public.is_academy_owner(v_invoice.academy_id) THEN
        RAISE EXCEPTION 'Forbidden: only the academy owner can reverse payments.';
    END IF;

    SELECT id, invoice_id, student_id, student_name, amount, method,
           verification_status, payment_type, receipt_number
    INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF v_payment.verification_status <> 'verified' OR v_payment.payment_type <> 'payment' THEN
        RAISE EXCEPTION 'Only verified payment entries can be reversed.';
    END IF;

    v_rev_key := 'rev-' || v_payment.id::text;
    SELECT id, receipt_number INTO v_existing FROM public.payments WHERE idempotency_key = v_rev_key;
    IF FOUND THEN
        RETURN jsonb_build_object(
            'reversal_id', v_existing.id,
            'receipt_number', v_existing.receipt_number,
            'already_reversed', TRUE
        );
    END IF;

    v_rev_receipt := 'REV-' || UPPER(REPLACE(LEFT(gen_random_uuid()::text, 13), '-', ''));

    INSERT INTO public.payments (
        invoice_id, student_id, student_name, amount, method, transaction_ref,
        verification_status, verified_by, verified_at, recorded_by,
        receipt_number, notes, payment_type, idempotency_key
    ) VALUES (
        v_payment.invoice_id, v_payment.student_id, v_payment.student_name, v_payment.amount,
        v_payment.method, 'REV-' || COALESCE(v_payment.receipt_number, v_payment.id::text),
        'verified', v_uid, NOW(), v_uid, v_rev_receipt, v_reason, 'reversal', v_rev_key
    )
    RETURNING id INTO v_rev_id;

    RETURN jsonb_build_object(
        'reversal_id', v_rev_id,
        'receipt_number', v_rev_receipt,
        'already_reversed', FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_payment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment(UUID, TEXT) TO authenticated;

-- 5. One-time cleanup: recompute any invoices currently stuck in 'pending_verification'
DO $$
DECLARE
    inv RECORD;
BEGIN
    FOR inv IN
        SELECT id FROM public.fee_invoices WHERE status = 'pending_verification'
    LOOP
        PERFORM public.recompute_invoice_status(inv.id);
    END LOOP;
END;
$$;

COMMIT;
