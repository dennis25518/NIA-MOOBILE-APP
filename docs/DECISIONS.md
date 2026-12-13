# NIA Mobile — Engineering Decision Log & Gotchas

A concise record of **why** critical architectural choices were made and platform-specific pitfalls to avoid breaking them.

---

## Architecture Decision Records (ADRs)

### ADR-01: Cloudflare R2 for Public Media & Video vs. Supabase Storage
- **Decision:** Route all public media (`videos/`, `stories/`, `listings/`, `avatars/`) to Cloudflare R2 (`nia-videos`) via presigned PUT uploads (`r2-presign-upload`), while keeping private KYC verification documents (`verification_docs/`) in Supabase Storage (`NIA-ASSETS`) and retaining automatic Supabase fallback.
- **Why:** Media bandwidth on a social commerce feed quickly exhausts Supabase Storage quotas (1 GB storage / 5 GB monthly egress). Cloudflare R2 provides 10 GB free storage, zero egress fees, and a 24h automatic lifecycle expiry rule on the `stories/` prefix while keeping private verification selfies out of the public R2 bucket.

### ADR-02: Native Trimmer Module (Media3 / AVFoundation) vs. FFmpegKit
- **Decision:** Built local Expo module [`modules/nia-video-trimmer/`](../modules/nia-video-trimmer/index.ts) using **Jetpack Media3 Transformer `1.9.1`** on Android and **`AVAssetExportSession`** on iOS.
- **Why:** `ffmpeg-kit` is archived/unmaintained and balloons Android APK size by 30+ MB. Pinning Media3 to `1.9.1` matches `expo-video`, avoids Gradle dependency conflicts, hardware-accelerates trimming, and keeps the APK lean.

### ADR-03: 5-Slot Shared `VideoPlayer` Pool with Single-Surface Ownership
- **Decision:** Centralize `VideoPlayer` creation inside [`lib/media/videoPlayerPool.ts`](../lib/media/videoPlayerPool.ts) (`MAX_POOL_SIZE = 5`) with native disk caching (`useCaching: true`) and single `activeSurfaceOwnerId` tracking.
- **Why:** Creating separate `VideoPlayer` instances per card/screen triggers full network reloads (notably when tapping **Expand** on a video listing) and hits Android's strict MediaCodec hardware decoder limit (~6–8 concurrent decoders on budget phones). Sharing one pooled player lets Expand continue seamlessly from the current timestamp and protects Android stability.

### ADR-04: Option D Smart Auto-Height + Dual DB Ratio Storage
- **Decision:** Adapt feed and listing detail hero heights cleanly per post (`0.75` landscape floor, `1:1` square, `1.25` portrait photo ceiling, `1.38` tall video ceiling) via [`lib/media/mediaRatioCache.ts`](../lib/media/mediaRatioCache.ts), storing new post ratios inside `attributes.media_aspect_ratio` until backfilled into `listings.media_aspect_ratio`.
- **Why:** Fixed `1:1` cropped portrait photos/videos at the top & bottom, while fixed `4:5` trimmed left & right text on square posters/flyers. Storing the computed ratio inside `attributes` first avoids breaking inserts (`PGRST204`) before SQL migrations are applied.

### ADR-05: Server-Enforced Daily Unique View Deduplication
- **Decision:** Count listing/Reel views via `record_listing_view` RPC backed by `(listing_id, viewer_id, view_day)` primary key + 2.5-second Reels watch timer, rejecting creator self-views.
- **Why:** Prevents sellers or scripts from inflating view counts by refreshing or tapping back and forth.

### ADR-06: Unicode Display-Name Normalization
- **Decision:** Normalize all seller/user display text through [`lib/core/textNormalize.ts`](../lib/core/textNormalize.ts) (`sanitizeDisplayName`).
- **Why:** Third-party Android keyboards let users paste Unicode Mathematical Bold/Script/Fraktur/Small-Caps text, breaking visual consistency across cards and lists.

### ADR-07: EAS Update Configuration (`appVersion` + Zero Launch Wait)
- **Decision:** Tie `runtimeVersion` to `expo.version` (`appVersion` policy), set `fallbackToCacheTimeout: 0`, and check silently in [`AppUpdateManager.tsx`](../components/common/AppUpdateManager.tsx) without mid-session forced reloads.
- **Why:** Offline or 3G cold starts stay instant, old binaries never download incompatible native JS bundles, and sellers never lose drafts or interrupted uploads mid-session.

---

## Known Platform & React Native 0.88 Gotchas

1. **No `StyleSheet.absoluteFillObject` in this TS config:** Always use `StyleSheet.absoluteFill` or explicit `top: 0, right: 0, bottom: 0, left: 0`.
2. **Android `<VideoView>` Clipping:** Always keep `surfaceType="textureView"` on [`StoryVideoLayer`](../components/feed/StoryVideoLayer.tsx) inside scrollable `FlatList`s (`surfaceView` punches holes through rounded corners and overlays on Android).
3. **Never Call `setVideoCacheSizeAsync` at Runtime:** Calling it when any `VideoPlayer` exists throws on Android/iOS; `expo-video` already defaults to a 1 GB LRU disk cache when `useCaching: true` is set per source.
4. **Never Mount Multiple `<Modal>`s Simultaneously on Android/iOS:** Nested RN `<Modal>` layers cut off stacked screens (e.g., Followers/Following → Public Profile → Listing Detail → More popup). Keep stacked screens inline (`inline={true}` + `InlineSheetBackdrop`) inside the parent container.
5. **Keep Internal Metadata Hidden from Specs UI:** [`ListingDetailModal.tsx`](../components/listings/ListingDetailModal.tsx) (`getListingTaxonomyFields`) must explicitly filter out `music_track`, `media_aspect_ratio`, `media_width`, and `media_height` so internal metadata never appears in product specifications.
6. **Clean State Updates on Recycled List Items:** Never update hero ratios inside `useEffect` alone (causes a 1-frame flash); resolve synchronously from DB/cache during render and sync state by media key.
