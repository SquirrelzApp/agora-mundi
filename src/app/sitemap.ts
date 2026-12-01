import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { getAllWorldCountries } from "@/lib/world-countries";
import { getSiteUrl } from "@/lib/seo-config";

export const revalidate = 3600;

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

  return entries;
}
