-- ============================================================================
-- NIA Social Commerce Marketplace - Whatnot-Style Live Auctions & Flash Drops
-- ============================================================================
-- Adds:
--   1. public.live_auctions (both 'auction' and 'buy_now' modes per live stream)
--   2. public.live_auction_bids (atomic bid ledger)
--   3. 'bid' kind on public.live_comments
--   4. Atomic SECURITY DEFINER RPCs:
--        - place_live_bid (row-locked + Extended +5s Anti-Snipe)
--        - finalize_live_auction (idempotent winner lock + buyer_leads order)
--        - purchase_live_buy_now (atomic stock decrement + buyer_leads order)
--        - update_live_order_fulfillment (winner Pickup/Delivery confirmation)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.live_auctions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  host_seller_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'auction' CHECK (mode IN ('auction', 'buy_now')),
  listing_id TEXT,
  title TEXT NOT NULL,
  image_url TEXT,
  category TEXT,
  starting_price_tzs BIGINT NOT NULL CHECK (starting_price_tzs >= 0),
  current_price_tzs BIGINT NOT NULL CHECK (current_price_tzs >= 0),
  min_increment_tzs BIGINT NOT NULL DEFAULT 1000 CHECK (min_increment_tzs >= 100),
  duration_sec INTEGER NOT NULL DEFAULT 30 CHECK (duration_sec BETWEEN 10 AND 600),
  anti_snipe_sec INTEGER NOT NULL DEFAULT 5 CHECK (anti_snipe_sec BETWEEN 0 AND 30),
  quantity_total INTEGER NOT NULL DEFAULT 1 CHECK (quantity_total >= 1),
  quantity_remaining INTEGER NOT NULL DEFAULT 1 CHECK (quantity_remaining >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'unsold', 'cancelled')),
  highest_bidder_id TEXT,
  highest_bidder_name TEXT,
  highest_bidder_avatar TEXT,
  highest_bidder_phone TEXT,
  bids_count INTEGER NOT NULL DEFAULT 0,
  winning_order_id TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.live_auction_bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id UUID NOT NULL REFERENCES public.live_auctions(id) ON DELETE CASCADE,
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  bidder_id TEXT NOT NULL,
  bidder_name TEXT NOT NULL,
  bidder_avatar TEXT,
  bidder_phone TEXT,
  amount_tzs BIGINT NOT NULL CHECK (amount_tzs > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_auctions_stream_status
  ON public.live_auctions (stream_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_live_auction_bids_auction_amount
  ON public.live_auction_bids (auction_id, amount_tzs DESC, created_at ASC);

-- Allow 'bid' messages in live_comments
DO $$
BEGIN
  IF to_regclass('public.live_comments') IS NOT NULL THEN
    ALTER TABLE public.live_comments DROP CONSTRAINT IF EXISTS live_comments_kind_check;
    ALTER TABLE public.live_comments
      ADD CONSTRAINT live_comments_kind_check
      CHECK (kind IN ('chat', 'join', 'like', 'order', 'bid'));
  END IF;
END $$;

-- Realtime replication
ALTER TABLE public.live_auctions REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'live_auctions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_auctions;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'live_auction_bids'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_auction_bids;
  END IF;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;

-- Row Level Security
ALTER TABLE public.live_auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_auction_bids ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS "live_auctions_select_authenticated" ON public.live_auctions;
  CREATE POLICY "live_auctions_select_authenticated"
    ON public.live_auctions
    FOR SELECT
    TO authenticated
    USING (true);

  DROP POLICY IF EXISTS "live_auctions_insert_host" ON public.live_auctions;
  CREATE POLICY "live_auctions_insert_host"
    ON public.live_auctions
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid()::text = host_seller_id::text);

  DROP POLICY IF EXISTS "live_auctions_update_host" ON public.live_auctions;
  CREATE POLICY "live_auctions_update_host"
    ON public.live_auctions
    FOR UPDATE
    TO authenticated
    USING (auth.uid()::text = host_seller_id::text)
    WITH CHECK (auth.uid()::text = host_seller_id::text);

  DROP POLICY IF EXISTS "live_auctions_delete_host" ON public.live_auctions;
  CREATE POLICY "live_auctions_delete_host"
    ON public.live_auctions
    FOR DELETE
    TO authenticated
    USING (auth.uid()::text = host_seller_id::text);

  DROP POLICY IF EXISTS "live_auction_bids_select_authenticated" ON public.live_auction_bids;
  CREATE POLICY "live_auction_bids_select_authenticated"
    ON public.live_auction_bids
    FOR SELECT
    TO authenticated
    USING (true);
END $$;

-- ----------------------------------------------------------------------------
-- RPC 1: place_live_bid (atomic row lock + Extended +5s Anti-Snipe)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.place_live_bid(
  p_auction_id UUID,
  p_amount_tzs BIGINT,
  p_bidder_name TEXT,
  p_bidder_avatar TEXT DEFAULT NULL,
  p_bidder_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_auction public.live_auctions%ROWTYPE;
  v_min_required BIGINT;
  v_new_ends_at TIMESTAMPTZ;
  v_extended BOOLEAN := FALSE;
  v_safe_name TEXT;
  v_safe_phone TEXT;
BEGIN
  v_uid := auth.uid()::text;
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'unauthorized', 'error', 'Please sign in to bid.');
  END IF;

  SELECT *
  INTO v_auction
  FROM public.live_auctions
  WHERE id = p_auction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Auction not found.');
  END IF;

  IF v_auction.mode <> 'auction' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'wrong_mode', 'error', 'This item is Buy It Now.');
  END IF;

  IF v_auction.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ended', 'error', 'This auction has ended.');
  END IF;

  IF v_auction.host_seller_id = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'code', 'self_bid', 'error', 'Hosts cannot bid on their own auction.');
  END IF;

  IF v_auction.ends_at IS NOT NULL AND v_now >= v_auction.ends_at THEN
    RETURN jsonb_build_object('ok', false, 'code', 'expired', 'error', 'Time is up for this auction.');
  END IF;

  v_min_required := CASE
    WHEN COALESCE(v_auction.bids_count, 0) = 0 THEN v_auction.starting_price_tzs
    ELSE v_auction.current_price_tzs + v_auction.min_increment_tzs
  END;

  IF p_amount_tzs IS NULL OR p_amount_tzs < v_min_required THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'outbid',
      'error', 'Someone just bid higher. Try the new minimum bid.',
      'min_required_tzs', v_min_required,
      'current_price_tzs', v_auction.current_price_tzs,
      'server_now', v_now
    );
  END IF;

  v_safe_name := COALESCE(NULLIF(left(trim(p_bidder_name), 60), ''), 'Nia Buyer');
  v_safe_phone := NULLIF(left(trim(COALESCE(p_bidder_phone, '')), 40), '');

  v_new_ends_at := v_auction.ends_at;
  IF COALESCE(v_auction.anti_snipe_sec, 0) > 0
     AND v_auction.ends_at IS NOT NULL
     AND (v_auction.ends_at - v_now) < make_interval(secs => v_auction.anti_snipe_sec) THEN
    v_new_ends_at := v_now + make_interval(secs => v_auction.anti_snipe_sec);
    v_extended := TRUE;
  END IF;

  INSERT INTO public.live_auction_bids (
    auction_id,
    stream_id,
    bidder_id,
    bidder_name,
    bidder_avatar,
    bidder_phone,
    amount_tzs
  ) VALUES (
    v_auction.id,
    v_auction.stream_id,
    v_uid,
    v_safe_name,
    NULLIF(trim(COALESCE(p_bidder_avatar, '')), ''),
    v_safe_phone,
    p_amount_tzs
  );

  UPDATE public.live_auctions
  SET
    current_price_tzs = p_amount_tzs,
    highest_bidder_id = v_uid,
    highest_bidder_name = v_safe_name,
    highest_bidder_avatar = NULLIF(trim(COALESCE(p_bidder_avatar, '')), ''),
    highest_bidder_phone = COALESCE(v_safe_phone, highest_bidder_phone),
    bids_count = COALESCE(bids_count, 0) + 1,
    ends_at = v_new_ends_at,
    updated_at = v_now
  WHERE id = v_auction.id;

  INSERT INTO public.live_comments (
    stream_id,
    sender_id,
    sender_name,
    sender_avatar,
    sender_verified,
    kind,
    message
  ) VALUES (
    v_auction.stream_id,
    v_uid,
    v_safe_name,
    NULLIF(trim(COALESCE(p_bidder_avatar, '')), ''),
    false,
    'bid',
    'bid TZS ' || to_char(p_amount_tzs, 'FM999,999,999,999')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'amount_tzs', p_amount_tzs,
    'ends_at', v_new_ends_at,
    'extended', v_extended,
    'bids_count', COALESCE(v_auction.bids_count, 0) + 1,
    'server_now', v_now
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: finalize_live_auction (idempotent winner lock + buyer_leads order)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_live_auction(
  p_auction_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_auction public.live_auctions%ROWTYPE;
  v_order_id TEXT;
  v_order_rec public.buyer_leads;
  v_order_json JSONB;
BEGIN
  v_uid := auth.uid()::text;
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Unauthorized');
  END IF;

  SELECT *
  INTO v_auction
  FROM public.live_auctions
  WHERE id = p_auction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Auction not found.');
  END IF;

  IF v_auction.status <> 'active' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_finalized', true,
      'status', v_auction.status,
      'winning_order_id', v_auction.winning_order_id,
      'highest_bidder_id', v_auction.highest_bidder_id,
      'highest_bidder_name', v_auction.highest_bidder_name,
      'current_price_tzs', v_auction.current_price_tzs
    );
  END IF;

  IF v_auction.host_seller_id <> v_uid
     AND (v_auction.ends_at IS NULL OR v_now < v_auction.ends_at - INTERVAL '1 second') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'too_early', 'error', 'Auction is still running.');
  END IF;

  IF COALESCE(v_auction.bids_count, 0) > 0 AND v_auction.highest_bidder_id IS NOT NULL THEN
    BEGIN
      v_order_json := jsonb_build_object(
        'buyer_id', v_auction.highest_bidder_id,
        'buyer_phone', COALESCE(NULLIF(v_auction.highest_bidder_phone, ''), 'Pending'),
        'item_requested', v_auction.title,
        'category', COALESCE(NULLIF(v_auction.category, ''), 'general'),
        'budget_tzs', v_auction.current_price_tzs,
        'location', 'Pickup (Live Auction)',
        'status', 'direct_order',
        'order_status', 'pending',
        'source', 'live-auction',
        'seller_id', v_auction.host_seller_id,
        'matched_listing_id', NULLIF(v_auction.listing_id, ''),
        'matched_at', v_now,
        'claimed_count', 1,
        'max_claims', 1,
        'claimed_seller_ids', jsonb_build_array(v_auction.host_seller_id),
        'notes', 'Qty: 1 | Live Auction Winner | Buyer: ' || COALESCE(v_auction.highest_bidder_name, 'Buyer'),
        'created_at', v_now,
        'updated_at', v_now,
        'assigned_at', v_now
      );

      v_order_rec := jsonb_populate_record(NULL::public.buyer_leads, v_order_json);

      INSERT INTO public.buyer_leads (
        buyer_id,
        buyer_phone,
        item_requested,
        category,
        budget_tzs,
        location,
        status,
        order_status,
        source,
        seller_id,
        matched_listing_id,
        matched_at,
        claimed_count,
        max_claims,
        claimed_seller_ids,
        notes,
        created_at,
        updated_at,
        assigned_at
      ) VALUES (
        v_order_rec.buyer_id,
        v_order_rec.buyer_phone,
        v_order_rec.item_requested,
        v_order_rec.category,
        v_order_rec.budget_tzs,
        v_order_rec.location,
        v_order_rec.status,
        v_order_rec.order_status,
        v_order_rec.source,
        v_order_rec.seller_id,
        v_order_rec.matched_listing_id,
        v_order_rec.matched_at,
        v_order_rec.claimed_count,
        v_order_rec.max_claims,
        v_order_rec.claimed_seller_ids,
        v_order_rec.notes,
        v_order_rec.created_at,
        v_order_rec.updated_at,
        v_order_rec.assigned_at
      )
      RETURNING id::text INTO v_order_id;
    EXCEPTION WHEN OTHERS THEN
      v_order_id := NULL;
    END;

    UPDATE public.live_auctions
    SET
      status = 'sold',
      quantity_remaining = 0,
      winning_order_id = v_order_id,
      ended_at = v_now,
      updated_at = v_now
    WHERE id = v_auction.id;

    INSERT INTO public.live_comments (
      stream_id,
      sender_id,
      sender_name,
      sender_avatar,
      sender_verified,
      kind,
      message
    ) VALUES (
      v_auction.stream_id,
      v_auction.highest_bidder_id,
      COALESCE(v_auction.highest_bidder_name, 'Buyer'),
      v_auction.highest_bidder_avatar,
      false,
      'order',
      'WON ' || left(v_auction.title, 40) || ' for TZS ' || to_char(v_auction.current_price_tzs, 'FM999,999,999,999')
    );

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'sold',
      'winning_order_id', v_order_id,
      'highest_bidder_id', v_auction.highest_bidder_id,
      'highest_bidder_name', v_auction.highest_bidder_name,
      'current_price_tzs', v_auction.current_price_tzs
    );
  ELSE
    UPDATE public.live_auctions
    SET
      status = 'unsold',
      ended_at = v_now,
      updated_at = v_now
    WHERE id = v_auction.id;

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'unsold',
      'winning_order_id', NULL,
      'highest_bidder_id', NULL,
      'highest_bidder_name', NULL,
      'current_price_tzs', v_auction.current_price_tzs
    );
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: purchase_live_buy_now (atomic stock decrement + buyer_leads order)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purchase_live_buy_now(
  p_auction_id UUID,
  p_quantity INTEGER,
  p_fulfillment TEXT,
  p_buyer_name TEXT,
  p_buyer_phone TEXT,
  p_location TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_auction public.live_auctions%ROWTYPE;
  v_qty INTEGER := GREATEST(1, COALESCE(p_quantity, 1));
  v_total BIGINT;
  v_remaining INTEGER;
  v_safe_name TEXT;
  v_safe_phone TEXT;
  v_safe_fulfillment TEXT;
  v_resolved_loc TEXT;
  v_order_id TEXT;
  v_order_rec public.buyer_leads;
  v_order_json JSONB;
BEGIN
  v_uid := auth.uid()::text;
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Please sign in to buy.');
  END IF;

  v_safe_phone := NULLIF(left(trim(COALESCE(p_buyer_phone, '')), 40), '');
  IF v_safe_phone IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Phone number is required.');
  END IF;

  SELECT *
  INTO v_auction
  FROM public.live_auctions
  WHERE id = p_auction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Item not found.');
  END IF;

  IF v_auction.mode <> 'buy_now' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'This item is a live auction.');
  END IF;

  IF v_auction.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'This item is sold out.');
  END IF;

  IF v_auction.host_seller_id = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Hosts cannot buy their own item.');
  END IF;

  IF v_auction.quantity_remaining < v_qty THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Only ' || v_auction.quantity_remaining || ' left in stock.',
      'quantity_remaining', v_auction.quantity_remaining
    );
  END IF;

  v_safe_name := COALESCE(NULLIF(left(trim(p_buyer_name), 60), ''), 'Nia Buyer');
  v_safe_fulfillment := CASE WHEN lower(COALESCE(p_fulfillment, 'pickup')) = 'delivery' THEN 'Delivery' ELSE 'Pickup' END;
  v_resolved_loc := COALESCE(NULLIF(left(trim(COALESCE(p_location, '')), 120), ''), v_safe_fulfillment);
  v_total := v_auction.current_price_tzs * v_qty;
  v_remaining := v_auction.quantity_remaining - v_qty;

  v_order_json := jsonb_build_object(
    'buyer_id', v_uid,
    'buyer_phone', v_safe_phone,
    'item_requested', v_auction.title,
    'category', COALESCE(NULLIF(v_auction.category, ''), 'general'),
    'budget_tzs', v_total,
    'location', v_resolved_loc,
    'status', 'direct_order',
    'order_status', 'pending',
    'source', 'live-buy-now',
    'seller_id', v_auction.host_seller_id,
    'matched_listing_id', NULLIF(v_auction.listing_id, ''),
    'matched_at', v_now,
    'claimed_count', 1,
    'max_claims', 1,
    'claimed_seller_ids', jsonb_build_array(v_auction.host_seller_id),
    'notes',
      'Qty: ' || v_qty ||
      ' | Fulfillment: ' || v_safe_fulfillment ||
      ' | Buyer: ' || v_safe_name ||
      ' | Live Buy Now' ||
      CASE WHEN NULLIF(trim(COALESCE(p_notes, '')), '') IS NOT NULL THEN ' | Notes: ' || left(trim(p_notes), 200) ELSE '' END,
    'created_at', v_now,
    'updated_at', v_now,
    'assigned_at', v_now
  );

  v_order_rec := jsonb_populate_record(NULL::public.buyer_leads, v_order_json);

  INSERT INTO public.buyer_leads (
    buyer_id,
    buyer_phone,
    item_requested,
    category,
    budget_tzs,
    location,
    status,
    order_status,
    source,
    seller_id,
    matched_listing_id,
    matched_at,
    claimed_count,
    max_claims,
    claimed_seller_ids,
    notes,
    created_at,
    updated_at,
    assigned_at
  ) VALUES (
    v_order_rec.buyer_id,
    v_order_rec.buyer_phone,
    v_order_rec.item_requested,
    v_order_rec.category,
    v_order_rec.budget_tzs,
    v_order_rec.location,
    v_order_rec.status,
    v_order_rec.order_status,
    v_order_rec.source,
    v_order_rec.seller_id,
    v_order_rec.matched_listing_id,
    v_order_rec.matched_at,
    v_order_rec.claimed_count,
    v_order_rec.max_claims,
    v_order_rec.claimed_seller_ids,
    v_order_rec.notes,
    v_order_rec.created_at,
    v_order_rec.updated_at,
    v_order_rec.assigned_at
  )
  RETURNING id::text INTO v_order_id;

  UPDATE public.live_auctions
  SET
    quantity_remaining = v_remaining,
    status = CASE WHEN v_remaining <= 0 THEN 'sold' ELSE 'active' END,
    winning_order_id = v_order_id,
    highest_bidder_id = v_uid,
    highest_bidder_name = v_safe_name,
    ended_at = CASE WHEN v_remaining <= 0 THEN v_now ELSE NULL END,
    updated_at = v_now
  WHERE id = v_auction.id;

  INSERT INTO public.live_comments (
    stream_id,
    sender_id,
    sender_name,
    sender_avatar,
    sender_verified,
    kind,
    message
  ) VALUES (
    v_auction.stream_id,
    v_uid,
    v_safe_name,
    NULL,
    false,
    'order',
    'bought ' || CASE WHEN v_qty > 1 THEN v_qty || 'x ' ELSE '' END || left(v_auction.title, 36) || ' · TZS ' || to_char(v_total, 'FM999,999,999,999')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', v_order_id,
    'total_tzs', v_total,
    'quantity_remaining', v_remaining
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: update_live_order_fulfillment (winner confirms Pickup / Delivery)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_live_order_fulfillment(
  p_order_id TEXT,
  p_fulfillment TEXT,
  p_location TEXT,
  p_buyer_phone TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT;
  v_safe_fulfillment TEXT;
  v_safe_phone TEXT;
  v_safe_loc TEXT;
  v_updated INTEGER;
BEGIN
  v_uid := auth.uid()::text;
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Unauthorized');
  END IF;

  v_safe_phone := NULLIF(left(trim(COALESCE(p_buyer_phone, '')), 40), '');
  IF v_safe_phone IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Phone number is required.');
  END IF;

  v_safe_fulfillment := CASE WHEN lower(COALESCE(p_fulfillment, 'pickup')) = 'delivery' THEN 'Delivery' ELSE 'Pickup' END;
  v_safe_loc := COALESCE(NULLIF(left(trim(COALESCE(p_location, '')), 120), ''), v_safe_fulfillment);

  UPDATE public.buyer_leads
  SET
    buyer_phone = v_safe_phone,
    location = v_safe_loc,
    notes = 'Qty: 1 | Live Auction Winner | Fulfillment: ' || v_safe_fulfillment ||
      CASE WHEN NULLIF(trim(COALESCE(p_notes, '')), '') IS NOT NULL THEN ' | Notes: ' || left(trim(p_notes), 200) ELSE '' END,
    updated_at = NOW()
  WHERE id::text = p_order_id
    AND buyer_id::text = v_uid;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order not found or not authorized.');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.place_live_bid(UUID, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_live_auction(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purchase_live_buy_now(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_live_order_fulfillment(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.place_live_bid(UUID, BIGINT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_live_auction(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_live_buy_now(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_live_order_fulfillment(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
