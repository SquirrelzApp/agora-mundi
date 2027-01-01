import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AgendaPulsePoll from "@/components/AgendaPulsePoll";
import { prisma } from "@/lib/prisma";
import {
  emptyReactionSummary,
  getAgendaReactionSummaries,
} from "@/lib/agenda-reactions";
import { getWorldCountryMetaByCode } from "@/lib/world-countries";
import {
  SITE_NAME,
  buildAgendaPageJsonLd,
  getSiteUrl,
  safeJsonLdStringify,
  safeParseAgendaSources,
} from "@/lib/seo-config";

export const revalidate = 900;

interface AgendaPageProps {
  params: { id: string };
}

function formatUtcDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function loadAgendaSsrData(id: string) {
  const cleanId = id?.trim();
  if (!cleanId) return null;

  try {
    const agenda = await prisma.agendaItem.findUnique({
      where: { id: cleanId },
      include: {
        country: {
          select: {
            code: true,
            name: true,
            region: true,
            flagEmoji: true,
          },
        },
        comments: {
          where: { parentId: null },
          orderBy: [{ likeCount: "desc" }, { createdAt: "desc" }],
          take: 20,
          include: {
            author: {
              select: {
                username: true,
                displayName: true,
                title: true,
              },
            },
          },
        },
      },
    });

    if (!agenda) return null;

    const siblingAgendas = await prisma.agendaItem.findMany({
      where: {
        countryCode: agenda.countryCode,
        isActive: true,
        id: { not: agenda.id },
      },
      orderBy: { slot: "asc" },
      take: 3,
      select: {
        id: true,
        slot: true,
        title: true,
        category: true,
        commentCount: true,
      },
    });

    return { agenda, siblingAgendas };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: AgendaPageProps): Promise<Metadata> {
  const data = await loadAgendaSsrData(params.id);
  if (!data) {
    return {
      title: "Agenda Not Found",
      robots: { index: false, follow: false },
    };
  }

  const { agenda } = data;
  const countryMeta = getWorldCountryMetaByCode(agenda.countryCode);
  const countryName = countryMeta?.name || agenda.country.name;
  const siteUrl = getSiteUrl();
  const canonicalPath = `/agenda/${encodeURIComponent(agenda.id)}`;
  const publishedDate = agenda.publishedAt || agenda.createdAt;

  const title = `${agenda.title} — ${countryName}`;
  const description = agenda.summary
    ? agenda.summary.slice(0, 158)
    : `Read verified press sources and join the global discussion on this ${countryName} agenda (${agenda.category}) on ${SITE_NAME}.`;

  return {
    title,
    description,
    keywords: [
      `${countryName} news`,
      agenda.category.toLowerCase(),
      `${countryName} ${agenda.category.toLowerCase()}`,
      SITE_NAME,
    ],
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `${agenda.title} | ${SITE_NAME}`,
      description,
      url: `${siteUrl}${canonicalPath}`,
      type: "article",
      siteName: SITE_NAME,
      publishedTime: publishedDate ? new Date(publishedDate).toISOString() : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `${agenda.title} | ${SITE_NAME}`,
      description,
    },
  };
}

export default async function AgendaDetailPage({ params }: AgendaPageProps) {
  const data = await loadAgendaSsrData(params.id);
  if (!data) {
    notFound();
  }

  const { agenda, siblingAgendas } = data;
  const reactionMap = await getAgendaReactionSummaries([agenda.id], null);
  const reactionSummary =
    reactionMap.get(agenda.id) || emptyReactionSummary();
  const countryMeta = getWorldCountryMetaByCode(agenda.countryCode);
  const countryCodeUpper = (countryMeta?.code || agenda.countryCode).toUpperCase();
  const countryCodeLower = countryCodeUpper.toLowerCase();
  const countryName = countryMeta?.name || agenda.country.name;
  const countryFlag = countryMeta?.flagEmoji || agenda.country.flagEmoji;
  const countryRegion = countryMeta?.region || agenda.country.region;

  const siteUrl = getSiteUrl();
  const sources = safeParseAgendaSources(agenda.sourcesJson);
  const formattedDate = formatUtcDate(agenda.publishedAt || agenda.createdAt);
  const globeHref = `/?country=${encodeURIComponent(
    countryCodeUpper
  )}&slot=${encodeURIComponent(agenda.slot)}&agendaId=${encodeURIComponent(agenda.id)}`;

  const jsonLd = countryMeta
    ? buildAgendaPageJsonLd(siteUrl, countryMeta, {
        id: agenda.id,
        slot: agenda.slot,
        title: agenda.title,
        summary: agenda.summary,
        category: agenda.category,
        commentCount: agenda.commentCount,
        publishedAt: agenda.publishedAt,
        createdAt: agenda.createdAt,
        isActive: agenda.isActive,
        sources,
      })
    : null;

  return (
    <div className="min-h-screen bg-paper text-ink pb-16">
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
        />
      )}

      <header className="w-full bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-gray-200/70">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="font-serif font-bold text-lg text-ink hover:text-authority transition"
          >
            {SITE_NAME}
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={`/country/${countryCodeLower}`}
              className="hidden sm:inline-flex px-3.5 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-ink text-xs font-semibold transition"
            >
              {countryFlag} {countryName}
            </Link>
            <Link
              href={globeHref}
              className="px-4 py-1.5 rounded-full bg-authority text-white text-xs font-semibold hover:opacity-95 transition"
            >
              Discuss on 3D Globe →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <nav
          aria-label="Breadcrumb"
          className="text-xs text-slate flex flex-wrap items-center gap-1.5"
        >
          <Link href="/" className="hover:text-authority hover:underline">
            World Globe
          </Link>
          <span>/</span>
          <span>{countryRegion}</span>
          <span>/</span>
          <Link
            href={`/country/${countryCodeLower}`}
            className="hover:text-authority hover:underline"
          >
            {countryName}
          </Link>
          <span>/</span>
          <span className="font-semibold text-ink">Slot {agenda.slot}</span>
        </nav>

        <article className="bg-white rounded-3xl p-6 sm:p-8 shadow-[0_10px_35px_rgba(15,23,42,0.06)] space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/country/${countryCodeLower}`}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-ink transition"
            >
              <span aria-hidden="true">{countryFlag}</span>
              <span>{countryName}</span>
            </Link>
            <span className="px-2.5 py-1 rounded-full bg-authority text-white text-xs font-mono font-bold">
              Slot {agenda.slot}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-gray-100 text-[11px] font-bold uppercase text-ink">
              {agenda.category}
            </span>
            {!agenda.isActive && (
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold uppercase">
                Archived
              </span>
            )}
            {formattedDate && (
              <span className="text-xs text-slate sm:ml-auto">
                {formattedDate}
              </span>
            )}
          </div>

          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink leading-tight">
            {agenda.title}
          </h1>

          {agenda.summary && (
            <p className="text-base text-ink/85 leading-relaxed">
              {agenda.summary}
            </p>
          )}

          <AgendaPulsePoll
            agendaId={agenda.id}
            countryCode={agenda.countryCode}
            slot={agenda.slot}
            initialSummary={reactionSummary}
            discussHref={globeHref}
            hydrateViewerVote
          />

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={globeHref}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-authority text-white text-xs font-semibold shadow-sm hover:opacity-95 transition"
            >
              Join the Debate ({agenda.commentCount} comments) →
            </Link>
            <Link
              href={`/country/${countryCodeLower}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gray-100 hover:bg-gray-200 text-ink text-xs font-semibold transition"
            >
              More {countryName} Agendas
            </Link>
          </div>

          {sources.length > 0 && (
            <div className="pt-5 border-t border-gray-100 space-y-3">
              <h2 className="font-serif text-lg font-bold text-ink">
                Verified Press Sources
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {sources.map((src, idx) => {
                  const sourceDate = formatUtcDate(src.publishedAt);
                  return (
                    <a
                      key={`${agenda.id}_src_${idx}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-4 rounded-2xl bg-gray-50 hover:bg-gray-100 border border-gray-200/70 transition space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-authority">
                          {src.publisher}
                        </span>
                        <span className="text-slate" aria-hidden="true">
                          ↗
                        </span>
                      </div>
                      <div className="text-sm font-medium text-ink leading-snug line-clamp-2">
                        {src.title}
                      </div>
                      {sourceDate && (
                        <div className="text-[11px] text-slate">{sourceDate}</div>
                      )}
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </article>

        <section
          aria-label="Community Perspectives"
          className="bg-white rounded-3xl p-6 sm:p-8 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-xl font-bold text-ink">
              Community Perspectives ({agenda.commentCount})
            </h2>
            <Link
              href={globeHref}
              className="text-xs font-semibold text-authority hover:underline"
            >
              Post a perspective →
            </Link>
          </div>

          {agenda.comments.length === 0 ? (
            <div className="p-5 rounded-2xl bg-gray-50 text-sm text-slate">
              No perspectives posted yet.{" "}
              <Link
                href={globeHref}
                className="text-authority font-semibold hover:underline"
              >
                Open this agenda on the interactive globe
              </Link>{" "}
              to share the first take (available in 70+ languages).
            </div>
          ) : (
            <div className="space-y-3">
              {agenda.comments.map((comment) => (
                <div
                  key={comment.id}
                  className="p-4 rounded-2xl bg-gray-50 space-y-1.5 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">
                      {comment.author.displayName}
                    </span>
                    <span className="font-mono text-authority text-xs">
                      @{comment.author.username}
                    </span>
                    {comment.stanceTag && comment.stanceTag !== "COMMENT" && (
                      <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-[10px] font-bold uppercase text-ink">
                        {comment.stanceTag}
                      </span>
                    )}
                    <span className="text-[11px] text-slate sm:ml-auto">
                      {comment.likeCount} likes
                      {comment.replyCount > 0 ? ` • ${comment.replyCount} replies` : ""}
                    </span>
                  </div>
                  <p className="text-ink/90 leading-relaxed whitespace-pre-line">
                    {comment.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {siblingAgendas.length > 0 && (
          <section
            aria-label={`More live agendas in ${countryName}`}
            className="bg-white rounded-3xl p-6 shadow-[0_6px_24px_rgba(15,23,42,0.04)] space-y-3"
          >
            <h2 className="font-serif text-base font-bold text-ink">
              More Live Agendas in {countryName}
            </h2>
            <div className="space-y-2.5">
              {siblingAgendas.map((peer) => (
                <Link
                  key={peer.id}
                  href={`/agenda/${encodeURIComponent(peer.id)}`}
                  className="block p-3.5 rounded-2xl bg-gray-50 hover:bg-gray-100 transition"
                >
                  <div className="flex items-center gap-2 text-[11px] mb-1">
                    <span className="px-2 py-0.5 rounded-full bg-authority text-white font-mono font-bold">
                      Slot {peer.slot}
                    </span>
                    <span className="font-bold uppercase text-slate">
                      {peer.category}
                    </span>
                    <span className="text-slate ml-auto">
                      {peer.commentCount} comments →
                    </span>
                  </div>
                  <div className="font-serif text-sm sm:text-base font-bold text-ink leading-snug">
                    {peer.title}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
