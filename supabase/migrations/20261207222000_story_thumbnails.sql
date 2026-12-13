ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
