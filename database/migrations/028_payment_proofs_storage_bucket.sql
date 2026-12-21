BEGIN;

-- 1. Private storage bucket for payment proofs (PNG, JPG, WebP only, max 5 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'payment-proofs',
    'payment-proofs',
    FALSE,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage policies on storage.objects (bucket_id = 'payment-proofs' only)
--    No UPDATE or DELETE policies for authenticated/anon; anon has zero access.

DROP POLICY IF EXISTS "payment_proofs_student_insert" ON storage.objects;
CREATE POLICY "payment_proofs_student_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'payment-proofs'
        AND public.is_active_user()
        AND array_length(storage.foldername(name), 1) = 2
        AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id::text = (storage.foldername(name))[2]
              AND s.academy_id::text = (storage.foldername(name))[1]
              AND s.linked_user_id = auth.uid()
              AND s.status = 'active'
        )
    );

DROP POLICY IF EXISTS "payment_proofs_student_select" ON storage.objects;
CREATE POLICY "payment_proofs_student_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'payment-proofs'
        AND public.is_active_user()
        AND array_length(storage.foldername(name), 1) = 2
        AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id::text = (storage.foldername(name))[2]
              AND s.academy_id::text = (storage.foldername(name))[1]
              AND s.linked_user_id = auth.uid()
              AND s.status = 'active'
        )
    );

DROP POLICY IF EXISTS "payment_proofs_owner_select" ON storage.objects;
CREATE POLICY "payment_proofs_owner_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'payment-proofs'
        AND array_length(storage.foldername(name), 1) = 2
        AND EXISTS (
            SELECT 1 FROM public.academies a
            WHERE a.id::text = (storage.foldername(name))[1]
              AND (
                  public.is_platform_admin()
                  OR public.is_academy_owner(a.id)
              )
        )
    );

COMMIT;

