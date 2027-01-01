import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PRODUCTION_SITE_URL,
  buildAgendaPageJsonLd,
  buildCountryPageJsonLd,
  buildOrganizationJsonLd,
  buildWebsiteJsonLd,
  getSiteUrl,
  safeJsonLdStringify,
  safeParseAgendaSources,
} from "../src/lib/seo-config";
import {
  buildConsentBootstrapScript,
  resolveAdsConversionLabel,
  trackEvent,
} from "../src/lib/analytics";
import {
  buildReactionVoterKey,
  normalizeAgendaStance,
} from "../src/lib/agenda-reactions";
import { getWorldCountryMetaByCode } from "../src/lib/world-countries";
import robots from "../src/app/robots";
import sitemap, { MAX_SITEMAP_AGENDAS } from "../src/app/sitemap";

describe("SEO & Crawler Configuration", () => {
  it("resolves canonical production site URL safely", () => {
    const url = getSiteUrl();
    assert.ok(url.startsWith("http"), "siteUrl must include protocol");
    assert.ok(!url.endsWith("/"), "siteUrl must not end with trailing slash");
    assert.equal(PRODUCTION_SITE_URL, "https://globetake.com");
  });

  it("escapes < characters in JSON-LD serialization to prevent XSS", () => {
    const serialized = safeJsonLdStringify({ title: "</script><script>alert(1)" });
    assert.ok(!serialized.includes("<"), "Serialized JSON-LD must not contain raw <");
    assert.ok(serialized.includes("\\u003c"));
  });

  it("builds valid WebSite, Organization, and Country JSON-LD schemas", () => {
    const site = buildWebsiteJsonLd("https://globetake.com");
    assert.equal(site["@type"], "WebSite");
    assert.equal(site.url, "https://globetake.com");

    const org = buildOrganizationJsonLd("https://globetake.com");
    assert.equal(org["@type"], "Organization");

    const tr = getWorldCountryMetaByCode("TR");
    assert.ok(tr, "TR country metadata must exist");
    const countrySchemas = buildCountryPageJsonLd("https://globetake.com", tr, [
      {
        id: "ag_1",
        slot: "A",
        title: "Economic Policy Update",
        summary: "Central bank announces new measures.",
        category: "ECONOMY",
        commentCount: 4,
        publishedAt: "2026-12-01T12:00:00.000Z",
      },
      {
        id: "ag_2",
        slot: "B",
        title: "Regional Infrastructure Summit",
        summary: "",
        category: "POLITICS",
        commentCount: 0,
        publishedAt: null,
      },
    ]);
    assert.equal(countrySchemas.length, 2);
    assert.equal(countrySchemas[0]["@type"], "BreadcrumbList");
    const breadcrumbItems = countrySchemas[0].itemListElement ?? [];
    assert.equal(breadcrumbItems.length, 2);
    assert.ok(
      breadcrumbItems.every(
        (b: { item: string }) => !b.item.includes("?region=")
      ),
      "Country breadcrumb must not emit parameterized /?region= alternate URLs"
    );
    assert.equal(countrySchemas[1]["@type"], "CollectionPage");

    const listItems = countrySchemas[1].mainEntity?.itemListElement ?? [];
    assert.equal(listItems.length, 2);
    for (const entry of listItems) {
      assert.equal(entry.item["@type"], "DiscussionForumPosting");
      assert.equal(entry.item.author["@type"], "Organization");
      assert.equal(entry.item.author.name, "globeTake");
      assert.equal(entry.item.author.url, "https://globetake.com");
      assert.ok(
        entry.item.url.startsWith("https://globetake.com/agenda/"),
        "DiscussionForumPosting url must point to dedicated /agenda/[id] page"
      );
      assert.ok(
        typeof entry.item.datePublished === "string" &&
          !Number.isNaN(Date.parse(entry.item.datePublished)),
        "DiscussionForumPosting must always have a valid ISO datePublished"
      );
    }
  });

  it("parses safe HTTP(S) agenda sources and builds valid Agenda JSON-LD", () => {
    const parsed = safeParseAgendaSources(
      JSON.stringify([
        {
          title: "Central Bank Statement",
          publisher: "Reuters",
          url: "https://www.reuters.com/example",
          publishedAt: "2026-12-01T10:00:00.000Z",
        },
        {
          title: "Unsafe Link",
          publisher: "Bad",
          url: "javascript:alert(1)",
        },
      ])
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].publisher, "Reuters");
    assert.deepEqual(safeParseAgendaSources("{broken-json"), []);

    const tr = getWorldCountryMetaByCode("TR");
    assert.ok(tr, "TR country metadata must exist");
    const agendaSchemas = buildAgendaPageJsonLd("https://globetake.com", tr, {
      id: "ag_test_1",
      slot: "A",
      title: "Economic Policy Update",
      summary: "Central bank announces new measures.",
      category: "ECONOMY",
      commentCount: 7,
      publishedAt: "2026-12-01T12:00:00.000Z",
      sources: parsed,
    });
    assert.equal(agendaSchemas.length, 2);
    assert.equal(agendaSchemas[0]["@type"], "BreadcrumbList");
    const posting = agendaSchemas[1];
    assert.equal(posting["@type"], "DiscussionForumPosting");
    assert.ok("url" in posting && posting.url === "https://globetake.com/agenda/ag_test_1");
    assert.ok("citation" in posting);
    assert.deepEqual(posting.citation, ["https://www.reuters.com/example"]);
  });

  it("generates robots.txt rules allowing /, /country/, /agenda/, and blocking /api/", () => {
    const rulesObj = robots();
    assert.ok(rulesObj.sitemap && String(rulesObj.sitemap).endsWith("/sitemap.xml"));
    const firstRule = Array.isArray(rulesObj.rules) ? rulesObj.rules[0] : rulesObj.rules;
    assert.ok(Array.isArray(firstRule.allow) && firstRule.allow.includes("/country/"));
    assert.ok(Array.isArray(firstRule.allow) && firstRule.allow.includes("/agenda/"));
    assert.ok(Array.isArray(firstRule.disallow) && firstRule.disallow.includes("/api/"));
  });

  it("generates sitemap containing homepage, /agenda, privacy, 170+ country pages, and bounded agenda entries", async () => {
    const entries = await sitemap();
    assert.ok(entries.length >= 173, `Expected >=173 URLs in sitemap, got ${entries.length}`);
    assert.ok(entries.some((e) => e.url.endsWith("/agenda")));
    assert.ok(entries.some((e) => e.url.endsWith("/privacy")));
    assert.ok(entries.some((e) => e.url.endsWith("/country/tr")));
    assert.ok(entries.some((e) => e.url.endsWith("/country/us")));
    assert.ok(entries.some((e) => e.url.endsWith("/country/sg")));
    assert.ok(getWorldCountryMetaByCode("SG")?.name === "Singapore");
    const agendaEntries = entries.filter((e) => e.url.includes("/agenda/"));
    assert.ok(
      agendaEntries.length <= MAX_SITEMAP_AGENDAS,
      `Expected <=${MAX_SITEMAP_AGENDAS} /agenda/[id] URLs in sitemap, got ${agendaEntries.length}`
    );
  });
});

describe("Analytics & Consent Mode v2 Bootstrap", () => {
  it("generates valid Consent Mode v2 bootstrap script with EEA defaults", () => {
    const script = buildConsentBootstrapScript("AW-123456", "globetake_consent_v1");
    assert.ok(script.includes("gtag('consent', 'default'"));
    assert.ok(script.includes("url_passthrough"));
    assert.ok(script.includes("ads_data_redaction"));
    assert.ok(script.includes("AW-123456"));
  });

  it("keeps active comment_submit and pulse_vote conversions cleanly resolved", () => {
    const labels = {
      signup: "SIGNUP_LBL",
      comment: "COMMENT_LBL",
      pulse: "PULSE_LBL",
      engage: "ENGAGE_LBL",
    };
    assert.equal(resolveAdsConversionLabel("sign_up", labels), "SIGNUP_LBL");
    assert.equal(resolveAdsConversionLabel("comment_submit", labels), "COMMENT_LBL");
    assert.equal(resolveAdsConversionLabel("pulse_vote", labels), "PULSE_LBL");
    assert.equal(
      resolveAdsConversionLabel("pulse_vote", { engage: "ENGAGE_ONLY" }),
      "ENGAGE_ONLY"
    );
    assert.equal(resolveAdsConversionLabel("engagement_milestone", labels), "ENGAGE_LBL");
    assert.equal(resolveAdsConversionLabel("login", labels), "");
  });

  it("normalizes agenda stances and hashes anonymous reaction voter keys deterministically", () => {
    assert.equal(normalizeAgendaStance("support"), "SUPPORT");
    assert.equal(normalizeAgendaStance(" Concerned "), "CONCERNED");
    assert.equal(normalizeAgendaStance("SKEPTICAL"), "SKEPTICAL");
    assert.equal(normalizeAgendaStance("invalid"), null);

    assert.equal(buildReactionVoterKey({ userId: "usr_1" }), "user:usr_1");
    const anonA = buildReactionVoterKey({ visitorCookie: "12345678-abcd-efgh" });
    const anonB = buildReactionVoterKey({ visitorCookie: "12345678-abcd-efgh" });
    assert.ok(anonA && anonA.startsWith("anon:") && anonA === anonB);
    assert.equal(buildReactionVoterKey({ visitorCookie: "short" }), null);
  });

  it("pushes a single native gtag Arguments entry per trackEvent call to avoid GTM double-firing", () => {
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const mockDataLayer: unknown[] = [];
    const mockWindow = {
      dataLayer: mockDataLayer,
      sessionStorage: {
        getItem: () => null,
      },
    };
    (globalThis as Record<string, unknown>).window = mockWindow;

    try {
      trackEvent("sign_up", { method: "google" });
      assert.equal(mockDataLayer.length, 1, "trackEvent must push exactly once to dataLayer");
      const entry = mockDataLayer[0] as IArguments;
      assert.equal(
        Object.prototype.toString.call(entry),
        "[object Arguments]",
        "dataLayer entry must be a native Arguments object"
      );
      assert.equal(entry[0], "event");
      assert.equal(entry[1], "sign_up");
      assert.deepEqual(entry[2], { method: "google" });
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });
});
