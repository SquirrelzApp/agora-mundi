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
   - **YouTube Shorts:** Navigate directly to `https://studio.youtube.com/channel/UCTm79pKoiibMkWjPnqc_lBw/videos/upload?d=ud` → verify `Your channel: globeTake` → `upload_file(videoPath)` on `"Select files"` → `fill` Title (`job.captions.youtube.title`) & Description (`job.captions.youtube.description`) → verify `"No, it's not made for kids"` is checked → click `Visibility` tab → select `Public` → click `Publish` → capture `https://youtube.com/shorts/<id>`.
   - **TikTok:** Navigate to `https://www.tiktok.com/tiktokstudio/upload` → `upload_file(videoPath)` on the outer upload dropzone button (`Yüklemek için video seçin...`) → verify preview shows `globeTake` → click the caption editor (`Açıklama`), press `Control+a` then `Backspace`, and use **`type_text`** (NOT `fill`, because TikTok uses DraftJS) with `job.captions.tiktok.caption` → wait for checks (`Sorun tespit edilmedi`) → click `Paylaş` / `Post`.
   - **X (Twitter):** Navigate to `https://x.com/compose/post` → verify `@globetakecom` → `upload_file(videoPath)` on `"Add media"` → `fill` `"What's happening?"` with `job.captions.x.text` → wait for video preview to load → click `Post`.
   - **Instagram Reels:** Navigate to `https://www.instagram.com/globetakenews/` → verify `globetakenews` → click `Yeni Gönderi` → `Gönderi` → `upload_file(videoPath)` on `"Bilgisayardan seç"` → click `"Kırpmayı seç"` → select `"9:16 Portre"` → click `İleri` → click `İleri` → click `"Bir açıklama ekle..."` and use **`type_text`** with `job.captions.instagram.caption` → click `Paylaş` → wait for `"Reel videon paylaşıldı."`.
   - **Facebook Reels:** Navigate to `https://www.facebook.com/reels/create` → verify `"Ne düşünüyorsun, GlobeTake?"` (Page `61597706533908`) → `upload_file(videoPath)` on `"Video ekle veya sürükle ve bırak"` → focus `"Reels videonu açıkla..."` and use **`type_text`** with `job.captions.facebook.caption` → click `İleri` → wait for `"Reels videonu güvenle yayınlayabilirsin!"` → click `Gönderi`.
5. **Record state & cleanup**
   - `node --env-file=.env --import tsx scripts/social-pipeline/record-result.ts --job <jobFile> --results '<json>'`
