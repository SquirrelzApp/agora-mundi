# globeTake Social Video Pipeline — Publishing Runbook (`chrome-devtools-mcp`)

This runbook is executed by the Antigravity agent (both manually and via Scheduled Automation) to turn a fresh `globeTake` English `AgendaItem` into a V10 `r01` vertical video and publish it to all 5 social platforms.

## 1. Hard Account Isolation Guardrail

Before clicking upload or publish on **any** platform, verify the active account handle/ID in the browser UI:

| Platform | Allowed Account ONLY | NEVER TOUCH |
| :--- | :--- | :--- |
| **YouTube Shorts** | `@globetakecom` (`UCTm79pKoiibMkWjPnqc_lBw`) | `Anıl Çetin`, `KHAN İngilizce`, `ASMRShow`, `Kaan’ın Masalları`, `Makale Vadisi` |
| **TikTok** | `@globetake` | `@khan.ingilizce` |
| **X (Twitter)** | `@globetakecom` | `@MakaleVadisi` |
| **Instagram Reels** | `@globetakenews` | `@khaningilizce`, `@anilcetn` |
| **Facebook Reels** | Page `GlobeTake` (`61597706533908`) | Personal profile `Anıl Çetin` |

If the wrong account is active and cannot be switched cleanly to the allowed account, **ABORT that platform** and record `{ "status": "needs_manual_action", "reason": "Wrong active account" }`.

## 2. Anti-Bot / CAPTCHA / 2FA Rule

If any platform presents a login wall, 2FA prompt, CAPTCHA, or security checkpoint:
- **NEVER** attempt to bypass or solve it.
- Immediately stop for that platform, record `{ "status": "needs_manual_action", "reason": "<exact prompt>" }`, and continue to the remaining platforms.

## 3. End-to-End Execution Steps

1. **Select news**
   - Scheduled 4-hour run:
     `node --env-file=.env --import tsx scripts/social-pipeline/select-news.ts`
   - Breaking-only check:
     `node --env-file=.env --import tsx scripts/social-pipeline/select-news.ts --breaking-only`
   - If `selected === false`, stop cleanly.
2. **Generate V10 background artwork (API-free)**
   - Invoke `image-generator` with `job.imagePrompt` (vertical 9:16 portrait, Economist/FT gouache oil painting, zero text).
   - Copy/save the generated image to `job.render.imagePath` (`.social-pipeline/out/<agendaId>/bg.png`).
3. **Render V10 `r01` video**
   - `node scripts/social-pipeline/render-v10.mjs --job <jobFile>`
   - Verify `rendered === true`, `resolution === "1080x1920"`, `hasAudio === true`, and inspect `poster.jpg` if needed.
4. **Publish to 5 platforms via `chrome-devtools-mcp`**
   Use `videoPath` (`video.mp4`) and `job.captions.<platform>`:
   - **YouTube Shorts:** Navigate to `https://studio.youtube.com/channel/UCTm79pKoiibMkWjPnqc_lBw` → Create → Upload videos → `upload_file(videoPath)` → Title `job.captions.youtube.title` → Description `job.captions.youtube.description` → "No, it's not made for kids" → Visibility: Public → Publish.
   - **TikTok:** Navigate to `https://www.tiktok.com/tiktokstudio/upload` → Verify `@globetake` → `upload_file(videoPath)` → Caption `job.captions.tiktok.caption` → Post.
   - **X (Twitter):** Navigate to `https://x.com/compose/post` → Verify `@globetakecom` → `upload_file(videoPath)` → Text `job.captions.x.text` → Post.
   - **Instagram Reels:** Navigate to `https://www.instagram.com/globetakenews/` → Verify `@globetakenews` → Create → Post/Reel → `upload_file(videoPath)` → Next → Next → Caption `job.captions.instagram.caption` → Share.
   - **Facebook Reels:** Navigate to `https://www.facebook.com/profile.php?id=61597706533908` (switch into Page `GlobeTake` if needed) → Create Reel (`https://www.facebook.com/reels/create`) → `upload_file(videoPath)` → Caption `job.captions.facebook.caption` → Publish.
5. **Record state & cleanup**
   - `node --env-file=.env --import tsx scripts/social-pipeline/record-result.ts --job <jobFile> --results '<json>'`
