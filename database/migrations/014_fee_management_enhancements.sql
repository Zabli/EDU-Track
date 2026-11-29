-- ============================================================
-- EduTrack Migration 014: Class Default Fees & Student Fee Adjustments
-- Adds:
--   1. batches.default_monthly_fee (nullable PKR default monthly fee per class)
--   2. students.fee_adjustment (nullable positive/negative PKR adjustment)
--   3. students.fee_adjustment_reason (optional short reason)
--   4. audit_logs INSERT policy for Academy Owners
-- ============================================================

-- 1. Default monthly fee column on batches (classes)
ALTER TABLE batches
    ADD COLUMN IF NOT EXISTS default_monthly_fee NUMERIC(12, 2)
    CHECK (default_monthly_fee IS NULL OR default_monthly_fee >= 0);

-- 2. Nullable positive/negative fee adjustment & optional reason on students
ALTER TABLE students
    ADD COLUMN IF NOT EXISTS fee_adjustment NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS fee_adjustment_reason TEXT;

-- 3. Allow Academy Owners to insert audit log entries for manual fee payments
DROP POLICY IF EXISTS "audit_logs_insert_owner" ON audit_logs;
CREATE POLICY "audit_logs_insert_owner" ON audit_logs
    FOR INSERT WITH CHECK (
        is_platform_admin() OR (is_owner() AND actor_id = auth.uid())
    );
