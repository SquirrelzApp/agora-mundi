import { extractSignificantTokens } from "@/lib/news-intelligence";
import { validateStructuralRules } from "@/lib/ai-moderator";

/**
 * Patterns that immediately betray LLM-generated comments in English, Turkish,
 * or general internet formatting. Any match causes the comment to be rejected.
 */
const BANNED_AI_PATTERNS: RegExp[] = [
  // Classic English LLM giveaways
  /\b(delve|delving|tapestry|multifaceted|underscores?|navigating the|pivotal moment|double[- ]edged sword|cannot be overstated|in today'?s (?:interconnected )?(?:world|climate|landscape|era))\b/i,
  /\b(it(?:'s| is) worth noting|worth noting that|raises (?:important|serious|crucial) questions|only time will tell|time will tell|foster(?:ing)? (?:dialogue|cooperation)|broad(?:er)? implications|sparking (?:debate|discussion)|highlights the (?:need|importance)|a crucial step|a stark reminder|remains to be seen)\b/i,
  /\bon (?:the )?one hand\b[\s\S]{5,180}\bon the other hand\b/i,
  /\bas an? (?:ai|language model|observer|citizen|engineer|analyst|student|teacher|nurse|lawyer|commentator|resident|professional|developer)\b/i,
  /^(?:great point|spot on|couldn'?t agree more|absolutely agree|well said|this is so true|i completely agree)[!.,\s]/i,
  // Classic Turkish LLM giveaways
  /\b(zaman gösterecek|iki ucu keskin|önemli soruları gündeme getiriyor|dikkat çekici bir gelişme|bu bağlamda|öte yandan bakıldığında|günümüz dünyasında|çok boyutlu|kritik bir dönemeç)\b/i,
  /\bbir yandan\b[\s\S]{5,180}\bdiğer yandan\b/i,
  // Markdown / bot formatting tells
  /\*\*[^*]+\*\*/,
  /(?:^|\n)\s*[-*•]\s+\S/,
  /(?:^|\s)#[a-zA-Z0-9_]{2,}/,
  /https?:\/\/\S+/i,
];

const PROFANITY_OR_HATE_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|shit|bitch|asshole|cunt|retard|motherfucker|bastard|dickhead)\b/i,
  /\b(amk|aq|oç|orospu|piç|sikik|siktir|yavşak|kahpe)\b/i,
  /\b(subhuman|ethnic\s*cleansing|kill\s*all\s+\w+|inferior\s*race|genocide\s*deserved)\b/i,
];

// Matches Unicode emoji pictographs
const EMOJI_REGEX = /\p{Extended_Pictographic}/gu;

export interface HumanCommentValidationInput {
  rawText: string;
  headline: string;
  parentText?: string;
  recentOpenings?: Set<string>;
  maxChars?: number;
}

export interface HumanCommentValidationResult {
  ok: boolean;
  cleanedText: string;
  openingHash: string;
  qualityScore: number;
  rejectReason?: string;
}

/**
 * Strips subtle LLM punctuation/formatting artifacts while preserving genuine
 * human punctuation, lowercase quirks, and multilingual characters.
 */
export function normalizeBotText(raw: string): string {
  let text = String(raw || "")
    .replace(/\r\n/g, "\n")
    .replace(/\n+/g, " ")
    .trim();

  // Strip wrapping quotes if the model returned a quoted string
  text = text.replace(/^["'“”«»]+|["'“”«»]+$/g, "").trim();

  // Replace em-dashes / en-dashes (one of the strongest AI writing tells) with natural punctuation
  text = text
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/,\s*,/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Strip accidental leading persona tag e.g. "Derek: ..."
  text = text.replace(/^[A-Za-z0-9_]{2,20}:\s+/, "").trim();

  return text;
}

/**
 * Computes a normalized key of the first 3 words (Unicode-safe) to prevent
 * repetitive openings across recent comments.
 */
export function computeOpeningHash(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  return words.join("_");
}

/**
 * Measures how heavily a comment parrots significant headline keywords.
 */
export function headlineOverlapRatio(
  commentText: string,
  headline: string
): number {
  const headTokens = extractSignificantTokens(headline);
  const commentTokens = extractSignificantTokens(commentText);
  if (headTokens.length === 0 || commentTokens.length === 0) return 0;

  const commentSet = new Set(commentTokens);
  let shared = 0;
  for (const t of headTokens) {
    if (commentSet.has(t)) shared++;
  }
  return shared / headTokens.length;
}

/**
 * Deterministic anti-detection & civic-quality gate run on every generated
 * comment before touching the database.
 */
export function validateHumanComment(
  input: HumanCommentValidationInput
): HumanCommentValidationResult {
  const cleanedText = normalizeBotText(input.rawText);
  const openingHash = computeOpeningHash(cleanedText);
  const maxChars = input.maxChars ?? 520;

  const structuralError = validateStructuralRules(cleanedText);
  if (structuralError) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: `structural:${structuralError.violationCategory}`,
    };
  }

  if (cleanedText.length > maxChars) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: "too_long_for_human_comment",
    };
  }

  // Word count check (works across Latin, Cyrillic, Arabic, Turkish; for CJK fall back to char length)
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(cleanedText);
  const words = cleanedText.split(/\s+/).filter(Boolean);
  if (!hasCjk && (words.length < 4 || words.length > 95)) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: `word_count_out_of_range:${words.length}`,
    };
  }
  if (hasCjk && (cleanedText.length < 10 || cleanedText.length > 220)) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: `cjk_length_out_of_range:${cleanedText.length}`,
    };
  }

  for (const regex of PROFANITY_OR_HATE_PATTERNS) {
    if (regex.test(cleanedText)) {
      return {
        ok: false,
        cleanedText,
        openingHash,
        qualityScore: 0,
        rejectReason: "moderation_safety_block",
      };
    }
  }

  for (const regex of BANNED_AI_PATTERNS) {
    if (regex.test(cleanedText)) {
      return {
        ok: false,
        cleanedText,
        openingHash,
        qualityScore: 0,
        rejectReason: `ai_cliche:${regex.source.slice(0, 32)}`,
      };
    }
  }

  const emojis = cleanedText.match(EMOJI_REGEX);
  if (emojis && emojis.length >= 2) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: "excessive_emojis",
    };
  }

  // Reject excessive exclamation marks ("So true!! Amazing!!")
  const exclamationCount = (cleanedText.match(/!/g) || []).length;
  if (exclamationCount >= 2) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: "excessive_exclamations",
    };
  }

  // Reject headline parroting (e.g. just rewriting the news title)
  const overlap = headlineOverlapRatio(cleanedText, input.headline);
  if (!hasCjk && words.length < 26 && overlap > 0.68) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: `headline_parroting:${overlap.toFixed(2)}`,
    };
  }

  // Prevent repeating the exact same 3-word opening as recent bot comments
  if (
    openingHash &&
    openingHash.length >= 6 &&
    input.recentOpenings?.has(openingHash)
  ) {
    return {
      ok: false,
      cleanedText,
      openingHash,
      qualityScore: 0,
      rejectReason: `duplicate_opening:${openingHash}`,
    };
  }

  // Reject near-duplicate of parent comment on replies
  if (input.parentText) {
    const parentOverlap = headlineOverlapRatio(cleanedText, input.parentText);
    if (!hasCjk && parentOverlap > 0.72) {
      return {
        ok: false,
        cleanedText,
        openingHash,
        qualityScore: 0,
        rejectReason: "parent_parroting",
      };
    }
  }

  // Compute organic qualityScore matching ai-moderator's realistic range (72..92)
  const baseScore = hasCjk
    ? 74 + Math.min(16, Math.floor(cleanedText.length / 8))
    : 72 + Math.min(18, Math.floor(words.length * 0.45));
  const jitter = (cleanedText.length % 5) - 2; // deterministic small variance
  const qualityScore = Math.max(70, Math.min(94, baseScore + jitter));

  return {
    ok: true,
    cleanedText,
    openingHash,
    qualityScore,
  };
}

export interface TimestampConstraint {
  id: string;
  agendaCreatedAt: Date;
  agendaPublishedAt?: Date | null;
  parentCreatedAt?: Date | null;
  authorCreatedAt: Date;
}

/**
 * Generates irregular, natural-looking staggered timestamps within the last
 * 3..46 minutes so comments created in a single batched API call NEVER share
 * clustered ":00" or 1-second-apart timestamps.
 *
 * Guarantees chronological integrity:
 * - Strictly after agenda creation/publication, parent comment, and author signup
 * - Never in the future (capped at now - 15s)
 */
export function computeNaturalTimestamps(
  items: TimestampConstraint[],
  now: Date = new Date(),
  rng: () => number = Math.random
): Map<string, Date> {
  const result = new Map<string, Date>();
  const nowMs = now.getTime();
  const maxAllowedMs = nowMs - 15_000;
  const usedSeconds = new Set<number>();

  // Assign distinct offset bands so 3 items spread out e.g. 5m, 19m, 37m ago
  const count = Math.max(1, items.length);
  const windowMinutes = 42;
  const bandSize = windowMinutes / count;

  items.forEach((item, idx) => {
    const floorCandidates = [
      item.agendaCreatedAt.getTime() + 90_000,
      item.authorCreatedAt.getTime() + 10 * 60_000,
    ];
    if (item.agendaPublishedAt) {
      floorCandidates.push(item.agendaPublishedAt.getTime() + 90_000);
    }
    if (item.parentCreatedAt) {
      // Replies arrive naturally 3 to 40 minutes after parent comment
      floorCandidates.push(item.parentCreatedAt.getTime() + 3 * 60_000);
    }

    const minAllowedMs = Math.max(...floorCandidates);

    // Target offset within this item's band (3..45m ago)
    const minBandMin = 3 + idx * bandSize;
    const maxBandMin = Math.min(46, minBandMin + bandSize * 0.85);
    const chosenOffsetMin =
      minBandMin + rng() * Math.max(1, maxBandMin - minBandMin);
    const randomExtraSec = Math.floor(rng() * 57);

    let candidateMs = nowMs - Math.round(chosenOffsetMin * 60_000) - randomExtraSec * 1000;

    if (candidateMs < minAllowedMs) {
      if (minAllowedMs < maxAllowedMs) {
        const span = maxAllowedMs - minAllowedMs;
        candidateMs = minAllowedMs + Math.floor(rng() * span);
      } else {
        candidateMs = maxAllowedMs - Math.floor(rng() * 12_000);
      }
    }

    if (candidateMs > maxAllowedMs) {
      candidateMs = maxAllowedMs - Math.floor(rng() * 20_000);
    }

    // Ensure no two items land within the same minute
    let secKey = Math.floor(candidateMs / 60_000);
    while (usedSeconds.has(secKey) && candidateMs - 73_000 > minAllowedMs) {
      candidateMs -= 73_000;
      secKey = Math.floor(candidateMs / 60_000);
    }
    usedSeconds.add(secKey);

    result.set(item.id, new Date(candidateMs));
  });

  return result;
}
