# NIA Mobile — Pre-Release QA Checklist

Run this fast smoke test on a physical Android (or preview APK) build before promoting an OTA update (`update:production`) or uploading a Play Store `.aab`.

---

## 1. Automated Pre-Flight
- [ ] `npx tsc --noEmit` exits with code `0` (zero errors).
- [ ] `npx expo-modules-autolinking search -p android` detects `nia-video-trimmer` (`isLocal: true`).
- [ ] Any new SQL file in `supabase/sql/` has been applied in Supabase SQL Editor.
- [ ] If native dependencies, `modules/`, icons, or `app.json` plugins changed: bumped `expo.version` in [`app.json`](../app.json) and triggered a full `eas build`.

---

## 2. Home Feed & Smart Auto-Height
- [ ] **Mixed media shapes:** Square graphic flyers (`1:1`), portrait photos (`4:5`), and vertical videos render cleanly without trimming tops/bottoms or clipping sides.
- [ ] **Zero height jump:** Scrolling down or reopening the app never flashes `1:1` before snapping taller.
- [ ] **Feed video cards:** Top-right video icon badge is hidden; bottom-right mute button toggles audio cleanly across visible cards.

---

## 3. Listing Detail & Seamless Video Expand
- [ ] **Tap from Feed → Listing Detail:** Media opens at the exact same aspect ratio with zero layout jump.
- [ ] **Tap Expand (bottom-left) on video:** Fullscreen overlay opens and continues from the **exact current timestamp** (no reload spinner, no restart from `0:00`).
- [ ] **Close Expand:** Returns smoothly and continues playing at the current timestamp.
- [ ] **Scroll-to-Pause:** Scrolling past the hero video automatically pauses playback; navigating away or backgrounding the phone stops audio immediately.
- [ ] **Specs cleanliness:** Product Specifications grid never displays `media_aspect_ratio`, `music_track`, or internal keys.

---

## 4. Commerce Reels Tab
- [ ] **For You | Following** horizontal swipe & tab switch work cleanly right below the status bar.
- [ ] Vertical swipe transitions start playback immediately (prewarmed next reels) without crashing or stalling on budget Android devices.
- [ ] Right action bar shows Views, Call, Orders, and Sound (top-to-bottom); bottom-left shows seller, Follow pill (non-followed only), and clickable product title above the dark bottom tab bar.
- [ ] Watching another user's Reel for ≥ 2.5s increments the view count at most once per day; watching your own Reel never increments views.

---

## 5. Posting, Video Trimming & Story Flow
- [ ] **Camera (`Step1MediaPicker`):** Photo tap vs Video hold/hands-free capture both work (`30s` max Story, `60s` max Post).
- [ ] **Gallery Long Video:** Opening a video over limit launches inline `VideoTrimModal` (`2s..30s` Story / `2s..60s` Post) cleanly with no "Video Too Long" alert.
- [ ] **Background Upload Bar:** Submitting returns to feed right away, displays smooth progress without shifting the header when idle (`0px` height when empty), and publishes live to Supabase/R2.

---

## 6. Owner Actions, Profile & Navigation
- [ ] **Owner `⋮` Popup (Listing Detail):** Share icon rail is removed; **Available / Sold** status toggle updates live; **Delete Post** asks confirmation and closes the listing cleanly.
- [ ] **Profile:** Shows Category, Bio, and centered Location (no Joined date); grid cards stay clean (no Boost button on profile grid — Boost only on Listing Detail); pull-to-refresh updates data; Dark Mode shows zero white skeleton flash.
- [ ] **Stacked Connections:** Opening **Followers / Following → tap user → tap their listing → back** stacks smoothly without closing or cutting off underlying screens.
- [ ] **Typography:** Accounts with special Unicode keyboard names render in uniform system font everywhere.
- [ ] **Settings → Tools → Wallet:** Wallet opens cleanly from Settings and back arrow returns to Settings.
