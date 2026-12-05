import type { WorldCountryMeta } from "@/lib/world-countries";

export const SITE_NAME = "globeTake";
export const SITE_ALT_NAME = "Agora Mundi";
export const PRODUCTION_SITE_URL = "https://globetake.com";

export const DEFAULT_SEO_TITLE =
  "globeTake | Live World Agendas & Civic Debate Across 174 Countries";
export const DEFAULT_SEO_DESCRIPTION =
  "Track today's top 3 live news agendas across 174 countries on an interactive 3D globe. Read verified press feeds in 70+ languages and join open civic debate.";

export const INDEXNOW_KEY =
  process.env.INDEXNOW_KEY?.trim() || "globetake-indexnow-2026";

export const DEFAULT_SEO_KEYWORDS = [
  "global news agendas",
  "world news map",
  "interactive 3d globe news",
  "civic debate platform",
  "international affairs commentary",
  "geopolitics discussion",
  "country news tracker",
  "multilingual world news",
  "globeTake",
  "Agora Mundi",
];

/**
 * Resolves canonical site origin without leaking localhost into production SEO artifacts.
 */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return PRODUCTION_SITE_URL;
  const cleaned = raw.replace(/\/+$/, "");
  if (
    process.env.NODE_ENV === "production" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleaned)
  ) {
    return PRODUCTION_SITE_URL;
  }
  return cleaned;
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildWebsiteJsonLd(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: SITE_ALT_NAME,
    url: siteUrl,
    description: DEFAULT_SEO_DESCRIPTION,
    inLanguage: ["en", "tr", "es", "fr", "de", "ar", "ru", "zh-CN", "pt", "ja"],
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${siteUrl}/?country={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildOrganizationJsonLd(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    alternateName: SITE_ALT_NAME,
    url: siteUrl,
    logo: `${siteUrl}/icon.svg`,
    contactPoint: {
      "@type": "ContactPoint",
      email: "anilcetn@gmail.com",
      contactType: "customer support",
    },
  };
}

export interface SeoAgendaInput {
  id: string;
  slot: string;
  title: string;
  summary: string;
  category: string;
  commentCount: number;
  publishedAt?: Date | string | null;
}

export function buildCountryPageJsonLd(
  siteUrl: string,
  country: WorldCountryMeta,
  agendas: SeoAgendaInput[]
) {
  const canonicalUrl = `${siteUrl}/country/${country.code.toLowerCase()}`;

  return [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "World Globe",
          item: siteUrl,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: country.region,
          item: `${siteUrl}/?region=${encodeURIComponent(country.region)}`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: country.name,
          item: canonicalUrl,
        },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: `${country.name} Live News Agendas & Civic Debate | ${SITE_NAME}`,
      description: `Top ${agendas.length || 3} current news agendas and open civic commentary for ${country.name} (${country.officialName}).`,
      url: canonicalUrl,
      about: {
        "@type": "Country",
        name: country.name,
      },
      mainEntity: {
        "@type": "ItemList",
        itemListOrder: "https://schema.org/ItemListOrderAscending",
        numberOfItems: agendas.length,
        itemListElement: agendas.map((ag, idx) => ({
          "@type": "ListItem",
          position: idx + 1,
          item: {
            "@type": "DiscussionForumPosting",
            headline: ag.title,
            text: ag.summary || ag.title,
            url: `${siteUrl}/?country=${country.code}&slot=${ag.slot}`,
            author: {
              "@type": "Organization",
              name: SITE_NAME,
              url: siteUrl,
            },
            datePublished: ag.publishedAt
              ? new Date(ag.publishedAt).toISOString()
              : new Date().toISOString(),
            interactionStatistic: {
              "@type": "InteractionCounter",
              interactionType: "https://schema.org/CommentAction",
              userInteractionCount: ag.commentCount,
            },
          },
        })),
      },
    },
  ];
}
