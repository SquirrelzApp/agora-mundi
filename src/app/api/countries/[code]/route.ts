import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { enqueueBackgroundCountrySync } from "@/lib/news-scheduler";
import { getCurrentUser } from "@/lib/auth";
import {
  ensureAgendaTranslations,
  getCachedAgendaTranslations,
} from "@/lib/agenda-translator";
import { normalizeLanguageCode } from "@/lib/language-config";
import { getClientIp } from "@/lib/request-guard";
import {
  VISITOR_COOKIE_NAME,
  buildReactionVoterKey,
  emptyReactionSummary,
  getAgendaReactionSummaries,
} from "@/lib/agenda-reactions";

export const dynamic = "force-dynamic";

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: { code: string } }
) {
  try {
    const code = params.code.toUpperCase();
    const sort = request.nextUrl.searchParams.get("sort") || "likes";
    const requestedAgendaId =
      request.nextUrl.searchParams.get("agendaId")?.trim() || null;
    const prioritySlot = (
      request.nextUrl.searchParams.get("slot") || "A"
    )
      .trim()
      .toUpperCase();
    const translateRest =
      request.nextUrl.searchParams.get("translateRest") === "1";
    const hasExplicitLang = request.nextUrl.searchParams.has("lang");
    const targetLang = normalizeLanguageCode(
      request.nextUrl.searchParams.get("lang") ||
        request.cookies.get("globetake_lang")?.value ||
        "en"
    );

    const commentsInclude = {
      where: { parentId: null },
      orderBy:
        sort === "recent"
          ? { createdAt: "desc" as const }
          : [{ likeCount: "desc" as const }, { createdAt: "desc" as const }],
      include: {
        author: {
          select: {
            id: true,
            username: true,
            displayName: true,
            title: true,
            countryCode: true,
            avatarColor: true,
            followerCount: true,
            weeklyLikes: true,
          },
        },
        replies: {
          orderBy: { createdAt: "asc" as const },
          include: {
            author: {
              select: {
                id: true,
                username: true,
                displayName: true,
                title: true,
                countryCode: true,
                avatarColor: true,
                followerCount: true,
                weeklyLikes: true,
              },
            },
          },
        },
      },
    };

    // Run independent DB queries in parallel instead of sequentially
    const [viewer, country, archivedAgendasRaw] = await Promise.all([
      getCurrentUser(),
      prisma.country.findUnique({
        where: { code },
        include: {
          agendas: {
            where: { isActive: true },
            orderBy: { slot: "asc" },
            include: {
              comments: commentsInclude,
            },
          },
        },
      }),
      prisma.agendaItem.findMany({
        where: { countryCode: code, isActive: false },
        orderBy: { archivedAt: "desc" },
        take: 6,
        select: {
          id: true,
          slot: true,
          title: true,
          category: true,
          commentCount: true,
          archivedAt: true,
        },
      }),
    ]);

    if (!country) {
      return NextResponse.json({ error: "Country not found." }, { status: 404 });
    }

    if (
      requestedAgendaId &&
      !country.agendas.some((ag) => ag.id === requestedAgendaId)
    ) {
      const requestedAgenda = await prisma.agendaItem.findFirst({
        where: { id: requestedAgendaId, countryCode: code },
        include: {
          comments: commentsInclude,
        },
      });
      if (requestedAgenda) {
        country.agendas.unshift(requestedAgenda);
      }
    }

    if (country.agendas.length === 0) {
      enqueueBackgroundCountrySync(code);
    }

    // Resolve viewer's liked comment IDs and followed author IDs in parallel
    const likedSet = new Set<string>();
    const followedSet = new Set<string>();

    const viewerRelationsTask = (async () => {
      if (!viewer) return;
      const allCommentIds: string[] = [];
      const allAuthorIds = new Set<string>();

      for (const ag of country.agendas) {
        for (const c of ag.comments) {
          allCommentIds.push(c.id);
          allAuthorIds.add(c.authorId);
          for (const r of c.replies) {
            allCommentIds.push(r.id);
            allAuthorIds.add(r.authorId);
          }
        }
      }

      const [votes, follows] = await Promise.all([
        allCommentIds.length > 0
          ? prisma.vote.findMany({
              where: {
                userId: viewer.id,
                commentId: { in: allCommentIds },
              },
              select: { commentId: true },
            })
          : Promise.resolve([]),
        allAuthorIds.size > 0
          ? prisma.follow.findMany({
              where: {
                followerId: viewer.id,
                followingId: { in: Array.from(allAuthorIds) },
              },
              select: { followingId: true },
            })
          : Promise.resolve([]),
      ]);

      for (const v of votes) likedSet.add(v.commentId);
      for (const f of follows) followedSet.add(f.followingId);
    })();

    // Progressive translation:
    // 1. Read all cached translations (active + archived) in one DB query.
    // 2. On initial load, only block for the single visible/priority slot (~3x faster),
    //    and warm the remaining 2 slots in the background for a seamless follow-up.
    const activeTranslations = new Map<
      string,
      { title: string; summary: string }
    >();
    const archivedTranslations = new Map<
      string,
      { title: string; summary: string }
    >();
    let hasPendingTranslations = false;

    const translationsTask = (async () => {
      if (targetLang === "en") return;
      const allAgendaIds = [
        ...country.agendas.map((ag) => ag.id),
        ...archivedAgendasRaw.map((ag) => ag.id),
      ];
      if (allAgendaIds.length === 0) return;

      const cachedMap = await getCachedAgendaTranslations(
        allAgendaIds,
        targetLang
      );
      for (const ag of country.agendas) {
        const tr = cachedMap.get(ag.id);
        if (tr) activeTranslations.set(ag.id, tr);
      }
      for (const ag of archivedAgendasRaw) {
        const tr = cachedMap.get(ag.id);
        if (tr) archivedTranslations.set(ag.id, tr);
      }

      const missingActive = country.agendas.filter(
        (ag) => !activeTranslations.has(ag.id)
      );
      if (missingActive.length === 0) return;

      const rateLimitKey = `agenda-tr:${getClientIp(request)}`;

      if (translateRest || missingActive.length === 1) {
        const translated = await ensureAgendaTranslations(
          missingActive.map((ag) => ({
            id: ag.id,
            title: ag.title,
            summary: ag.summary,
          })),
          targetLang,
          { rateLimitKey }
        );
        for (const [id, tr] of translated.entries()) {
          activeTranslations.set(id, tr);
        }
        return;
      }

      // Identify the single priority agenda (requestedAgendaId, or active slot, or first agenda)
      const primaryAgenda =
        (requestedAgendaId
          ? country.agendas.find((ag) => ag.id === requestedAgendaId)
          : undefined) ||
        country.agendas.find((ag) => ag.slot.toUpperCase() === prioritySlot) ||
        country.agendas[0];

      const priorityMissing = missingActive.filter(
        (ag) => primaryAgenda && ag.id === primaryAgenda.id
      );
      const deferredMissing = missingActive.filter(
        (ag) => !primaryAgenda || ag.id !== primaryAgenda.id
      );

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
          activeTranslations.set(id, tr);
        }
      }
    })();

    const visitorCookie =
      request.cookies.get(VISITOR_COOKIE_NAME)?.value || null;
    const voterKey = buildReactionVoterKey({
      userId: viewer?.id,
      visitorCookie,
    });

    const reactionSummariesTask = getAgendaReactionSummaries(
      country.agendas.map((ag) => ag.id),
      voterKey
    );

    const [, , reactionSummaries] = await Promise.all([
      viewerRelationsTask,
      translationsTask,
      reactionSummariesTask,
    ]);

    const archivedAgendas = archivedAgendasRaw.map((ag) => {
      const tr = archivedTranslations.get(ag.id);
      return tr ? { ...ag, title: tr.title } : ag;
    });

    const formattedCountry = {
      ...country,
      languages: safeParseJson<string[]>(country.languagesJson, []),
      agendas: country.agendas.map((ag) => {
        const tr = activeTranslations.get(ag.id);
        return {
          id: ag.id,
          slot: ag.slot,
          title: tr?.title ?? ag.title,
          summary: tr?.summary ?? ag.summary,
          category: ag.category,
          sourceOrigin: ag.sourceOrigin,
          publishedAt: ag.publishedAt,
          commentCount: ag.commentCount,
          reactions: reactionSummaries.get(ag.id) || emptyReactionSummary(),
          sources: safeParseJson<
            Array<{
              title: string;
              publisher: string;
              url: string;
              publishedAt: string;
            }>
          >(ag.sourcesJson, []),
          comments: ag.comments.map((c) => ({
            ...c,
            viewerHasLiked: likedSet.has(c.id),
            author: {
              ...c.author,
              viewerIsFollowing: followedSet.has(c.author.id),
            },
            replies: c.replies.map((r) => ({
              ...r,
              viewerHasLiked: likedSet.has(r.id),
              author: {
                ...r.author,
                viewerIsFollowing: followedSet.has(r.author.id),
              },
            })),
          })),
        };
      }),
    };

    const cacheHeaders = {
      "Cache-Control":
        !viewer && hasExplicitLang && !hasPendingTranslations
          ? "public, s-maxage=20, stale-while-revalidate=60"
          : "private, no-store",
    };

    return NextResponse.json(
      {
        country: formattedCountry,
        archivedAgendas,
        lang: targetLang,
        hasPendingTranslations,
      },
      { headers: cacheHeaders }
    );
  } catch (error) {
    console.error("GET /api/countries/[code] error:", error);
    return NextResponse.json(
      { error: "Failed to load country details." },
      { status: 500 }
    );
  }
}
