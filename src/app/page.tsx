import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import GlobeTakeApp from "@/components/GlobeTakeApp";
import type { GlobalFeedItem } from "@/components/LeaderboardSidebar";
import { prisma } from "@/lib/prisma";
import { getCachedAgendaTranslations } from "@/lib/agenda-translator";
import { detectVisitorLocale } from "@/lib/geo-language";
import { normalizeLanguageCode } from "@/lib/language-config";
import {
  getAllWorldCountries,
  getWorldCountryMetaByCode,
} from "@/lib/world-countries";
import {
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  SITE_NAME,
  getSiteUrl,
} from "@/lib/seo-config";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams?: {
    country?: string;
    slot?: string;
  };
}

export async function generateMetadata({
  searchParams,
}: HomePageProps): Promise<Metadata> {
  const rawCode = searchParams?.country?.trim();
  if (!rawCode) {
    return {
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      alternates: { canonical: "/" },
    };
  }

  const country = getWorldCountryMetaByCode(rawCode);
  if (!country) {
    return {
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      alternates: { canonical: "/" },
    };
  }

  const siteUrl = getSiteUrl();
  const canonicalPath = `/country/${country.code.toLowerCase()}`;
  const title = `${country.name} Live News Agendas & Civic Debate`;
  const description = `Explore today's top 3 live news agendas, verified press sources, and open civic commentary for ${country.name} (${country.officialName}) on ${SITE_NAME}.`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `${title} | ${SITE_NAME}`,
      description,
      url: `${siteUrl}${canonicalPath}`,
      type: "website",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${SITE_NAME}`,
      description,
    },
  };
}

async function loadInitialGlobalAgendas(
  targetLang: string
): Promise<GlobalFeedItem[]> {
  try {
    const recentRaw = await prisma.agendaItem.findMany({
      where: { isActive: true },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: 16,
      select: {
        id: true,
        slot: true,
        title: true,
        category: true,
        commentCount: true,
        publishedAt: true,
        createdAt: true,
        countryCode: true,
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
    });

    const seen = new Set<string>();
    const diverse: typeof recentRaw = [];
    for (const ag of recentRaw) {
      if (seen.has(ag.countryCode)) continue;
      seen.add(ag.countryCode);
      diverse.push(ag);
      if (diverse.length >= 8) break;
    }

    const cachedTr =
      targetLang !== "en" && diverse.length > 0
        ? await getCachedAgendaTranslations(
            diverse.map((a) => a.id),
            targetLang
          )
        : new Map<string, { title: string; summary: string }>();

    return diverse.map((ag) => ({
      id: ag.id,
      slot: ag.slot,
      title: cachedTr.get(ag.id)?.title ?? ag.title,
      category: ag.category,
      commentCount: ag.commentCount,
      publishedAt: (ag.publishedAt || ag.createdAt).toISOString(),
      country: ag.country,
    }));
  } catch {
    return [];
  }
}

export default async function AgoraMundiPage() {
  const reqHeaders = headers();
  const cookieStore = cookies();

  const manualCookie = cookieStore.get("globetake_lang")?.value;
  const hasManualOverride =
    typeof manualCookie === "string" &&
    manualCookie.trim().length > 0 &&
    manualCookie.trim().toLowerCase() !== "auto";

  const detected = await detectVisitorLocale(reqHeaders);
  const activeLang = hasManualOverride
    ? normalizeLanguageCode(manualCookie)
    : detected.lang;

  const initialGlobalAgendas = await loadInitialGlobalAgendas(activeLang);

  const directoryCountries = getAllWorldCountries().map((c) => ({
    code: c.code,
    name: c.name,
    flagEmoji: c.flagEmoji,
  }));

  return (
    <GlobeTakeApp
      initialLocale={{
        lang: activeLang,
        detectedLang: detected.lang,
        countryCode: detected.countryCode,
        source: detected.source,
        isAuto: !hasManualOverride,
      }}
      initialGlobalAgendas={initialGlobalAgendas}
      directoryCountries={directoryCountries}
    />
  );
}
