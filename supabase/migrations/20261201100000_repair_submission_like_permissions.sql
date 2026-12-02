-- Repair the like feature after the earlier privacy migration revoked table grants.
-- Likes remain private: each signed-in user can only view or change their own rows.
CREATE TABLE IF NOT EXISTS public.submission_likes (
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (submission_id, user_id)
);

ALTER TABLE public.submission_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own likes" ON public.submission_likes;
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

REVOKE ALL ON TABLE public.submission_likes FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.submission_likes TO authenticated;

-- Use a single authenticated operation for the public viewer. This keeps the
-- browser independent of PostgREST upsert behaviour while enforcing the user
-- identity in the database itself.
CREATE OR REPLACE FUNCTION public.set_submission_like(
  p_submission_id uuid,
  p_liked boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to like a photo' USING ERRCODE = '28000';
  END IF;

  IF p_liked THEN
    INSERT INTO public.submission_likes (submission_id, user_id)
    VALUES (p_submission_id, v_user_id)
    ON CONFLICT (submission_id, user_id) DO NOTHING;
  ELSE
    DELETE FROM public.submission_likes
    WHERE submission_id = p_submission_id AND user_id = v_user_id;
  END IF;

  RETURN p_liked;
END;
$$;

REVOKE ALL ON FUNCTION public.set_submission_like(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_submission_like(uuid, boolean) TO authenticated;
