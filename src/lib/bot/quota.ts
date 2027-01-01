import { prisma } from "@/lib/prisma";
import {
  type BotConfig,
  getNextPacificMidnightUtc,
  getPacificDayKey,
} from "@/lib/bot/config";

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
  dayKeyPt: string;
  requestsMade: number;
  maxRpd: number;
  remainingRpd: number;
  tokensUsed: number;
  maxDailyTokens: number;
  remainingTokens: number;
  cooldownUntil: Date | null;
  lastRequestAt: Date | null;
}

export async function getOrCreateDailyLedger(
  model: string,
  now: Date = new Date()
) {
  const dayKeyPt = getPacificDayKey(now);
  return prisma.botQuotaLedger.upsert({
    where: { dayKeyPt },
    create: { dayKeyPt, model },
    update: {},
  });
}

/**
 * Checks whether we are strictly within Gemini Helium's free-tier daily/token/interval
 * budget before making ANY external API request.
 */
export async function checkQuotaBudget(
  config: BotConfig,
  options?: { force?: boolean; now?: Date }
): Promise<QuotaCheckResult> {
  const now = options?.now ?? new Date();
  const force = Boolean(options?.force);
  const ledger = await getOrCreateDailyLedger(config.model, now);
  const tokensUsed = ledger.inputTokens + ledger.outputTokens;
  const remainingRpd = Math.max(0, config.maxRpd - ledger.requestsMade);
  const remainingTokens = Math.max(0, config.maxDailyTokens - tokensUsed);

  const base = {
    dayKeyPt: ledger.dayKeyPt,
    requestsMade: ledger.requestsMade,
    maxRpd: config.maxRpd,
    remainingRpd,
    tokensUsed,
    maxDailyTokens: config.maxDailyTokens,
    remainingTokens,
    cooldownUntil: ledger.cooldownUntil,
    lastRequestAt: ledger.lastRequestAt,
  };

  if (!config.enabled) {
    return { ...base, allowed: false, reason: "bot_disabled" };
  }

  if (!config.apiKey) {
    return { ...base, allowed: false, reason: "missing_gemini_api_key" };
  }

  if (ledger.cooldownUntil && ledger.cooldownUntil.getTime() > now.getTime()) {
    return {
      ...base,
      allowed: false,
      reason: `cooldown_active_until_${ledger.cooldownUntil.toISOString()}`,
    };
  }

  if (ledger.requestsMade >= config.maxRpd) {
    return { ...base, allowed: false, reason: "daily_rpd_cap_reached" };
  }

  if (tokensUsed >= config.maxDailyTokens) {
    return { ...base, allowed: false, reason: "daily_token_cap_reached" };
  }

  if (!force && ledger.lastRequestAt && config.minTickIntervalMinutes > 0) {
    const elapsedMin =
      (now.getTime() - ledger.lastRequestAt.getTime()) / 60_000;
    if (elapsedMin < config.minTickIntervalMinutes) {
      return {
        ...base,
        allowed: false,
        reason: `min_interval_not_elapsed_${Math.ceil(
          config.minTickIntervalMinutes - elapsedMin
        )}m_left`,
      };
    }
  }

  return { ...base, allowed: true };
}

export async function recordGeminiCallSuccess(params: {
  model: string;
  inputTokens: number;
  outputTokens: number;
  commentsCreated: number;
  repliesCreated: number;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const dayKeyPt = getPacificDayKey(now);

  await prisma.botQuotaLedger.upsert({
    where: { dayKeyPt },
    create: {
      dayKeyPt,
      model: params.model,
      requestsMade: 1,
      inputTokens: Math.max(0, Math.round(params.inputTokens)),
      outputTokens: Math.max(0, Math.round(params.outputTokens)),
      commentsCreated: params.commentsCreated,
      repliesCreated: params.repliesCreated,
      lastRequestAt: now,
    },
    update: {
      model: params.model,
      requestsMade: { increment: 1 },
      inputTokens: { increment: Math.max(0, Math.round(params.inputTokens)) },
      outputTokens: { increment: Math.max(0, Math.round(params.outputTokens)) },
      commentsCreated: { increment: params.commentsCreated },
      repliesCreated: { increment: params.repliesCreated },
      lastRequestAt: now,
    },
  });
}

/**
 * Classifies Gemini 429 / quota errors and sets a strict DB cooldown so free-tier
 * limits are NEVER hammered or retry-stormed.
 */
export function classifyRateLimitCooldown(
  errorMessage: string,
  now: Date = new Date()
): { isRateLimit: boolean; isDailyCap: boolean; cooldownUntil: Date | null } {
  const msg = String(errorMessage || "").toLowerCase();
  const isRateLimit =
    /\b429\b|resource_exhausted|quota|rate[- ]?limit|too many requests/.test(msg);

  if (!isRateLimit) {
    return { isRateLimit: false, isDailyCap: false, cooldownUntil: null };
  }

  const isDailyCap =
    /per[- ]?day|daily|rpd|requestsperday|generaterequestsperday|free_tier_requests/.test(
      msg
    );

  const cooldownUntil = isDailyCap
    ? getNextPacificMidnightUtc(now)
    : new Date(now.getTime() + 60 * 60_000); // 60m cooldown for transient RPM/TPM limits

  return { isRateLimit: true, isDailyCap, cooldownUntil };
}

export async function recordGeminiFailure(params: {
  model: string;
  errorMessage: string;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const dayKeyPt = getPacificDayKey(now);
  const { isRateLimit, cooldownUntil } = classifyRateLimitCooldown(
    params.errorMessage,
    now
  );

  await prisma.botQuotaLedger.upsert({
    where: { dayKeyPt },
    create: {
      dayKeyPt,
      model: params.model,
      requestsMade: 1,
      rateLimitHits: isRateLimit ? 1 : 0,
      cooldownUntil,
      lastRequestAt: now,
    },
    update: {
      model: params.model,
      requestsMade: { increment: 1 },
      ...(isRateLimit ? { rateLimitHits: { increment: 1 } } : {}),
      ...(cooldownUntil ? { cooldownUntil } : {}),
      lastRequestAt: now,
    },
  });

  return { isRateLimit, cooldownUntil };
}

export async function recordMicroInteractionStats(params: {
  model: string;
  reactionsCreated: number;
  votesCreated: number;
  followsCreated: number;
  now?: Date;
}) {
  if (
    params.reactionsCreated <= 0 &&
    params.votesCreated <= 0 &&
    params.followsCreated <= 0
  ) {
    return;
  }
  const now = params.now ?? new Date();
  const dayKeyPt = getPacificDayKey(now);

  await prisma.botQuotaLedger.upsert({
    where: { dayKeyPt },
    create: {
      dayKeyPt,
      model: params.model,
      reactionsCreated: params.reactionsCreated,
      votesCreated: params.votesCreated,
      followsCreated: params.followsCreated,
    },
    update: {
      reactionsCreated: { increment: params.reactionsCreated },
      votesCreated: { increment: params.votesCreated },
      followsCreated: { increment: params.followsCreated },
    },
  });
}

export async function getBotStatusReport(config: BotConfig) {
  const now = new Date();
  const dayKeyPt = getPacificDayKey(now);
  const since24h = new Date(now.getTime() - 24 * 60 * 60_000);

  const [ledger, activePersonaCount, totalPersonaCount, actions24h, recentLogs] =
    await Promise.all([
      prisma.botQuotaLedger.findUnique({ where: { dayKeyPt } }),
      prisma.botPersona.count({ where: { isActive: true } }),
      prisma.botPersona.count(),
      prisma.botActionLog.groupBy({
        by: ["actionType"],
        where: { createdAt: { gte: since24h } },
        _count: { _all: true },
      }),
      prisma.botActionLog.findMany({
        where: { actionType: { in: ["COMMENT", "REPLY"] } },
        orderBy: { createdAt: "desc" },
        take: 8,
        include: {
          persona: {
            include: {
              user: { select: { username: true, countryCode: true } },
            },
          },
        },
      }),
    ]);

  const requestsMade = ledger?.requestsMade ?? 0;
  const tokensUsed = (ledger?.inputTokens ?? 0) + (ledger?.outputTokens ?? 0);

  const counts24h: Record<string, number> = {};
  for (const row of actions24h) {
    counts24h[row.actionType] = row._count._all;
  }

  return {
    enabled: config.enabled,
    model: config.model,
    thinkingLevel: config.thinkingLevel,
    hasApiKey: Boolean(config.apiKey),
    dayKeyPt,
    quota: {
      requestsMade,
      maxRpd: config.maxRpd,
      remainingRpd: Math.max(0, config.maxRpd - requestsMade),
      inputTokens: ledger?.inputTokens ?? 0,
      outputTokens: ledger?.outputTokens ?? 0,
      tokensUsed,
      maxDailyTokens: config.maxDailyTokens,
      remainingTokens: Math.max(0, config.maxDailyTokens - tokensUsed),
      rateLimitHits: ledger?.rateLimitHits ?? 0,
      cooldownUntil: ledger?.cooldownUntil?.toISOString() ?? null,
      lastRequestAt: ledger?.lastRequestAt?.toISOString() ?? null,
    },
    todayTotals: {
      comments: ledger?.commentsCreated ?? 0,
      replies: ledger?.repliesCreated ?? 0,
      reactions: ledger?.reactionsCreated ?? 0,
      votes: ledger?.votesCreated ?? 0,
      follows: ledger?.followsCreated ?? 0,
    },
    personas: {
      active: activePersonaCount,
      total: totalPersonaCount,
    },
    last24hActions: counts24h,
    recentCommentActions: recentLogs.map((l) => ({
      actionType: l.actionType,
      username: l.persona.user.username,
      homeCountry: l.persona.user.countryCode,
      agendaItemId: l.agendaItemId,
      commentId: l.commentId,
      modelUsed: l.modelUsed,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}
