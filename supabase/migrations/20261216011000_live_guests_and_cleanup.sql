-- ============================================================================
-- NIA Live Shopping - Multi-Guest Co-Hosts (Max 5) + Ephemeral Live Cleanup
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.live_guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  guest_seller_id TEXT NOT NULL,
  guest_name TEXT NOT NULL,
  guest_avatar TEXT,
  guest_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'invited', 'active', 'declined', 'left', 'removed')
  ),
  mic_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  camera_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stream_id, guest_seller_id)
);

CREATE INDEX IF NOT EXISTS idx_live_guests_stream_status
  ON public.live_guests (stream_id, status, updated_at DESC);

ALTER TABLE public.live_guests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_guests'
      AND policyname = 'Allow reading live guests'
  ) THEN
    CREATE POLICY "Allow reading live guests"
      ON public.live_guests
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_guests'
      AND policyname = 'Allow inserting live guests'
  ) THEN
    CREATE POLICY "Allow inserting live guests"
      ON public.live_guests
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_guests'
      AND policyname = 'Allow updating live guests'
  ) THEN
    CREATE POLICY "Allow updating live guests"
      ON public.live_guests
      FOR UPDATE
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_guests'
      AND policyname = 'Allow deleting live guests'
  ) THEN
    CREATE POLICY "Allow deleting live guests"
      ON public.live_guests
      FOR DELETE
      TO anon, authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public.live_guests REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'live_guests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_guests;
  END IF;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;

-- Live alerts are ephemeral push-only; clean up any earlier 'live' rows from the inbox table
DELETE FROM public.notifications
WHERE type = 'live';
