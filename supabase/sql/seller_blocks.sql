-- ============================================================================
-- NIA Social Commerce Marketplace - User / Seller Blocking Graph
-- ============================================================================
-- Paste into Supabase Dashboard -> SQL Editor:
--   1. public.seller_blocks (blocker_id -> blocked_id)
--   2. Indexes for fast bidirectional lookup (who I blocked & who blocked me)
--   3. RLS policies for reading, inserting, and removing block rows
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.seller_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT seller_blocks_unique UNIQUE (blocker_id, blocked_id),
  CONSTRAINT seller_blocks_no_self_check CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_seller_blocks_blocker_id
  ON public.seller_blocks (blocker_id);

CREATE INDEX IF NOT EXISTS idx_seller_blocks_blocked_id
  ON public.seller_blocks (blocked_id);

ALTER TABLE public.seller_blocks ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'seller_blocks'
      AND policyname = 'Allow reading seller blocks'
  ) THEN
    CREATE POLICY "Allow reading seller blocks"
      ON public.seller_blocks
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'seller_blocks'
      AND policyname = 'Allow inserting seller blocks'
  ) THEN
    CREATE POLICY "Allow inserting seller blocks"
      ON public.seller_blocks
      FOR INSERT
      TO anon, authenticated
      WITH CHECK (blocker_id <> blocked_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'seller_blocks'
      AND policyname = 'Allow deleting seller blocks'
  ) THEN
    CREATE POLICY "Allow deleting seller blocks"
      ON public.seller_blocks
      FOR DELETE
      TO anon, authenticated
      USING (true);
  END IF;
END $$;
