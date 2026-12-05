-- 1. Daily 10-photo deterministic selector (replaces legacy daily_photo_batches)
DROP FUNCTION IF EXISTS public.get_daily_photo_batch();
DROP FUNCTION IF EXISTS public.get_daily_photo_feed();
DROP TABLE IF EXISTS public.daily_photo_batches;

CREATE OR REPLACE FUNCTION public.get_daily_random_photos()
RETURNS TABLE (
  id uuid,
  image_url text,
  category text,
  is_color_graded boolean,
  image_layout text,
  title text,
  description text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.id, s.image_url, s.category, s.is_color_graded,
         s.image_layout, s.title, s.description, s.created_at
  FROM public.submissions AS s
  ORDER BY md5(s.id::text || ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text)
  LIMIT 10;
$$;

REVOKE ALL ON FUNCTION public.get_daily_random_photos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_daily_random_photos() TO anon, authenticated;

-- 2. Public likes table (photo_id, user_id) with RLS & votes_count sync
CREATE TABLE IF NOT EXISTS public.likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT likes_photo_user_unique UNIQUE (photo_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_likes_photo_id ON public.likes (photo_id);
CREATE INDEX IF NOT EXISTS idx_likes_user_id ON public.likes (user_id);

-- Migrate any legacy submission_likes rows if present
INSERT INTO public.likes (photo_id, user_id, created_at)
SELECT submission_id, user_id, created_at
FROM public.submission_likes
ON CONFLICT (photo_id, user_id) DO NOTHING;

ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view likes" ON public.likes;
DROP POLICY IF EXISTS "Authenticated users can insert their own likes" ON public.likes;
DROP POLICY IF EXISTS "Authenticated users can delete their own likes" ON public.likes;

CREATE POLICY "Anyone can view likes"
  ON public.likes FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated users can insert their own likes"
  ON public.likes FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Authenticated users can delete their own likes"
  ON public.likes FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON TABLE public.likes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.likes TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.likes TO authenticated;

-- Keep submissions.votes_count synced with likes
CREATE OR REPLACE FUNCTION public.sync_likes_to_submission_votes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.submissions
    SET votes_count = votes_count + 1
    WHERE id = NEW.photo_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.submissions
    SET votes_count = GREATEST(votes_count - 1, 0)
    WHERE id = OLD.photo_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_likes_to_submission_votes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS likes_count_trigger ON public.likes;
CREATE TRIGGER likes_count_trigger
  AFTER INSERT OR DELETE ON public.likes
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_likes_to_submission_votes();

-- Batch count helper RPC reading from public.likes
CREATE OR REPLACE FUNCTION public.get_submission_like_counts(p_submission_ids uuid[])
RETURNS TABLE (submission_id uuid, like_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT requested.id, count(l.user_id)::bigint
  FROM unnest(p_submission_ids) AS requested(id)
  LEFT JOIN public.likes AS l ON l.photo_id = requested.id
  GROUP BY requested.id;
$$;

REVOKE ALL ON FUNCTION public.get_submission_like_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_submission_like_counts(uuid[]) TO anon, authenticated;

-- Clean up legacy submission_likes policies & trigger function grants
REVOKE EXECUTE ON FUNCTION public.sync_submission_like_count() FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Users can read their own likes" ON public.submission_likes;
DROP POLICY IF EXISTS "Signed in users can like" ON public.submission_likes;
DROP POLICY IF EXISTS "Users can create their own likes" ON public.submission_likes;
DROP POLICY IF EXISTS "Users can remove their own likes" ON public.submission_likes;

CREATE POLICY "Users can read their own likes"
  ON public.submission_likes FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can create their own likes"
  ON public.submission_likes FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can remove their own likes"
  ON public.submission_likes FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 3. Private submission-backups bucket & owner/admin storage policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'submission-backups',
  'submission-backups',
  false,
  26214400,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Owners can upload submission backups" ON storage.objects;
DROP POLICY IF EXISTS "Owners can read submission backups" ON storage.objects;
DROP POLICY IF EXISTS "Owners can update submission backups" ON storage.objects;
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
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid()::text)
      OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
      )
    )
  );

CREATE POLICY "Owners can update submission backups"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'submission-backups'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id = 'submission-backups'
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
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
          AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
      )
    )
  );

-- 4. Unify submissions DELETE policy & update admin policies for all 3 admin accounts
DROP POLICY IF EXISTS "Admin can delete any submission" ON public.submissions;
DROP POLICY IF EXISTS "Users can delete their own submission" ON public.submissions;
DROP POLICY IF EXISTS "Users or admins can delete submissions" ON public.submissions;

CREATE POLICY "Users or admins can delete submissions"
  ON public.submissions FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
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
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
    )
  );

CREATE POLICY "Admin can delete password reset requests"
  ON public.password_reset_requests FOR DELETE TO authenticated
  USING (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
    )
  );

DROP POLICY IF EXISTS "Authenticated can ban IPs" ON public.banned_ips;
DROP POLICY IF EXISTS "Authenticated can unban IPs" ON public.banned_ips;

CREATE POLICY "Admin can ban IPs"
  ON public.banned_ips FOR INSERT TO authenticated
  WITH CHECK (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
    )
  );

CREATE POLICY "Admin can unban IPs"
  ON public.banned_ips FOR DELETE TO authenticated
  USING (
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
    )
  );

CREATE INDEX IF NOT EXISTS idx_password_reset_requests_user_id
  ON public.password_reset_requests (user_id);

-- 5. Admin Storage Usage Report RPC (Supabase Storage + DB-tracked Cloudinary summary)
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
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin')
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
