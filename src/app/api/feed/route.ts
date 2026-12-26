import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  ensureAgendaTranslations,
  getCachedAgendaTranslations,
} from "@/lib/agenda-translator";
import { normalizeLanguageCode } from "@/lib/language-config";
import { getClientIp } from "@/lib/request-guard";

export const dynamic = "force-dynamic";

const FEED_LIMIT = 8;
const PRIORITY_TRANSLATE_COUNT = 4;

export async function GET(request: NextRequest) {
  try {
    const hasExplicitLang = request.nextUrl.searchParams.has("lang");
    const translateRest =
      request.nextUrl.searchParams.get("translateRest") === "1";
    const targetLang = normalizeLanguageCode(
      request.nextUrl.searchParams.get("lang") ||
        request.cookies.get("globetake_lang")?.value ||
        "en"
    );

    const [recentAgendasRaw, recentComments] = await Promise.all([
      prisma.agendaItem.findMany({
        where: { isActive: true },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 14,
        include: {
          country: {
            select: {
              code: true,
              name: true,
              flagEmoji: true,
              region: true,
              tempo: true,
            },
          },
        },
      }),
      prisma.comment.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        include: {
          author: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarColor: true,
              title: true,
            },
          },
          agendaItem: {
            select: {
              id: true,
              slot: true,
              title: true,
              countryCode: true,
              country: {
                select: {
                  code: true,
                  name: true,
                  flagEmoji: true,
                },
              },
            },
          },
        },
      }),
    ]);

    // Diversify countries in global pulse feed (max 1 slot per country in top pulse)
    const seenCountry = new Set<string>();
    const diverseAgendas = [];
    for (const ag of recentAgendasRaw) {
      if (seenCountry.has(ag.countryCode) && diverseAgendas.length < FEED_LIMIT) {
        continue;
      }
      seenCountry.add(ag.countryCode);
      let sources = [];
      try {
        sources = JSON.parse(ag.sourcesJson || "[]");
      } catch {
        sources = [];
      }
      diverseAgendas.push({
        id: ag.id,
        slot: ag.slot,
        title: ag.title,
        summary: ag.summary,
        category: ag.category,
        commentCount: ag.commentCount,
        publishedAt: ag.publishedAt || ag.createdAt,
        sources,
        country: ag.country,
      });
      if (diverseAgendas.length >= FEED_LIMIT) break;
    }

    // Progressive translation:
    // 1. Always read already-cached translations from DB first (instant).
    // 2. On initial load, only block for the first PRIORITY_TRANSLATE_COUNT (above-the-fold)
    //    missing agendas and defer the rest so the feed appears ~3x faster.
    // 3. When the client follows up with ?translateRest=1, complete the remaining items.
    const translations = new Map<string, { title: string; summary: string }>();
    let hasPendingTranslations = false;

    if (targetLang !== "en" && diverseAgendas.length > 0) {
      const cachedMap = await getCachedAgendaTranslations(
        diverseAgendas.map((ag) => ag.id),
        targetLang
      );
      for (const [id, tr] of cachedMap.entries()) {
        translations.set(id, tr);
      }

      const priorityMissing = diverseAgendas
        .slice(0, PRIORITY_TRANSLATE_COUNT)
        .filter((ag) => !translations.has(ag.id));
      const deferredMissing = diverseAgendas
        .slice(PRIORITY_TRANSLATE_COUNT)
        .filter((ag) => !translations.has(ag.id));

      const rateLimitKey = `agenda-tr:${getClientIp(request)}`;

      if (translateRest) {
        const allMissing = [...priorityMissing, ...deferredMissing];
        if (allMissing.length > 0) {
          const translated = await ensureAgendaTranslations(
            allMissing.map((ag) => ({
              id: ag.id,
              title: ag.title,
              summary: ag.summary,
            })),
            targetLang,
            { rateLimitKey }
          );
          for (const [id, tr] of translated.entries()) {
            translations.set(id, tr);
          }
        }
      } else {
        // Warm deferred translations in the background without blocking this response
        if (deferredMissing.length > 0) {
          hasPendingTranslations = true;
          void ensureAgendaTranslations(
            deferredMissing.map((ag) => ({
              id: ag.id,
              title: ag.title,
              summary: ag.summary,
            })),
            targetLang,
            { rateLimitKey }
          ).catch(() => {});
        }

        if (priorityMissing.length > 0) {
          const translated = await ensureAgendaTranslations(
            priorityMissing.map((ag) => ({
              id: ag.id,
              title: ag.title,
              summary: ag.summary,
            })),
            targetLang,
            { rateLimitKey }
          );
          for (const [id, tr] of translated.entries()) {
            translations.set(id, tr);
          }
        }
      }
    }

    const localizedAgendas = diverseAgendas.map((ag) => {
      const tr = translations.get(ag.id);
      return tr ? { ...ag, title: tr.title, summary: tr.summary } : ag;
    });

    const cacheHeaders = {
      "Cache-Control":
        hasExplicitLang && !hasPendingTranslations
          ? "public, s-maxage=20, stale-while-revalidate=60"
          : "private, no-store",
    };

    return NextResponse.json(
      {
        recentAgendas: localizedAgendas,
        recentComments,
        lang: targetLang,
        hasPendingTranslations,
      },
      { headers: cacheHeaders }
    );
  } catch (error) {
    console.error("GET /api/feed error:", error);
    return NextResponse.json(
      { error: "Failed to load global feed." },
      { status: 500 }
    );
  }
}
