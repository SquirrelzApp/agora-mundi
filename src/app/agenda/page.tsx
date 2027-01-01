import type { Metadata } from "next";
import Link from "next/link";
import AgendaPulsePoll from "@/components/AgendaPulsePoll";
import { prisma } from "@/lib/prisma";
import {
  emptyReactionSummary,
  getAgendaReactionSummaries,
} from "@/lib/agenda-reactions";
import {
  SITE_NAME,
  getSiteUrl,
  safeJsonLdStringify,
  safeParseAgendaSources,
} from "@/lib/seo-config";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Live World Agendas Today — Top Global Headlines",
  description:
    "Browse today's freshest verified news agendas across 174 countries on globeTake. Cast a quick take, read press sources, and join the global civic debate.",
  alternates: {
    canonical: "/agenda",
  },
  openGraph: {
    title: `Live World Agendas Today | ${SITE_NAME}`,
    description:
      "Track breaking global agendas across 174 countries with verified press coverage and instant community pulse voting.",
    url: `${getSiteUrl()}/agenda`,
    type: "website",
    siteName: SITE_NAME,
  },
};

function formatUtcDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function GlobalAgendaIndexPage() {
  const siteUrl = getSiteUrl();

  let agendas: Array<{
    id: string;
    slot: string;
    title: string;
    summary: string;
    category: string;
    sourcesJson: string;
    commentCount: number;
    publishedAt: Date | null;
    createdAt: Date;
    country: {
      code: string;
      name: string;
      flagEmoji: string;
      region: string;
    };
  }> = [];

  try {
    agendas = await prisma.agendaItem.findMany({
      where: { isActive: true },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: 24,
      select: {
        id: true,
        slot: true,
        title: true,
        summary: true,
        category: true,
        sourcesJson: true,
        commentCount: true,
        publishedAt: true,
        createdAt: true,
        country: {
          select: {
            code: true,
            name: true,
            flagEmoji: true,
            region: true,
          },
        },
      },
    });
  } catch {
    agendas = [];
  }

  const reactionMap = await getAgendaReactionSummaries(
    agendas.map((a) => a.id),
    null
  );

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Live World Agendas Today | ${SITE_NAME}`,
    description:
      "Latest curated world news agendas and civic discussions across 174 countries.",
    url: `${siteUrl}/agenda`,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: agendas.length,
      itemListElement: agendas.slice(0, 12).map((ag, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        url: `${siteUrl}/agenda/${encodeURIComponent(ag.id)}`,
        name: ag.title,
      })),
    },
  };

  return (
    <div className="min-h-screen bg-paper text-ink pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
      />

      <header className="w-full bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-gray-200/70">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="font-serif font-bold text-lg text-ink hover:text-authority transition"
          >
            {SITE_NAME}
          </Link>
          <Link
            href="/"
            className="px-4 py-1.5 rounded-full bg-authority text-white text-xs font-semibold hover:opacity-95 transition"
          >
            Explore 3D Globe →
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <nav
          aria-label="Breadcrumb"
          className="text-xs text-slate flex items-center gap-1.5"
        >
          <Link href="/" className="hover:text-authority hover:underline">
            World Globe
          </Link>
          <span>/</span>
          <span className="font-semibold text-ink">Live Agendas</span>
        </nav>

        <section className="bg-white rounded-3xl p-6 sm:p-8 shadow-[0_10px_35px_rgba(15,23,42,0.06)] space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-800 text-[11px] font-bold uppercase tracking-wide">
            Live Global Feed • 174 Countries
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink leading-tight">
            Today&apos;s Live World Agendas &amp; Global Pulse
          </h1>
          <p className="text-sm text-slate max-w-2xl leading-relaxed">
            Read verified headlines from around the world, cast an instant
            one-tap take without signing up, or open any country on the
            interactive 3D globe.
          </p>
        </section>

        <section aria-label="Latest Global Agendas" className="space-y-4">
          {agendas.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center text-sm text-slate">
              Live agendas are syncing.{" "}
              <Link href="/" className="text-authority font-semibold hover:underline">
                Open the interactive 3D globe →
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {agendas.map((ag) => {
                const sources = safeParseAgendaSources(ag.sourcesJson);
                const countryLower = ag.country.code.toLowerCase();
                const agendaHref = `/agenda/${encodeURIComponent(ag.id)}`;
                const globeHref = `/?country=${encodeURIComponent(
                  ag.country.code
                )}&slot=${encodeURIComponent(ag.slot)}&agendaId=${encodeURIComponent(
                  ag.id
                )}`;
                const formattedDate = formatUtcDate(
                  ag.publishedAt || ag.createdAt
                );

                return (
                  <article
                    key={ag.id}
                    className="bg-white rounded-3xl p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/country/${countryLower}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 hover:bg-gray-200 font-semibold text-ink transition"
                        >
                          <span aria-hidden="true">{ag.country.flagEmoji}</span>
                          <span>{ag.country.name}</span>
                        </Link>
                        <span className="px-2 py-0.5 rounded-full bg-authority/10 text-authority font-bold text-[10px] uppercase">
                          {ag.category}
                        </span>
                        {formattedDate && (
                          <span className="text-[11px] text-slate">
                            {formattedDate}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <Link
                          href={agendaHref}
                          className="font-semibold text-slate hover:text-authority hover:underline"
                        >
                          Full brief →
                        </Link>
                        <Link
                          href={globeHref}
                          className="font-semibold text-authority hover:underline"
                        >
                          Discuss ({ag.commentCount}) →
                        </Link>
                      </div>
                    </div>

                    <h2 className="font-serif text-lg sm:text-xl font-bold text-ink leading-snug">
                      <Link
                        href={agendaHref}
                        className="hover:text-authority transition"
                      >
                        {ag.title}
                      </Link>
                    </h2>

                    {ag.summary && (
                      <p className="text-sm text-slate leading-relaxed">
                        {ag.summary}
                      </p>
                    )}

                    {sources.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {sources.slice(0, 4).map((src, idx) => (
                          <a
                            key={`${ag.id}_src_${idx}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-[11px] font-medium text-authority transition"
                          >
                            {src.publisher} ↗
                          </a>
                        ))}
                      </div>
                    )}

                    <AgendaPulsePoll
                      agendaId={ag.id}
                      countryCode={ag.country.code}
                      slot={ag.slot}
                      initialSummary={
                        reactionMap.get(ag.id) || emptyReactionSummary()
                      }
                      discussHref={globeHref}
                      hydrateViewerVote
                      compact
                    />
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
