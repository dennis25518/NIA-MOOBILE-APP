# NIA Launch Readiness Audit

Audited against the reviewer's checklist: **UI, UX, SEO, code review, code quality, compliance, authentication, verification, pentest readiness**.
Read-only review. Nothing was changed.

## Scorecard

| Area | Score | Verdict |
|---|---|---|
| UI (visual design) | **8.5 / 10** | Strong, launch-grade |
| UX (flows) | **8 / 10** | Strong, a few rough edges |
| SEO / ASO / Shareability | **3 / 10** | Mostly not started |
| Code quality & review | **4.5 / 10** | Works, but hard to maintain safely |
| Compliance (Play Store + Tanzania law) | **6.5 / 10** | Good progress, a few gaps |
| Authentication | **5 / 10** | Login works; the backend trusts the app too much |
| Verification (sellers / trust) | **4 / 10** | Badge only, no real process yet |
| Security / pentest readiness | **2.5 / 10** | ❌ Would fail a pentest today |

**Overall: about 5.3 / 10.** The app *looks and feels* about 85% ready. The *backend security* is about 25% ready. The reviewer in the group is right: **don't go fully live until the security items are fixed and pentested.**

> [!IMPORTANT]
> The good news is that the gap is concentrated. Most of the risk comes from about 5 backend issues (database rules and 3 server functions). It is not spread across the whole app. They are fixable in days, not months, and most fixes don't need a new APK.

---

## 1. UI: 8.5 / 10 ✅

**Strengths**
- A consistent, minimal black/white visual language that's close to Instagram and TikTok in quality.
- Typography is standardized (`lib/core/typography.ts`), and fancy Unicode titles are cleaned up automatically.
- Polished surfaces: Settings (4 clean sections), Algorithm, Wallet-era screens, Live (countdown, "tap to watch", co-host rail), Story viewer, Own Listing bar (Edit / Mark as Sold).
- Skeleton loaders, haptics, and slide transitions are used consistently.

**Gaps**
- **Accessibility is almost absent.** Only 6 `accessibilityLabel`s exist in the whole app, so screen readers (TalkBack) can't describe most buttons. Play doesn't block this, but it matters for quality ratings.
- Dark mode exists, but it hasn't been verified on every screen.
- Category icons are still placeholders. Switching them to images is already on your polish list.

## 2. UX: 8 / 10 ✅

**Strengths**
- The core loops are complete: OTP onboarding → algorithm setup → feed → listing → order/call → notifications → rating.
- Stories play back to back across users (Instagram-style), and the author is clickable.
- Live shopping works end to end: go live, viewers, hearts, tap-to-like, pinned product, co-hosts (max 5), and analytics.
- Live and post alerts are one-time and don't clutter the notification tab.
- New users never see an empty home: stories use a followed-first ranking plus discovery.

**Gaps**
- Calls and live were only just fixed by OTA. They need **multi-device field testing** (weak 3G, Bluetooth, an incoming GSM call during a NIA call, app backgrounded mid-live).
- There is no visible "offline / poor connection" state in calls, live, or upload.
- There is no in-app chat between buyer and seller (only call or order). This is expected in a marketplace.
- Errors are mostly silent (`catch {}`). Users won't know *why* something failed.

## 3. SEO / ASO / Shareability: 3 / 10 ⚠️

Classic SEO doesn't apply to a native app. The equivalent for NIA is:
- **No App Links / Universal Links.** Only the `nia://` scheme exists. A shared listing or profile link can't open the app from WhatsApp or the browser, and Google can't index it.
- **No web pages for listings or profiles** with Open Graph tags. WhatsApp shares show no image or price preview. For a marketplace in Tanzania, WhatsApp sharing is your #1 growth channel.
- **Play Store listing (ASO)** still needs a keyword-optimized title and description (English + Swahili), screenshots, a feature graphic, and a short video.

## 4. Code quality & code review: 4.5 / 10 ⚠️

| Finding | Evidence | Risk |
|---|---|---|
| **Zero automated tests** | 0 test files | Every change risks silently breaking another flow |
| **Giant files** | `ListingDetailModal.tsx` 4,814 lines, `SellerDashboard.tsx` 4,524 lines, 10 more files over 1,600 lines | Hard to review, slow to change, easy to introduce bugs |
| **Weak typing** | ~408 uses of `any` | TypeScript can't catch data bugs |
| **Debug logging left in** | ~82 `console.log/warn` | Noise, and may leak data in logs |
| **Silent error swallowing** | Many `catch {}` blocks | Failures are invisible to you and to users |
| **No crash reporting** | No Sentry or Crashlytics seen | You won't know when the app crashes for users |

**Positives:** clean `lib/` service layer separation, `npx tsc` passes with 0 errors, and OTA updates are wired correctly.

## 5. Compliance: 6.5 / 10 🟡

**Done well ✅**
- In-app **Delete Account** (a Play requirement).
- **Report Live** and **Block** exist, as UGC policy requires.
- Paid features (wallet, boost, verification) are stripped from the app, so there's no Google Play Billing conflict.
- A reviewer demo login is ready, and duplicate or unused permissions were cleaned up.
- Privacy Policy and Terms are reachable in-app.

**Gaps**
- **Report/Block must cover all user content:** posts, stories, profiles, and comments, not only Live. Play reviewers test this.
- **Contacts sync** needs a prominent disclosure screen *before* the system permission prompt, plus an accurate **Data Safety form**. This is a common rejection reason.
- **Live streaming** needs an age rating and content moderation policy declared in the Play Console.
- **Tanzania Personal Data Protection Act (2022):** NIA collects phone numbers, contacts, and location, so you likely need to **register with the PDPC as a data controller**, and your privacy policy should name a data-protection contact.
- **iOS:** `NSAllowsArbitraryLoads: true` turns off Apple's HTTPS enforcement. Apple will question this at review.

## 6. Authentication: 5 / 10 🟡

- ✅ Phone + OTP login works and is familiar to Tanzanian users. Multi-account switching exists.
- ⚠️ **The database trusts whatever the app says about who you are.** Many tables accept reads and writes from the public `anon` key, with user IDs supplied by the app (for example `sender_id` and `caller_id`). Anyone who extracts the key from the APK (trivial) can **act as any user**.
- ⚠️ Check rate limiting and lockout on OTP requests and verification attempts. This prevents SMS-cost abuse and brute force.
- ⚠️ Make sure the Play reviewer bypass number can never be used as a normal account.

## 7. Verification (trust & safety): 4 / 10 ⚠️

- The verified badge displays, but there's **no in-app verification process** (it moved to the future web portal).
- There's **no seller KYC** (NIDA ID, business licence) and no fraud signals such as new-account limits or report thresholds.
- For a marketplace this is the #1 user-trust issue in Tanzania (scam sellers). It isn't a launch blocker for a beta, but it's needed before scale.

## 8. Security / pentest readiness: 2.5 / 10 ❌ (launch blocker)

These are the findings a pentester would report first:

| # | Severity | Finding | Real-world impact |
|---|---|---|---|
| 1 | 🔴 Critical | **`voice_calls` table: anyone can read, insert, and update** (`USING (true)` for `anon`) | Anyone can download **every user's phone number and call history**, and fake or end others' calls |
| 2 | 🔴 Critical | **`livekit-token` function has no login check** and defaults to the *host* role | Anyone can generate a token to **join private voice calls (eavesdrop)** or **broadcast into anyone's live stream** |
| 3 | 🔴 Critical | **`send-push-notification` doesn't verify the caller** and runs with full admin rights | Anyone can send **fake push notifications to any user**, posing as anyone. This is a perfect phishing tool |
| 4 | 🟠 High | `live_streams`, `live_comments`, `live_guests`, and order-tracking tables are open to `anon` writes | Strangers can end someone's live, post comments as another user, or alter order status |
| 5 | 🟠 High | iOS ATS disabled (`NSAllowsArbitraryLoads`) | Allows unencrypted traffic |
| 6 | 🟡 Medium | Only 6 of 11 migrations enable RLS explicitly; some tables were likely created in the dashboard | Unknown exposure; needs a full table-by-table RLS review |
| 7 | 🟡 Medium | No monitoring or alerting on edge functions | Abuse would go unnoticed |

✅ Positives: `r2-presign-upload` and `delete-account` verify the logged-in user, the payment webhook checks signatures, and secrets live server-side.

> [!CAUTION]
> Findings 1–3 are exploitable today by anyone with basic skills and a copy of the APK. They expose personal data (phone numbers), which under Tanzanian data protection law is a reportable breach. Fix these before any public release, even a closed beta with real users.

---

## Where NIA stands

| Stage | Ready? |
|---|---|
| Internal testing (you + team) | ✅ Yes |
| Closed beta with trusted testers | 🟡 Yes, *after* fixing security items 1–3 |
| Play Store public launch | ❌ Not yet: needs security 1–4, UGC report everywhere, Data Safety, contacts disclosure |
| Scale / marketing push | ❌ Needs pentest, crash reporting, seller verification, shareable links |

## Recommended order (when you're ready to act)

1. **Security lockdown:** tighten database rules, and require login on `livekit-token` and `send-push-notification`. Mostly backend, so no APK rebuild is needed.
2. **Compliance gaps:** Report/Block on all content, contacts disclosure, Data Safety form, PDPC registration.
3. **Reliability:** crash reporting (Sentry), visible error and offline states, field-test calls and live.
4. **Independent pentest:** after step 1, hire a pentester or run a structured self-test.
5. **Growth & trust:** App Links plus WhatsApp share previews, seller KYC, ASO listing.
6. **Code health (ongoing):** split the 4,000+ line files, add tests on critical flows (auth, orders, calls), reduce `any`.
