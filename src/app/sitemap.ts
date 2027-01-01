import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { getAllWorldCountries } from "@/lib/world-countries";
import { getSiteUrl } from "@/lib/seo-config";

export const revalidate = 3600;

export const MAX_SITEMAP_AGENDAS = 200;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    {
      url: siteUrl,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: `${siteUrl}/agenda`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.95,
    },
    {
      url: `${siteUrl}/privacy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];

  const dbTimestamps = new Map<string, Date>();
  try {
    const dbCountries = await prisma.country.findMany({
      select: { code: true, lastSyncedAt: true, lastUpdatedAt: true },
    });
    for (const c of dbCountries) {
      dbTimestamps.set(
        c.code.toUpperCase(),
        c.lastSyncedAt || c.lastUpdatedAt || now
      );
    }
  } catch {
    // Graceful fallback to static country catalog when DB is unavailable at build time
  }

  for (const country of getAllWorldCountries()) {
    const codeLower = country.code.toLowerCase();
    entries.push({
      url: `${siteUrl}/country/${codeLower}`,
      lastModified: dbTimestamps.get(country.code.toUpperCase()) || now,
      changeFrequency: country.tempo === "HOT" ? "hourly" : "daily",
      priority: country.tempo === "HOT" ? 0.9 : 0.8,
    });
  }

  try {
    // Only include high-signal active agendas (non-empty summaries, prioritizing active discussions)
    // to preserve crawl budget and avoid thin/soft-404 index bloat.
    const activeAgendas = await prisma.agendaItem.findMany({
      where: {
        isActive: true,
        summary: { not: "" },
      },
      select: { id: true, publishedAt: true, createdAt: true },
      orderBy: [
        { commentCount: "desc" },
        { publishedAt: "desc" },
        { createdAt: "desc" },
      ],
      take: MAX_SITEMAP_AGENDAS,
    });
    for (const ag of activeAgendas) {
      entries.push({
        url: `${siteUrl}/agenda/${encodeURIComponent(ag.id)}`,
        lastModified: ag.publishedAt || ag.createdAt || now,
        changeFrequency: "daily",
        priority: 0.7,
      });
    }
  } catch {
    // Graceful fallback if DB is unavailable at build time
  }

  return entries;
}
