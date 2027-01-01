import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const DEFAULT_AUDIO = path.resolve(
  process.cwd(),
  "scripts/social-pipeline/assets/v10.wav"
);

const FONT_HEAD = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=JetBrains+Mono:wght@600;700&family=Playfair+Display:ital,wght@0,700;0,900;1,500;1,700&display=swap" rel="stylesheet">
`;

function parseArgs(argv) {
  const args = {
    jobPath: "",
    imagePath: "",
    outPath: "",
    audioPath: DEFAULT_AUDIO,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--job" && argv[i + 1]) args.jobPath = argv[++i];
    else if (a === "--image" && argv[i + 1]) args.imagePath = argv[++i];
    else if (a === "--out" && argv[i + 1]) args.outPath = argv[++i];
    else if (a === "--audio" && argv[i + 1]) args.audioPath = argv[++i];
  }
  return args;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fitSummary(text, maxLen = 185) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastSentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (lastSentence > maxLen * 0.55) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-]+$/, "")}…`;
}

function computeHeadlineFontSize(headline) {
  const len = headline.length;
  if (len <= 42) return 64;
  if (len <= 58) return 58;
  if (len <= 76) return 52;
  return 46;
}

function computeSummaryFontSize(summary) {
  const len = summary.length;
  if (len <= 110) return 29;
  if (len <= 140) return 27;
  return 25;
}

function buildV10R01Html(job) {
  const badgeText = escapeHtml(job.render?.badgeText || job.story.category || "WORLD");
  const displayDate = escapeHtml(job.story.displayDate || "");
  const flagEmoji = escapeHtml(job.country.flagEmoji || "🌍");
  const locationLine = escapeHtml(
    job.render?.locationLine ||
      [job.country.name, job.country.capital].filter(Boolean).join(" • ").toUpperCase()
  );
  const headline = String(job.story.headline || "").trim();
  const summary = fitSummary(job.story.summary || "");
  const h1Size = computeHeadlineFontSize(headline);
  const subSize = computeSummaryFontSize(summary);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${FONT_HEAD}
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1080px;
    height: 1920px;
    overflow: hidden;
    background: transparent;
    -webkit-font-smoothing: antialiased;
    font-family: 'Inter', 'Ubuntu', sans-serif;
    color: #FFFFFF;
  }
  .emoji { font-family: "Noto Color Emoji", sans-serif; font-weight: 400; }

  /* Subtle top scrim under status bar / Reels header (0..210px) */
  .top-grad {
    position: absolute; top: 0; left: 0; right: 0; height: 340px;
    background: linear-gradient(
      180deg,
      rgba(11,17,32,0.92) 0%,
      rgba(11,17,32,0.72) 55%,
      rgba(11,17,32,0) 100%
    );
  }

  /* Safe-zone masthead: sits below top Reels/TikTok/Shorts UI (top: 195px)
     Horizontal padding 130px clears center-crop on tall 19.5:9 / 20:9 mobile screens
     with comfortable left/right breathing room and aligns with the editorial gridline */
  .masthead {
    position: absolute; top: 195px; left: 0; right: 0; height: 92px;
    background: rgba(15, 23, 42, 0.90);
    border-top: 1px solid rgba(212, 175, 55, 0.25);
    border-bottom: 6px solid rgba(212, 175, 55, 0.25);
    padding: 0 130px;
    display: flex; align-items: center; justify-content: space-between;
  }
  .logo-wrap { display: flex; align-items: center; gap: 16px; }
  .badge {
    background: #B91C1C; color: #FFFFFF; padding: 8px 15px;
    font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 700;
    letter-spacing: 0.08em; text-transform: uppercase;
    border-radius: 4px;
  }
  .brand {
    font-family: 'Playfair Display', 'DejaVu Serif', serif;
    font-weight: 900; font-size: 40px; letter-spacing: -0.02em;
  }
  .date {
    font-family: 'JetBrains Mono', monospace;
    font-size: 20px; color: #CBD5E1; letter-spacing: 0.06em;
  }

  /* Deep navy bottom gradient covering editorial zone + clean dark bed for platform UI */
  .bot-grad {
    position: absolute; inset: auto 0 0 0; height: 1180px;
    background: linear-gradient(
      180deg,
      rgba(11,17,32,0) 0%,
      rgba(11,17,32,0.68) 26%,
      rgba(11,17,32,0.94) 52%,
      #0B1120 74%,
      #0B1120 100%
    );
  }

  /* Safe-zone editorial block:
     - left: 130px clears center-crop on tall 19.5:9 (97px) / 20:9 (108px) full-screen
       mobile viewports with 22–33px visible breathing room and aligns with the masthead
     - right: 165px clears IG/TikTok/Shorts right-side Like/Comment/Share buttons
     - bottom: 445px clears IG/TikTok/Shorts profile + Follow + caption + audio bar */
  .editorial {
    position: absolute;
    left: 130px;
    right: 165px;
    bottom: 445px;
  }
  .cat-row {
    display: flex; align-items: center; gap: 14px;
    font-family: 'JetBrains Mono', monospace; font-size: 22px;
    font-weight: 700; color: #D4AF37; letter-spacing: 0.14em;
    margin-bottom: 18px;
  }
  .cat-row .loc { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 620px; }
  .line { flex: 1; min-width: 36px; height: 2px; background: rgba(212,175,55,0.55); }
  h1 {
    font-family: 'Playfair Display', 'DejaVu Serif', serif;
    font-size: ${h1Size}px; font-weight: 900; line-height: 1.08;
    letter-spacing: -0.02em;
    text-wrap: balance;
    text-shadow: 0 2px 14px rgba(0, 0, 0, 0.45);
  }
  .sub {
    margin-top: 18px; font-size: ${subSize}px; line-height: 1.42;
    color: #E2E8F0; font-weight: 500;
  }
  .cta-strip {
    margin-top: 24px;
    padding-top: 18px;
    border-top: 1.5px solid rgba(212, 175, 55, 0.45);
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    font-family: 'JetBrains Mono', monospace; font-size: 20px; color: #CBD5E1;
  }
  .cta-strip strong {
    color: #FDE68A;
    font-weight: 700;
  }
</style>
</head>
<body>
  <div class="top-grad"></div>
  <div class="masthead">
    <div class="logo-wrap">
      <span class="badge">${badgeText}</span>
      <span class="brand">globeTake</span>
    </div>
    <span class="date">${displayDate}</span>
  </div>
  <div class="bot-grad"></div>
  <div class="editorial">
    <div class="cat-row">
      <span class="loc"><span class="emoji">${flagEmoji}</span> ${locationLine}</span>
      <span class="line"></span>
    </div>
    <h1>${escapeHtml(headline)}</h1>
    <p class="sub">${escapeHtml(summary)}</p>
    <div class="cta-strip">
      <span>Sources &amp; debate:</span>
      <strong>globetake.com/agenda</strong>
    </div>
  </div>
</body>
</html>`;
}

function getMotionFilter(motion, frames, fps) {
  switch (motion) {
    case "zoom-in-slow":
      return `scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,zoompan=z='min(zoom+0.00028,1.09)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps}`;
    case "zoom-out":
      return `scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,zoompan=z='if(eq(on,1),1.10,max(zoom-0.00032,1.0))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps}`;
    case "pan-right":
      return `scale=2380:4230:force_original_aspect_ratio=increase,crop=2380:4230,zoompan=z=1.08:x='(iw-iw/zoom)*(on/${frames})':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps}`;
    case "pan-left":
    default:
      return `scale=2380:4230:force_original_aspect_ratio=increase,crop=2380:4230,zoompan=z=1.08:x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps}`;
  }
}

function resolveBackgroundImage(job, explicitPath) {
  if (explicitPath && fs.existsSync(explicitPath)) return path.resolve(explicitPath);
  const candidates = [
    job.render?.imagePath,
    path.join(job.render.outDir, "bg.png"),
    path.join(job.render.outDir, "bg.jpg"),
    path.join(job.render.outDir, "bg.jpeg"),
    path.join(job.render.outDir, "bg.webp"),
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return path.resolve(c);
  }
  throw new Error(`No background image found in ${job.render.outDir}. Pass --image <path>.`);
}

function renderOverlayPng(htmlContent, outDir) {
  const htmlPath = path.join(outDir, "overlay.html");
  const pngPath = path.join(outDir, "overlay.png");
  fs.writeFileSync(htmlPath, htmlContent, "utf8");

  execFileSync(
    "google-chrome",
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--default-background-color=00000000",
      "--virtual-time-budget=6000",
      "--window-size=1080,1920",
      `--screenshot=${pngPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: "pipe" }
  );

  if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size < 1024) {
    throw new Error(`Overlay PNG generation failed at ${pngPath}`);
  }
  return pngPath;
}

function probeVideo(mp4Path) {
  const raw = execFileSync(
    "ffprobe",
    [
      "-v", "error",
      "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate",
      "-of", "json",
      mp4Path,
    ],
    { encoding: "utf8" }
  );
  return JSON.parse(raw);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.jobPath) {
    console.error("Usage: node scripts/social-pipeline/render-v10.mjs --job <path/to/job.json> [--image <bg>] [--out <video.mp4>]");
    process.exit(1);
  }

  const jobFile = path.resolve(args.jobPath);
  const job = JSON.parse(fs.readFileSync(jobFile, "utf8"));
  const outDir = path.resolve(job.render?.outDir || path.dirname(jobFile));
  fs.mkdirSync(outDir, { recursive: true });

  const imgPath = resolveBackgroundImage(job, args.imagePath);
  const audioPath = path.resolve(args.audioPath);
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio bed not found: ${audioPath}`);
  }

  const outMp4 = path.resolve(args.outPath || job.render?.videoPath || path.join(outDir, "video.mp4"));
  const outPoster = path.resolve(job.render?.posterPath || path.join(outDir, "poster.jpg"));

  const duration = Number(job.render?.durationSec || 10.5);
  const fps = Number(job.render?.fps || 30);
  const frames = Math.round(duration * fps);
  const motion = job.render?.motion || "zoom-in-slow";
  const progressColor = (job.render?.progressColor || "#D4AF37").replace("#", "0x");
  const progressY = 281;

  const html = buildV10R01Html(job);
  const overlayPng = renderOverlayPng(html, outDir);
  const motionFilter = getMotionFilter(motion, frames, fps);

  const filterComplex = [
    `[0:v]${motionFilter},trim=duration=${duration},setpts=PTS-STARTPTS[bg]`,
    `[1:v]scale=1080:1920,trim=duration=${duration},setpts=PTS-STARTPTS[ov]`,
    `[bg][ov]overlay=0:0:format=auto[comp]`,
    `[comp][2:v]overlay=x='-W+(W*t/${duration})':y=${progressY}:shortest=1,format=yuv420p[vout]`,
  ].join(";");

  execFileSync(
    "ffmpeg",
    [
      "-y", "-hide_banner", "-loglevel", "error",
      "-loop", "1", "-i", imgPath,
      "-loop", "1", "-i", overlayPng,
      "-f", "lavfi", "-i", `color=c=${progressColor}:s=1080x6:r=${fps}:d=${duration}`,
      "-i", audioPath,
      "-filter_complex", filterComplex,
      "-map", "[vout]",
      "-map", "3:a",
      "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
      "-c:v", "libx264", "-preset", "medium", "-crf", "24",
      "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-t", String(duration),
      outMp4,
    ],
    { stdio: "inherit" }
  );

  execFileSync(
    "ffmpeg",
    [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", "3.5", "-i", outMp4,
      "-frames:v", "1", "-q:v", "2",
      outPoster,
    ],
    { stdio: "inherit" }
  );

  const probe = probeVideo(outMp4);
  const videoStream = probe.streams?.find((s) => s.codec_type === "video");
  const audioStream = probe.streams?.find((s) => s.codec_type === "audio");
  const sizeMb = Number((fs.statSync(outMp4).size / (1024 * 1024)).toFixed(2));

  console.log(
    JSON.stringify(
      {
        rendered: true,
        agendaId: job.agendaId,
        template: "v10-r01",
        videoPath: outMp4,
        posterPath: outPoster,
        overlayPath: overlayPng,
        sizeMb,
        durationSec: Number(Number(probe.format?.duration || duration).toFixed(2)),
        resolution: videoStream ? `${videoStream.width}x${videoStream.height}` : "unknown",
        hasAudio: Boolean(audioStream),
      },
      null,
      2
    )
  );
}

main();
