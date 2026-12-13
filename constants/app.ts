/**
 * Core app identity, storage bucket, external URLs, and AsyncStorage keys.
 */
export const APP_IDENTITY = {
  NAME: 'NIA',
  BRAND_NAME: 'NIARAILS',
  PACKAGE_ID: 'com.nia.marketplace',
  STORAGE_BUCKET: 'NIA-ASSETS',
} as const;

export const STORAGE_KEYS = {
  THEME_MODE: '@nia_theme_mode_v1',
  HAS_SEEN_ONBOARDING: '@nia_has_seen_onboarding_v1',
  PERMISSIONS_PROMPTED: '@nia_permissions_prompted_v1',
  FEED_CACHE: '@nia_feed_cache_v1',
  ALGORITHM_PREFIX: '@nia_algorithm_preferences_',
} as const;

export const SUPPORT_LINKS = {
  SUPPORT_EMAIL: 'support@niarails.com',
  WEBSITE: 'https://niarails.com',
} as const;
