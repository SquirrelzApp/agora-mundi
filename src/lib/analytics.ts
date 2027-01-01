export const DEFAULT_GTM_ID = "GTM-5NB2ND9Z";
export const DEFAULT_GA_MEASUREMENT_ID = "G-65QPPJQ09B";

export const GTM_ID =
  process.env.NEXT_PUBLIC_GTM_ID !== undefined
    ? process.env.NEXT_PUBLIC_GTM_ID.trim()
    : DEFAULT_GTM_ID;

export const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID !== undefined
    ? process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID.trim()
    : DEFAULT_GA_MEASUREMENT_ID;

export const GOOGLE_ADS_ID =
  process.env.NEXT_PUBLIC_GOOGLE_ADS_ID?.trim() || "";

export const GOOGLE_ADS_SIGNUP_LABEL =
  process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL?.trim() || "";

export const GOOGLE_ADS_COMMENT_LABEL =
  process.env.NEXT_PUBLIC_GOOGLE_ADS_COMMENT_LABEL?.trim() || "";

export const GOOGLE_ADS_ENGAGE_LABEL =
  process.env.NEXT_PUBLIC_GOOGLE_ADS_ENGAGE_LABEL?.trim() || "";

export const GOOGLE_ADS_PULSE_LABEL =
  process.env.NEXT_PUBLIC_GOOGLE_ADS_PULSE_LABEL?.trim() || "";

export const CONSENT_STORAGE_KEY = "globetake_consent_v1";
export const ATTRIBUTION_STORAGE_KEY = "globetake_ad_attribution_v1";

export const EEA_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
  "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU",
  "MT", "NL", "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "GB", "CH",
] as const;

export type ConsentChoice = "granted" | "essential";

export interface AdAttribution {
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  landing_path?: string;
  captured_at?: string;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function ensureDataLayer(): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function gtag() {
      // gtag.js requires the native Arguments object, not a plain Array
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
  }
}

export function getStoredConsent(): ConsentChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const val = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (val === "granted" || val === "essential") return val;
    return null;
  } catch {
    return null;
  }
}

export function applyConsentChoice(choice: ConsentChoice): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, choice);
  } catch {
    // ignore storage errors
  }

  ensureDataLayer();
  const state = choice === "granted" ? "granted" : "denied";
  window.gtag?.("consent", "update", {
    analytics_storage: state,
    ad_storage: state,
    ad_user_data: state,
    ad_personalization: state,
  });

  window.dataLayer?.push({
    event: "consent_updated",
    consent_choice: choice,
  });
}

const ATTRIBUTION_PARAMS = [
  "gclid",
  "gbraid",
  "wbraid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

export function captureAdAttribution(): AdAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const captured: AdAttribution = {};
    let hasNew = false;

    for (const key of ATTRIBUTION_PARAMS) {
      const value = params.get(key);
      if (value) {
        captured[key] = value.slice(0, 200);
        hasNew = true;
      }
    }

    if (hasNew) {
      captured.landing_path = `${window.location.pathname}${window.location.search}`.slice(
        0,
        300
      );
      captured.captured_at = new Date().toISOString();
      sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(captured));
      return captured;
    }

    const existing = sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    return existing ? (JSON.parse(existing) as AdAttribution) : null;
  } catch {
    return null;
  }
}

export function getStoredAdAttribution(): AdAttribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AdAttribution) : null;
  } catch {
    return null;
  }
}

export function trackEvent(
  eventName: string,
  params: Record<string, string | number | boolean | undefined> = {}
): void {
  if (typeof window === "undefined") return;
  ensureDataLayer();

  const cleanParams: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) {
      cleanParams[k] = v;
    }
  }

  const attribution = getStoredAdAttribution();
  if (attribution?.utm_source && cleanParams.utm_source === undefined) {
    cleanParams.utm_source = attribution.utm_source;
  }
  if (attribution?.utm_medium && cleanParams.utm_medium === undefined) {
    cleanParams.utm_medium = attribution.utm_medium;
  }
  if (attribution?.utm_campaign && cleanParams.utm_campaign === undefined) {
    cleanParams.utm_campaign = attribution.utm_campaign;
  }
  if (attribution?.utm_content && cleanParams.utm_content === undefined) {
    cleanParams.utm_content = attribution.utm_content;
  }
  if (attribution?.gclid && cleanParams.has_gclid === undefined) {
    cleanParams.has_gclid = true;
  }

  // A single gtag('event', ...) call pushes native Arguments to dataLayer, which
  // both gtag.js (GA4/Google Ads) and GTM Custom Event triggers process once.
  // Avoid also pushing { event: eventName } or GTM triggers will fire twice.
  window.gtag?.("event", eventName, cleanParams);
}

export function trackPageView(pagePath: string, pageTitle?: string): void {
  if (typeof window === "undefined") return;
  trackEvent("page_view", {
    page_path: pagePath,
    page_location: `${window.location.origin}${pagePath}`,
    page_title: pageTitle || document.title,
  });
}

export function trackCountrySelect(
  countryCode: string,
  countryName?: string,
  source: "globe" | "explorer" | "pulse" | "url" | "cv" = "globe"
): void {
  trackEvent("country_select", {
    country_code: countryCode.toUpperCase(),
    country_name: countryName,
    selection_source: source,
  });
}

export function trackAgendaView(
  countryCode: string,
  slot: string,
  category: string,
  agendaId: string
): void {
  trackEvent("agenda_view", {
    country_code: countryCode.toUpperCase(),
    agenda_slot: slot,
    agenda_category: category,
    agenda_id: agendaId,
  });
}

export function trackOutboundSourceClick(
  publisher: string,
  url: string,
  countryCode: string
): void {
  trackEvent("source_outbound_click", {
    publisher,
    link_url: url,
    country_code: countryCode.toUpperCase(),
  });
}

export function trackLanguageChange(fromLang: string, toLang: string): void {
  trackEvent("language_change", {
    from_language: fromLang,
    to_language: toLang,
  });
}

export type ConversionKind =
  | "sign_up"
  | "login"
  | "comment_submit"
  | "pulse_vote"
  | "engagement_milestone";

export function resolveAdsConversionLabel(
  kind: ConversionKind,
  labels: {
    signup?: string;
    comment?: string;
    pulse?: string;
    engage?: string;
  } = {
    signup: GOOGLE_ADS_SIGNUP_LABEL,
    comment: GOOGLE_ADS_COMMENT_LABEL,
    pulse: GOOGLE_ADS_PULSE_LABEL,
    engage: GOOGLE_ADS_ENGAGE_LABEL,
  }
): string {
  if (kind === "sign_up") return labels.signup?.trim() || "";
  if (kind === "comment_submit") return labels.comment?.trim() || "";
  if (kind === "pulse_vote") {
    return labels.pulse?.trim() || labels.engage?.trim() || "";
  }
  if (kind === "engagement_milestone") return labels.engage?.trim() || "";
  return "";
}

export function trackConversion(
  kind: ConversionKind,
  details: {
    method?: string;
    countryCode?: string;
    slot?: string;
    isReply?: boolean;
  } = {}
): void {
  trackEvent(kind, {
    method: details.method,
    country_code: details.countryCode?.toUpperCase(),
    agenda_slot: details.slot,
    is_reply: details.isReply,
  });

  if (typeof window === "undefined" || !GOOGLE_ADS_ID) return;

  const label = resolveAdsConversionLabel(kind);

  if (label) {
    window.gtag?.("event", "conversion", {
      send_to: `${GOOGLE_ADS_ID}/${label}`,
    });
  }
}

export function buildConsentBootstrapScript(
  adsId: string,
  storedChoice: string
): string {
  return `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
(function(){
  var saved = null;
  try { saved = localStorage.getItem('${storedChoice}'); } catch(e) {}
  var regions = ${JSON.stringify(EEA_COUNTRIES)};
  if (saved === 'granted') {
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted'
    });
  } else if (saved === 'essential') {
    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
  } else {
    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      region: regions,
      wait_for_update: 500
    });
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted'
    });
  }
  gtag('set', 'url_passthrough', true);
  gtag('set', 'ads_data_redaction', true);
  ${adsId ? `gtag('config', ${JSON.stringify(adsId)});` : ""}
})();
`.trim();
}
