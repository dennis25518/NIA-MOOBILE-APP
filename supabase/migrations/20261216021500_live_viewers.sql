-- ============================================================================
-- NIA Live Shopping - Per-Viewer Watch Time & Reaction Tracking
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.live_viewers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  viewer_seller_id TEXT NOT NULL,
  viewer_name TEXT NOT NULL,
  viewer_avatar TEXT,
  viewer_verified BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  watch_seconds INTEGER NOT NULL DEFAULT 0,
  likes_sent INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stream_id, viewer_seller_id)
);

CREATE INDEX IF NOT EXISTS idx_live_viewers_stream_watch
  ON public.live_viewers (stream_id, watch_seconds DESC, joined_at DESC);

ALTER TABLE public.live_viewers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_viewers'
      AND policyname = 'Allow reading live viewers'
  ) THEN
    CREATE POLICY "Allow reading live viewers"
      ON public.live_viewers
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_viewers'
      AND policyname = 'Allow inserting live viewers'
  ) THEN
    CREATE POLICY "Allow inserting live viewers"
      ON public.live_viewers
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_viewers'
      AND policyname = 'Allow updating live viewers'
  ) THEN
    CREATE POLICY "Allow updating live viewers"
      ON public.live_viewers
      FOR UPDATE
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.record_live_viewer_leave(
  p_stream_id UUID,
  p_viewer_seller_id TEXT,
  p_added_seconds INTEGER DEFAULT 0,
  p_added_likes INTEGER DEFAULT 0
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.live_viewers
  SET
    watch_seconds = COALESCE(watch_seconds, 0) + GREATEST(0, COALESCE(p_added_seconds, 0)),
    likes_sent = COALESCE(likes_sent, 0) + GREATEST(0, COALESCE(p_added_likes, 0)),
    left_at = NOW(),
    updated_at = NOW()
  WHERE stream_id = p_stream_id
    AND viewer_seller_id = p_viewer_seller_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_live_viewer_leave(UUID, TEXT, INTEGER, INTEGER) TO anon, authenticated;
