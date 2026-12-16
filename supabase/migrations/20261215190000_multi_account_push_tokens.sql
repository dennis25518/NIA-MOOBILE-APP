-- Allow up to 5 signed-in accounts on the same phone to share one Expo push token
-- so notifications and incoming NIA calls reach all active device accounts (Option B).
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

GRANT EXECUTE ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
