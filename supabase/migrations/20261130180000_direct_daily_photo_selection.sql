-- Replace the former stored daily batch with a direct, deterministic database
-- query. The date salts the ordering, so the ten different photos rotate each
-- day without a cache table, copied assets, or Cloudinary storage usage.
DROP FUNCTION IF EXISTS public.get_daily_photo_batch();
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
