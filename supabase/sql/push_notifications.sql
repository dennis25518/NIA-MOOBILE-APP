-- ============================================================================
-- NIA Social Commerce Marketplace - Push Notifications & In-App Inbox
-- ============================================================================
-- Paste into Supabase Dashboard -> SQL Editor:
--   1. public.user_push_tokens (multi-device Expo Push token registry)
--   2. public.notifications (persistent in-app notifications inbox)
--   3. RPCs for registering, unregistering, and marking notifications read
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id TEXT NOT NULL,
  expo_push_token TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'android',
  device_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (seller_id, expo_push_token)
);

CREATE INDEX IF NOT EXISTS idx_user_push_tokens_seller
  ON public.user_push_tokens (seller_id);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id TEXT NOT NULL,
  actor_id TEXT,
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_id, created_at DESC);

ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notifications'
      AND policyname = 'Allow reading notifications inbox'
  ) THEN
    CREATE POLICY "Allow reading notifications inbox"
      ON public.notifications
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;
END $$;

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
  IF NULLIF(TRIM(COALESCE(p_seller_id, '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_token, '')), '') IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Reassign token cleanly if a user signs into another account on the same phone
  DELETE FROM public.user_push_tokens
  WHERE expo_push_token = TRIM(p_token)
    AND seller_id <> TRIM(p_seller_id);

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

CREATE OR REPLACE FUNCTION public.unregister_push_token(
  p_seller_id TEXT,
  p_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NULLIF(TRIM(COALESCE(p_token, '')), '') IS NULL THEN
    RETURN FALSE;
  END IF;

  IF NULLIF(TRIM(COALESCE(p_seller_id, '')), '') IS NOT NULL THEN
    DELETE FROM public.user_push_tokens
    WHERE seller_id = TRIM(p_seller_id)
      AND expo_push_token = TRIM(p_token);
  ELSE
    DELETE FROM public.user_push_tokens
    WHERE expo_push_token = TRIM(p_token);
  END IF;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(
  p_recipient_id TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NULLIF(TRIM(COALESCE(p_recipient_id, '')), '') IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.notifications
  SET is_read = TRUE
  WHERE recipient_id = TRIM(p_recipient_id)
    AND is_read = FALSE;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_push_token(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(TEXT) TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;
