BEGIN;

DROP POLICY IF EXISTS "payment_proofs_owner_select" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_student_select" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_student_insert" ON storage.objects;

-- Supabase blocks direct DELETE on storage.buckets via SQL.
-- To remove the bucket completely, empty and delete "payment-proofs" from the Supabase Storage dashboard.

COMMIT;
