-- ============================================================================
-- NIA Social Commerce Marketplace - Phase 1 Security & RLS Lockdown
-- ============================================================================
-- Fixes critical launch-audit security gaps:
--   1. voice_calls: removes open anon/public SELECT/INSERT/UPDATE (`USING (true)`),
--      restricting all access strictly to call participants (caller_id / callee_id).
--   2. buyer_leads: restricts SELECT/INSERT/UPDATE to the buyer or seller only.
--   3. live_streams / live_comments / live_guests / live_viewers: removes open
--      anon writes and enforces host / sender / guest ownership via auth.uid().
--   4. SECURITY DEFINER RPCs: revokes anon execution on live/presence/push RPCs
--      and verifies auth.uid() matches caller identity where applicable.
--   5. Core PII / system tables: locks app_settings (contains active OTP codes)
--      to service_role only; locks notifications, user_push_tokens, seller_blocks,
--      seller_follows, seller_reviews, payment_orders, wallet_transactions,
--      reports, and listing_reports with explicit RLS policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: drop every existing RLS policy on a table cleanly so old permissive
-- dashboard or migration policies cannot leave backdoors open.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._nia_drop_all_policies(p_table REGCLASS)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname, schemaname, tablename
    FROM pg_policies
    WHERE (schemaname || '.' || tablename)::regclass = p_table
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      pol.policyname,
      pol.schemaname,
      pol.tablename
    );
  END LOOP;
END;
$$;

-- ============================================================================
-- 1. voice_calls (CRITICAL: stop PII/phone leakage & call hijacking)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.voice_calls') IS NOT NULL THEN
    ALTER TABLE public.voice_calls ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.voice_calls');

    CREATE POLICY "voice_calls_select_participant"
      ON public.voice_calls
      FOR SELECT
      TO authenticated
      USING (auth.uid()::text IN (caller_id::text, callee_id::text));

    CREATE POLICY "voice_calls_insert_caller"
      ON public.voice_calls
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = caller_id::text);

    CREATE POLICY "voice_calls_update_participant"
      ON public.voice_calls
      FOR UPDATE
      TO authenticated
      USING (auth.uid()::text IN (caller_id::text, callee_id::text))
      WITH CHECK (auth.uid()::text IN (caller_id::text, callee_id::text));
  END IF;
END $$;

-- ============================================================================
-- 2. buyer_leads (Orders & Inquiries — restrict to buyer + seller only)
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.buyer_leads') IS NOT NULL THEN
    ALTER TABLE public.buyer_leads ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.buyer_leads');

    CREATE POLICY "buyer_leads_select_parties"
      ON public.buyer_leads
      FOR SELECT
      TO authenticated
      USING (
        auth.uid()::text = buyer_id::text
        OR auth.uid()::text = seller_id::text
      );

    CREATE POLICY "buyer_leads_insert_buyer"
      ON public.buyer_leads
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = buyer_id::text);

    CREATE POLICY "buyer_leads_update_parties"
      ON public.buyer_leads
      FOR UPDATE
      TO authenticated
      USING (
        auth.uid()::text = seller_id::text
        OR auth.uid()::text = buyer_id::text
      )
      WITH CHECK (
        auth.uid()::text = seller_id::text
        OR auth.uid()::text = buyer_id::text
      );
  END IF;
END $$;

-- ============================================================================
-- 3. live_streams, live_comments, live_guests, live_viewers
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.live_streams') IS NOT NULL THEN
    ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.live_streams');

    CREATE POLICY "live_streams_select_authenticated"
      ON public.live_streams
      FOR SELECT
      TO authenticated
      USING (true);

    CREATE POLICY "live_streams_insert_host"
      ON public.live_streams
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = host_seller_id::text);

    CREATE POLICY "live_streams_update_host"
      ON public.live_streams
      FOR UPDATE
      TO authenticated
      USING (auth.uid()::text = host_seller_id::text)
      WITH CHECK (auth.uid()::text = host_seller_id::text);

    CREATE POLICY "live_streams_delete_host"
      ON public.live_streams
      FOR DELETE
      TO authenticated
      USING (auth.uid()::text = host_seller_id::text);
  END IF;

  IF to_regclass('public.live_comments') IS NOT NULL THEN
    ALTER TABLE public.live_comments ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.live_comments');

    CREATE POLICY "live_comments_select_authenticated"
      ON public.live_comments
      FOR SELECT
      TO authenticated
      USING (true);

    CREATE POLICY "live_comments_insert_sender"
      ON public.live_comments
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = sender_id::text);
  END IF;

  IF to_regclass('public.live_guests') IS NOT NULL THEN
    ALTER TABLE public.live_guests ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.live_guests');

    CREATE POLICY "live_guests_select_authenticated"
      ON public.live_guests
      FOR SELECT
      TO authenticated
      USING (true);

    CREATE POLICY "live_guests_insert_guest_or_host"
      ON public.live_guests
      FOR INSERT
      TO authenticated
      WITH CHECK (
        (auth.uid()::text = guest_seller_id::text AND status = 'requested')
        OR EXISTS (
          SELECT 1 FROM public.live_streams s
          WHERE s.id = stream_id
            AND s.host_seller_id::text = auth.uid()::text
        )
      );

    CREATE POLICY "live_guests_update_guest_or_host"
      ON public.live_guests
      FOR UPDATE
      TO authenticated
      USING (
        auth.uid()::text = guest_seller_id::text
        OR EXISTS (
          SELECT 1 FROM public.live_streams s
          WHERE s.id = stream_id
            AND s.host_seller_id::text = auth.uid()::text
        )
      )
      WITH CHECK (
        auth.uid()::text = guest_seller_id::text
        OR EXISTS (
          SELECT 1 FROM public.live_streams s
          WHERE s.id = stream_id
            AND s.host_seller_id::text = auth.uid()::text
        )
      );

    CREATE POLICY "live_guests_delete_guest_or_host"
      ON public.live_guests
      FOR DELETE
      TO authenticated
      USING (
        auth.uid()::text = guest_seller_id::text
        OR EXISTS (
          SELECT 1 FROM public.live_streams s
          WHERE s.id = stream_id
            AND s.host_seller_id::text = auth.uid()::text
        )
      );

    -- Prevent guests from self-promoting to status='active' without host approval/invite
    CREATE OR REPLACE FUNCTION public.enforce_live_guest_transition()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $tg$
    DECLARE
      v_host_id TEXT;
      v_uid TEXT := auth.uid()::text;
    BEGIN
      IF v_uid IS NULL OR current_setting('role', true) = 'service_role' THEN
        RETURN NEW;
      END IF;

      SELECT s.host_seller_id::text INTO v_host_id
      FROM public.live_streams s
      WHERE s.id = NEW.stream_id;

      IF v_host_id = v_uid THEN
        RETURN NEW;
      END IF;

      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'requested' THEN
          RAISE EXCEPTION 'Only stream host can set initial co-host status to %', NEW.status;
        END IF;
        RETURN NEW;
      END IF;

      IF NEW.status = 'active' AND OLD.status NOT IN ('invited', 'active') THEN
        RAISE EXCEPTION 'Co-host activation requires host approval or invitation';
      END IF;

      IF NEW.status = 'invited' AND OLD.status <> 'invited' THEN
        RAISE EXCEPTION 'Only stream host can invite co-hosts';
      END IF;

      RETURN NEW;
    END;
    $tg$;

    DROP TRIGGER IF EXISTS trg_enforce_live_guest_transition ON public.live_guests;
    CREATE TRIGGER trg_enforce_live_guest_transition
      BEFORE INSERT OR UPDATE ON public.live_guests
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_live_guest_transition();
  END IF;

  IF to_regclass('public.live_viewers') IS NOT NULL THEN
    ALTER TABLE public.live_viewers ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.live_viewers');

    CREATE POLICY "live_viewers_select_viewer_or_host"
      ON public.live_viewers
      FOR SELECT
      TO authenticated
      USING (
        auth.uid()::text = viewer_seller_id::text
        OR EXISTS (
          SELECT 1 FROM public.live_streams s
          WHERE s.id = stream_id
            AND s.host_seller_id::text = auth.uid()::text
        )
      );

    CREATE POLICY "live_viewers_insert_self"
      ON public.live_viewers
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = viewer_seller_id::text);

    CREATE POLICY "live_viewers_update_self"
      ON public.live_viewers
      FOR UPDATE
      TO authenticated
      USING (auth.uid()::text = viewer_seller_id::text)
      WITH CHECK (auth.uid()::text = viewer_seller_id::text);
  END IF;
END $$;

-- ============================================================================
-- 4. Lock app_settings (stores OTP secrets) to service_role ONLY
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.app_settings');
    REVOKE ALL ON TABLE public.app_settings FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- ============================================================================
-- 5. Notifications, Push Tokens, Social Graph & Financial History
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.notifications');

    CREATE POLICY "notifications_select_recipient"
      ON public.notifications
      FOR SELECT
      TO authenticated
      USING (auth.uid()::text = recipient_id::text);

    CREATE POLICY "notifications_update_recipient"
      ON public.notifications
      FOR UPDATE
      TO authenticated
      USING (auth.uid()::text = recipient_id::text)
      WITH CHECK (auth.uid()::text = recipient_id::text);

    CREATE POLICY "notifications_delete_recipient"
      ON public.notifications
      FOR DELETE
      TO authenticated
      USING (auth.uid()::text = recipient_id::text);
  END IF;

  IF to_regclass('public.user_push_tokens') IS NOT NULL THEN
    ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.user_push_tokens');

    CREATE POLICY "user_push_tokens_owner_all"
      ON public.user_push_tokens
      FOR ALL
      TO authenticated
      USING (auth.uid()::text = seller_id::text)
      WITH CHECK (auth.uid()::text = seller_id::text);
  END IF;

  IF to_regclass('public.seller_blocks') IS NOT NULL THEN
    ALTER TABLE public.seller_blocks ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.seller_blocks');

    CREATE POLICY "seller_blocks_select_parties"
      ON public.seller_blocks
      FOR SELECT
      TO authenticated
      USING (
        auth.uid()::text = blocker_id::text
        OR auth.uid()::text = blocked_id::text
      );

    CREATE POLICY "seller_blocks_insert_blocker"
      ON public.seller_blocks
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = blocker_id::text);

    CREATE POLICY "seller_blocks_delete_blocker"
      ON public.seller_blocks
      FOR DELETE
      TO authenticated
      USING (auth.uid()::text = blocker_id::text);
  END IF;

  IF to_regclass('public.seller_follows') IS NOT NULL THEN
    ALTER TABLE public.seller_follows ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.seller_follows');

    CREATE POLICY "seller_follows_select_authenticated"
      ON public.seller_follows
      FOR SELECT
      TO authenticated
      USING (true);

    CREATE POLICY "seller_follows_insert_follower"
      ON public.seller_follows
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid()::text = follower_id::text);

    CREATE POLICY "seller_follows_delete_follower"
      ON public.seller_follows
      FOR DELETE
      TO authenticated
      USING (auth.uid()::text = follower_id::text);
  END IF;

  IF to_regclass('public.seller_reviews') IS NOT NULL THEN
    ALTER TABLE public.seller_reviews ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.seller_reviews');

    EXECUTE 'CREATE POLICY "seller_reviews_select_authenticated" ON public.seller_reviews FOR SELECT TO authenticated USING (true)';
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'seller_reviews' AND column_name = 'seller_id'
    ) THEN
      EXECUTE 'CREATE POLICY "seller_reviews_insert_buyer" ON public.seller_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid()::text <> seller_id::text)';
    ELSE
      EXECUTE 'CREATE POLICY "seller_reviews_insert_buyer" ON public.seller_reviews FOR INSERT TO authenticated WITH CHECK (true)';
    END IF;
  END IF;

  IF to_regclass('public.listing_reports') IS NOT NULL THEN
    ALTER TABLE public.listing_reports ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.listing_reports');

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'listing_reports' AND column_name = 'reporter_id'
    ) THEN
      EXECUTE 'CREATE POLICY "listing_reports_insert_authenticated" ON public.listing_reports FOR INSERT TO authenticated WITH CHECK (reporter_id IS NULL OR reporter_id::text = auth.uid()::text)';
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'listing_reports' AND column_name = 'seller_id'
      ) THEN
        EXECUTE 'CREATE POLICY "listing_reports_select_parties" ON public.listing_reports FOR SELECT TO authenticated USING (reporter_id::text = auth.uid()::text OR seller_id::text = auth.uid()::text)';
      ELSE
        EXECUTE 'CREATE POLICY "listing_reports_select_reporter" ON public.listing_reports FOR SELECT TO authenticated USING (reporter_id::text = auth.uid()::text)';
      END IF;
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'listing_reports' AND column_name = 'seller_id'
    ) THEN
      EXECUTE 'CREATE POLICY "listing_reports_insert_authenticated" ON public.listing_reports FOR INSERT TO authenticated WITH CHECK (true)';
      EXECUTE 'CREATE POLICY "listing_reports_select_seller" ON public.listing_reports FOR SELECT TO authenticated USING (seller_id::text = auth.uid()::text)';
    ELSE
      EXECUTE 'CREATE POLICY "listing_reports_insert_authenticated" ON public.listing_reports FOR INSERT TO authenticated WITH CHECK (true)';
    END IF;
  END IF;

  IF to_regclass('public.reports') IS NOT NULL THEN
    ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.reports');

    EXECUTE 'CREATE POLICY "reports_insert_authenticated" ON public.reports FOR INSERT TO authenticated WITH CHECK (true)';
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'seller_id'
    ) THEN
      EXECUTE 'CREATE POLICY "reports_select_seller" ON public.reports FOR SELECT TO authenticated USING (seller_id::text = auth.uid()::text)';
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'reporter_id'
    ) THEN
      EXECUTE 'CREATE POLICY "reports_select_reporter" ON public.reports FOR SELECT TO authenticated USING (reporter_id::text = auth.uid()::text)';
    END IF;
  END IF;

  IF to_regclass('public.payment_orders') IS NOT NULL THEN
    ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.payment_orders');

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'seller_id'
    ) THEN
      EXECUTE 'CREATE POLICY "payment_orders_select_owner" ON public.payment_orders FOR SELECT TO authenticated USING (auth.uid()::text = seller_id::text)';
    END IF;
  END IF;

  IF to_regclass('public.wallet_transactions') IS NOT NULL THEN
    ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
    PERFORM public._nia_drop_all_policies('public.wallet_transactions');

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'wallet_transactions' AND column_name = 'seller_id'
    ) THEN
      EXECUTE 'CREATE POLICY "wallet_transactions_select_owner" ON public.wallet_transactions FOR SELECT TO authenticated USING (auth.uid()::text = seller_id::text)';
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 6. SECURITY DEFINER RPC Hardening (revoke anon + bind caller identity)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.increment_live_viewers(
  p_stream_id UUID,
  p_delta INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.live_streams
  SET
    viewer_count = GREATEST(0, COALESCE(viewer_count, 0) + GREATEST(-1, LEAST(1, COALESCE(p_delta, 0)))),
    peak_viewers = GREATEST(
      COALESCE(peak_viewers, 0),
      GREATEST(0, COALESCE(viewer_count, 0) + GREATEST(-1, LEAST(1, COALESCE(p_delta, 0))))
    ),
    updated_at = NOW()
  WHERE id = p_stream_id
    AND status = 'live';
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_live_likes(
  p_stream_id UUID,
  p_delta INTEGER DEFAULT 1
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.live_streams
  SET
    likes_count = GREATEST(0, COALESCE(likes_count, 0) + GREATEST(1, LEAST(100, COALESCE(p_delta, 1)))),
    updated_at = NOW()
  WHERE id = p_stream_id
    AND status = 'live';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_live_viewer_leave(
  p_stream_id UUID,
  p_viewer_seller_id TEXT,
  p_added_seconds INTEGER DEFAULT 0,
  p_added_likes INTEGER DEFAULT 0
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid()::text <> p_viewer_seller_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.live_viewers
  SET
    watch_seconds = COALESCE(watch_seconds, 0) + GREATEST(0, LEAST(43200, COALESCE(p_added_seconds, 0))),
    likes_sent = COALESCE(likes_sent, 0) + GREATEST(0, LEAST(5000, COALESCE(p_added_likes, 0))),
    left_at = NOW(),
    updated_at = NOW()
  WHERE stream_id = p_stream_id
    AND viewer_seller_id = p_viewer_seller_id;
END;
$$;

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
  IF auth.uid() IS NULL OR auth.uid()::text <> p_seller_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.sellers
  SET
    last_seen_at = NOW(),
    show_online_status = COALESCE(p_show_online_status, show_online_status),
    updated_at = NOW()
  WHERE id::text = p_seller_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_push_token(
  p_seller_id TEXT,
  p_token TEXT,
  p_platform TEXT DEFAULT 'android',
  p_device_name TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF NULLIF(TRIM(COALESCE(p_seller_id, '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_token, '')), '') IS NULL THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.user_push_tokens (
    seller_id,
    expo_push_token,
    platform,
    device_name,
    updated_at
  )
  VALUES (
    TRIM(p_seller_id),
    TRIM(p_token),
    COALESCE(NULLIF(TRIM(p_platform), ''), 'android'),
    p_device_name,
    NOW()
  )
  ON CONFLICT (seller_id, expo_push_token)
  DO UPDATE SET
    platform = EXCLUDED.platform,
    device_name = COALESCE(EXCLUDED.device_name, public.user_push_tokens.device_name),
    updated_at = NOW();

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_live_viewers(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_live_viewers(UUID, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.increment_live_likes(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_live_likes(UUID, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.record_live_viewer_leave(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_live_viewer_leave(UUID, TEXT, INTEGER, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.touch_seller_presence(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_seller_presence(TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Clean up temporary helper so it is not exposed over PostgREST
DROP FUNCTION IF EXISTS public._nia_drop_all_policies(REGCLASS);
