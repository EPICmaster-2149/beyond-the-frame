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
