# NIA Mobile — Code Quality & Review Guide

A practical guide to keeping NIA healthy before every push, OTA update, or Play Store build.

## 1. Everyday Health-Check Commands

| Command | What it checks | When to run |
|---|---|---|
| `npm run check` | **TypeScript + ESLint + Jest tests** (all-in-one) | Before pushing code, OTA updates, or builds |
| `npm run typecheck` | TypeScript compilation (`tsc --noEmit`) | Quick check after editing types or imports |
| `npm run lint` | ESLint rules (`react-hooks/rules-of-hooks`, `no-debugger`, etc.) | Checking for hook bugs, unused code, and `console.log` |
| `npm test` | Automated Jest suite (`__tests__/`) | Verifying core flows (`npm test -- --verbose` lists every test) |
| `npm run test:watch` | Re-runs tests automatically as you edit | While writing or fixing features |
| `npm run test:security` | Live Supabase RLS & Edge Function smoke checks | After database migrations or Edge Function deploys |

## 2. Automatic GitHub Actions CI

Every push or pull request to `main` or `master` runs [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) on a free `ubuntu-latest` GitHub runner:

- **Green checkmark (✓):** TypeScript, ESLint, and all Jest tests passed.
- **Red X (✕):** Something broke — click **Actions** in `dennis25518/NIA-MOOBILE-APP` to see the exact failing step and line.
- **Manual run:** Open **Actions → NIA Mobile CI → Run workflow** anytime.
- **Cost safety:** With your GitHub Actions budget capped at **\$0**, GitHub only uses your free included allowance (unlimited on public repos; 2,000 free Linux minutes/month on private repos) and blocks paid overages automatically.

## 3. Quick Code Review Checklist

Before merging changes or running `eas update` / `eas build`:

- [ ] `npm run check` exits with code `0` (0 TypeScript errors, 0 ESLint errors, all tests passing).
- [ ] No new secrets, tokens, or `.env` files staged in `git status`.
- [ ] Errors are reported via `reportError()` (`lib/core/logger.ts`) instead of empty `catch {}` blocks.
- [ ] No stray `console.log` debug statements (warnings are allowed for `console.warn` / `console.error`).
- [ ] New logic in `lib/` has matching tests in `__tests__/`.
- [ ] If you touched Supabase RLS or Edge Functions, run `npm run test:security`.

## 4. Phased Refactoring Roadmap (Oversized Files)

Do not refactor these all at once — split one cohesive piece at a time *after* tests cover its behavior:

1. **`components/listings/ListingDetailModal.tsx` (~4,800 lines)**
   - Extract media gallery carousel, price/spec section, seller card, and bottom action bar into `components/listings/detail/`.
2. **`components/dashboard/SellerDashboard.tsx` (~4,500 lines)**
   - Extract modal orchestration, contact-sync flow, and header/nav bar into dedicated hooks and subcomponents.
3. **Ongoing Warning Cleanup**
   - Gradually address ESLint warnings (`no-unused-vars`, `exhaustive-deps`, `no-console`, `set-state-in-effect`) as you touch each file.
   - Replace `any` types incrementally in `lib/` services and shared `types/marketplace.ts` models.
