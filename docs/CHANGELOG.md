# NIA Mobile — Changelog & Release History

Log every Play Store build (`.aab`) and EAS OTA update (`npm run update:production`) here so you always know what shipped when.

---

## Release Log

| Date | Channel / Store | `app.json` Version | Type | Summary |
|---|---|---|---|---|
| _Pending_ | Google Play (`production`) | `1.0.0` | `.aab` Native Build | Initial Play Store release with native video pipeline, trimmer, Reels, Wallet, & EAS Update |

---

## [1.0.0] — Pre-Play-Store Milestone

### Added
- **Video Pipeline & Cloudflare R2 Hosting:** Presigned R2 video uploads (`stories/` 24h TTL + `videos/`), 720p H.264 compression, thumbnail extraction, and non-blocking background upload progress bar (`uploadQueue.ts`, `UploadProgressBar.tsx`).
- **FFmpeg-Free Native Video Trimmer:** Autolinked local Expo module [`modules/nia-video-trimmer`](../modules/nia-video-trimmer/index.ts) using Jetpack Media3 Transformer `1.9.1` (Android) and `AVAssetExportSession` (iOS) with interactive 8-frame filmstrip `VideoTrimModal.tsx`.
- **Instant Video Pool & Seamless Expand:** Shared 5-slot LRU `VideoPlayer` pool ([`lib/media/videoPlayerPool.ts`](../lib/media/videoPlayerPool.ts)) with 1 GB disk caching (`useCaching: true`), look-ahead prewarming in Feed & Reels, and seamless Expand continuation on Listing Detail.
- **Commerce Reels Tab:** Full-screen vertical `For You` / `Following` Reels experience (`ReelsTab.tsx`) + moved Wallet into Profile Settings → Tools.
- **Anti-Farming View Deduplication:** `listing_views` UTC daily deduplication table + `record_listing_view` RPC blocking self-views and qualifying Reels watches after 2.5s.
- **Profile Upgrades:** Added `bio` and `category` fields, centered location, real pull-to-refresh, and clean profile grid cards (Boost reserved for Listing Detail).
- **Instagram Smart Auto-Height (Option D):** Adaptive aspect ratios (`0.75` landscape to `1.25` portrait photo / `1.38` video) synced via [`lib/media/mediaRatioCache.ts`](../lib/media/mediaRatioCache.ts) with `AsyncStorage` persistence, DB `media_aspect_ratio`, look-ahead measurement, and one-shot backfill script [`scripts/backfill-media-ratios.mjs`](../scripts/backfill-media-ratios.mjs).
- **EAS Update (OTA) Setup:** Configured `runtimeVersion`, `updates.url`, `preview` / `production` channels, `autoIncrement`, and silent background checker [`AppUpdateManager.tsx`](../components/common/AppUpdateManager.tsx).
- **Push Notifications (Expo Push + Firebase FCM v1):** Added `expo-notifications` + `expo-device`, `google-services.json`, Android channels (`orders`, `wallet`, `social`), [`pushService.ts`](../lib/notifications/pushService.ts), [`push_notifications.sql`](../supabase/sql/push_notifications.sql), [`send-push-notification`](../supabase/functions/send-push-notification/index.ts), wallet webhook pushes, tap-to-open routing, and persistent in-app activity inbox.

### Fixed
- Eliminated 1-frame square-to-tall height glitch when opening Listing Detail posts and dark-mode white skeleton flash on Profile.
- Fixed Followers/Following stacked navigation cut-off using inline view stacking across Profile and Listing Detail modals.
- Normalized fancy Unicode display names (`textNormalize.ts`) across all social & listing surfaces so typography stays consistent.
- Replaced Sharing rail in owner `⋮` Listing Detail sheet with direct **Available / Sold** toggle and **Delete Post** confirmation flow.
- Removed top-right video badge icon overlay on Home Feed video cards.
