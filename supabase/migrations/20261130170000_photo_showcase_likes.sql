-- Public showcase: one anonymous, shared ten-photo batch per Asia/Kolkata day.
-- Only the image metadata needed by the browser is cached; author information is
-- intentionally excluded. Calling the function also removes older batches.
CREATE TABLE IF NOT EXISTS public.daily_photo_batches (
  batch_date date PRIMARY KEY,
  photo_batch jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_photo_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_photo_batches FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_daily_photo_batch()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_batch jsonb;
BEGIN
  DELETE FROM public.daily_photo_batches WHERE batch_date < v_date;

  SELECT photo_batch INTO v_batch
  FROM public.daily_photo_batches
  WHERE batch_date = v_date;

  IF v_batch IS NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(batch_row)), '[]'::jsonb) INTO v_batch
    FROM (
      SELECT s.id, s.image_url, s.category, s.is_color_graded,
             s.image_layout, s.title, s.description, s.created_at
      FROM public.submissions AS s
      ORDER BY random()
      LIMIT 10
    ) AS batch_row;

    INSERT INTO public.daily_photo_batches (batch_date, photo_batch)
    VALUES (v_date, v_batch)
    ON CONFLICT (batch_date) DO NOTHING;

    SELECT photo_batch INTO v_batch
    FROM public.daily_photo_batches
    WHERE batch_date = v_date;
  END IF;

  RETURN coalesce(v_batch, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_daily_photo_batch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_daily_photo_batch() TO anon, authenticated;

-- A person can like a submission once. Individual browsing exposes no totals;
-- totals are obtained only for the owner's dashboard and the admin interface.
CREATE TABLE IF NOT EXISTS public.submission_likes (
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (submission_id, user_id)
);

CREATE INDEX IF NOT EXISTS submission_likes_submission_id_idx
  ON public.submission_likes (submission_id);

ALTER TABLE public.submission_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read their own likes" ON public.submission_likes;
DROP POLICY IF EXISTS "Users can create their own likes" ON public.submission_likes;
DROP POLICY IF EXISTS "Users can remove their own likes" ON public.submission_likes;
CREATE POLICY "Users can read their own likes" ON public.submission_likes
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can create their own likes" ON public.submission_likes
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can remove their own likes" ON public.submission_likes
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, DELETE ON public.submission_likes TO authenticated;

CREATE OR REPLACE FUNCTION public.get_submission_like_counts(p_submission_ids uuid[])
RETURNS TABLE (submission_id uuid, like_count bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT requested.id, count(l.user_id)::bigint
  FROM unnest(p_submission_ids) AS requested(id)
  LEFT JOIN public.submission_likes AS l ON l.submission_id = requested.id
  GROUP BY requested.id;
$$;

REVOKE ALL ON FUNCTION public.get_submission_like_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_submission_like_counts(uuid[]) TO authenticated;
