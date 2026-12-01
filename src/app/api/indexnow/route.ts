import { NextRequest, NextResponse } from "next/server";
import { getAllWorldCountries } from "@/lib/world-countries";
import { INDEXNOW_KEY, getSiteUrl } from "@/lib/seo-config";
import { verifyCronSecretToken } from "@/lib/request-guard";

/**
 * Notifies IndexNow-participating search engines (Bing, Yandex, Seznam, Naver)
 * of updated URLs for rapid re-crawling.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "").trim();
  const auth = verifyCronSecretToken(
    token,
    process.env.CRON_SECRET,
    process.env.NODE_ENV === "production"
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const siteUrl = getSiteUrl();
  const host = new URL(siteUrl).host;

  let customUrls: string[] = [];
  try {
    const body = await request.json();
    if (Array.isArray(body?.urls)) {
      customUrls = body.urls
        .filter((u: unknown): u is string => typeof u === "string")
        .slice(0, 500);
    }
  } catch {
    // default to homepage + HOT country pages
  }

  const urlList =
    customUrls.length > 0
      ? customUrls
      : [
          siteUrl,
          ...getAllWorldCountries()
            .filter((c) => c.tempo === "HOT")
            .map((c) => `${siteUrl}/country/${c.code.toLowerCase()}`),
        ];

  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key: INDEXNOW_KEY,
        keyLocation: `${siteUrl}/globetake-indexnow-2026.txt`,
        urlList,
      }),
    });

    return NextResponse.json({
      submitted: urlList.length,
      status: res.status,
      ok: res.ok,
    });
  } catch (error) {
    console.error("POST /api/indexnow error:", error);
    return NextResponse.json(
      { error: "Failed to submit IndexNow ping." },
      { status: 502 }
    );
  }
}
