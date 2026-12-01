# globeTake SEO & Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement full technical SEO, SSR country pages, dynamic Open Graph images, sitemap/robots/manifest, IndexNow, and GA4 + GTM + Google Ads conversion/engagement tracking for `https://globetake.com`.

**Architecture:** Centralize canonical site URL, metadata, and Schema.org JSON-LD helpers in `src/lib/seo-config.ts`. Add Next.js App Router metadata files (`robots.ts`, `sitemap.ts`, `manifest.ts`, `opengraph-image.tsx`), SSR `/country/[code]` pages, and SSR JSON-LD + initial snapshot on `/`. Add `src/lib/analytics.ts`, `src/components/AnalyticsProvider.tsx`, and `src/components/ConsentBanner.tsx` wired into `layout.tsx`, `GlobeTakeApp.tsx`, `CountryHub.tsx`, `AuthModal.tsx`, and `/privacy`.

**Tech Stack:** Next.js 14 App Router, TypeScript, Prisma (PostgreSQL), GTM (`GTM-5NB2ND9Z`), GA4 (`G-65QPPJQ09B`), Consent Mode v2.

**Spec:** `docs/superpowers/specs/2026-12-02-seo-analytics-design.md`

## Global Constraints
- Preserve existing UI/UX of the 3D Globe command center on `/`.
- Never break build when DB is unavailable (`sitemap.ts` and SSR pages must handle DB errors gracefully).
- Keep third-party tracking scripts non-blocking (`afterInteractive`, `fetchPriority="low"`).
- Respect user privacy & Consent Mode v2 (`analytics_storage`, `ad_storage`, `ad_user_data`, `ad_personalization`).

## Review Focus
- `/country/[code]` with invalid/lowercase country code returns 404 (`notFound()`) instead of crashing.
- `sitemap.xml` returns valid XML containing `/` and all 174 `/country/[code]` URLs even if Prisma query fails.
- `robots.txt` allows `/`, `/country/`, and blocks `/api/` and `/_next/`.
- SPA route/country state changes fire virtual `page_view` once per distinct view without duplicating initial pageview.
- Google Ads `gclid`/`utm_*` parameters persist across OAuth redirects in `sessionStorage`/cookie.

---

### Task 1: SEO Configuration & Crawler Routes
**Files:**
- Create: `src/lib/seo-config.ts`, `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/manifest.ts`, `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx`, `src/app/api/indexnow/route.ts`
- Modify: `src/app/layout.tsx`, `src/app/page.tsx`

### Task 2: Indexable SSR Country Pages & Rich Snippets
**Files:**
- Create: `src/app/country/[code]/page.tsx`, `src/app/country/[code]/opengraph-image.tsx`
- Modify: `src/app/page.tsx`

### Task 3: Analytics, Engagement Heartbeat & Google Ads Conversion Infrastructure
**Files:**
- Create: `src/lib/analytics.ts`, `src/components/AnalyticsProvider.tsx`, `src/components/ConsentBanner.tsx`
- Modify: `src/app/layout.tsx`, `src/components/GlobeTakeApp.tsx`, `src/components/CountryHub.tsx`, `src/components/AuthModal.tsx`, `src/app/privacy/page.tsx`, `.env.example`

### Task 4: Verification Tests & Build Check
**Files:**
- Modify: `tests/agora-mundi.test.ts` (or add dedicated `tests/seo-analytics.test.ts`)
- Run: `npm test && npm run lint && npm run build`

### Task 5: Production Env, Git Push, Search Console & Bing Verification
- Set `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_GTM_ID`, `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_VERIFICATION`, `INDEXNOW_KEY` on Vercel.
- Commit & push to `main` (auto-deploys to Vercel).
- Verify live `robots.txt`, `sitemap.xml`, `og:image`, GTM/GA4 firing, Google Search Console verification + sitemap submission, and Bing Webmaster submission.
