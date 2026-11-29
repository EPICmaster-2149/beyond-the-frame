-- =============================================================================
-- PHOTOGRAPHY CONTEST WEB APPLICATION: FULL BACKEND SCHEMA & POLICIES
-- Executed on Supabase Project: tjsnjtzcaannryzsxhnf
-- =============================================================================

-- 1. Profiles Table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  avatar_url TEXT,
  avatar_path TEXT,
  cloudinary_public_id TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT profiles_username_unique UNIQUE (username),
  CONSTRAINT profiles_email_unique UNIQUE (email),
  CONSTRAINT username_length CHECK (char_length(username) >= 3 AND char_length(username) <= 30)
);

-- 2. Submissions Table
CREATE TABLE IF NOT EXISTS public.submissions (
  id UUID NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL DEFAULT 1 CHECK (slot >= 1 AND slot <= 6),
  image_url TEXT NOT NULL,
  image_path TEXT,
  cloudinary_public_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('Nature', 'Astrophotography', 'Urban Theme', 'Structures', 'Miniature', 'Portraits', 'Clouds', 'Urban', 'Structure', 'Miniatures')),
  is_color_graded BOOLEAN NOT NULL DEFAULT false,
  title TEXT,
  description TEXT,
  votes_count INTEGER NOT NULL DEFAULT 0 CHECK (votes_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT submissions_user_slot_unique UNIQUE (user_id, slot)
);

-- 3. Indexes for Query Performance & Scalability
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_submissions_user_id ON public.submissions (user_id);
CREATE INDEX IF NOT EXISTS idx_submissions_category ON public.submissions (category);
CREATE INDEX IF NOT EXISTS idx_submissions_votes_count ON public.submissions (votes_count DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_created_at ON public.submissions (created_at DESC);

-- 4. Timestamp triggers
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_profiles_updated') THEN
    CREATE TRIGGER on_profiles_updated
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_updated_at();
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_submissions_updated') THEN
    CREATE TRIGGER on_submissions_updated
      BEFORE UPDATE ON public.submissions
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_updated_at();
  END IF;
END;
$$;

-- 5. Auto Confirm User Email on Registration (Instant login without confirmation blockage)
CREATE OR REPLACE FUNCTION public.handle_new_user_auto_confirm()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN
    NEW.email_confirmed_at := timezone('utc'::text, now());
  END IF;
  IF NEW.confirmed_at IS NULL THEN
    NEW.confirmed_at := timezone('utc'::text, now());
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_auto_confirm') THEN
    CREATE TRIGGER on_auth_user_auto_confirm
      BEFORE INSERT ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_user_auto_confirm();
  END IF;
END;
$$;

-- 6. Trigger to automatically create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_username text;
BEGIN
  v_username := trim(coalesce(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)));
  
  IF v_username IS NULL OR v_username = '' THEN
    v_username := 'user_' || substr(NEW.id::text, 1, 8);
  END IF;

  INSERT INTO public.profiles (id, username, email, avatar_url, avatar_path, created_at, updated_at)
  VALUES (
    NEW.id,
    v_username,
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'avatar_path',
    coalesce(NEW.created_at, timezone('utc'::text, now())),
    timezone('utc'::text, now())
  )
  ON CONFLICT (id) DO UPDATE
  SET
    username = COALESCE(EXCLUDED.username, public.profiles.username),
    email = EXCLUDED.email,
    updated_at = timezone('utc'::text, now());

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_created') THEN
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_user_profile();
  END IF;
END;
$$;

-- 7. RPC Helper: Lookup email by username for login
CREATE OR REPLACE FUNCTION public.get_email_by_username(p_username text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text;
  v_clean text;
BEGIN
  IF p_username IS NULL THEN
    RETURN NULL;
  END IF;

  v_clean := trim(p_username);

  -- 1. Check profiles by username
  SELECT email INTO v_email
  FROM public.profiles
  WHERE lower(username) = lower(v_clean)
  LIMIT 1;

  -- 2. If user entered email directly in the username field
  IF v_email IS NULL AND v_clean LIKE '%@%' THEN
    SELECT email INTO v_email
    FROM public.profiles
    WHERE lower(email) = lower(v_clean)
    LIMIT 1;
  END IF;

  -- 3. Fallback to auth.users raw metadata / email
  IF v_email IS NULL THEN
    SELECT email INTO v_email
    FROM auth.users
    WHERE lower(raw_user_meta_data->>'username') = lower(v_clean)
       OR lower(email) = lower(v_clean)
    LIMIT 1;
  END IF;

  RETURN v_email;
END;
$$;

-- 8. RPC Helper: Check username availability
CREATE OR REPLACE FUNCTION public.check_username_available(p_username text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_clean text;
BEGIN
  IF p_username IS NULL THEN
    RETURN false;
  END IF;
  
  v_clean := trim(p_username);
  
  IF char_length(v_clean) < 3 OR char_length(v_clean) > 30 THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE lower(username) = lower(v_clean)
  );
END;
$$;

-- 9. RPC Helper: Increment votes count atomically
CREATE OR REPLACE FUNCTION public.increment_submission_votes(p_submission_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_votes integer;
BEGIN
  UPDATE public.submissions
  SET votes_count = votes_count + 1,
      updated_at = timezone('utc'::text, now())
  WHERE id = p_submission_id
  RETURNING votes_count INTO v_votes;

  RETURN v_votes;
END;
$$;

-- 10. Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

-- 11. Table RLS Policies: Profiles
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.profiles FOR SELECT
  TO public
  USING (true);

CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY "Users can delete their own profile"
  ON public.profiles FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = id);

-- 12. Table RLS Policies: Submissions
CREATE POLICY "Contest submissions are viewable by everyone"
  ON public.submissions FOR SELECT
  TO public
  USING (true);

CREATE POLICY "Users can insert their own submission"
  ON public.submissions FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own submission"
  ON public.submissions FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own submission"
  ON public.submissions FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 13. Data API Grants & Function Protection
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.profiles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;

GRANT SELECT ON public.submissions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.submissions TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_email_by_username(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_username_available(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_submission_votes(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.handle_new_user_auto_confirm() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_profile() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.increment_submission_votes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_submission_votes(uuid) TO authenticated;

-- 14. Create Storage Buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('contest-photos', 'contest-photos', true, 26214400, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
ON CONFLICT (id) DO UPDATE 
SET public = true,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 15. Storage RLS Policies
-- SELECT: Public can view images
CREATE POLICY "Public can view avatars"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

CREATE POLICY "Public can view contest photos"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'contest-photos');

-- INSERT: Authenticated users can upload to their own user_id folder
CREATE POLICY "Users can upload own avatar"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

CREATE POLICY "Users can upload own contest photo"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'contest-photos' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

-- UPDATE: Authenticated users can update files in their own user_id folder
CREATE POLICY "Users can update own avatar"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id = 'avatars' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

CREATE POLICY "Users can update own contest photo"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'contest-photos' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id = 'contest-photos' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

-- DELETE: Authenticated users can delete files in their own user_id folder
CREATE POLICY "Users can delete own avatar"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

CREATE POLICY "Users can delete own contest photo"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'contest-photos' AND
    (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

-- =============================================================================
-- BANNED IPS TABLE (Admin Abuse Panel — Supabase-backed)
-- Applied via MCP migration: create_banned_ips_table
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.banned_ips (
  id          UUID        NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address  TEXT        NOT NULL,
  banned_by   TEXT        NOT NULL DEFAULT 'admin',
  banned_at   TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  notes       TEXT,
  CONSTRAINT banned_ips_ip_unique UNIQUE (ip_address)
);

CREATE INDEX IF NOT EXISTS idx_banned_ips_address ON public.banned_ips (ip_address);

-- RLS
ALTER TABLE public.banned_ips ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Banned IPs readable by everyone"
  ON public.banned_ips FOR SELECT
  TO public
  USING (true);

CREATE POLICY "Authenticated can ban IPs"
  ON public.banned_ips FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "Authenticated can unban IPs"
  ON public.banned_ips FOR DELETE
  TO authenticated
  USING (true);

GRANT SELECT ON public.banned_ips TO anon;
GRANT SELECT, INSERT, DELETE ON public.banned_ips TO authenticated;
