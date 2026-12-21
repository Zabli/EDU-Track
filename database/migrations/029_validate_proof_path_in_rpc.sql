-- Run in Supabase on 2026-12-21.
BEGIN;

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
    v_proof TEXT := NULLIF(TRIM(p_proof_image_url), '');
    v_expected_prefix TEXT;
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
           s.academy_id, s.name AS student_name, s.linked_user_id, s.status AS student_status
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

    -- Validate proof: NULL, https:// URL (<= 500 chars), or <academy_id>/<student_id>/<uuid>.(png|jpg|webp)
    IF v_proof IS NOT NULL THEN
        IF v_proof LIKE 'https://%' THEN
            IF LENGTH(v_proof) > 500 THEN
                RAISE EXCEPTION 'Invalid payment proof URL: exceeds 500 characters.';
            END IF;
        ELSE
            v_expected_prefix := v_invoice.academy_id::text || '/' || v_invoice.student_id::text || '/';
            IF LEFT(v_proof, LENGTH(v_expected_prefix)) <> v_expected_prefix
               OR SUBSTRING(v_proof FROM LENGTH(v_expected_prefix) + 1)
                  !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$' THEN
                RAISE EXCEPTION 'Invalid payment proof path or URL.';
            END IF;

            IF NOT EXISTS (
                SELECT 1
                FROM storage.objects
                WHERE bucket_id = 'payment-proofs'
                  AND name = v_proof
            ) THEN
                RAISE EXCEPTION 'Uploaded proof file not found.';
            END IF;
        END IF;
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
        TRIM(p_transaction_ref), 'pending', v_proof, v_uid,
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

COMMIT;
