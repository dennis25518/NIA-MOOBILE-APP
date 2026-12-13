# NIA Mobile — Operations & Release Runbook

Your daily copy-paste clipboard for building, publishing to Google Play, shipping instant OTA updates, and running database migrations.

- **App Package / Bundle ID:** `com.nia.marketplace`
- **Expo Project:** `@isdorydennis/nia` (`fd47690c-c299-42a3-969a-da07811e975d`)
- **Supabase Project:** `eoifowuzoskxbsjejqek`
- **R2 Video Bucket:** `nia-videos`

---

## 1. Typecheck & Local Verification

Run after every code change before building or pushing an update:

```powershell
# TypeScript strict check (must exit 0)
npx tsc --noEmit

# Verify local native modules autolink cleanly (e.g., nia-video-trimmer)
npx expo-modules-autolinking search -p android

# Start Metro dev server
npx expo start
```

---

## 2. Native Builds (Preview APK & Play Store Production AAB)

Build profiles live in [`eas.json`](../eas.json). Each build binds to a matching EAS Update `channel`.

```powershell
# Internal test APK (shares channel: "preview")
npx eas build --platform android --profile preview

# Google Play Store production .aab (channel: "production", auto-increments versionCode)
npx eas build --platform android --profile production

# Auto-submit latest Play Store .aab once Google Play service account JSON is linked
npx eas submit --platform android --profile production
```

---

## 3. Instant Live Updates (EAS Update / OTA)

Push JavaScript, UI, layout, and Supabase logic changes live in 1–2 minutes without Play Store review.

```powershell
# 1. Push & verify on internal preview APK first
npm run update:preview -- --message "Describe your fix here"

# 2. Push live to Google Play production installs
npm run update:production -- --message "Describe your fix here"

# 3. Inspect recent updates or roll back if needed
npx eas update:list --branch production
npx eas update:rollback --channel production
```

### When Can I Use OTA vs. When Must I Rebuild `.aab`?

| Safe for Instant OTA (`npm run update:production`) | Requires Play Store `.aab` Rebuild (`eas build`) |
|---|---|
| UI, styles, copy, and screen layout changes | Adding, removing, or upgrading native packages |
| TypeScript bug fixes, feed logic, and new JS screens | Editing `modules/nia-video-trimmer/` native Kotlin/Swift |
| New Supabase RPC calls or local JS assets | Changing Android permissions, icons, splash, or `app.json` plugins |
| Performance/caching tweaks in `lib/` or `components/` | Upgrading the Expo SDK (`expo`, `react-native`) |

> **Rule of thumb:** Whenever you rebuild a Play Store `.aab` for native changes, bump `"version"` in [`app.json`](../app.json) (e.g., `"1.0.0"` → `"1.1.0"`) because `runtimeVersion.policy` is `"appVersion"`.

---

## 4. Supabase SQL Migrations & Data Backfills

Run SQL files in **Supabase Dashboard → SQL Editor** in this order when setting up or syncing the database:

1. [`supabase/sql/feed_optimization_indexes.sql`](../supabase/sql/feed_optimization_indexes.sql) — Feed, category, seller, and boost query indexes.
2. [`supabase/sql/video_media_support.sql`](../supabase/sql/video_media_support.sql) — Adds `media_type`, `video_url`, `thumbnail_url` + video feed index.
3. [`supabase/sql/listing_view_dedup.sql`](../supabase/sql/listing_view_dedup.sql) — `listing_views` table + `record_listing_view` anti-farming RPC.
4. [`supabase/sql/seller_profile_fields.sql`](../supabase/sql/seller_profile_fields.sql) — Adds `bio` and `category` columns to `public.sellers`.
5. [`supabase/sql/listing_media_aspect_ratio.sql`](../supabase/sql/listing_media_aspect_ratio.sql) — Adds `media_aspect_ratio` column + `backfill_listing_media_ratio` RPC.
6. [`supabase/sql/push_notifications.sql`](../supabase/sql/push_notifications.sql) — Creates `user_push_tokens` & `notifications` tables + push token/read RPCs.

### One-Shot Aspect-Ratio Backfill for Older Posts

Run from repo root after applying `listing_media_aspect_ratio.sql`:

```powershell
# Preview computed ratios without writing to Supabase
node scripts/backfill-media-ratios.mjs --dry-run

# Backfill existing listings missing media_aspect_ratio
node scripts/backfill-media-ratios.mjs
```

---

## 5. Supabase Edge Functions & Secrets

```powershell
# Deploy Edge Functions
supabase functions deploy seller-otp-auth --no-verify-jwt
supabase functions deploy abliner-initiate-deposit
supabase functions deploy abliner-webhook --no-verify-jwt
supabase functions deploy r2-presign-upload
supabase functions deploy send-push-notification --no-verify-jwt
```

Required **Supabase Edge Function Secrets** (never store actual secret values in `.env` or Git):
- SMS Auth: `NEXTSMS_API_TOKEN`, `NEXTSMS_SENDER_ID`
- Mobile Money: `ABLINER_API_KEY`, `ABLINER_WEBHOOK_SECRET`
- Cloudflare R2 Video Uploads: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`
