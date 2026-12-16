-- ============================================================================
-- NIA Social Commerce Marketplace - In-App LiveKit Voice Calls & Signaling
-- ============================================================================
-- Tracks live 1-to-1 voice calls (ringing, accepted, declined, missed, ended)
-- along with the exact product context so sellers see what item a buyer is
-- calling about.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.voice_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_name TEXT NOT NULL UNIQUE,
  caller_id TEXT NOT NULL,
  caller_name TEXT,
  caller_avatar TEXT,
  caller_phone TEXT,
  callee_id TEXT NOT NULL,
  callee_name TEXT,
  callee_avatar TEXT,
  callee_phone TEXT,
  callee_verified BOOLEAN NOT NULL DEFAULT FALSE,
  listing_id TEXT,
  listing_title TEXT,
  listing_price_tzs BIGINT,
  listing_image TEXT,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (
    status IN ('ringing', 'accepted', 'declined', 'missed', 'ended')
  ),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_calls_callee_status
  ON public.voice_calls (callee_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_calls_caller_started
  ON public.voice_calls (caller_id, started_at DESC);

ALTER TABLE public.voice_calls ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'voice_calls'
      AND policyname = 'Allow reading voice calls'
  ) THEN
    CREATE POLICY "Allow reading voice calls"
      ON public.voice_calls
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'voice_calls'
      AND policyname = 'Allow creating voice calls'
  ) THEN
    CREATE POLICY "Allow creating voice calls"
      ON public.voice_calls
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'voice_calls'
      AND policyname = 'Allow updating voice calls'
  ) THEN
    CREATE POLICY "Allow updating voice calls"
      ON public.voice_calls
      FOR UPDATE
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'voice_calls'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_calls;
  END IF;
END $$;
