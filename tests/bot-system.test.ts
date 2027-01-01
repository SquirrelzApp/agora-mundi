import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BOT_PERSONA_SEEDS } from "../src/lib/bot/personas";
import {
  getDiurnalActivityFactor,
  getNextPacificMidnightUtc,
  getPacificDayKey,
  getPersonaLocalHour,
} from "../src/lib/bot/config";
import {
  computeNaturalTimestamps,
  computeOpeningHash,
  headlineOverlapRatio,
  normalizeBotText,
  validateHumanComment,
} from "../src/lib/bot/humanizer";
import { classifyRateLimitCooldown } from "../src/lib/bot/quota";
import { resolveTaskLanguage } from "../src/lib/bot/engine";
import { normalizeUsername } from "../src/lib/auth";

describe("Bot Persona Pool Integrity", () => {
  it("contains 40 unique, valid, globally diverse personas with staggered ages", () => {
    assert.ok(
      BOT_PERSONA_SEEDS.length >= 35,
      `Expected >=35 personas, got ${BOT_PERSONA_SEEDS.length}`
    );

    const usernames = new Set<string>();
    const countries = new Set<string>();
    const languages = new Set<string>();

    for (const p of BOT_PERSONA_SEEDS) {
      const normalized = normalizeUsername(p.username);
      assert.equal(
        normalized,
        p.username,
        `Username ${p.username} must already be normalized`
      );
      assert.ok(
        normalized.length >= 3 && normalized.length <= 24,
        `Invalid username length: ${p.username}`
      );
      assert.ok(!usernames.has(normalized), `Duplicate username: ${p.username}`);
      usernames.add(normalized);
      countries.add(p.homeCountryCode);
      languages.add(p.primaryLanguage);
      assert.ok(p.timezoneOffset >= -12 && p.timezoneOffset <= 14);
      assert.ok(p.dailyCommentCap >= 1 && p.dailyCommentCap <= 3);
      assert.ok(p.accountAgeDays >= 5 && p.accountAgeDays <= 60);
    }

    assert.ok(countries.size >= 20, `Expected >=20 countries, got ${countries.size}`);
    assert.ok(languages.size >= 10, `Expected >=10 languages, got ${languages.size}`);
  });
});

describe("Pacific Time Quota Day Key & Diurnal Scheduling", () => {
  it("computes Pacific Time YYYY-MM-DD day keys and next PT midnight accurately", () => {
    // 2027-01-02T03:00:00Z is still 2027-01-01 19:00 PST (UTC-8)
    const utcEarlyJan2 = new Date("2027-01-02T03:00:00Z");
    assert.equal(getPacificDayKey(utcEarlyJan2), "2027-01-01");

    const nextReset = getNextPacificMidnightUtc(utcEarlyJan2);
    assert.equal(getPacificDayKey(nextReset), "2027-01-02");
    assert.ok(nextReset.getTime() > utcEarlyJan2.getTime());
    assert.ok(nextReset.getTime() - utcEarlyJan2.getTime() <= 6 * 3_600_000);
  });

  it("enforces local timezone sleep hours (02:00-06:59 sleeping, evening prime time)", () => {
    // 04:00 UTC
    const utc4am = new Date("2027-01-01T04:00:00Z");
    // UTC+0 London -> 04:00 local -> asleep (0)
    assert.equal(getPersonaLocalHour(0, utc4am), 4);
    assert.equal(getDiurnalActivityFactor(0, utc4am), 0);

    // UTC-5 New York -> 23:00 local -> winding down (0.35)
    assert.equal(getPersonaLocalHour(-5, utc4am), 23);
    assert.equal(getDiurnalActivityFactor(-5, utc4am), 0.35);

    // UTC+9 Tokyo -> 13:00 local -> daytime (0.75)
    assert.equal(getPersonaLocalHour(9, utc4am), 13);
    assert.equal(getDiurnalActivityFactor(9, utc4am), 0.75);

    // UTC-8 Seattle at 04:00 UTC -> 20:00 local -> evening prime (1.0)
    assert.equal(getDiurnalActivityFactor(-8, utc4am), 1.0);
  });

  it("classifies daily vs transient Gemini 429 rate-limit errors accurately", () => {
    const now = new Date("2027-01-02T03:00:00Z");
    const daily = classifyRateLimitCooldown(
      "429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel exceeded",
      now
    );
    assert.equal(daily.isRateLimit, true);
    assert.equal(daily.isDailyCap, true);
    assert.ok(daily.cooldownUntil);
    assert.equal(getPacificDayKey(daily.cooldownUntil), "2027-01-02");

    const rpm = classifyRateLimitCooldown(
      "429 Too Many Requests: per minute quota exceeded",
      now
    );
    assert.equal(rpm.isRateLimit, true);
    assert.equal(rpm.isDailyCap, false);
    assert.ok(rpm.cooldownUntil);
    assert.equal(
      rpm.cooldownUntil.getTime() - now.getTime(),
      60 * 60_000
    );

    const other = classifyRateLimitCooldown("Network socket hang up", now);
    assert.equal(other.isRateLimit, false);
    assert.equal(other.cooldownUntil, null);
  });
});

describe("Anti-Detection Humanizer & Natural Timestamp Spreading", () => {
  it("strips em-dashes, wrapping quotes, and accidental speaker prefixes", () => {
    assert.equal(
      normalizeBotText('"Derek: Honestly — this looks rushed."'),
      "Honestly, this looks rushed."
    );
  });

  it("rejects AI clichés, sycophantic reply openers, markdown, hashtags, and headline parroting", () => {
    const headline =
      "Central Bank holds interest rates steady amid persistent inflation pressures";

    const clicheEn = validateHumanComment({
      rawText:
        "It's worth noting that this pivotal moment is a double-edged sword and only time will tell.",
      headline,
    });
    assert.equal(clicheEn.ok, false);
    assert.ok(clicheEn.rejectReason?.startsWith("ai_cliche:"));

    const clicheTr = validateHumanComment({
      rawText:
        "Bu bağlamda kararın etkilerini zaman gösterecek gibi duruyor, dikkat çekici bir gelişme.",
      headline,
    });
    assert.equal(clicheTr.ok, false);
    assert.ok(clicheTr.rejectReason?.startsWith("ai_cliche:"));

    const sycophant = validateHumanComment({
      rawText: "Great point! You explained the economic side really clearly.",
      headline,
      parentText: "Mortgage rates are going to stay painful through summer.",
    });
    assert.equal(sycophant.ok, false);

    const markdown = validateHumanComment({
      rawText: "**Key takeaway:** rates aren't dropping anytime soon #economy",
      headline,
    });
    assert.equal(markdown.ok, false);

    const parrot = validateHumanComment({
      rawText:
        "Central Bank holds interest rates steady amid persistent inflation pressures today.",
      headline,
    });
    assert.equal(parrot.ok, false);
    assert.ok(parrot.rejectReason?.startsWith("headline_parroting:"));
    assert.ok(headlineOverlapRatio(parrot.cleanedText, headline) > 0.68);
  });

  it("approves authentic human English, Turkish, and Japanese comments and prevents duplicate openings", () => {
    const headline =
      "Central Bank holds interest rates steady amid persistent inflation pressures";

    const okEn = validateHumanComment({
      rawText:
        "No shock here honestly. Rent and groceries haven't cooled off enough for them to cut yet.",
      headline,
    });
    assert.equal(okEn.ok, true);
    assert.ok(okEn.qualityScore >= 70 && okEn.qualityScore <= 94);

    // Duplicate opening must be blocked
    const dupEn = validateHumanComment({
      rawText: "No shock here, they always wait two quarters too long.",
      headline,
      recentOpenings: new Set([computeOpeningHash(okEn.cleanedText)]),
    });
    assert.equal(dupEn.ok, false);
    assert.ok(dupEn.rejectReason?.startsWith("duplicate_opening:"));

    const okTr = validateHumanComment({
      rawText:
        "Piyasa bunu zaten fiyatlamıştı ama kredi faizleri bu seviyede kaldıkça küçük esnafın işi zor.",
      headline,
    });
    assert.equal(okTr.ok, true);

    const okJa = validateHumanComment({
      rawText:
        "物価がまだ落ち着いていないので据え置きは妥当だと思うけど、住宅ローンが厳しいですね。",
      headline,
    });
    assert.equal(okJa.ok, true);
  });

  it("spreads batched comment timestamps organically and respects chronological floors", () => {
    const now = new Date("2027-01-01T20:00:00Z");
    const agendaCreated = new Date("2027-01-01T15:00:00Z");
    const parentCreated = new Date("2027-01-01T19:42:00Z");
    const authorCreated = new Date("2026-12-01T10:00:00Z");

    const map = computeNaturalTimestamps(
      [
        {
          id: "t1",
          agendaCreatedAt: agendaCreated,
          parentCreatedAt: parentCreated,
          authorCreatedAt: authorCreated,
        },
        {
          id: "t2",
          agendaCreatedAt: agendaCreated,
          authorCreatedAt: authorCreated,
        },
        {
          id: "t3",
          agendaCreatedAt: agendaCreated,
          authorCreatedAt: authorCreated,
        },
      ],
      now,
      () => 0.5
    );

    const t1 = map.get("t1")!;
    const t2 = map.get("t2")!;
    const t3 = map.get("t3")!;

    assert.ok(t1.getTime() >= parentCreated.getTime() + 3 * 60_000, "Reply must be >= 3m after parent");
    assert.ok(t1.getTime() < now.getTime(), "Timestamp must never be in future");
    assert.ok(t2.getTime() < now.getTime());
    assert.ok(t3.getTime() < now.getTime());
    // All 3 timestamps should land in different minutes
    const minutes = new Set([
      Math.floor(t1.getTime() / 60_000),
      Math.floor(t2.getTime() / 60_000),
      Math.floor(t3.getTime() / 60_000),
    ]);
    assert.equal(minutes.size, 3, "Batched timestamps must spread across distinct minutes");
  });

  it("selects native vs English language realistically by home country and parent thread", () => {
    const trPersona = {
      homeCountryCode: "TR",
      primaryLanguage: "tr",
      nativeLangRate: 0.5,
    };

    // Home country with rng=0.7 -> 0.5+0.25=0.75 -> Turkish
    assert.equal(
      resolveTaskLanguage({
        persona: trPersona,
        agendaCountryCode: "TR",
        rng: () => 0.7,
      }),
      "tr"
    );

    // Foreign country with rng=0.5 -> 0.5*0.4=0.20 -> English
    assert.equal(
      resolveTaskLanguage({
        persona: trPersona,
        agendaCountryCode: "US",
        rng: () => 0.5,
      }),
      "en"
    );

    // Replying to an English parent comment -> mostly English
    assert.equal(
      resolveTaskLanguage({
        persona: trPersona,
        agendaCountryCode: "TR",
        parentLanguageCode: "en",
        rng: () => 0.5,
      }),
      "en"
    );
  });
});
