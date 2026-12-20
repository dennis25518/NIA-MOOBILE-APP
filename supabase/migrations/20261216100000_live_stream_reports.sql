-- Live stream abuse / safety reporting table for Play Store UGC compliance

CREATE TABLE IF NOT EXISTS public.live_stream_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  host_seller_id UUID NOT NULL,
  reporter_id UUID,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_live_stream_reports_stream_created
  ON public.live_stream_reports (stream_id, created_at DESC);

ALTER TABLE public.live_stream_reports ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_stream_reports'
      AND policyname = 'Authenticated users can insert live stream reports'
  ) THEN
    CREATE POLICY "Authenticated users can insert live stream reports"
      ON public.live_stream_reports
      FOR INSERT
      TO authenticated
      WITH CHECK (reporter_id = auth.uid() OR reporter_id IS NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'live_stream_reports'
      AND policyname = 'Users can view their own live stream reports'
  ) THEN
    CREATE POLICY "Users can view their own live stream reports"
      ON public.live_stream_reports
      FOR SELECT
      TO authenticated
      USING (reporter_id = auth.uid());
  END IF;
END $$;
