-- Video support for 24h Stories & Product Listings (Reels)
-- Media files live in Cloudflare R2 (nia-videos bucket); Postgres stores only lightweight URLs & flags.

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'image';

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'image',
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;

CREATE INDEX IF NOT EXISTS idx_listings_video_feed
  ON public.listings (media_type, status, created_at DESC)
  WHERE media_type = 'video';
