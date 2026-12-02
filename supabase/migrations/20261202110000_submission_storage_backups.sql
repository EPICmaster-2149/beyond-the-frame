-- Private, owner-only originals for Cloudinary-hosted contest submissions.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'submission-backups',
  'submission-backups',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Owners can upload submission backups" ON storage.objects;
DROP POLICY IF EXISTS "Owners can read submission backups" ON storage.objects;
DROP POLICY IF EXISTS "Owners can delete submission backups" ON storage.objects;

CREATE POLICY "Owners can upload submission backups"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'submission-backups'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

CREATE POLICY "Owners can read submission backups"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'submission-backups'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

CREATE POLICY "Owners can delete submission backups"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'submission-backups'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );
