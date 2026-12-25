# globeTake Automated Social Video Pipeline — Design Spec

**Date:** 2026-12-25 (updated from 2026-12-20)
**Project:** `agora-mundi` (globeTake — `https://globetake.com`)
**Status:** Approved — Ready for Local Dry-Run & Automation

## 1. Intent & Why

Automatically monitor `globeTake`'s daily English news agendas (`AgendaItem` in PostgreSQL), continuously pick the highest-priority fresh stories, generate a matching Economist / Financial Times oil-painting / gouache visual **without paid image API calls**, turn it into a vertical 9:16 short-form video (`V10` / `r01` Classic Gold Masthead template) with crisp HTML→PNG typography overlay and shared ambient music (`v10.wav`), and automatically publish it via browser to **5 platforms: YouTube Shorts, TikTok, X (Twitter), Instagram Reels, and Facebook Reels**.

Running the pipeline under Antigravity's built-in `image-generator` (Pro subscription quota) and `chrome-devtools-mcp` (`--autoConnect`) keeps API costs at **\$0** while staying portable from the local PC to a 24/7 Linux VPS + lightweight desktop later.

## 2. Finalized Decisions

- **Language:** English only.
- **Visual & Video Template:** **V10 `r01` (Classic Gold `#D4AF37`)** — Economist / Financial Times oil-painting / gouache editorial cover aesthetic. Every AI-generated image must visually identify the story's country immediately (iconic architecture, landmarks, geographic/cultural cues) with **zero baked-in text**.
- **Video Spec:** `1080×1920` (9:16), `30fps`, `10.5s`, H.264/AAC MP4 (`+faststart`), shared `v10.wav` ambient bed (no voiceover), `#D4AF37` bottom progress bar, subtle Ken Burns motion (`zoom-in-slow`, `zoom-out`, `pan-right`, `pan-left`).
- **Overlay Technique:** Headless Chrome (`google-chrome --headless=new`) renders HTML/CSS (`Playfair Display` + `Inter` + `JetBrains Mono` + `Noto Color Emoji`) into a transparent `1080×1920` PNG overlay, composited via FFmpeg over the Ken Burns background.
- **Deep Link:** Each post links to `https://globetake.com/agenda/<agendaId>` (already implemented in `src/app/agenda/[id]/page.tsx`, pending deploy before live publishing).
- **Cadence:** **At least 6 videos/day** (every 4 hours via `CRON_TZ=Europe/Istanbul`) **plus breaking-news override** (an extra publish trigger when an ultra-fresh, high-priority `HOT` story arrives that exceeds the breaking score threshold).
- **Publishing Mode:** **Fully automated from day 1** via `chrome-devtools-mcp` (`--autoConnect`) across all 5 platforms. On login expiration, 2FA, or CAPTCHA, the pipeline **never** attempts to bypass — it stops for that platform, records `needs_manual_action`, and continues to the remaining platforms.
- **Target Accounts (Strict Isolation):**
  - YouTube Shorts: `@globetakecom` (Channel ID: `UCTm79pKoiibMkWjPnqc_lBw`)
  - TikTok: `@globetake`
  - X (Twitter): `@globetakecom`
  - Instagram Reels: `@globetakenews`
  - Facebook Reels: `GlobeTake` (`profile.php?id=61597706533908`)
  - **NEVER touch:** X `@MakaleVadisi`, IG `@khaningilizce` / `@anilcetn`, TikTok `@khan.ingilizce`, or any YouTube channel other than `UCTm79pKoiibMkWjPnqc_lBw`.

## 3. Architecture & Pipeline Flow (`scripts/social-pipeline/`)

```text
[Antigravity Scheduled Automation — CRON_TZ=Europe/Istanbul]
   • Scheduled run every 4 hours (6/day baseline)
   • Optional breaking-news check (`select-news.ts --breaking-only`)
          │
          ▼
1. SELECT NEWS  (`scripts/social-pipeline/select-news.ts`)
   - Queries PostgreSQL `AgendaItem` + `Country` (read-only via Prisma)
   - Excludes IDs and near-duplicate headlines already in `.social-pipeline/state.json`
   - Ranks by recency, country tempo (`HOT` > `MODERATE` > `STABLE`), source count,
     comment activity, and anti-repeat country/category cooldown
   - Supports `--breaking-only` (only returns a story if score >= breaking threshold
     and age <= 3 hours, respecting minimum cooldown between breaking posts)
   - Writes `.social-pipeline/out/<agendaId>/job.json` with:
     • V10 Economist/FT oil-painting image prompt (with country visual cues, no text)
     • Platform-tailored English captions, titles, hashtags, and `/agenda/<id>` link
     • Render metadata (headline, summary, country, flag, capital, category, date, motion)
          │
          ▼
2. GENERATE IMAGE  (Antigravity `image-generator` — API-free)
   - Generates vertical 9:16 oil-painting/gouache artwork (no baked-in text)
   - Saved to `.social-pipeline/out/<agendaId>/bg.png` (or `.jpg`)
          │
          ▼
3. RENDER VIDEO  (`scripts/social-pipeline/render-v10.mjs`)
   - Reads `job.json` + `bg.png` + `scripts/social-pipeline/assets/v10.wav`
   - Auto-scales headline/summary typography so long text never clips on 9:16
   - Renders transparent `overlay.png` via headless Chrome (`1080×1920`)
   - Composites Ken Burns motion + overlay + `#D4AF37` progress bar + `v10.wav` via FFmpeg
   - Outputs `.social-pipeline/out/<agendaId>/video.mp4` + `poster.jpg`
          │
          ▼
4. PUBLISH VIA BROWSER  (`chrome-devtools-mcp` — `--autoConnect`)
   - Verifies active account handle/ID before every upload (hard guardrail)
   - Uploads `video.mp4` + platform-tailored caption to all 5 platforms:
     YouTube Shorts → TikTok → X → Instagram Reels → Facebook Reels
   - On login/2FA/CAPTCHA: pauses that platform and records `needs_manual_action`
          │
          ▼
5. RECORD STATE & CLEANUP  (`scripts/social-pipeline/record-result.ts`)
   - Updates `.social-pipeline/state.json` atomically with per-platform statuses
   - Removes temporary media folders older than 7 days (configurable)
```

## 4. State & File Layout

- `scripts/social-pipeline/config.ts` — Platform targets, protected-account blocklist, scoring & breaking-news thresholds.
- `scripts/social-pipeline/state.ts` — Atomic `.social-pipeline/state.json` persistence, duplicate/cooldown checks, 7-day media retention cleanup.
- `scripts/social-pipeline/select-news.ts` — Read-only Prisma news selector + V10 visual prompt & 5-platform copy generator.
- `scripts/social-pipeline/render-v10.mjs` — Parameterized `r01` Classic Gold HTML→PNG + FFmpeg video renderer.
- `scripts/social-pipeline/record-result.ts` — Records publish outcomes & runs media retention cleanup.
- `scripts/social-pipeline/publish-guide.md` — Exact `chrome-devtools-mcp` publishing checklist and account-isolation guardrails.
- `scripts/social-pipeline/assets/v10.wav` — Shared ambient soundtrack (`1.8 MB`).
- `.social-pipeline/` (gitignored) — Runtime `state.json` and `out/<agendaId>/` working artifacts.

## 5. Verification Plan

1. Run local `--dry-run` end-to-end: `select-news.ts --dry-run` → `image-generator` → `render-v10.mjs` → visual poster inspection → `record-result.ts --dry-run`.
2. Deploy `/agenda/[id]` changes to `https://globetake.com` so deep links resolve live.
3. Run first live test across the 5 platforms via `chrome-devtools-mcp` and verify URLs + account isolation.
4. Enable Antigravity Scheduled Automation (`CRON_TZ=Europe/Istanbul`).
