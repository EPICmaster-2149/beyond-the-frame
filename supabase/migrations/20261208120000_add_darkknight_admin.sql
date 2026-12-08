-- Add Darkknight_Admin to admin RLS policies and get_admin_storage_report()

DROP POLICY IF EXISTS "Owners can read submission backups" ON storage.objects;
DROP POLICY IF EXISTS "Owners can delete submission backups" ON storage.objects;

CREATE POLICY "Owners can read submission backups"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'submission-backups'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid()::text)
      OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
      )
    )
  );

CREATE POLICY "Owners can delete submission backups"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'submission-backups'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid()::text)
      OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
      )
    )
  );

DROP POLICY IF EXISTS "Users or admins can delete submissions" ON public.submissions;

CREATE POLICY "Users or admins can delete submissions"
  ON public.submissions FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );

DROP POLICY IF EXISTS "Admin can view password reset requests" ON public.password_reset_requests;
DROP POLICY IF EXISTS "Admin can delete password reset requests" ON public.password_reset_requests;

CREATE POLICY "Admin can view password reset requests"
  ON public.password_reset_requests FOR SELECT TO authenticated
  USING (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );

CREATE POLICY "Admin can delete password reset requests"
  ON public.password_reset_requests FOR DELETE TO authenticated
  USING (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );

DROP POLICY IF EXISTS "Admin can ban IPs" ON public.banned_ips;
DROP POLICY IF EXISTS "Admin can unban IPs" ON public.banned_ips;

CREATE POLICY "Admin can ban IPs"
  ON public.banned_ips FOR INSERT TO authenticated
  WITH CHECK (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );

CREATE POLICY "Admin can unban IPs"
  ON public.banned_ips FOR DELETE TO authenticated
  USING (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );

CREATE OR REPLACE FUNCTION public.get_admin_storage_report()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_buckets jsonb;
  v_orphaned jsonb;
  v_submissions jsonb;
  v_profiles jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT (
    (((auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = v_uid
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(b_row) ORDER BY b_row.id), '[]'::jsonb)
  INTO v_buckets
  FROM (
    SELECT
      b.id,
      b.name,
      b.public,
      b.file_size_limit,
      count(o.id)::bigint AS file_count,
      coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint AS total_bytes
    FROM storage.buckets b
    LEFT JOIN storage.objects o ON o.bucket_id = b.id
    GROUP BY b.id, b.name, b.public, b.file_size_limit
  ) AS b_row;

  SELECT jsonb_build_object(
    'count', count(*)::bigint,
    'total_bytes', coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint
  )
  INTO v_orphaned
  FROM storage.objects o
  WHERE o.bucket_id = 'submission-backups'
    AND NOT EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.image_path = o.name
    );

  SELECT jsonb_build_object(
    'total_submissions', count(*)::bigint,
    'with_cloudinary', count(*) FILTER (WHERE cloudinary_public_id IS NOT NULL OR image_url LIKE '%res.cloudinary.com%')::bigint,
    'with_backup', count(*) FILTER (WHERE image_path IS NOT NULL AND image_path <> '')::bigint,
    'missing_backup', count(*) FILTER (WHERE image_path IS NULL OR image_path = '')::bigint,
    'landscape_count', count(*) FILTER (WHERE image_layout = 'landscape')::bigint,
    'portrait_count', count(*) FILTER (WHERE image_layout = 'portrait')::bigint,
    'color_graded_count', count(*) FILTER (WHERE is_color_graded = true)::bigint,
    'total_likes', (SELECT count(*)::bigint FROM public.likes)
  )
  INTO v_submissions
  FROM public.submissions;

  SELECT jsonb_build_object(
    'total_users', count(*)::bigint,
    'users_with_avatar', count(*) FILTER (WHERE avatar_url IS NOT NULL AND avatar_url <> '')::bigint,
    'cloudinary_avatars', count(*) FILTER (WHERE cloudinary_public_id IS NOT NULL OR avatar_url LIKE '%res.cloudinary.com%')::bigint
  )
  INTO v_profiles
  FROM public.profiles;

  RETURN jsonb_build_object(
    'buckets', v_buckets,
    'orphaned_backups', v_orphaned,
    'submissions', v_submissions,
    'profiles', v_profiles
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_storage_report() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_storage_report() TO authenticated;
