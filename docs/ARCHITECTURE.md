# NIA Mobile — System Architecture

High-level technical map of **NIA Mobile** (`com.nia.marketplace`), built with **Expo SDK 58 / React Native 0.88 / TypeScript** using Continuous Native Generation (CNG — no checked-in `android/` or `ios/` folders).

---

## 1. Infrastructure & Services

| Layer | Provider / Tool | Purpose |
|---|---|---|
| Mobile Client | Expo SDK 58 + Expo Router (`app/_layout.tsx`) | Social discovery feed, Reels, Stories, Seller Storefront & Wallet |
| Primary DB & Auth | Supabase (`eoifowuzoskxbsjejqek`) | PostgreSQL + RLS, Phone OTP auth (`seller-otp-auth`), RPCs |
| Photo & KYC Storage (Private / Fallback) | Supabase Storage (`NIA-ASSETS`) | KYC verification selfies (`verification_docs/`) & fallback storage |
| Public Media & Video CDN | Cloudflare R2 (`nia-videos`) | `stories/` (24h auto-expire), `videos/`, `listings/`, `avatars/` (zero egress fees) |
| Serverless Functions | Supabase Edge Functions (Deno) | OTP SMS (`seller-otp-auth`), Mobile Money (`abliner-*`), R2 upload signing (`r2-presign-upload`) |
| Builds & Live OTA | EAS Build + EAS Update | Android APK (`preview`), Play Store AAB (`production`), JS OTA via `expo-updates` |

---

## 2. Core Client Subsystems

### Video Capture, Native Trimming & Upload Pipeline
1. **Capture & Picking:** [`components/listings/Step1MediaPicker.tsx`](../components/listings/Step1MediaPicker.tsx) and [`components/feed/CreateStoryModal.tsx`](../components/feed/CreateStoryModal.tsx) capture photos or 720p videos (up to `30s` Stories / `60s` Listings).
2. **FFmpeg-Free Native Trimmer:** Local autolinked Expo module [`modules/nia-video-trimmer/`](../modules/nia-video-trimmer/index.ts) exposed via [`lib/media/videoTrimmer.ts`](../lib/media/videoTrimmer.ts) and UI slider [`components/common/VideoTrimModal.tsx`](../components/common/VideoTrimModal.tsx).
   - **Android:** Jetpack Media3 Transformer `1.9.1` (version-matched to `expo-video`).
   - **iOS:** Native `AVAssetExportSession` (`.mp4`, `shouldOptimizeForNetworkUse = true`).
   - Falls back cleanly when running in Expo Go without native binaries.
3. **Compression & Thumbnails:** [`lib/media/videoCompression.ts`](../lib/media/videoCompression.ts) compresses videos to 720p H.264 (`react-native-compressor`) and extracts poster frames (`expo-video-thumbnails`).
4. **Direct R2 Upload & Non-Blocking Progress:** [`lib/media/r2UploadService.ts`](../lib/media/r2UploadService.ts) fetches presigned PUT URLs from `r2-presign-upload`. Background jobs run through [`lib/media/uploadQueue.ts`](../lib/media/uploadQueue.ts) and [`components/common/UploadProgressBar.tsx`](../components/common/UploadProgressBar.tsx) so users can continue browsing immediately.

### Instant Playback Engine (`videoPlayerPool` + `StoryVideoLayer`)
- [`lib/media/videoPlayerPool.ts`](../lib/media/videoPlayerPool.ts) manages a **5-slot LRU pool** of `expo-video` `VideoPlayer` instances with `useCaching: true` (1 GB disk cache) and fast-start `bufferOptions` (`minBufferForPlayback: 0.4s`, `waitsToMinimizeStalling: false`).
- Enforces **single-surface ownership** (`activeSurfaceOwnerId`) with an **80ms handoff window**, allowing Listing Detail hero and Fullscreen Expand in [`components/listings/ListingDetailModal.tsx`](../components/listings/ListingDetailModal.tsx) to reuse the same player at the exact millisecond without reloading.
- [`components/feed/StoryVideoLayer.tsx`](../components/feed/StoryVideoLayer.tsx) mounts `<VideoView>` only for the active surface owner and renders cached posters (`expo-image`) underneath otherwise.
- [`components/dashboard/tabs/HomeFeedTab.tsx`](../components/dashboard/tabs/HomeFeedTab.tsx) and [`components/dashboard/tabs/ReelsTab.tsx`](../components/dashboard/tabs/ReelsTab.tsx) prewarm the next 2 upcoming videos ahead of scroll.

### Instagram Smart Auto-Height (`mediaRatioCache`)
- [`lib/media/mediaRatioCache.ts`](../lib/media/mediaRatioCache.ts) stores clamped `height / width` ratios (`0.75` landscape floor, `1.25` portrait photo ceiling, `1.38` tall video ceiling) in RAM + `AsyncStorage` (`@nia_media_ratios_v1`).
- [`components/listings/Step3DynamicSpecs.tsx`](../components/listings/Step3DynamicSpecs.tsx) computes and saves `attributes.media_aspect_ratio` via `uploadListingPhoto` ([`lib/media/sellerStorage.ts`](../lib/media/sellerStorage.ts)) during publish/edit.
- Legacy posts without stored ratios are pre-measured ahead of scroll via `Image.getSize` and lazily backfilled via `backfill_listing_media_ratio` RPC (or bulk-backfilled via [`scripts/backfill-media-ratios.mjs`](../scripts/backfill-media-ratios.mjs)).

### Commerce, Profiles & Anti-Farming
- **Deduped Views:** [`lib/commerce/analyticsService.ts`](../lib/commerce/analyticsService.ts) (`recordUniqueListingView`) blocks creator self-views, caches 24h local views, and invokes `record_listing_view` RPC (`(listing_id, viewer_id, view_day)` primary key). Reels qualify views after `2.5s` of active watch time.
- **Unicode Name Normalization:** [`lib/core/textNormalize.ts`](../lib/core/textNormalize.ts) (`sanitizeDisplayName` / `sanitizePlainText`) normalizes NFKC compatibility characters, small-caps, math-script symbols, and strips combining diacritics across feed, stories, reels, profiles, and connection lists.
- **Profile & Stacked Navigation:** [`components/dashboard/tabs/ProfileTab.tsx`](../components/dashboard/tabs/ProfileTab.tsx), [`components/profile/PublicProfileModal.tsx`](../components/profile/PublicProfileModal.tsx), and [`components/profile/UserConnectionsPage.tsx`](../components/profile/UserConnectionsPage.tsx) support stacked inline profiles (`bio`, `category`, centered location, Boost kept exclusively on Listing Detail).
- **Silent OTA Updates:** [`components/common/AppUpdateManager.tsx`](../components/common/AppUpdateManager.tsx) mounted in [`app/_layout.tsx`](../app/_layout.tsx) checks and pre-fetches production EAS updates silently in the background.
