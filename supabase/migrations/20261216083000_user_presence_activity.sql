-- ============================================================================
-- NIA Social Commerce Marketplace - User Presence & Activity Status
-- ============================================================================

ALTER TABLE public.sellers
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS show_online_status BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_sellers_last_seen_at
  ON public.sellers (last_seen_at DESC);

CREATE OR REPLACE FUNCTION public.touch_seller_presence(
  p_seller_id TEXT,
  p_show_online_status BOOLEAN DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.sellers
  SET
    last_seen_at = NOW(),
    show_online_status = COALESCE(p_show_online_status, show_online_status),
    updated_at = NOW()
  WHERE id::text = p_seller_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.touch_seller_presence(TEXT, BOOLEAN) TO anon, authenticated;
