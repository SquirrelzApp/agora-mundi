import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  BREAKING_KEYWORDS,
  MOTION_PRESETS,
  MotionPreset,
  OUT_DIR,
  SCORING_CONFIG,
  SITE_URL,
} from "./config";
import {
  isAlreadyProcessed,
  isNearDuplicateHeadline,
  loadState,
  PipelineState,
} from "./state";

const prisma = new PrismaClient();

/**
 * Curated iconic visual cues so the Economist / FT oil-painting background
 * makes the country immediately recognizable without any text or flags baked in.
 */
const COUNTRY_VISUAL_CUES: Record<string, string> = {
  US: "the U.S. Capitol dome, marble classical columns, Washington D.C. avenues, warm autumn sky",
  GB: "Big Ben and the Palace of Westminster, the River Thames, a classic red double-decker bus, moody London sky",
  FR: "the Eiffel Tower in the soft distance, Parisian Haussmann zinc rooftops, the Seine river bridges",
  DE: "the Brandenburg Gate, Reichstag glass dome, classic Berlin limestone architecture",
  IT: "the Colosseum and Roman terracotta rooftops, Renaissance domes, warm golden Mediterranean light",
  ES: "Madrid grand Beaux-Arts avenues or Sagrada Familia spires, terracotta Spanish rooftops, warm Iberian sunlight",
  GR: "the Parthenon atop the Acropolis in Athens, white marble columns, golden Aegean sunset",
  TR: "the Bosphorus strait, historic Ottoman mosque silhouettes and bridges of Istanbul, golden dusk",
  JP: "Mount Fuji on the horizon, Tokyo modern skyline blended with traditional wooden eaves and glowing lanterns",
  CN: "Beijing traditional curved palace roofs alongside sleek modern financial skyscrapers, misty atmospheric light",
  IN: "India Gate in New Delhi, sandstone Mughal-era domes, warm saffron-gold twilight",
  BR: "Rio de Janeiro Sugarloaf Mountain and sweeping coastal skyline, lush tropical hills at sunset",
  CA: "Parliament Hill gothic towers in Ottawa, maple-lined avenues, crisp northern sky",
  AU: "Sydney Opera House sails and Harbour Bridge over deep blue water at golden hour",
  RU: "St. Basil's colorful onion domes and Kremlin brick towers along the Moskva River under dramatic clouds",
  UA: "Kyiv golden-domed cathedrals overlooking the Dnipro River, dramatic painterly sky",
  KR: "Seoul Namsan Tower and traditional Bukchon tiled rooftops framed by modern glass towers",
  MX: "Mexico City Palacio de Bellas Artes golden dome, historic stone plazas, dramatic highland sky",
  AR: "Buenos Aires Obelisco and grand European-style boulevards under warm twilight",
  ZA: "Table Mountain towering above Cape Town harbor, dramatic coastal clouds",
  EG: "the Great Pyramids of Giza and Cairo historic minarets along the Nile at golden dusk",
  SA: "Riyadh Kingdom Centre tower and desert sandstone architecture under warm amber twilight",
  AE: "Dubai Burj Khalifa silhouette and sleek futuristic skyline over calm Persian Gulf waters",
  IL: "Jerusalem ancient golden limestone walls and domes under dramatic Mediterranean light",
  IR: "Tehran Azadi Tower and snow-dusted Alborz mountains in the background, warm ochre twilight",
  NL: "Amsterdam narrow gabled canal houses, arched brick bridges, calm reflective waterways",
  SE: "Stockholm Gamla Stan colorful waterfront facades and spires reflected in calm Nordic water",
  NO: "Oslo waterfront and dramatic steep Norwegian fjords under crisp northern twilight",
  CH: "Swiss Alpine peaks rising behind historic Bernese or Zurich clocktowers and lakes",
  PL: "Warsaw Old Town colorful historic facades beside modern glass towers along the Vistula",
  BE: "Brussels Grand-Place ornate gilded guildhalls and European quarter glass buildings",
  PT: "Lisbon terracotta hillsides, iconic yellow tramway, and the Tagus river bridge",
  IE: "Dublin Georgian brick architecture, Ha'penny Bridge over the River Liffey, misty green sky",
  AT: "Vienna neoclassical palaces, ornate baroque domes, and grand Ringstrasse avenues",
  ID: "Jakarta skyline and traditional Javanese tiered roofs under warm tropical sunset",
  NG: "Lagos coastal skyline, Lekki-Ikoyi cable-stayed bridge, vibrant warm West African twilight",
  KE: "Nairobi modern skyline with acacia silhouettes and warm East African sunset",
  PK: "Islamabad Faisal Mosque white geometric minarets against the Margalla Hills",
  TW: "Taipei 101 tower rising above misty green mountains and warm lantern-lit streets",
  VN: "Hanoi historic yellow colonial facades and Hoan Kiem lake bridge under misty twilight",
  TH: "Bangkok ornate golden temple spires beside the Chao Phraya River and modern skyline",
  PH: "Manila Bay golden sunset, historic Intramuros stone walls and modern Makati towers",
  CO: "Bogota Andean mountain backdrop, red-brick colonial rooftops and modern plazas",
  CL: "Santiago skyline framed by the snow-capped Andes mountains at golden dusk",
  PE: "Lima historic wooden balconies or Andean terraced mountains under dramatic golden clouds",
};

interface ParsedSource {
  title?: string;
  publisher?: string;
  url?: string;
  publishedAt?: string;
}

export interface PipelineJob {
  agendaId: string;
  template: "v10-r01";
  selectedAt: string;
  dryRun: boolean;
  isBreaking: boolean;
  score: number;
  scoreBreakdown: Record<string, number>;
  country: {
    code: string;
    name: string;
    capital: string | null;
    region: string;
    flagEmoji: string;
    tempo: string;
    mapX: number;
    mapY: number;
  };
  story: {
    headline: string;
    summary: string;
    category: string;
    slot: string;
    publishedAt: string;
    displayDate: string;
    agendaUrl: string;
    sourceCount: number;
    publishers: string[];
  };
  render: {
    motion: MotionPreset;
    durationSec: number;
    fps: number;
    progressColor: string;
    badgeText: string;
    locationLine: string;
    outDir: string;
    imagePath: string;
    videoPath: string;
    posterPath: string;
  };
  imagePrompt: string;
  captions: {
    youtube: { title: string; description: string; tags: string[] };
    tiktok: { caption: string };
    x: { text: string };
    instagram: { caption: string };
    facebook: { caption: string };
  };
}

function parseArgs(argv: string[]) {
  const args = {
    dryRun: false,
    breakingOnly: false,
    agendaId: "" as string,
    limit: 120,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--breaking-only") args.breakingOnly = true;
    else if (a === "--agenda-id" && argv[i + 1]) args.agendaId = argv[++i];
    else if (a === "--limit" && argv[i + 1]) args.limit = Number(argv[++i]) || 120;
  }
  return args;
}

function safeParseSources(sourcesJson: string): ParsedSource[] {
  try {
    const parsed = JSON.parse(sourcesJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDisplayDate(d: Date): string {
  const day = String(d.getUTCDate()).padStart(2, "0");
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${day} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function toHashtag(raw: string): string {
  const words = raw
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  const pascal = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join("");
  return `#${pascal}`;
}

function truncateClean(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-]+$/, "")}…`;
}

function buildImagePrompt(params: {
  countryCode: string;
  countryName: string;
  capital: string | null;
  region: string;
  category: string;
  headline: string;
  summary: string;
}): string {
  const cues =
    COUNTRY_VISUAL_CUES[params.countryCode.toUpperCase()] ??
    `iconic recognizable landmarks, traditional and modern architecture, skyline, and cultural scenery of ${params.countryName}${params.capital ? ` (${params.capital})` : ""} in ${params.region}`;

  return [
    "Editorial magazine cover illustration in the style of The Economist and Financial Times: rich textured oil painting and gouache on heavy canvas, visible confident brushstrokes, dramatic cinematic lighting, deep navy twilight and warm amber-gold highlights.",
    `Subject representing a major ${params.category.toLowerCase()} story in ${params.countryName}: "${params.headline}".`,
    `The country ${params.countryName} MUST be unmistakably recognizable at first glance through iconic geography and architecture: ${cues}.`,
    `Incorporate subtle symbolic editorial storytelling elements evoking: ${truncateClean(params.summary || params.headline, 180)}.`,
    "Vertical 9:16 portrait composition. Place the primary iconic landmark and focal visual subject clearly in the upper-middle window (roughly 18% to 52% from the top of the frame), leaving darker atmospheric deep-navy shadows across the lower half so editorial typography sits cleanly above mobile Reels/Shorts UI.",
    "STRICTLY NO text, NO letters, NO numbers, NO words, NO headlines, NO newspaper print, NO signage, NO watermarks, NO logos, NO UI elements, NO borders, NO split panels.",
  ].join(" ");
}

function buildCaptions(params: {
  agendaId: string;
  countryName: string;
  flagEmoji: string;
  category: string;
  headline: string;
  summary: string;
  isBreaking: boolean;
}) {
  const agendaUrl = `${SITE_URL}/agenda/${params.agendaId}`;
  const countryTag = toHashtag(params.countryName);
  const catTag = toHashtag(params.category);
  const commonTags = [countryTag, catTag, "#WorldNews", "#GlobalNews", "#globeTake"].filter(Boolean);
  const prefix = params.isBreaking ? "BREAKING • " : "";

  // YouTube Shorts (Title <= 100 chars)
  const ytTitleRaw = `${params.flagEmoji} ${prefix}${params.headline} #Shorts`;
  const ytTitle = ytTitleRaw.length <= 98
    ? ytTitleRaw
    : `${params.flagEmoji} ${truncateClean(params.headline, 85)} #Shorts`;

  const ytDescription = [
    `${params.flagEmoji} ${params.countryName} — ${params.headline}`,
    "",
    truncateClean(params.summary, 240),
    "",
    `Read verified sources & join the open debate on globeTake:`,
    agendaUrl,
    "",
    [...commonTags, "#Shorts", "#News"].join(" "),
  ].join("\n");

  // TikTok
  const tiktokCaption = [
    `${params.flagEmoji} ${prefix}${params.headline}`,
    truncateClean(params.summary, 140),
    `Sources & open debate → globetake.com`,
    [...commonTags, "#NewsTok", "#Geopolitics"].join(" "),
  ].join("\n\n");

  // X (Twitter) — <= 280 chars (URL counts as 23 chars on X)
  const xHeader = `${params.flagEmoji} ${prefix}${params.headline}`;
  const xTags = [countryTag, "#WorldNews", "#globeTake"].filter(Boolean).join(" ");
  const maxSummaryForX = Math.max(0, 272 - xHeader.length - 2 - 24 - 2 - xTags.length - 2);
  const xSummary = maxSummaryForX >= 45 ? truncateClean(params.summary, maxSummaryForX) : "";
  const xText = xSummary
    ? `${xHeader}\n\n${xSummary}\n\n${agendaUrl}\n${xTags}`
    : `${xHeader}\n\n${agendaUrl}\n${xTags}`;

  // Instagram Reels
  const igCaption = [
    `${params.flagEmoji} ${prefix}${params.headline}`,
    "",
    truncateClean(params.summary, 220),
    "",
    `Full verified sources & global debate at globetake.com (link in bio).`,
    "",
    [...commonTags, "#BreakingNews", "#Geopolitics", "#Reels"].join(" "),
  ].join("\n");

  // Facebook Reels
  const fbCaption = [
    `${params.flagEmoji} ${prefix}${params.headline}`,
    "",
    truncateClean(params.summary, 220),
    "",
    `Read verified sources & join the debate: ${agendaUrl}`,
    "",
    commonTags.join(" "),
  ].join("\n");

  return {
    youtube: {
      title: ytTitle,
      description: ytDescription,
      tags: ["globeTake", "world news", params.countryName, params.category.toLowerCase(), "shorts", "geopolitics"],
    },
    tiktok: { caption: tiktokCaption },
    x: { text: xText },
    instagram: { caption: igCaption },
    facebook: { caption: fbCaption },
  };
}

function scoreCandidate(
  item: {
    id: string;
    title: string;
    summary: string;
    category: string;
    slot: string;
    sourcesJson: string;
    commentCount: number;
    publishedAt: Date | null;
    createdAt: Date;
    countryCode: string;
    country: { tempo: string; name: string };
  },
  state: PipelineState,
  nowMs: number
) {
  const refDate = item.publishedAt ?? item.createdAt;
  const ageHours = Math.max(0, (nowMs - refDate.getTime()) / (1000 * 60 * 60));

  // Recency: 0..40 pts (decays over 48h) + 12pt ultra-fresh bonus (<= 3h)
  const recency = Math.max(0, Math.round(40 * (1 - Math.min(ageHours, 48) / 48)));
  const ultraFresh = ageHours <= 3 ? 12 : ageHours <= 6 ? 6 : 0;

  // Tempo bonus
  const tempo =
    item.country.tempo === "HOT" ? 24 : item.country.tempo === "MODERATE" ? 12 : 4;

  // Breaking keyword signal
  const lowerText = `${item.title} ${item.summary}`.toLowerCase();
  const keywordHits = BREAKING_KEYWORDS.filter((kw) => lowerText.includes(kw)).length;
  const breakingSignal = Math.min(18, keywordHits * 6);

  // Source richness & comments
  const sources = safeParseSources(item.sourcesJson);
  const sourceBonus = Math.min(4, sources.length) * 3;
  const engagementBonus = Math.min(5, item.commentCount) * 2;
  const slotBonus = item.slot === "A" ? 6 : item.slot === "B" ? 3 : 0;

  // Country cooldown penalty
  let countryPenalty = 0;
  for (const rc of state.recentCountries) {
    if (rc.countryCode === item.countryCode) {
      const hoursSince = (nowMs - new Date(rc.publishedAt).getTime()) / (1000 * 60 * 60);
      if (hoursSince < SCORING_CONFIG.countryCooldownHours) {
        countryPenalty = -40;
        break;
      } else if (hoursSince < SCORING_CONFIG.countrySoftCooldownHours) {
        countryPenalty = Math.min(countryPenalty, -18);
      }
    }
  }

  // Category diversity penalty
  let categoryPenalty = 0;
  const lastCat = state.recentCategories[0]?.category;
  if (lastCat && lastCat.toUpperCase() === item.category.toUpperCase()) {
    categoryPenalty = -8;
  }

  const total =
    recency +
    ultraFresh +
    tempo +
    breakingSignal +
    sourceBonus +
    engagementBonus +
    slotBonus +
    countryPenalty +
    categoryPenalty;

  const isBreaking =
    ageHours <= SCORING_CONFIG.breakingMaxAgeHours &&
    total >= SCORING_CONFIG.breakingScoreThreshold &&
    countryPenalty === 0;

  return {
    total,
    ageHours: Number(ageHours.toFixed(2)),
    isBreaking,
    sources,
    breakdown: {
      recency,
      ultraFresh,
      tempo,
      breakingSignal,
      sourceBonus,
      engagementBonus,
      slotBonus,
      countryPenalty,
      categoryPenalty,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const state = loadState();
  const nowMs = Date.now();

  if (args.breakingOnly && state.lastBreakingPublishedAt) {
    const minsSinceBreaking =
      (nowMs - new Date(state.lastBreakingPublishedAt).getTime()) / (1000 * 60);
    if (minsSinceBreaking < SCORING_CONFIG.breakingCooldownMinutes) {
      console.log(
        JSON.stringify(
          {
            selected: false,
            reason: `Breaking cooldown active (${Math.round(minsSinceBreaking)}m / ${SCORING_CONFIG.breakingCooldownMinutes}m)`,
          },
          null,
          2
        )
      );
      return;
    }
  }

  const candidates = args.agendaId
    ? await prisma.agendaItem.findMany({
        where: { id: args.agendaId },
        include: { country: true },
      })
    : await prisma.agendaItem.findMany({
        where: { isActive: true },
        include: { country: true },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: args.limit,
      });

  const eligible = candidates
    .filter((item) => {
      if (!item.title || item.title.trim().length < 15) return false;
      if (!args.agendaId) {
        if (isAlreadyProcessed(state, item.id)) return false;
        if (isNearDuplicateHeadline(state, item.title)) return false;
      }
      return true;
    })
    .map((item) => {
      const scored = scoreCandidate(item, state, nowMs);
      return { item, scored };
    })
    .sort((a, b) => b.scored.total - a.scored.total);

  const filtered = args.breakingOnly
    ? eligible.filter((c) => c.scored.isBreaking)
    : eligible;

  if (filtered.length === 0) {
    console.log(
      JSON.stringify(
        {
          selected: false,
          reason: args.breakingOnly
            ? "No fresh story met the breaking-news threshold."
            : "No eligible unposted English AgendaItem found.",
          inspectedCount: candidates.length,
        },
        null,
        2
      )
    );
    return;
  }

  const winner = filtered[0];
  const { item, scored } = winner;
  const refDate = item.publishedAt ?? item.createdAt;
  const motion = MOTION_PRESETS[state.totalPublishedRuns % MOTION_PRESETS.length];
  const jobDir = path.join(OUT_DIR, item.id);
  fs.mkdirSync(jobDir, { recursive: true });

  const cleanSummary =
    item.summary && item.summary.trim().length > 10
      ? item.summary.trim()
      : `Latest ${item.category.toLowerCase()} development from ${item.country.name}. Read verified sources and join the debate on globeTake.`;

  const locationParts = [item.country.name.toUpperCase()];
  if (item.country.capital) {
    locationParts.push(item.country.capital.toUpperCase());
  }

  const publishers = Array.from(
    new Set(
      scored.sources
        .map((s) => s.publisher?.trim())
        .filter((p): p is string => Boolean(p))
    )
  ).slice(0, 5);

  const job: PipelineJob = {
    agendaId: item.id,
    template: "v10-r01",
    selectedAt: new Date(nowMs).toISOString(),
    dryRun: args.dryRun,
    isBreaking: scored.isBreaking,
    score: scored.total,
    scoreBreakdown: scored.breakdown,
    country: {
      code: item.country.code,
      name: item.country.name,
      capital: item.country.capital,
      region: item.country.region,
      flagEmoji: item.country.flagEmoji || "🌍",
      tempo: item.country.tempo,
      mapX: item.country.mapX,
      mapY: item.country.mapY,
    },
    story: {
      headline: item.title.trim(),
      summary: cleanSummary,
      category: (item.category || "WORLD").toUpperCase(),
      slot: item.slot,
      publishedAt: refDate.toISOString(),
      displayDate: formatDisplayDate(refDate),
      agendaUrl: `${SITE_URL}/agenda/${item.id}`,
      sourceCount: scored.sources.length,
      publishers,
    },
    render: {
      motion,
      durationSec: 10.5,
      fps: 30,
      progressColor: "#D4AF37",
      badgeText: scored.isBreaking ? "BREAKING" : (item.category || "WORLD").toUpperCase(),
      locationLine: locationParts.join(" • "),
      outDir: jobDir,
      imagePath: path.join(jobDir, "bg.png"),
      videoPath: path.join(jobDir, "video.mp4"),
      posterPath: path.join(jobDir, "poster.jpg"),
    },
    imagePrompt: buildImagePrompt({
      countryCode: item.country.code,
      countryName: item.country.name,
      capital: item.country.capital,
      region: item.country.region,
      category: item.category || "WORLD",
      headline: item.title.trim(),
      summary: cleanSummary,
    }),
    captions: buildCaptions({
      agendaId: item.id,
      countryName: item.country.name,
      flagEmoji: item.country.flagEmoji || "🌍",
      category: (item.category || "WORLD").toUpperCase(),
      headline: item.title.trim(),
      summary: cleanSummary,
      isBreaking: scored.isBreaking,
    }),
  };

  const jobFile = path.join(jobDir, "job.json");
  fs.writeFileSync(jobFile, JSON.stringify(job, null, 2), "utf8");

  console.log(
    JSON.stringify(
      {
        selected: true,
        jobFile,
        agendaId: job.agendaId,
        country: `${job.country.flagEmoji} ${job.country.name}`,
        category: job.story.category,
        headline: job.story.headline,
        score: job.score,
        isBreaking: job.isBreaking,
        ageHours: scored.ageHours,
        motion: job.render.motion,
        imagePath: job.render.imagePath,
        videoPath: job.render.videoPath,
        imagePrompt: job.imagePrompt,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error("[select-news] Error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
