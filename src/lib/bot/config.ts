export type BotThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface BotConfig {
  enabled: boolean;
  apiKey: string | undefined;
  model: string;
  thinkingLevel: BotThinkingLevel;
  maxRpd: number;
  maxDailyTokens: number;
  commentsPerCall: number;
  minTickIntervalMinutes: number;
  maxReactionsPerTick: number;
  maxVotesPerTick: number;
  maxFollowsPerTick: number;
  maxCommentsPerAgenda: number;
}

function parseIntEnv(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function parseThinkingLevel(raw: string | undefined): BotThinkingLevel {
  const val = (raw || "").trim().toLowerCase();
  if (val === "minimal" || val === "low" || val === "medium" || val === "high") {
    return val;
  }
  return "minimal";
}

export function getBotConfig(): BotConfig {
  const rawEnabled = (process.env.BOT_ENABLED ?? "true").trim().toLowerCase();
  const enabled = rawEnabled !== "false" && rawEnabled !== "0" && rawEnabled !== "off";

  const apiKey =
    process.env.GEMINI_BOT_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    undefined;

  const model = process.env.GEMINI_BOT_MODEL?.trim() || "gemini-helium";

  return {
    enabled,
    apiKey,
    model,
    thinkingLevel: parseThinkingLevel(process.env.BOT_THINKING_LEVEL),
    // Ultra-safe free-tier defaults (Gemini API RPD resets daily at 00:00 Pacific Time)
    maxRpd: parseIntEnv(process.env.BOT_MAX_RPD, 15, 1, 200),
    maxDailyTokens: parseIntEnv(
      process.env.BOT_MAX_DAILY_TOKENS,
      120_000,
      5_000,
      2_000_000
    ),
    commentsPerCall: parseIntEnv(process.env.BOT_COMMENTS_PER_CALL, 3, 1, 4),
    minTickIntervalMinutes: parseIntEnv(
      process.env.BOT_MIN_TICK_INTERVAL_MINUTES,
      45,
      0,
      720
    ),
    maxReactionsPerTick: parseIntEnv(process.env.BOT_MAX_REACTIONS_PER_TICK, 7, 0, 25),
    maxVotesPerTick: parseIntEnv(process.env.BOT_MAX_VOTES_PER_TICK, 5, 0, 20),
    maxFollowsPerTick: parseIntEnv(process.env.BOT_MAX_FOLLOWS_PER_TICK, 2, 0, 10),
    maxCommentsPerAgenda: parseIntEnv(process.env.BOT_MAX_COMMENTS_PER_AGENDA, 5, 1, 15),
  };
}

/**
 * Computes YYYY-MM-DD in America/Los_Angeles (Pacific Time), which is when
 * Google Gemini API resets daily RPD free-tier quotas.
 */
export function getPacificDayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value || "2027";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}`;
}

/**
 * Computes the next 00:02 America/Los_Angeles UTC timestamp for daily quota cooldowns.
 */
export function getNextPacificMidnightUtc(now: Date = new Date()): Date {
  const currentDayKey = getPacificDayKey(now);
  // Step forward in 15-minute increments up to 26h until Pacific day changes (handles DST cleanly)
  const baseMs = now.getTime();
  for (let stepMin = 15; stepMin <= 26 * 60; stepMin += 15) {
    const candidate = new Date(baseMs + stepMin * 60_000);
    if (getPacificDayKey(candidate) !== currentDayKey) {
      // Add a small 2-minute safety buffer past midnight PT
      return new Date(candidate.getTime() + 2 * 60_000);
    }
  }
  return new Date(baseMs + 24 * 60 * 60_000);
}

/**
 * Computes a persona's local hour (0..23) from UTC time + whole-hour timezone offset.
 */
export function getPersonaLocalHour(
  timezoneOffset: number,
  now: Date = new Date()
): number {
  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  return (((utcHour + timezoneOffset) % 24) + 24) % 24;
}

/**
 * Returns a natural diurnal activity probability [0..1] for a persona based on
 * their local time of day:
 * - 02:00..06:59: asleep (0.0)
 * - 00:00..01:59: rare night owl (0.06)
 * - 07:00..09:59: morning coffee / commute (0.65)
 * - 10:00..17:59: daytime browsing (0.75)
 * - 18:00..22:59: evening prime time (1.0)
 * - 23:00..23:59: winding down (0.35)
 */
export function getDiurnalActivityFactor(
  timezoneOffset: number,
  now: Date = new Date()
): number {
  const localHour = getPersonaLocalHour(timezoneOffset, now);
  if (localHour >= 2 && localHour < 7) return 0;
  if (localHour < 2) return 0.06;
  if (localHour < 10) return 0.65;
  if (localHour < 18) return 0.75;
  if (localHour < 23) return 1.0;
  return 0.35;
}

export function isPersonaAwake(
  timezoneOffset: number,
  now: Date = new Date(),
  rng: () => number = Math.random
): boolean {
  const factor = getDiurnalActivityFactor(timezoneOffset, now);
  if (factor <= 0) return false;
  if (factor >= 1) return true;
  return rng() < factor;
}
