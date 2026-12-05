import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import AnalyticsProvider from "@/components/AnalyticsProvider";
import ConsentBanner from "@/components/ConsentBanner";
import {
  CONSENT_STORAGE_KEY,
  GOOGLE_ADS_ID,
  GTM_ID,
  buildConsentBootstrapScript,
} from "@/lib/analytics";
import {
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_KEYWORDS,
  DEFAULT_SEO_TITLE,
  SITE_NAME,
  buildOrganizationJsonLd,
  buildWebsiteJsonLd,
  getSiteUrl,
  safeJsonLdStringify,
} from "@/lib/seo-config";

const siteUrl = getSiteUrl();
const googleVerification =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim() ||
  "kYzUsDVgGnkAM84hg1pDPYMreXyWsfNdNjg1nnZpE-k";
const bingVerification =
  process.env.NEXT_PUBLIC_BING_VERIFICATION?.trim() || "";
const yandexVerification =
  process.env.NEXT_PUBLIC_YANDEX_VERIFICATION?.trim() || "";

const otherVerification: Record<string, string> = {};
if (bingVerification) otherVerification["msvalidate.01"] = bingVerification;
if (yandexVerification) otherVerification["yandex-verification"] = yandexVerification;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1D3557",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: DEFAULT_SEO_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: DEFAULT_SEO_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: DEFAULT_SEO_KEYWORDS,
  authors: [{ name: SITE_NAME, url: siteUrl }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "News & Civic Discourse",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: SITE_NAME,
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
  },
  verification: {
    google: googleVerification,
    other: Object.keys(otherVerification).length > 0 ? otherVerification : undefined,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const structuredData = [
    buildWebsiteJsonLd(siteUrl),
    buildOrganizationJsonLd(siteUrl),
  ];

  const consentBootstrapScript = buildConsentBootstrapScript(
    GOOGLE_ADS_ID,
    CONSENT_STORAGE_KEY
  );

  return (
    <html lang="en">
      <head>
        <script
          id="globetake-gtag-bootstrap"
          dangerouslySetInnerHTML={{ __html: consentBootstrapScript }}
        />
      </head>
      <body className="min-h-screen bg-paper text-ink antialiased selection:bg-authority selection:text-white">
        {GTM_ID && (
          <noscript>
            <iframe
              src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(
                GTM_ID
              )}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        )}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdStringify(structuredData),
          }}
        />
        <Suspense fallback={null}>
          <AnalyticsProvider />
        </Suspense>
        {children}
        <ConsentBanner />
        <Analytics />
      </body>
    </html>
  );
}
