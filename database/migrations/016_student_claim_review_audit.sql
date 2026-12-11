-- ============================================================
-- EduTrack Migration 016: Student Claim Review & Audit Columns
-- Stores approval/rejection status, reviewer, review timestamp,
-- and optional rejection/decision reason for student portal claims
-- on /owner/students/pending (Student Account Approvals).
-- ============================================================

ALTER TABLE students
    ADD COLUMN IF NOT EXISTS claim_status TEXT
    CHECK (claim_status IS NULL OR claim_status IN ('pending', 'approved', 'rejected')),
    ADD COLUMN IF NOT EXISTS claim_reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS claim_reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS claim_review_notes TEXT,
    ADD COLUMN IF NOT EXISTS claim_requested_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_students_claim_status
    ON students(academy_id, claim_status);

-- Backfill existing claimed student records cleanly
UPDATE students
SET
    claim_status = 'pending',
    claim_requested_at = COALESCE(claim_requested_at, updated_at, created_at)
WHERE linked_user_id IS NOT NULL
  AND is_verified = FALSE
  AND claim_status IS NULL;

UPDATE students
SET
    claim_status = 'approved',
    claim_requested_at = COALESCE(claim_requested_at, updated_at, created_at)
WHERE linked_user_id IS NOT NULL
  AND is_verified = TRUE
  AND claim_status IS NULL;
