BEGIN;

REVOKE ALL ON FUNCTION public.reverse_payment(UUID, TEXT) FROM authenticated;
REVOKE ALL ON FUNCTION public.verify_payment_proof(UUID, BOOLEAN, TEXT) FROM authenticated;
REVOKE ALL ON FUNCTION public.submit_payment_proof(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT) FROM authenticated;
REVOKE ALL ON FUNCTION public.record_manual_payment(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT) FROM authenticated;

DROP FUNCTION IF EXISTS public.reverse_payment(UUID, TEXT);
DROP FUNCTION IF EXISTS public.verify_payment_proof(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.submit_payment_proof(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.record_manual_payment(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT);

DROP TRIGGER IF EXISTS trg_guard_verified_payment_mutation ON public.payments;
DROP FUNCTION IF EXISTS public.guard_verified_payment_mutation();

-- Restore exact live update_invoice_status() (AFTER INSERT only, CURRENT_DATE, no search_path)
CREATE OR REPLACE FUNCTION public.update_invoice_status()
RETURNS TRIGGER AS $$
DECLARE
    v_amount_due  NUMERIC(12, 2);
    v_total_paid  NUMERIC(12, 2);
    v_new_status  TEXT;
    v_due_date    DATE;
BEGIN
    SELECT amount_due, due_date INTO v_amount_due, v_due_date
    FROM fee_invoices WHERE id = NEW.invoice_id;

    SELECT COALESCE(SUM(amount), 0) INTO v_total_paid
    FROM payments
    WHERE invoice_id = NEW.invoice_id
      AND verification_status = 'verified'
      AND payment_type IN ('payment');

    SELECT v_total_paid - COALESCE(SUM(amount), 0) INTO v_total_paid
    FROM payments
    WHERE invoice_id = NEW.invoice_id
      AND verification_status = 'verified'
      AND payment_type = 'reversal';

    v_total_paid := GREATEST(v_total_paid, 0);

    IF v_total_paid >= v_amount_due THEN
        v_new_status := 'paid';
    ELSIF v_total_paid > 0 THEN
        IF CURRENT_DATE > v_due_date THEN
            v_new_status := 'overdue';
        ELSE
            v_new_status := 'partial';
        END IF;
    ELSIF CURRENT_DATE > v_due_date THEN
        v_new_status := 'overdue';
    ELSE
        v_new_status := 'unpaid';
    END IF;

    UPDATE fee_invoices
    SET amount_paid = v_total_paid,
        status = v_new_status,
        updated_at = NOW()
    WHERE id = NEW.invoice_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_update_invoice_status ON public.payments;
CREATE TRIGGER trg_update_invoice_status
    AFTER INSERT ON public.payments
    FOR EACH ROW
    EXECUTE FUNCTION public.update_invoice_status();

DROP FUNCTION IF EXISTS public.recompute_invoice_status(UUID);

COMMIT;
