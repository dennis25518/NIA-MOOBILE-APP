-- ============================================================================
-- NIA Social Commerce Marketplace - Listing View Deduplication & Anti-Farming
-- ============================================================================
-- Paste into Supabase Dashboard -> SQL Editor to enforce:
--   1. Zero creator self-views (sellers viewing their own ads never increment views)
--   2. At most 1 counted view per user per UTC day (even across app restarts)
--   3. Atomic server-side views_count increment + analytics event logging
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.listing_views (
  listing_id TEXT NOT NULL,
  viewer_id TEXT NOT NULL,
  view_day DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::date,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (listing_id, viewer_id, view_day)
);

CREATE INDEX IF NOT EXISTS idx_listing_views_day
  ON public.listing_views (view_day);

ALTER TABLE public.listing_views ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.record_listing_view(
  p_listing_id TEXT,
  p_viewer_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing RECORD;
  v_viewer TEXT;
  v_inserted INTEGER := 0;
  v_new_count BIGINT;
BEGIN
  SELECT id, seller_id, views_count
  INTO v_listing
  FROM public.listings
  WHERE id::text = p_listing_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('counted', false, 'reason', 'not_found');
  END IF;

  v_viewer := NULLIF(TRIM(COALESCE(p_viewer_id, auth.uid()::text, '')), '');
  IF v_viewer IS NULL THEN
    RETURN jsonb_build_object(
      'counted', false,
      'reason', 'anonymous_blocked',
      'views_count', COALESCE(v_listing.views_count, 0)
    );
  END IF;

  -- Never count a seller viewing their own listing / reel
  IF v_listing.seller_id IS NOT NULL AND v_listing.seller_id::text = v_viewer THEN
    RETURN jsonb_build_object(
      'counted', false,
      'reason', 'self_view',
      'views_count', COALESCE(v_listing.views_count, 0)
    );
  END IF;

  -- Deduplicate to at most 1 view per viewer per listing per UTC calendar day
  INSERT INTO public.listing_views (listing_id, viewer_id, view_day)
  VALUES (p_listing_id, v_viewer, (NOW() AT TIME ZONE 'UTC')::date)
  ON CONFLICT (listing_id, viewer_id, view_day) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 THEN
    UPDATE public.listings
    SET views_count = COALESCE(views_count, 0) + 1
    WHERE id = v_listing.id
    RETURNING views_count INTO v_new_count;

    BEGIN
      INSERT INTO public.listing_events (listing_id, seller_id, event_type)
      VALUES (v_listing.id, v_listing.seller_id, 'view');
    EXCEPTION
      WHEN OTHERS THEN NULL;
    END;

    RETURN jsonb_build_object(
      'counted', true,
      'views_count', COALESCE(v_new_count, 1)
    );
  END IF;

  RETURN jsonb_build_object(
    'counted', false,
    'reason', 'already_viewed_today',
    'views_count', COALESCE(v_listing.views_count, 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_listing_view(TEXT, TEXT) TO authenticated, anon;
