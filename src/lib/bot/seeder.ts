import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { AVATAR_COLORS, hashPassword, normalizeUsername } from "@/lib/auth";
import { BOT_PERSONA_SEEDS } from "@/lib/bot/personas";

export interface SeedPersonasResult {
  created: number;
  updated: number;
  skippedHumanCollision: number;
  totalConfigured: number;
}

/**
 * Computes a deterministic yet natural-looking avatar color and staggered
 * historical signup timestamp so personas never appear to have been batch-created
 * on the same day or minute.
 */
function buildStaggeredSignupDate(
  accountAgeDays: number,
  seedIndex: number,
  now: Date
): Date {
  const dayMs = 24 * 60 * 60_000;
  // Spread hour/minute/second organically per persona
  const pseudoHour = (seedIndex * 7 + 5) % 24;
  const pseudoMinute = (seedIndex * 19 + 11) % 60;
  const pseudoSecond = (seedIndex * 37 + 13) % 60;

  const targetMs =
    now.getTime() -
    accountAgeDays * dayMs -
    pseudoHour * 3_600_000 -
    pseudoMinute * 60_000 -
    pseudoSecond * 1_000;

  return new Date(targetMs);
}

/**
 * Idempotently seeds or refreshes the internal BotPersona pool into PostgreSQL.
 * - Never overwrites an existing human user account if a username collides.
 * - Uses unguessable random password hashes and RFC 2606 `.invalid` internal emails.
 * - Preserves existing user stats and signup dates when refreshing persona metadata.
 */
export async function seedBotPersonas(
  now: Date = new Date()
): Promise<SeedPersonasResult> {
  let created = 0;
  let updated = 0;
  let skippedHumanCollision = 0;

  const normalizedSeeds = BOT_PERSONA_SEEDS.map((seed, index) => ({
    seed,
    index,
    username: normalizeUsername(seed.username),
  }));

  // Single batch lookup avoids N+1 roundtrips on every CI run
  const existingUsers = await prisma.user.findMany({
    where: { username: { in: normalizedSeeds.map((s) => s.username) } },
    include: { botPersona: true },
  });
  const existingByUsername = new Map(
    existingUsers.map((u) => [u.username, u])
  );

  for (const { seed, index: i, username } of normalizedSeeds) {
    const internalEmail = `${username}@member.globetake.invalid`;
    const existingUser = existingByUsername.get(username);

    if (existingUser) {
      if (!existingUser.botPersona) {
        // Real human account already owns this username — never touch it!
        skippedHumanCollision++;
        continue;
      }

      const bp = existingUser.botPersona;
      const nextCountries = JSON.stringify(seed.interestCountries);
      const nextCategories = JSON.stringify(seed.interestCategories);
      const unchanged =
        bp.homeCountryCode === seed.homeCountryCode &&
        bp.timezoneOffset === seed.timezoneOffset &&
        bp.primaryLanguage === seed.primaryLanguage &&
        bp.secondaryLanguage === seed.secondaryLanguage &&
        bp.nativeLangRate === seed.nativeLangRate &&
        bp.interestCountriesJson === nextCountries &&
        bp.interestCategoriesJson === nextCategories &&
        bp.personalityBrief === seed.personalityBrief &&
        bp.writingStyle === seed.writingStyle &&
        bp.lengthProfile === seed.lengthProfile &&
        bp.activityWeight === seed.activityWeight &&
        bp.dailyCommentCap === seed.dailyCommentCap;

      if (unchanged) continue;

      // Update persona tuning fields without touching User stats or createdAt
      await prisma.botPersona.update({
        where: { id: bp.id },
        data: {
          homeCountryCode: seed.homeCountryCode,
          timezoneOffset: seed.timezoneOffset,
          primaryLanguage: seed.primaryLanguage,
          secondaryLanguage: seed.secondaryLanguage,
          nativeLangRate: seed.nativeLangRate,
          interestCountriesJson: nextCountries,
          interestCategoriesJson: nextCategories,
          personalityBrief: seed.personalityBrief,
          writingStyle: seed.writingStyle,
          lengthProfile: seed.lengthProfile,
          activityWeight: seed.activityWeight,
          dailyCommentCap: seed.dailyCommentCap,
        },
      });
      updated++;
      continue;
    }

    const randomPassword = randomBytes(32).toString("hex");
    const passwordHash = await hashPassword(randomPassword);
    const avatarColor = AVATAR_COLORS[i % AVATAR_COLORS.length];
    const staggeredCreatedAt = buildStaggeredSignupDate(
      seed.accountAgeDays,
      i,
      now
    );

    await prisma.user.create({
      data: {
        username,
        email: internalEmail,
        passwordHash,
        displayName: seed.displayName,
        title: seed.title,
        bio: seed.bio,
        countryCode: seed.homeCountryCode,
        avatarColor,
        createdAt: staggeredCreatedAt,
        botPersona: {
          create: {
            homeCountryCode: seed.homeCountryCode,
            timezoneOffset: seed.timezoneOffset,
            primaryLanguage: seed.primaryLanguage,
            secondaryLanguage: seed.secondaryLanguage,
            nativeLangRate: seed.nativeLangRate,
            interestCountriesJson: JSON.stringify(seed.interestCountries),
            interestCategoriesJson: JSON.stringify(seed.interestCategories),
            personalityBrief: seed.personalityBrief,
            writingStyle: seed.writingStyle,
            lengthProfile: seed.lengthProfile,
            activityWeight: seed.activityWeight,
            dailyCommentCap: seed.dailyCommentCap,
            isActive: true,
            createdAt: staggeredCreatedAt,
          },
        },
      },
    });
    created++;
  }

  return {
    created,
    updated,
    skippedHumanCollision,
    totalConfigured: BOT_PERSONA_SEEDS.length,
  };
}
