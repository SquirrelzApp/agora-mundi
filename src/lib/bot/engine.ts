import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";
import {
  AGENDA_STANCES,
  type AgendaStance,
  buildReactionVoterKey,
  normalizeAgendaStance,
} from "@/lib/agenda-reactions";
import { getLanguageOption } from "@/lib/language-config";
import {
  type BotConfig,
  getBotConfig,
  getDiurnalActivityFactor,
} from "@/lib/bot/config";
import {
  computeNaturalTimestamps,
  validateHumanComment,
} from "@/lib/bot/humanizer";
import {
  checkQuotaBudget,
  recordGeminiCallSuccess,
  recordGeminiFailure,
  recordMicroInteractionStats,
} from "@/lib/bot/quota";
import { seedBotPersonas } from "@/lib/bot/seeder";

const MAJOR_GLOBAL_COUNTRIES = new Set([
  "US",
  "GB",
  "DE",
  "FR",
  "TR",
  "RU",
  "UA",
  "IL",
  "IR",
  "CN",
  "JP",
  "IN",
  "BR",
  "CA",
  "AU",
  "KR",
  "ES",
  "IT",
  "PL",
  "MX",
  "NL",
  "SG",
  "SA",
  "AE",
  "ZA",
  "AR",
  "SE",
  "CH",
  "ID",
  "EG",
  "TW",
  "LB",
  "SY",
  "PS",
  "YE",
  "SD",
  "MM",
  "NO",
  "GR",
  "IE",
  "JO",
  "NG",
  "CO",
]);

const TOP_LEVEL_ANGLES = [
  "skeptical about whether official promises will hold up in practice",
  "focused on everyday economic, price, or household impact",
  "pragmatic about the political or diplomatic incentives behind this move",
  "cautiously supportive while noting a realistic catch",
  "mildly dry or understated reaction from someone who has seen similar cycles before",
  "curious reader asking one sharp, grounded follow-up question",
  "connecting the story to a wider regional or supply-chain ripple effect",
  "frustrated by short-term politics ignoring the longer-term problem",
];

const REPLY_ANGLES = [
  "politely push back on one specific point in the parent comment with a practical counterpoint",
  "agree in part, then add a realistic caveat or regional angle they missed",
  "ask a concise follow-up question challenging one assumption in the parent comment",
  "add a concrete real-world detail or economic consequence that builds on their take",
];

interface LoadedPersona {
  id: string;
  userId: string;
  homeCountryCode: string;
  timezoneOffset: number;
  primaryLanguage: string;
  secondaryLanguage: string | null;
  nativeLangRate: number;
  interestCountries: string[];
  interestCategories: string[];
  personalityBrief: string;
  writingStyle: string;
  lengthProfile: string;
  activityWeight: number;
  dailyCommentCap: number;
  lastActedAt: Date | null;
  user: {
    id: string;
    username: string;
    displayName: string;
    countryCode: string;
    globalReachCount: number;
    createdAt: Date;
  };
}

interface CandidateAgenda {
  id: string;
  countryCode: string;
  slot: string;
  title: string;
  summary: string;
  category: string;
  commentCount: number;
  publishedAt: Date | null;
  createdAt: Date;
  country: {
    code: string;
    name: string;
    tempo: string;
  };
}

interface CandidateReplyParent {
  id: string;
  parentId: string | null;
  agendaItemId: string;
  authorId: string;
  content: string;
  languageCode: string;
  replyCount: number;
  createdAt: Date;
  isHumanAuthor: boolean;
  authorUsername: string;
  agendaItem: CandidateAgenda;
}

export interface PlannedCommentTask {
  taskId: string;
  mode: "COMMENT" | "REPLY";
  persona: LoadedPersona;
  agenda: CandidateAgenda;
  parentComment?: CandidateReplyParent;
  targetLanguage: string;
  angleDirective: string;
  wordRange: string;
}

export interface BotTickOptions {
  dryRun?: boolean;
  force?: boolean;
  maxComments?: number;
  skipMicroInteractions?: boolean;
  now?: Date;
}

export interface BotTickResult {
  ok: boolean;
  dryRun: boolean;
  model: string;
  dayKeyPt: string;
  llmSkippedReason?: string;
  plannedTasks: number;
  geminiCalled: boolean;
  inputTokens: number;
  outputTokens: number;
  commentsCreated: number;
  repliesCreated: number;
  rejectedDrafts: Array<{ taskId: string; reason: string }>;
  reactionsCreated: number;
  votesCreated: number;
  followsCreated: number;
  rateLimited: boolean;
  cooldownUntil: string | null;
  remainingRpd: number;
  createdPreviews: Array<{
    mode: "COMMENT" | "REPLY";
    username: string;
    countryCode: string;
    language: string;
    stance: AgendaStance;
    content: string;
    createdAt: string;
  }>;
}

function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function pickWeighted<T>(
  items: Array<{ item: T; weight: number }>,
  rng: () => number = Math.random
): T | null {
  const valid = items.filter((x) => x.weight > 0);
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, x) => sum + x.weight, 0);
  let r = rng() * total;
  for (const entry of valid) {
    r -= entry.weight;
    if (r <= 0) return entry.item;
  }
  return valid[valid.length - 1].item;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function chooseWordRange(
  lengthProfile: string,
  mode: "COMMENT" | "REPLY",
  rng: () => number = Math.random
): string {
  if (mode === "REPLY") {
    return rng() < 0.72
      ? "7-18 words (1 short casual sentence)"
      : "18-36 words (1-2 conversational sentences)";
  }
  const roll = rng();
  if (lengthProfile === "SHORT") {
    return roll < 0.78
      ? "7-18 words (1 short, blunt, everyday sentence)"
      : "16-30 words (2 brief casual sentences)";
  }
  if (lengthProfile === "LONG") {
    return roll < 0.5
      ? "38-68 words (2-3 grounded sentences, NOT an essay)"
      : "20-40 words (2 crisp sentences)";
  }
  // MEDIUM
  if (roll < 0.38) return "8-18 words (1 casual everyday sentence)";
  if (roll < 0.85) return "18-36 words (1-2 natural conversational sentences)";
  return "35-55 words (2-3 sentences)";
}

/**
 * Selects natural language for a persona on a specific story/reply.
 * English-primary personas write English; multilingual personas write native
 * language more often on their home country or native-language parent comments,
 * and English on most international stories.
 */
export function resolveTaskLanguage(params: {
  persona: Pick<LoadedPersona, "homeCountryCode" | "primaryLanguage" | "nativeLangRate">;
  agendaCountryCode: string;
  parentLanguageCode?: string | null;
  rng?: () => number;
}): string {
  const rng = params.rng ?? Math.random;
  const primary = params.persona.primaryLanguage || "en";
  if (primary === "en") return "en";

  if (params.parentLanguageCode) {
    if (params.parentLanguageCode === primary) {
      return rng() < 0.85 ? primary : "en";
    }
    if (params.parentLanguageCode === "en") {
      return rng() < 0.9 ? "en" : primary;
    }
  }

  const isHomeCountry =
    params.agendaCountryCode.toUpperCase() ===
    params.persona.homeCountryCode.toUpperCase();

  const nativeProb = isHomeCountry
    ? Math.min(0.8, params.persona.nativeLangRate + 0.25)
    : params.persona.nativeLangRate * 0.4;

  return rng() < nativeProb ? primary : "en";
}

function chooseCategoryStance(
  category: string,
  rng: () => number = Math.random
): AgendaStance {
  const r = rng();
  switch (category.toUpperCase()) {
    case "SECURITY":
      if (r < 0.14) return "SUPPORT";
      if (r < 0.64) return "CONCERNED";
      return "SKEPTICAL";
    case "ENVIRONMENT":
      if (r < 0.3) return "SUPPORT";
      if (r < 0.78) return "CONCERNED";
      return "SKEPTICAL";
    case "TECHNOLOGY":
      if (r < 0.42) return "SUPPORT";
      if (r < 0.72) return "CONCERNED";
      return "SKEPTICAL";
    case "ECONOMY":
      if (r < 0.26) return "SUPPORT";
      if (r < 0.64) return "CONCERNED";
      return "SKEPTICAL";
    case "DIPLOMACY":
      if (r < 0.34) return "SUPPORT";
      if (r < 0.64) return "CONCERNED";
      return "SKEPTICAL";
    default:
      if (r < 0.28) return "SUPPORT";
      if (r < 0.62) return "CONCERNED";
      return "SKEPTICAL";
  }
}

function scoreAgendaForBot(agenda: CandidateAgenda, nowMs: number): number {
  let weight = 1.0;
  if (agenda.country.tempo === "HOT") weight *= 3.2;
  else if (MAJOR_GLOBAL_COUNTRIES.has(agenda.countryCode)) weight *= 2.0;
  else weight *= 0.55;

  const refDate = agenda.publishedAt || agenda.createdAt;
  const ageHours = Math.max(0, (nowMs - refDate.getTime()) / 3_600_000);
  if (ageHours <= 6) weight *= 2.2;
  else if (ageHours <= 18) weight *= 1.5;
  else if (ageHours <= 36) weight *= 1.0;
  else weight *= 0.4;

  // Prefer sparking conversation on fresh 0-2 comment agendas rather than piling on 5+
  if (agenda.commentCount === 0) weight *= 1.6;
  else if (agenda.commentCount <= 2) weight *= 1.2;
  else weight *= 0.55;

  return weight;
}

function scorePersonaForAgenda(
  persona: LoadedPersona,
  agenda: CandidateAgenda,
  diurnalFactor: number
): number {
  let weight = persona.activityWeight * Math.max(0.05, diurnalFactor);

  if (persona.homeCountryCode === agenda.countryCode) {
    weight *= 5.5;
  } else if (persona.interestCountries.includes(agenda.countryCode)) {
    weight *= 2.6;
  } else {
    weight *= 0.45;
  }

  if (persona.interestCategories.includes(agenda.category)) {
    weight *= 1.8;
  }

  return weight;
}

async function generateCommentsWithHelium(params: {
  config: BotConfig;
  tasks: PlannedCommentTask[];
  avoidOpenings: string[];
}): Promise<{
  items: Array<{ taskId: string; content: string; stance: AgendaStance }>;
  inputTokens: number;
  outputTokens: number;
}> {
  const ai = new GoogleGenAI({ apiKey: params.config.apiKey });

  const compactTasks = params.tasks.map((t) => {
    const langMeta = getLanguageOption(t.targetLanguage);
    return {
      taskId: t.taskId,
      mode: t.mode,
      country: `${t.agenda.country.name} (${t.agenda.countryCode})`,
      category: t.agenda.category,
      headline: t.agenda.title,
      summary: (t.agenda.summary || "").slice(0, 220),
      ...(t.mode === "REPLY" && t.parentComment
        ? {
            replyingTo: {
              username: t.parentComment.authorUsername,
              excerpt: t.parentComment.content.slice(0, 220),
            },
          }
        : {}),
      writer: {
        background: t.persona.personalityBrief,
        voice: t.persona.writingStyle,
        language: `${langMeta.englishName} (${langMeta.code})`,
        lengthTarget: t.wordRange,
        angle: t.angleDirective,
      },
    };
  });

  const systemInstruction = `You generate realistic, distinct reader comments for a global current-affairs discussion platform.
Each task represents a DIFFERENT ordinary person quickly typing a comment on their phone or laptop.

STRICT AUTHENTICITY RULES:
1. Sound 100% like a real everyday person on a news forum or Reddit/X thread, NEVER like an AI assistant, op-ed columnist, or diplomatic analyst.
2. Strictly obey each writer's "lengthTarget" and "voice". Short takes MUST stay genuinely short and casual (everyday contractions like don't/won't/isn't, simple words, natural conversational phrasing — not polished essay prose!).
3. Write naturally in the exact requested "language". For non-English languages (e.g. Turkish, German, Spanish, French, Portuguese, Japanese, Korean, Arabic, Italian, Polish, Ukrainian, Dutch, Indonesian), write like a real native speaker typing casually, NEVER like translated English.
4. Jump straight into one concrete gut reaction, opinion, skepticism, personal angle, or question. NEVER summarize or paraphrase the headline back, and NEVER try to sound overly balanced or cover every angle.
5. For REPLY tasks, respond directly to one specific point in "replyingTo.excerpt" like a normal forum reply. NEVER open with sycophantic filler like "Great point!", "Spot on!", or "I completely agree!".
6. HARD BANS:
   - ZERO em-dashes (—) or en-dashes (–). Use commas, periods, or normal sentences.
   - ZERO markdown, bullet points, hashtags, or URLs.
   - ZERO exclamation-mark spam (at most 1 exclamation mark, preferably 0).
   - ZERO emojis (or at most 1 rare emoji if truly natural; usually 0).
   - NEVER announce your job ("As an engineer...", "As a teacher...").
   - NEVER use AI clichés: "delve", "tapestry", "multifaceted", "underscores", "pivotal", "double-edged sword", "only time will tell", "it's worth noting", "raises important questions", "on one hand... on the other hand", "sparking debate", "highlights the need", "broad implications", "cannot be overstated", "remains to be seen", "zaman gösterecek", "iki ucu keskin", "bu bağlamda", "dikkat çekici bir gelişme".
7. Stay factually faithful to the headline/summary (do not invent statistics, quotes, or fake events) and stay civil (sharp political/economic criticism is fine; zero profanity, slurs, or ethnic hate).
8. Also return "stance": SUPPORT, CONCERNED, or SKEPTICAL matching the commenter's reaction to the news item.`;

  const inputPayload = JSON.stringify({
    avoidOpeningPhrases: params.avoidOpenings.slice(0, 10),
    tasks: compactTasks,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: params.config.model,
        store: false,
        generation_config: {
          thinking_level: params.config.thinkingLevel,
        },
        system_instruction: systemInstruction,
        input: inputPayload,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    taskId: { type: "string" },
                    content: { type: "string" },
                    stance: {
                      type: "string",
                      enum: [...AGENDA_STANCES],
                    },
                  },
                  required: ["taskId", "content", "stance"],
                },
              },
            },
            required: ["items"],
          },
        },
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Gemini Helium request timeout after 35000ms")),
          35_000
        );
      }),
    ]);

    const outputText = interaction.output_text || "";
    const inputTokens =
      interaction.usage?.total_input_tokens ??
      estimateTokens(systemInstruction + inputPayload);
    const outputTokens =
      interaction.usage?.total_output_tokens ?? estimateTokens(outputText);

    if (!outputText) {
      return { items: [], inputTokens, outputTokens };
    }

    const parsed = JSON.parse(outputText) as {
      items?: Array<{ taskId: string; content: string; stance: string }>;
    };

    const items = Array.isArray(parsed.items)
      ? parsed.items
          .filter(
            (entry) =>
              entry &&
              typeof entry.taskId === "string" &&
              typeof entry.content === "string"
          )
          .map((entry) => ({
            taskId: entry.taskId,
            content: entry.content,
            stance: normalizeAgendaStance(entry.stance) || "SKEPTICAL",
          }))
      : [];

    return { items, inputTokens, outputTokens };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runOrganicMicroInteractions(params: {
  config: BotConfig;
  wakingPersonas: LoadedPersona[];
  candidateAgendas: CandidateAgenda[];
  botUserIdSet: Set<string>;
  dryRun: boolean;
  now: Date;
}): Promise<{
  reactionsCreated: number;
  votesCreated: number;
  followsCreated: number;
}> {
  const { config, wakingPersonas, candidateAgendas, botUserIdSet, dryRun, now } =
    params;

  if (wakingPersonas.length === 0) {
    return { reactionsCreated: 0, votesCreated: 0, followsCreated: 0 };
  }

  let reactionsCreated = 0;
  let votesCreated = 0;
  let followsCreated = 0;
  const nowMs = now.getTime();

  // 1. Silent 1-tap Pulse Poll votes (AgendaReaction)
  if (config.maxReactionsPerTick > 0 && candidateAgendas.length > 0) {
    const targetReactions = Math.max(
      1,
      Math.floor(Math.random() * config.maxReactionsPerTick) + 1
    );

    const pickedAgendaIds = candidateAgendas.slice(0, 28).map((a) => a.id);
    const existingReactions = await prisma.agendaReaction.findMany({
      where: { agendaItemId: { in: pickedAgendaIds } },
      select: { agendaItemId: true, voterKey: true },
    });
    const existingKeys = new Set(
      existingReactions.map((r) => `${r.agendaItemId}|${r.voterKey}`)
    );
    const reactionCountByAgenda = new Map<string, number>();
    for (const r of existingReactions) {
      reactionCountByAgenda.set(
        r.agendaItemId,
        (reactionCountByAgenda.get(r.agendaItemId) || 0) + 1
      );
    }

    const usedPairs = new Set<string>();
    for (let i = 0; i < targetReactions; i++) {
      const agenda = pickWeighted(
        candidateAgendas.slice(0, 28).map((a) => {
          const currentCount = reactionCountByAgenda.get(a.id) || 0;
          const capFactor = currentCount >= 14 ? 0.15 : currentCount === 0 ? 1.8 : 1.0;
          return {
            item: a,
            weight: scoreAgendaForBot(a, nowMs) * capFactor,
          };
        })
      );
      if (!agenda) break;

      const persona = pickWeighted(
        wakingPersonas.map((p) => {
          const vk = buildReactionVoterKey({ userId: p.userId })!;
          const pairKey = `${agenda.id}|${vk}`;
          if (existingKeys.has(pairKey) || usedPairs.has(pairKey)) {
            return { item: p, weight: 0 };
          }
          const factor = getDiurnalActivityFactor(p.timezoneOffset, now);
          return {
            item: p,
            weight: scorePersonaForAgenda(p, agenda, factor),
          };
        })
      );

      if (!persona) continue;

      const voterKey = buildReactionVoterKey({ userId: persona.userId })!;
      const pairKey = `${agenda.id}|${voterKey}`;
      usedPairs.add(pairKey);
      existingKeys.add(pairKey);
      reactionCountByAgenda.set(
        agenda.id,
        (reactionCountByAgenda.get(agenda.id) || 0) + 1
      );

      const stance = chooseCategoryStance(agenda.category);

      if (!dryRun) {
        await prisma.$transaction([
          prisma.agendaReaction.upsert({
            where: {
              agendaItemId_voterKey: {
                agendaItemId: agenda.id,
                voterKey,
              },
            },
            create: {
              agendaItemId: agenda.id,
              voterKey,
              stance,
            },
            update: { stance },
          }),
          prisma.botActionLog.create({
            data: {
              personaId: persona.id,
              actionType: "REACTION",
              agendaItemId: agenda.id,
            },
          }),
        ]);
      }
      reactionsCreated++;
    }
  }

  // 2. Organic Comment Likes (Vote) + Occasional Follow
  const followCandidates: Array<{ persona: LoadedPersona; targetUserId: string }> = [];

  if (config.maxVotesPerTick > 0) {
    const since72h = new Date(nowMs - 72 * 3_600_000);
    const recentComments = await prisma.comment.findMany({
      where: {
        createdAt: { gte: since72h },
        likeCount: { lt: 12 }, // keep likes organic and modest
      },
      orderBy: { createdAt: "desc" },
      take: 45,
      select: {
        id: true,
        authorId: true,
        likeCount: true,
        agendaItemId: true,
        createdAt: true,
        agendaItem: {
          select: { countryCode: true, category: true },
        },
      },
    });

    if (recentComments.length > 0) {
      const commentIds = recentComments.map((c) => c.id);
      const personaUserIds = wakingPersonas.map((p) => p.userId);
      const existingVotes = await prisma.vote.findMany({
        where: {
          commentId: { in: commentIds },
          userId: { in: personaUserIds },
        },
        select: { commentId: true, userId: true },
      });
      const existingVoteSet = new Set(
        existingVotes.map((v) => `${v.commentId}|${v.userId}`)
      );

      const targetVotes = Math.min(
        recentComments.length,
        Math.max(1, Math.floor(Math.random() * config.maxVotesPerTick) + 1)
      );

      for (let i = 0; i < targetVotes; i++) {
        const chosenComment = pickWeighted(
          recentComments.map((c) => {
            const isHuman = !botUserIdSet.has(c.authorId);
            // Boost real human comments that haven't received many likes yet
            let weight = isHuman ? 3.5 : 1.0;
            if (c.likeCount === 0) weight *= 1.8;
            else if (c.likeCount <= 3) weight *= 1.2;
            else weight *= 0.45;
            return { item: c, weight };
          })
        );
        if (!chosenComment) break;

        const voterPersona = pickWeighted(
          wakingPersonas.map((p) => {
            if (p.userId === chosenComment.authorId) {
              return { item: p, weight: 0 };
            }
            const vk = `${chosenComment.id}|${p.userId}`;
            if (existingVoteSet.has(vk)) return { item: p, weight: 0 };
            let weight = p.activityWeight;
            if (
              p.homeCountryCode === chosenComment.agendaItem.countryCode ||
              p.interestCountries.includes(chosenComment.agendaItem.countryCode)
            ) {
              weight *= 2.2;
            }
            return { item: p, weight };
          })
        );

        if (!voterPersona) continue;
        existingVoteSet.add(`${chosenComment.id}|${voterPersona.userId}`);

        if (!dryRun) {
          await prisma.$transaction([
            prisma.vote.create({
              data: {
                commentId: chosenComment.id,
                userId: voterPersona.userId,
              },
            }),
            prisma.comment.update({
              where: { id: chosenComment.id },
              data: { likeCount: { increment: 1 } },
            }),
            prisma.user.update({
              where: { id: chosenComment.authorId },
              data: {
                totalLikes: { increment: 1 },
                weeklyLikes: { increment: 1 },
              },
            }),
            prisma.botActionLog.create({
              data: {
                personaId: voterPersona.id,
                actionType: "VOTE",
                agendaItemId: chosenComment.agendaItemId,
                commentId: chosenComment.id,
                targetUserId: chosenComment.authorId,
              },
            }),
          ]);
        }
        votesCreated++;

        // Occasional follow candidate after liking someone's comment
        if (Math.random() < 0.25) {
          followCandidates.push({
            persona: voterPersona,
            targetUserId: chosenComment.authorId,
          });
        }
      }
    }
  }

  // 3. Occasional Follows (Follow)
  if (config.maxFollowsPerTick > 0 && followCandidates.length > 0) {
    const picked = followCandidates.slice(0, config.maxFollowsPerTick);
    for (const pair of picked) {
      if (pair.persona.userId === pair.targetUserId) continue;

      const existingFollow = await prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: pair.persona.userId,
            followingId: pair.targetUserId,
          },
        },
        select: { id: true },
      });
      if (existingFollow) continue;

      if (!dryRun) {
        await prisma.$transaction([
          prisma.follow.create({
            data: {
              followerId: pair.persona.userId,
              followingId: pair.targetUserId,
            },
          }),
          prisma.user.update({
            where: { id: pair.targetUserId },
            data: { followerCount: { increment: 1 } },
          }),
          prisma.user.update({
            where: { id: pair.persona.userId },
            data: { followingCount: { increment: 1 } },
          }),
          prisma.botActionLog.create({
            data: {
              personaId: pair.persona.id,
              actionType: "FOLLOW",
              targetUserId: pair.targetUserId,
            },
          }),
        ]);
      }
      followsCreated++;
    }
  }

  return { reactionsCreated, votesCreated, followsCreated };
}

/**
 * Main community automation cycle:
 * 1. Ensures persona pool exists (idempotent).
 * 2. Plans 1..N distinct, timezone-appropriate, multilingual comments & replies
 *    on fresh HOT/major agendas (prioritizing unanswered real human comments).
 * 3. Makes AT MOST ONE batched Gemini Helium call (`thinking_level: "minimal"`,
 *    `store: false`) strictly guarded by Pacific-Time daily RPD + token budgets
 *    and immediate 429 cooldown circuit breaker.
 * 4. Runs deterministic anti-AI-ism filter & staggered natural timestamping.
 * 5. Performs zero-LLM organic micro-interactions (pulse polls, likes, follows).
 */
export async function runBotCommunityTick(
  options: BotTickOptions = {}
): Promise<BotTickResult> {
  const config: BotConfig = getBotConfig();
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const now = options.now ?? new Date();
  const nowMs = now.getTime();

  // Ensure personas are seeded on first run
  const existingPersonaCount = await prisma.botPersona.count();
  if (existingPersonaCount === 0 && !dryRun) {
    await seedBotPersonas(now);
  }

  const quota = await checkQuotaBudget(config, { force, now });

  const result: BotTickResult = {
    ok: true,
    dryRun,
    model: config.model,
    dayKeyPt: quota.dayKeyPt,
    plannedTasks: 0,
    geminiCalled: false,
    inputTokens: 0,
    outputTokens: 0,
    commentsCreated: 0,
    repliesCreated: 0,
    rejectedDrafts: [],
    reactionsCreated: 0,
    votesCreated: 0,
    followsCreated: 0,
    rateLimited: false,
    cooldownUntil: quota.cooldownUntil?.toISOString() ?? null,
    remainingRpd: quota.remainingRpd,
    createdPreviews: [],
  };

  if (!config.enabled) {
    result.llmSkippedReason = "bot_disabled";
    return result;
  }

  // Load active personas
  const rawPersonas = await prisma.botPersona.findMany({
    where: { isActive: true },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          countryCode: true,
          globalReachCount: true,
          createdAt: true,
        },
      },
    },
  });

  if (rawPersonas.length === 0) {
    result.llmSkippedReason = "no_active_personas_run_bot_seed_first";
    return result;
  }

  const allPersonas: LoadedPersona[] = rawPersonas.map((p) => ({
    id: p.id,
    userId: p.userId,
    homeCountryCode: p.homeCountryCode,
    timezoneOffset: p.timezoneOffset,
    primaryLanguage: p.primaryLanguage,
    secondaryLanguage: p.secondaryLanguage,
    nativeLangRate: p.nativeLangRate,
    interestCountries: safeParseStringArray(p.interestCountriesJson),
    interestCategories: safeParseStringArray(p.interestCategoriesJson),
    personalityBrief: p.personalityBrief,
    writingStyle: p.writingStyle,
    lengthProfile: p.lengthProfile,
    activityWeight: p.activityWeight,
    dailyCommentCap: p.dailyCommentCap,
    lastActedAt: p.lastActedAt,
    user: p.user,
  }));

  const botUserIdSet = new Set(allPersonas.map((p) => p.userId));

  // Filter waking personas by local timezone (fallback to daytime-nearest if none awake)
  let wakingPersonas = allPersonas.filter(
    (p) => getDiurnalActivityFactor(p.timezoneOffset, now) > 0
  );
  if (wakingPersonas.length === 0) {
    wakingPersonas = allPersonas;
  }

  // Load candidate fresh active agendas (last 48h, under maxCommentsPerAgenda)
  const since48h = new Date(nowMs - 48 * 3_600_000);
  const candidateAgendas: CandidateAgenda[] = await prisma.agendaItem.findMany({
    where: {
      isActive: true,
      commentCount: { lt: config.maxCommentsPerAgenda },
      OR: [
        { publishedAt: { gte: since48h } },
        { createdAt: { gte: since48h } },
      ],
    },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: 90,
    select: {
      id: true,
      countryCode: true,
      slot: true,
      title: true,
      summary: true,
      category: true,
      commentCount: true,
      publishedAt: true,
      createdAt: true,
      country: {
        select: {
          code: true,
          name: true,
          tempo: true,
        },
      },
    },
  });

  // Load recent 24h bot comment actions to enforce per-persona caps,
  // avoid commenting twice on the same agenda, and avoid repeated openings.
  const since24h = new Date(nowMs - 24 * 3_600_000);
  const recentCommentLogs = await prisma.botActionLog.findMany({
    where: {
      actionType: { in: ["COMMENT", "REPLY"] },
      createdAt: { gte: since24h },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      personaId: true,
      agendaItemId: true,
      openingHash: true,
      createdAt: true,
    },
  });

  const personaDailyCommentCounts = new Map<string, number>();
  const personaLastCommentAt = new Map<string, number>();
  const personaCommentedAgendas = new Set<string>();
  const recentOpenings = new Set<string>();

  for (const log of recentCommentLogs) {
    personaDailyCommentCounts.set(
      log.personaId,
      (personaDailyCommentCounts.get(log.personaId) || 0) + 1
    );
    const ts = log.createdAt.getTime();
    const prev = personaLastCommentAt.get(log.personaId) || 0;
    if (ts > prev) personaLastCommentAt.set(log.personaId, ts);
    if (log.agendaItemId) {
      personaCommentedAgendas.add(`${log.personaId}|${log.agendaItemId}`);
    }
    if (log.openingHash) {
      recentOpenings.add(log.openingHash);
    }
  }

  // Eligible commenters: waking, below dailyCommentCap, and didn't comment in last 3 hours
  const minPersonaCooldownMs = 3 * 3_600_000;
  const eligibleCommenters = wakingPersonas.filter((p) => {
    const todayCount = personaDailyCommentCounts.get(p.id) || 0;
    if (todayCount >= p.dailyCommentCap) return false;
    const lastTs = personaLastCommentAt.get(p.id) || 0;
    if (lastTs > 0 && nowMs - lastTs < minPersonaCooldownMs) return false;
    return true;
  });

  // --------------------------------------------------------------------------
  // PHASE 1 & 2: PLAN AND GENERATE COMMENTS/REPLIES WITH GEMINI HELIUM
  // --------------------------------------------------------------------------
  if (!quota.allowed) {
    result.llmSkippedReason = quota.reason;
  } else if (eligibleCommenters.length === 0) {
    result.llmSkippedReason = "no_eligible_waking_personas";
  } else if (candidateAgendas.length === 0) {
    result.llmSkippedReason = "no_fresh_candidate_agendas";
  } else {
    // Organic volume variance per tick (e.g. if commentsPerCall=3, pick 2 or 3 naturally)
    const maxRequested = options.maxComments
      ? Math.max(1, Math.min(4, options.maxComments))
      : config.commentsPerCall;
    const targetBatchSize =
      options.maxComments || maxRequested <= 1
        ? maxRequested
        : Math.random() < 0.35
        ? Math.max(1, maxRequested - 1)
        : maxRequested;

    const plannedTasks: PlannedCommentTask[] = [];
    const usedPersonaIds = new Set<string>();
    const usedAgendaIds = new Set<string>();

    // Step 1A: Look for up to 1 compelling reply target (prioritizing unanswered real human comments!)
    const candidateParentsRaw = await prisma.comment.findMany({
      where: {
        parentId: null,
        replyCount: { lt: 2 },
        createdAt: { gte: since48h },
        agendaItem: { isActive: true },
      },
      orderBy: { createdAt: "desc" },
      take: 35,
      select: {
        id: true,
        parentId: true,
        agendaItemId: true,
        authorId: true,
        content: true,
        languageCode: true,
        replyCount: true,
        createdAt: true,
        author: { select: { username: true } },
        agendaItem: {
          select: {
            id: true,
            countryCode: true,
            slot: true,
            title: true,
            summary: true,
            category: true,
            commentCount: true,
            publishedAt: true,
            createdAt: true,
            country: {
              select: { code: true, name: true, tempo: true },
            },
          },
        },
      },
    });

    const candidateParents: CandidateReplyParent[] = candidateParentsRaw
      .filter((c) => c.content.trim().length >= 16)
      .map((c) => ({
        id: c.id,
        parentId: c.parentId,
        agendaItemId: c.agendaItemId,
        authorId: c.authorId,
        content: c.content,
        languageCode: c.languageCode,
        replyCount: c.replyCount,
        createdAt: c.createdAt,
        isHumanAuthor: !botUserIdSet.has(c.authorId),
        authorUsername: c.author.username,
        agendaItem: c.agendaItem,
      }));

    // ~45% chance per tick to include 1 natural reply (or ~75% if an unanswered human comment exists!)
    const hasUnansweredHuman = candidateParents.some(
      (c) => c.isHumanAuthor && c.replyCount === 0
    );
    const shouldIncludeReply =
      candidateParents.length > 0 &&
      (hasUnansweredHuman ? Math.random() < 0.78 : Math.random() < 0.45);

    if (shouldIncludeReply) {
      const parent = pickWeighted(
        candidateParents.map((c) => {
          let weight = c.isHumanAuthor ? 5.0 : 1.0;
          if (c.replyCount === 0) weight *= 2.0;
          if (c.agendaItem.country.tempo === "HOT") weight *= 1.5;
          return { item: c, weight };
        })
      );

      if (parent) {
        const responder = pickWeighted(
          eligibleCommenters.map((p) => {
            if (
              p.userId === parent.authorId ||
              usedPersonaIds.has(p.id) ||
              personaCommentedAgendas.has(`${p.id}|${parent.agendaItemId}`)
            ) {
              return { item: p, weight: 0 };
            }
            const factor = getDiurnalActivityFactor(p.timezoneOffset, now);
            return {
              item: p,
              weight: scorePersonaForAgenda(p, parent.agendaItem, factor),
            };
          })
        );

        if (responder) {
          usedPersonaIds.add(responder.id);
          usedAgendaIds.add(parent.agendaItemId);
          const lang = resolveTaskLanguage({
            persona: responder,
            agendaCountryCode: parent.agendaItem.countryCode,
            parentLanguageCode: parent.languageCode,
          });
          plannedTasks.push({
            taskId: `t1`,
            mode: "REPLY",
            persona: responder,
            agenda: parent.agendaItem,
            parentComment: parent,
            targetLanguage: lang,
            angleDirective:
              REPLY_ANGLES[Math.floor(Math.random() * REPLY_ANGLES.length)],
            wordRange: chooseWordRange(responder.lengthProfile, "REPLY"),
          });
        }
      }
    }

    // Step 1B: Fill remaining slots with distinct top-level comments on fresh selective agendas
    const usedAngles = new Set<string>();
    while (plannedTasks.length < targetBatchSize) {
      const agenda = pickWeighted(
        candidateAgendas.map((a) => {
          if (usedAgendaIds.has(a.id)) return { item: a, weight: 0 };
          return { item: a, weight: scoreAgendaForBot(a, nowMs) };
        })
      );
      if (!agenda) break;

      const persona = pickWeighted(
        eligibleCommenters.map((p) => {
          if (
            usedPersonaIds.has(p.id) ||
            personaCommentedAgendas.has(`${p.id}|${agenda.id}`)
          ) {
            return { item: p, weight: 0 };
          }
          const factor = getDiurnalActivityFactor(p.timezoneOffset, now);
          return {
            item: p,
            weight: scorePersonaForAgenda(p, agenda, factor),
          };
        })
      );

      if (!persona) {
        usedAgendaIds.add(agenda.id);
        continue;
      }

      usedPersonaIds.add(persona.id);
      usedAgendaIds.add(agenda.id);

      const availableAngles = TOP_LEVEL_ANGLES.filter((a) => !usedAngles.has(a));
      const anglePool = availableAngles.length > 0 ? availableAngles : TOP_LEVEL_ANGLES;
      const angleDirective =
        anglePool[Math.floor(Math.random() * anglePool.length)];
      usedAngles.add(angleDirective);

      const lang = resolveTaskLanguage({
        persona,
        agendaCountryCode: agenda.countryCode,
      });

      plannedTasks.push({
        taskId: `t${plannedTasks.length + 1}`,
        mode: "COMMENT",
        persona,
        agenda,
        targetLanguage: lang,
        angleDirective,
        wordRange: chooseWordRange(persona.lengthProfile, "COMMENT"),
      });
    }

    result.plannedTasks = plannedTasks.length;

    if (plannedTasks.length > 0) {
      try {
        result.geminiCalled = true;
        const generated = await generateCommentsWithHelium({
          config,
          tasks: plannedTasks,
          avoidOpenings: Array.from(recentOpenings),
        });

        result.inputTokens = generated.inputTokens;
        result.outputTokens = generated.outputTokens;

        const taskById = new Map(plannedTasks.map((t) => [t.taskId, t]));
        const approvedItems: Array<{
          task: PlannedCommentTask;
          content: string;
          openingHash: string;
          qualityScore: number;
          stance: AgendaStance;
        }> = [];

        for (const item of generated.items) {
          const task = taskById.get(item.taskId);
          if (!task) continue;
          taskById.delete(item.taskId); // guard against duplicate taskIds

          const check = validateHumanComment({
            rawText: item.content,
            headline: task.agenda.title,
            parentText: task.parentComment?.content,
            recentOpenings,
          });

          if (!check.ok) {
            result.rejectedDrafts.push({
              taskId: item.taskId,
              reason: check.rejectReason || "validation_failed",
            });
            continue;
          }

          if (check.openingHash) {
            recentOpenings.add(check.openingHash);
          }

          approvedItems.push({
            task,
            content: check.cleanedText,
            openingHash: check.openingHash,
            qualityScore: check.qualityScore,
            stance: item.stance,
          });
        }

        // Compute realistic staggered timestamps across recent past window
        const timestampMap = computeNaturalTimestamps(
          approvedItems.map((entry) => ({
            id: entry.task.taskId,
            agendaCreatedAt: entry.task.agenda.createdAt,
            agendaPublishedAt: entry.task.agenda.publishedAt,
            parentCreatedAt: entry.task.parentComment?.createdAt ?? null,
            authorCreatedAt: entry.task.persona.user.createdAt,
          })),
          now
        );

        let batchCommentsCreated = 0;
        let batchRepliesCreated = 0;
        let batchInlineReactions = 0;

        for (const entry of approvedItems) {
          const { task, content, openingHash, qualityScore, stance } = entry;
          const createdAt = timestampMap.get(task.taskId) || now;
          const resolvedParentId =
            task.mode === "REPLY" && task.parentComment
              ? task.parentComment.parentId || task.parentComment.id
              : null;

          if (!dryRun) {
            const createdComment = await prisma.$transaction(async (tx) => {
              const comment = await tx.comment.create({
                data: {
                  agendaItemId: task.agenda.id,
                  authorId: task.persona.userId,
                  parentId: resolvedParentId,
                  content,
                  stanceTag: "COMMENT",
                  languageCode: task.targetLanguage,
                  aiQualityScore: qualityScore,
                  likeCount: 0,
                  createdAt,
                },
              });

              await tx.agendaItem.update({
                where: { id: task.agenda.id },
                data: { commentCount: { increment: 1 } },
              });

              if (resolvedParentId) {
                await tx.comment.update({
                  where: { id: resolvedParentId },
                  data: { replyCount: { increment: 1 } },
                });
              }

              await tx.botActionLog.create({
                data: {
                  personaId: task.persona.id,
                  actionType: task.mode,
                  agendaItemId: task.agenda.id,
                  commentId: comment.id,
                  targetUserId: task.parentComment?.authorId ?? null,
                  openingHash,
                  modelUsed: config.model,
                  createdAt,
                },
              });

              await tx.botPersona.update({
                where: { id: task.persona.id },
                data: { lastActedAt: createdAt },
              });

              return comment;
            });

            // Keep User.globalReachCount accurately synced
            const distinctCountries = await prisma.comment.findMany({
              where: { authorId: task.persona.userId },
              select: { agendaItem: { select: { countryCode: true } } },
            });
            const uniqueCount = new Set(
              distinctCountries.map((c) => c.agendaItem.countryCode)
            ).size;
            if (uniqueCount !== task.persona.user.globalReachCount) {
              await prisma.user.update({
                where: { id: task.persona.userId },
                data: { globalReachCount: uniqueCount },
              });
            }

            // ~75% chance commenter also casts matching 1-tap pulse poll vote
            if (Math.random() < 0.75) {
              const voterKey = buildReactionVoterKey({
                userId: task.persona.userId,
              });
              if (voterKey) {
                await prisma.agendaReaction.upsert({
                  where: {
                    agendaItemId_voterKey: {
                      agendaItemId: task.agenda.id,
                      voterKey,
                    },
                  },
                  create: {
                    agendaItemId: task.agenda.id,
                    voterKey,
                    stance,
                  },
                  update: { stance },
                });
                batchInlineReactions++;
              }
            }

            void createdComment;
          }

          if (task.mode === "REPLY") batchRepliesCreated++;
          else batchCommentsCreated++;

          result.createdPreviews.push({
            mode: task.mode,
            username: task.persona.user.username,
            countryCode: task.agenda.countryCode,
            language: task.targetLanguage,
            stance,
            content,
            createdAt: createdAt.toISOString(),
          });
        }

        result.commentsCreated = batchCommentsCreated;
        result.repliesCreated = batchRepliesCreated;
        result.reactionsCreated += batchInlineReactions;

        if (!dryRun) {
          await recordGeminiCallSuccess({
            model: config.model,
            inputTokens: generated.inputTokens,
            outputTokens: generated.outputTokens,
            commentsCreated: batchCommentsCreated,
            repliesCreated: batchRepliesCreated,
            now,
          });
          if (batchInlineReactions > 0) {
            await recordMicroInteractionStats({
              model: config.model,
              reactionsCreated: batchInlineReactions,
              votesCreated: 0,
              followsCreated: 0,
              now,
            });
          }
          result.remainingRpd = Math.max(0, quota.remainingRpd - 1);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("[bot-engine] Gemini Helium call failed safely:", msg);
        if (!dryRun) {
          const failInfo = await recordGeminiFailure({
            model: config.model,
            errorMessage: msg,
            now,
          });
          result.rateLimited = failInfo.isRateLimit;
          result.cooldownUntil = failInfo.cooldownUntil?.toISOString() ?? null;
          result.remainingRpd = Math.max(0, quota.remainingRpd - 1);
        }
        result.llmSkippedReason = `gemini_error:${msg.slice(0, 140)}`;
      }
    }
  }

  // --------------------------------------------------------------------------
  // PHASE 3: ZERO-LLM ORGANIC MICRO-INTERACTIONS (Pulse Polls, Likes, Follows)
  // --------------------------------------------------------------------------
  if (!options.skipMicroInteractions) {
    const micro = await runOrganicMicroInteractions({
      config,
      wakingPersonas,
      candidateAgendas,
      botUserIdSet,
      dryRun,
      now,
    });
    result.reactionsCreated += micro.reactionsCreated;
    result.votesCreated += micro.votesCreated;
    result.followsCreated += micro.followsCreated;

    if (!dryRun) {
      await recordMicroInteractionStats({
        model: config.model,
        reactionsCreated: micro.reactionsCreated,
        votesCreated: micro.votesCreated,
        followsCreated: micro.followsCreated,
        now,
      });
    }
  }

  return result;
}
