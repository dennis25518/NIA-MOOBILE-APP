-- ============================================================================
-- NIA Social Commerce Marketplace - Listing Media Aspect Ratio & Backfill RPC
-- ============================================================================
-- Paste into Supabase Dashboard -> SQL Editor:
--   1. Adds lightweight numeric media_aspect_ratio (height / width) to listings.
--   2. Exposes backfill_listing_media_ratio RPC so existing & future posts store
--      their exact clamped ratio cleanly.
-- ============================================================================

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS media_aspect_ratio NUMERIC(5,3);

CREATE OR REPLACE FUNCTION public.backfill_listing_media_ratio(
  p_listing_id TEXT,
  p_ratio NUMERIC
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  IF p_listing_id IS NULL OR LENGTH(TRIM(p_listing_id)) = 0 THEN
    RETURN FALSE;
  END IF;

  IF p_ratio IS NULL OR p_ratio < 0.5 OR p_ratio > 2.0 THEN
    RETURN FALSE;
  END IF;

  UPDATE public.listings
  SET
    media_aspect_ratio = COALESCE(media_aspect_ratio, ROUND(p_ratio::numeric, 3)),
    attributes = CASE
      WHEN attributes IS NULL THEN jsonb_build_object('media_aspect_ratio', ROUND(p_ratio::numeric, 3))
      WHEN attributes->>'media_aspect_ratio' IS NULL THEN attributes || jsonb_build_object('media_aspect_ratio', ROUND(p_ratio::numeric, 3))
      ELSE attributes
    END
  WHERE id::text = p_listing_id
    AND (media_aspect_ratio IS NULL OR attributes IS NULL OR attributes->>'media_aspect_ratio' IS NULL);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

GRANT EXECUTE ON FUNCTION public.backfill_listing_media_ratio(TEXT, NUMERIC) TO anon, authenticated;
