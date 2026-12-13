# NIA Mobile

**Social Commerce Marketplace for Tanzania — by NIARAILS** (`com.nia.marketplace`).

NIA connects local buyers and sellers through a commerce-first social feed, shoppable 24-hour stories, instant Call/WhatsApp & Order actions, Nia Coin boosts, and Mobile Money wallet recharges.

---

## Engineering Docs

Internal team guidelines, release commands, and architecture notes live in [`docs/`](docs):

- **[Release & Operations Runbook](docs/RUNBOOK.md)** — Daily clipboard for Play Store builds, instant OTA updates, SQL migrations, and backfills
- **[System Architecture](docs/ARCHITECTURE.md)** — Infrastructure, Cloudflare R2 video pipeline, native trimmer, player pool, and ratio cache
- **[Engineering Decisions & Gotchas](docs/DECISIONS.md)** — Why key technical trade-offs were made + RN/Android pitfalls to avoid
- **[Pre-Release QA Checklist](docs/QA_CHECKLIST.md)** — Fast smoke test to run before OTA pushes and Play Store releases
- **[Changelog](docs/CHANGELOG.md)** — Release history across native `.aab` builds and OTA updates

---

## Core Features

- **Phone OTP Auth & 6-Step Onboarding**
  - Server-side SMS OTP dispatch & verification via `seller-otp-auth` Edge Function (NextSMS) + Supabase Auth session hydration.
  - 6-step account setup: Full Name, Date of Birth, Gender, Verified Location (`locations`), Profile Photo, and Suggested Follows / Contact Sync.
  - Returning & logged-out users skip welcome onboarding and go directly to the phone login screen.
- **Smart Discovery Feed & Stories**
  - Seeded shuffle, category interleaving, and boosted listing slot injection ([lib/commerce/feedAlgorithm.ts](lib/commerce/feedAlgorithm.ts)).
  - 5s photo & 15s music stories (`expo-audio` + curated/iTunes music picker), commerce-first **Call** & **Order** CTAs, inline `+ Add Story`, Seen By viewer sheet, and story deletion.
- **Product Listings & Boosting**
  - 3-step posting flow (`Step1MediaPicker` → `Step2BasicInfo` → `Step3DynamicSpecs`) with dynamic category specs, image compression to Supabase Storage (`NIA-ASSETS`), `SOLD` guards, and Coin-powered listing boosts.
- **Nia Coin Wallet & Mobile Money**
  - Tanzanian Mobile Money USSD deposits (Vodacom, YAS, Airtel, Halotel) powered by `abliner-initiate-deposit` and `abliner-webhook` Edge Functions.
- **Seller Verification & Analytics**
  - Mandatory verification selfie upload + atomic Coin spend RPC, alongside seller dashboard metrics (views, calls, orders, follower trends).
- **Privacy-First Contact Sync & Permissions**
  - Local phone normalization (`expo-contacts`), server matching via `match_contacts_on_nia` RPC, interactive `ContactSyncModal`, and one-time `PermissionsSetupModal` (Photos, Camera, Contacts).
- **Native UX Polish**
  - Light/Dark theme (`ThemeProvider` persisted in `AsyncStorage`), `react-native-keyboard-controller` across screens/modals, global offline `NetworkStatusBanner`, and startup asset preloading.

---

## Tech Stack

- **Framework:** [React Native](https://reactnative.dev/) via [Expo](https://expo.dev/) (SDK 58, Expo Router, TypeScript)
- **Backend & Storage:** [Supabase](https://supabase.com/) (PostgreSQL + RLS, Auth, Storage `NIA-ASSETS`, Deno Edge Functions)
- **Key Native Libraries:** `expo-image`, `expo-audio`, `expo-contacts`, `expo-image-picker`, `react-native-keyboard-controller`, `@react-native-async-storage/async-storage`

---

## Project Structure

```text
├── app/                     # Thin Expo Router entry screens (_layout.tsx, index.tsx)
├── assets/                  # App icons (assets/icons/), brand logos, SVGs
├── components/
│   ├── common/              # Shared UI (AssetPreloader, BootSplashView, DefaultUserAvatar, NetworkStatusBanner, etc.)
│   ├── dashboard/           # SellerDashboard shell & bottom tabs (tabs/)
│   ├── feed/                # Stories, music picker, search explore, suggested sellers
│   ├── listings/            # Post flow, listing detail, edit & boost modals
│   ├── onboarding/          # Welcome, phone/OTP login & 6-step setup
│   ├── profile/             # Public/edit profile, connections, contact sync, permissions, share
│   ├── settings/            # Profile settings & subviews (Algorithm, Verification, Theme, Terms, etc.)
│   ├── skeletons/           # Screen loading skeletons
│   └── wallet/              # Coin recharge & wallet settings
├── constants/               # Fixed app identity, storage keys, media/auth limits, layout tokens
├── hooks/                   # Reusable hooks (useAudioPlayer.ts)
├── lib/
│   ├── auth/                # sellerAuth, followService, contactSyncService
│   ├── commerce/            # feedAlgorithm, taxonomy, walletService, analyticsService
│   ├── core/                # supabase client, networkManager, themeContext
│   └── media/               # storyService, sellerStorage, imageCompression, soundManager, music*
├── supabase/
│   ├── functions/           # Deno Edge Functions (seller-otp-auth, abliner-initiate-deposit, abliner-webhook)
│   └── sql/                 # Postgres optimization indexes (feed_optimization_indexes.sql)
└── types/                   # Shared TypeScript interfaces (marketplace.ts)
```

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in the **client-safe public keys** only:
```bash
cp .env.example .env
```
```dotenv
EXPO_PUBLIC_SUPABASE_URL=your_supabase_project_url
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_publishable_key
```

> **Security Note:** Never put `SUPABASE_SERVICE_ROLE_KEY`, `NEXTSMS_API_TOKEN`, `ABLINER_API_KEY`, or `ABLINER_WEBHOOK_SECRET` in `.env` or client code. They live exclusively in **Supabase Edge Function Secrets**.

### 3. Run Locally & Typecheck
```bash
npx expo start
npx tsc --noEmit
```

---

## Backend Setup (Supabase Edge Functions & SQL)

Deploy the Edge Functions and configure required secrets:
```bash
supabase functions deploy seller-otp-auth --no-verify-jwt
supabase functions deploy abliner-initiate-deposit
supabase functions deploy abliner-webhook

supabase secrets set NEXTSMS_API_TOKEN=... NEXTSMS_SENDER_ID="NIA RAILS"
supabase secrets set ABLINER_API_KEY=... ABLINER_WEBHOOK_SECRET=...
```

Run [supabase/sql/feed_optimization_indexes.sql](supabase/sql/feed_optimization_indexes.sql) in the **Supabase SQL Editor** to enable indexed feed, category, seller, and boost queries.

---

## EAS Builds (Android & iOS)

Build profiles are configured in [eas.json](eas.json):

- **Internal Test APK (Android):**
  ```bash
  npx eas build --platform android --profile preview
  ```
- **Google Play Store AAB (Production):**
  ```bash
  npx eas build --platform android --profile production
  ```
- **Development Client APK:**
  ```bash
  npx eas build --platform android --profile development
  ```
