-- ============================================================================
-- NIA Social Commerce Marketplace - Live Shopping Streams & Real-Time Chat
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.live_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_name TEXT NOT NULL UNIQUE,
  host_seller_id TEXT NOT NULL,
  host_name TEXT,
  host_avatar TEXT,
  host_verified BOOLEAN NOT NULL DEFAULT FALSE,
  host_location TEXT,
  title TEXT,
  cover_image TEXT,
  pinned_listing_id TEXT,
  pinned_listing_title TEXT,
  pinned_listing_price_tzs BIGINT,
  pinned_listing_image TEXT,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  viewer_count INTEGER NOT NULL DEFAULT 0,
  peak_viewers INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.live_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_avatar TEXT,
  sender_verified BOOLEAN NOT NULL DEFAULT FALSE,
  kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'join', 'like', 'order')),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_streams_status_started
  ON public.live_streams (status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_live_streams_host_status
  ON public.live_streams (host_seller_id, status);

CREATE INDEX IF NOT EXISTS idx_live_comments_stream_created
  ON public.live_comments (stream_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.increment_live_viewers(
  p_stream_id UUID,
  p_delta INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.live_streams
  SET
    viewer_count = GREATEST(0, COALESCE(viewer_count, 0) + COALESCE(p_delta, 0)),
    peak_viewers = GREATEST(
      COALESCE(peak_viewers, 0),
      GREATEST(0, COALESCE(viewer_count, 0) + COALESCE(p_delta, 0))
    ),
    updated_at = NOW()
  WHERE id = p_stream_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_live_likes(
  p_stream_id UUID,
  p_delta INTEGER DEFAULT 1
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.live_streams
  SET
    likes_count = GREATEST(0, COALESCE(likes_count, 0) + COALESCE(p_delta, 1)),
    updated_at = NOW()
  WHERE id = p_stream_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_live_viewers(UUID, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_live_likes(UUID, INTEGER) TO anon, authenticated;

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_streams'
      AND policyname = 'Allow reading live streams'
  ) THEN
    CREATE POLICY "Allow reading live streams"
      ON public.live_streams
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_streams'
      AND policyname = 'Allow creating live streams'
  ) THEN
    CREATE POLICY "Allow creating live streams"
      ON public.live_streams
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_streams'
      AND policyname = 'Allow updating live streams'
  ) THEN
    CREATE POLICY "Allow updating live streams"
      ON public.live_streams
      FOR UPDATE
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_comments'
      AND policyname = 'Allow reading live comments'
  ) THEN
    CREATE POLICY "Allow reading live comments"
      ON public.live_comments
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_comments'
      AND policyname = 'Allow creating live comments'
  ) THEN
    CREATE POLICY "Allow creating live comments"
      ON public.live_comments
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (true);
  END IF;
END $$;

ALTER TABLE public.live_streams REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'live_streams'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_streams;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'live_comments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_comments;
  END IF;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;
