-- Disable public cache and like APIs without deleting stored rows.
REVOKE ALL ON TABLE public.submission_likes FROM anon, authenticated;
REVOKE ALL ON TABLE public.daily_photo_batches FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_daily_photo_batch() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.increment_submission_votes(uuid) FROM PUBLIC, anon, authenticated;
