-- Restore the category labels used in the public rules and submission form.
ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_category_check;
ALTER TABLE public.submissions ADD CONSTRAINT submissions_category_check CHECK (
 category IN ('Nature','Astrophotography','Urban style','Miniature','Portraits','Clouds','Structure','Urban Theme','Structures','Miniatures','Urban')
);
