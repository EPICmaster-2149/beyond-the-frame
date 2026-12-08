-- Allow administrators to update existing participant submission metadata (category, orientation, colour graded, title, description)

ALTER POLICY "Users can update their own submission"
  ON public.submissions
  USING (
    (SELECT auth.uid()) = user_id
    OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    OR (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND lower(p.username) IN ('epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin')
    )
  );
