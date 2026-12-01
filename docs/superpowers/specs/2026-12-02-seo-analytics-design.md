# globeTake SEO, Search Visibility & Google Ads Analytics Design

**Date:** 2026-12-02
**Domain:** `https://globetake.com` (`agora-mundi` on Vercel)
**Goal:** Maximize search engine discoverability and organic CTR across Google, Bing, Yandex, and social crawlers, and build a complete GA4 + GTM + Google Ads conversion and engagement tracking pipeline.

## 1. Identifiers & Platform Accounts Created
- **Google Analytics 4 Property:** `globeTake (globetake.com)`
  - Measurement ID: `G-65QPPJQ09B`
  - Web Stream ID: `16458532897`
  - Enhanced Measurement: Enabled (`page_view`, `scroll`, `outbound_click`, `site_search`, `video_engagement`, `file_download`)
- **Google Tag Manager Container:** `globetake.com`
  - Container ID: `GTM-5NB2ND9Z`
  - Published Tag: Google Analytics (`G-65QPPJQ09B`) on `Initialization - All Pages` + User-Provided Data + Automatic Event Detection.
- **Google Ads:** Account `775-591-1527` (pending user billing confirmation). Code supports `NEXT_PUBLIC_GOOGLE_ADS_ID` (`AW-...`) + `GTM-5NB2ND9Z` so conversion tags work immediately once billing is confirmed.

## 2. Technical & On-Page SEO Architecture
- **Canonical Site Config (`src/lib/seo-config.ts`):**
  - Centralize `SITE_URL` (`https://globetake.com`, derived from `NEXT_PUBLIC_APP_URL` with safe production fallback), brand metadata, high-CTR title templates, keywords, and JSON-LD builders (`WebSite` with `SearchAction`, `Organization`, `BreadcrumbList`, `CollectionPage`/`DiscussionForumPosting`).
- **Root Metadata (`src/app/layout.tsx`):**
  - `metadataBase`, canonical `/`, rich Open Graph (`summary_large_image` Twitter card + 1200x630 dynamic `opengraph-image.tsx`), search engine verification meta tags (`google`, `msvalidate.01`, `yandex-verification`), robots directives (`index, follow, max-image-preview:large, max-snippet:-1`).
- **Crawler & App Manifest Routes:**
  - `src/app/robots.ts`: Allow `/` and `/country/*`, disallow `/api/`, reference `https://globetake.com/sitemap.xml`.
  - `src/app/sitemap.ts`: Dynamic XML sitemap with `/` (hourly, priority 1.0), `/privacy`, and all 174 `/country/[code]` routes (plus database `lastUpdatedAt` with graceful fallback to `WORLD_COUNTRIES` catalog if DB is unreachable at build time).
  - `src/app/manifest.ts`: PWA `manifest.webmanifest` for installability & mobile search signals.
  - `src/app/opengraph-image.tsx` & `src/app/country/[code]/opengraph-image.tsx`: High-contrast branded 1200x630 social cards for maximum CTR on Google Discover, X, LinkedIn, and WhatsApp.
  - IndexNow verification key route (`src/app/api/indexnow/route.ts` or static key file) for instant Bing/Yandex indexing notifications.
- **Indexable Country SSR Pages (`src/app/country/[code]/page.tsx`):**
  - Renders full SSR country overview, live 3-slot agendas, summaries, sources, top civic comments, internal links to neighbor/regional countries, JSON-LD `DiscussionForumPosting`/`BreadcrumbList`, and an interactive button/view linking seamlessly into the 3D Globe (`/?country=CODE`).
  - Also enrich `src/app/page.tsx` with SSR initial stats/top headlines (visually integrated or accessible semantic summary + JSON-LD `WebSite`/`ItemList`) so crawlers landing on `/` see rich real content immediately without waiting for client `fetch()`.
  - Add clean `generateMetadata` on `/` when `?country=XX` is visited so shared `?country=TR` links also get country-specific title/description/OG metadata and canonical pointing cleanly to `/country/tr` (or canonical `/`).

## 3. Analytics, Visitor Duration & Google Ads Pipeline
- **Tracking Architecture (`src/lib/analytics.ts` + `src/components/AnalyticsProvider.tsx`):**
  - **Consent Mode v2 (`default`):** Initialize `gtag('consent', 'default', ...)` safely before GTM loads, paired with a compact, non-blocking cookie preference pill (`src/components/ConsentBanner.tsx`) that persists choice in `localStorage`/`cookie` and calls `gtag('consent', 'update', ...)`.
  - **GTM + `gtag` Integration:** Load `GTM-5NB2ND9Z` with `fetchPriority="low"` / `afterInteractive`, define `window.dataLayer` and `window.gtag` before script execution so all `gtag('event', ...)` calls queue reliably.
  - **Attribution Persistence (`gclid`, `gbraid`, `wbraid`, `utm_*`):** Capture landing query parameters into `sessionStorage` / first-party cookie so attribution survives client navigation and Google OAuth redirects.
  - **Visitor Count, Active Stay Duration & Engagement:**
    - Track SPA virtual `page_view` whenever selected country/slot changes (`/?country=TR&slot=A`).
    - Track active visible engagement heartbeats (`engaged_time_milestone` at 15s, 30s, 60s, 180s, 300s + `session_engagement_summary` on `visibilitychange`/`pagehide` with `active_seconds`) so exact time-on-site is captured accurately even for single-page visits.
    - Track scroll milestones (`25%`, `50%`, `75%`, `90%`).
    - Track high-intent events: `country_select`, `agenda_view`, `source_outbound_click`, `comment_submit`, `comment_like`, `user_follow`, `sign_up_start`, `sign_up`, `login`, `language_change`.
  - **Vercel Web Analytics & Speed Insights:** Enable Vercel Web Analytics in Vercel dashboard and optionally add `@vercel/analytics` + `@vercel/speed-insights` (if compatible with existing setup) for Core Web Vitals monitoring.
  - **Privacy Policy Update (`src/app/privacy/page.tsx`):** Disclose GA4, GTM, and Google Ads measurement/consent controls transparently.
