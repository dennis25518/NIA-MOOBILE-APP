-- ============================================================================
-- NIA Social Commerce - Universal Content Reports Table (UGC Compliance)
-- ============================================================================
-- Covers posts/listings, stories, profiles, comments, and live streams with
-- strict RLS so authenticated reporters submit and read only their own reports.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (
    target_type IN ('listing', 'story', 'profile', 'comment', 'live')
  ),
  target_id TEXT NOT NULL,
  target_seller_id TEXT,
  reporter_id TEXT,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_content_reports_target
  ON public.content_reports (target_type, target_id, created_at DESC);

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'content_reports'
      AND policyname = 'content_reports_insert_authenticated'
  ) THEN
    CREATE POLICY "content_reports_insert_authenticated"
      ON public.content_reports
      FOR INSERT
      TO authenticated
      WITH CHECK (reporter_id IS NULL OR reporter_id::text = auth.uid()::text);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'content_reports'
      AND policyname = 'content_reports_select_own'
  ) THEN
    CREATE POLICY "content_reports_select_own"
      ON public.content_reports
      FOR SELECT
      TO authenticated
      USING (reporter_id::text = auth.uid()::text);
  END IF;
END $$;
