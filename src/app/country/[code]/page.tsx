import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AgendaPulsePoll from "@/components/AgendaPulsePoll";
import { prisma } from "@/lib/prisma";
import {
  emptyReactionSummary,
  getAgendaReactionSummaries,
} from "@/lib/agenda-reactions";
import {
  getAllWorldCountries,
  getWorldCountryMetaByCode,
} from "@/lib/world-countries";
import {
  SITE_NAME,
  buildCountryPageJsonLd,
  getSiteUrl,
  safeJsonLdStringify,
  safeParseAgendaSources,
} from "@/lib/seo-config";

export const revalidate = 900;

interface CountryPageProps {
  params: { code: string };
}

async function loadCountrySsrData(code: string) {
  try {
    return await prisma.country.findUnique({
      where: { code },
      include: {
        agendas: {
          where: { isActive: true },
          orderBy: { slot: "asc" },
          include: {
            comments: {
              where: { parentId: null },
              orderBy: [{ likeCount: "desc" }, { createdAt: "desc" }],
              take: 5,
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
        },
      },
    });
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: CountryPageProps): Promise<Metadata> {
  const meta = getWorldCountryMetaByCode(params.code);
  if (!meta) {
    return {
      title: "Country Not Found",
      robots: { index: false, follow: false },
    };
  }

  const siteUrl = getSiteUrl();
  const canonicalPath = `/country/${meta.code.toLowerCase()}`;
  const dbCountry = await loadCountrySsrData(meta.code);
  const topHeadline = dbCountry?.agendas?.[0]?.title;

  const title = `${meta.name} Live News Agendas & Civic Debate`;
  const description = topHeadline
    ? `Top agenda in ${meta.name}: "${topHeadline}". Read verified press coverage, country data (${meta.capital || meta.region}), and global commentary on ${SITE_NAME}.`
    : `Explore today's top 3 live news agendas, verified press sources, and open civic commentary for ${meta.name} (${meta.officialName}) on ${SITE_NAME}.`;

  return {
    title,
    description,
    keywords: [
      `${meta.name} news`,
      `${meta.name} live agenda`,
      `${meta.name} politics debate`,
      `${meta.name} current events`,
      meta.capital ? `${meta.capital} news` : meta.region,
      SITE_NAME,
    ],
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `${title} | ${SITE_NAME}`,
      description,
      url: `${siteUrl}${canonicalPath}`,
      type: "article",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${SITE_NAME}`,
      description,
    },
  };
}

export default async function CountryDetailPage({ params }: CountryPageProps) {
  const meta = getWorldCountryMetaByCode(params.code);
  if (!meta) {
    notFound();
  }

  const siteUrl = getSiteUrl();
  const dbCountry = await loadCountrySsrData(meta.code);
  const agendas = dbCountry?.agendas || [];
  const reactionMap = await getAgendaReactionSummaries(
    agendas.map((ag) => ag.id),
    null
  );

  const allCountries = getAllWorldCountries();
  const regionalPeers = allCountries
    .filter((c) => c.region === meta.region && c.code !== meta.code)
    .slice(0, 12);

  const jsonLd = buildCountryPageJsonLd(
    siteUrl,
    meta,
    agendas.map((ag) => ({
      id: ag.id,
      slot: ag.slot,
      title: ag.title,
      summary: ag.summary,
      category: ag.category,
      commentCount: ag.commentCount,
      publishedAt: ag.publishedAt || ag.createdAt,
    }))
  );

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
            globeTake
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={`/?country=${meta.code}`}
              className="px-4 py-1.5 rounded-full bg-authority text-white text-xs font-semibold hover:opacity-95 transition"
            >
              Open in 3D Globe →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <nav aria-label="Breadcrumb" className="text-xs text-slate flex flex-wrap items-center gap-1.5">
          <Link href="/" className="hover:text-authority hover:underline">
            World Globe
          </Link>
          <span>/</span>
          <span>{meta.region}</span>
          <span>/</span>
          <span className="font-semibold text-ink">{meta.name}</span>
        </nav>

        <section className="bg-white rounded-3xl p-6 sm:p-8 shadow-[0_10px_35px_rgba(15,23,42,0.06)] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <span className="text-4xl" aria-hidden="true">
                  {meta.flagEmoji}
                </span>
                <div>
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink">
                    {meta.name}: Top Live News Agendas &amp; Civic Debate
                  </h1>
                  <p className="text-xs sm:text-sm text-slate">
                    {meta.officialName} • {meta.subregion || meta.region}
                  </p>
                </div>
              </div>
            </div>

            <Link
              href={`/?country=${meta.code}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-authority text-white text-xs font-semibold shadow-sm hover:opacity-95 transition"
            >
              Join {meta.name} Debate on Globe →
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
            {meta.capital && (
              <div className="p-3 rounded-2xl bg-gray-100/80">
                <div className="text-[10px] uppercase font-semibold text-slate">Capital</div>
                <div className="font-bold text-ink mt-0.5">{meta.capital}</div>
              </div>
            )}
            {dbCountry?.population && (
              <div className="p-3 rounded-2xl bg-gray-100/80">
                <div className="text-[10px] uppercase font-semibold text-slate">Population</div>
                <div className="font-bold text-ink mt-0.5">
                  {Math.round(dbCountry.population).toLocaleString("en-US")}
                </div>
              </div>
            )}
            {meta.currencyCode && (
              <div className="p-3 rounded-2xl bg-gray-100/80">
                <div className="text-[10px] uppercase font-semibold text-slate">Currency</div>
                <div className="font-bold text-ink mt-0.5">
                  {meta.currencyCode} {meta.currencySymbol ? `(${meta.currencySymbol})` : ""}
                </div>
              </div>
            )}
            {meta.languages.length > 0 && (
              <div className="p-3 rounded-2xl bg-gray-100/80">
                <div className="text-[10px] uppercase font-semibold text-slate">Languages</div>
                <div className="font-bold text-ink mt-0.5">{meta.languages.join(", ")}</div>
              </div>
            )}
          </div>

          {dbCountry?.summary && (
            <p className="text-sm text-ink/85 leading-relaxed pt-1">
              {dbCountry.summary}
            </p>
          )}
        </section>

        <section aria-label={`${meta.name} Live Agendas`} className="space-y-4">
          <h2 className="font-serif text-xl font-bold text-ink px-1">
            Current Top Agendas in {meta.name}
          </h2>

          {agendas.length === 0 ? (
            <div className="bg-white rounded-3xl p-6 text-sm text-slate">
              Live press agendas for {meta.name} are synced automatically.{" "}
              <Link
                href={`/?country=${meta.code}`}
                className="text-authority font-semibold hover:underline"
              >
                Open {meta.name} on the interactive globe
              </Link>{" "}
              to trigger an instant refresh and start the discussion.
            </div>
          ) : (
            <div className="space-y-4">
              {agendas.map((ag) => {
                const sources = safeParseAgendaSources(ag.sourcesJson);
                const agendaPath = `/agenda/${encodeURIComponent(ag.id)}`;
                return (
                  <article
                    key={ag.id}
                    className="bg-white rounded-3xl p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-authority text-white text-xs font-mono font-bold">
                          Slot {ag.slot}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-gray-100 text-[11px] font-bold uppercase text-ink">
                          {ag.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <Link
                          href={agendaPath}
                          className="text-xs font-semibold text-slate hover:text-authority hover:underline"
                        >
                          Read story →
                        </Link>
                        <Link
                          href={`/?country=${meta.code}&slot=${ag.slot}&agendaId=${encodeURIComponent(ag.id)}`}
                          className="text-xs font-semibold text-authority hover:underline"
                        >
                          Discuss ({ag.commentCount}) →
                        </Link>
                      </div>
                    </div>

                    <h3 className="font-serif text-lg sm:text-xl font-bold text-ink leading-snug">
                      <Link href={agendaPath} className="hover:text-authority transition">
                        {ag.title}
                      </Link>
                    </h3>

                    {ag.summary && (
                      <p className="text-sm text-slate leading-relaxed">{ag.summary}</p>
                    )}

                    {sources.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {sources.map((src, idx) => (
                          <a
                            key={`${ag.id}_s_${idx}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-xs font-medium text-authority transition"
                          >
                            {src.publisher} ↗
                          </a>
                        ))}
                      </div>
                    )}

                    <AgendaPulsePoll
                      agendaId={ag.id}
                      countryCode={meta.code}
                      slot={ag.slot}
                      initialSummary={
                        reactionMap.get(ag.id) || emptyReactionSummary()
                      }
                      discussHref={`/?country=${meta.code}&slot=${ag.slot}&agendaId=${encodeURIComponent(
                        ag.id
                      )}`}
                      hydrateViewerVote
                      compact
                    />

                    {ag.comments.length > 0 && (
                      <div className="pt-3 border-t border-gray-100 space-y-2">
                        <div className="text-xs font-bold text-ink">
                          Featured Community Perspectives
                        </div>
                        {ag.comments.map((comment) => (
                          <div
                            key={comment.id}
                            className="p-3.5 rounded-2xl bg-gray-50 text-xs sm:text-sm space-y-1"
                          >
                            <div className="font-semibold text-ink">
                              {comment.author.displayName}{" "}
                              <span className="font-mono text-authority text-xs">
                                @{comment.author.username}
                              </span>
                            </div>
                            <p className="text-ink/90 leading-relaxed">{comment.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {regionalPeers.length > 0 && (
          <section
            aria-label={`More countries in ${meta.region}`}
            className="bg-white rounded-3xl p-6 shadow-[0_6px_24px_rgba(15,23,42,0.04)] space-y-3"
          >
            <h2 className="font-serif text-base font-bold text-ink">
              Explore More Agendas in {meta.region}
            </h2>
            <div className="flex flex-wrap gap-2">
              {regionalPeers.map((peer) => (
                <Link
                  key={peer.code}
                  href={`/country/${peer.code.toLowerCase()}`}
                  className="px-3 py-1.5 rounded-full bg-gray-100 hover:bg-authority hover:text-white text-xs font-medium text-ink transition"
                >
                  {peer.flagEmoji} {peer.name}
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
