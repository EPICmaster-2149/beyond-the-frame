
-- Use the app timezone for one shared daily set, and avoid exposing owner IDs.
DROP FUNCTION IF EXISTS public.get_daily_photo_batch(date);
DELETE FROM public.daily_photo_batches;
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
  SELECT photo_batch INTO v_batch FROM public.daily_photo_batches WHERE batch_date = v_date;
  IF v_batch IS NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(batch_row)), '[]'::jsonb) INTO v_batch
    FROM (
      SELECT s.id, s.image_url, s.category, s.is_color_graded,
             s.image_layout, s.title, s.description, s.votes_count, s.created_at
      FROM public.submissions s ORDER BY random() LIMIT 10
    ) AS batch_row;
    INSERT INTO public.daily_photo_batches(batch_date, photo_batch)
    VALUES (v_date, v_batch) ON CONFLICT (batch_date) DO NOTHING;
    SELECT photo_batch INTO v_batch FROM public.daily_photo_batches WHERE batch_date = v_date;
  END IF;
  RETURN coalesce(v_batch, '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_daily_photo_batch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_daily_photo_batch() TO anon, authenticated;
