-- ============================================================================
-- NIA Social Commerce Marketplace - Order Status Tracking & Realtime Sync
-- ============================================================================
-- Adds buyer_id and order_status ('pending', 'confirmed', 'completed',
-- 'declined') to public.buyer_leads, enables REPLICA IDENTITY FULL + Realtime
-- publication, and adds idempotent SELECT/UPDATE RLS policies for live sync.
-- ============================================================================

ALTER TABLE public.buyer_leads
  ADD COLUMN IF NOT EXISTS buyer_id TEXT;

ALTER TABLE public.buyer_leads
  ADD COLUMN IF NOT EXISTS order_status TEXT NOT NULL DEFAULT 'pending';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'buyer_leads_order_status_check'
      AND conrelid = 'public.buyer_leads'::regclass
  ) THEN
    ALTER TABLE public.buyer_leads
      ADD CONSTRAINT buyer_leads_order_status_check
      CHECK (order_status IN ('pending', 'confirmed', 'completed', 'declined'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_buyer_leads_buyer_listing
  ON public.buyer_leads (buyer_id, matched_listing_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_leads_seller_status
  ON public.buyer_leads (seller_id, order_status, created_at DESC);

ALTER TABLE public.buyer_leads REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'buyer_leads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.buyer_leads;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'buyer_leads'
      AND policyname = 'Allow reading buyer leads'
  ) THEN
    CREATE POLICY "Allow reading buyer leads"
      ON public.buyer_leads
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'buyer_leads'
      AND policyname = 'Allow updating buyer leads'
  ) THEN
    CREATE POLICY "Allow updating buyer leads"
      ON public.buyer_leads
      FOR UPDATE
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
