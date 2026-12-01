"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  CONSENT_STORAGE_KEY,
  GOOGLE_ADS_ID,
  GTM_ID,
  buildConsentBootstrapScript,
  captureAdAttribution,
  trackConversion,
  trackEvent,
  trackPageView,
} from "@/lib/analytics";

const ENGAGEMENT_MILESTONES_SEC = [15, 30, 60, 120, 300, 600] as const;
const SCROLL_MILESTONES_PCT = [25, 50, 75, 90] as const;

export default function AnalyticsProvider() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initializedRef = useRef(false);
  const lastTrackedUrlRef = useRef<string | null>(null);
  const activeSecondsRef = useRef(0);
  const maxScrollPctRef = useRef(0);
  const firedTimeMilestonesRef = useRef<Set<number>>(new Set());
  const firedScrollMilestonesRef = useRef<Set<number>>(new Set());
  const summarySentRef = useRef(false);

  // Inject consent bootstrap + async GTM script once on mount
  useEffect(() => {
    captureAdAttribution();

    if (initializedRef.current) return;
    initializedRef.current = true;

    const bootstrapId = "globetake-gtag-bootstrap";
    if (!document.getElementById(bootstrapId)) {
      const inline = document.createElement("script");
      inline.id = bootstrapId;
      inline.text = buildConsentBootstrapScript(
        GOOGLE_ADS_ID,
        CONSENT_STORAGE_KEY
      );
      document.head.appendChild(inline);
    }

    if (GTM_ID && !document.getElementById("globetake-gtm-script")) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        "gtm.start": Date.now(),
        event: "gtm.js",
      });
      const gtmScript = document.createElement("script");
      gtmScript.id = "globetake-gtm-script";
      gtmScript.async = true;
      gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(
        GTM_ID
      )}`;
      gtmScript.setAttribute("fetchpriority", "low");
      document.head.appendChild(gtmScript);
    }
  }, []);

  // Track subsequent SPA navigations & country query transitions (skip initial load handled by GTM)
  useEffect(() => {
    const qs = searchParams?.toString();
    const currentUrl = qs ? `${pathname}?${qs}` : pathname || "/";

    if (lastTrackedUrlRef.current === null) {
      lastTrackedUrlRef.current = currentUrl;
      return;
    }

    if (lastTrackedUrlRef.current !== currentUrl) {
      lastTrackedUrlRef.current = currentUrl;
      trackPageView(currentUrl);
    }
  }, [pathname, searchParams]);

  // Active engagement timer + scroll depth + accurate stay-duration beacon on hide/unload
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      activeSecondsRef.current += 5;
      const secs = activeSecondsRef.current;

      for (const milestone of ENGAGEMENT_MILESTONES_SEC) {
        if (secs >= milestone && !firedTimeMilestonesRef.current.has(milestone)) {
          firedTimeMilestonesRef.current.add(milestone);
          trackEvent("engaged_time_milestone", {
            seconds: milestone,
            page_path: window.location.pathname + window.location.search,
          });
          if (milestone === 60) {
            trackConversion("engagement_milestone");
          }
        }
      }
    };

    const timer = window.setInterval(tick, 5000);

    const handleScroll = () => {
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) return;
      const pct = Math.min(
        100,
        Math.round((window.scrollY / docHeight) * 100)
      );
      if (pct > maxScrollPctRef.current) {
        maxScrollPctRef.current = pct;
      }
      for (const milestone of SCROLL_MILESTONES_PCT) {
        if (pct >= milestone && !firedScrollMilestonesRef.current.has(milestone)) {
          firedScrollMilestonesRef.current.add(milestone);
          trackEvent("scroll_milestone", {
            percent_scrolled: milestone,
            page_path: window.location.pathname,
          });
        }
      }
    };

    const flushSummary = () => {
      if (summarySentRef.current || activeSecondsRef.current < 5) return;
      summarySentRef.current = true;
      trackEvent("session_engagement_summary", {
        active_seconds: activeSecondsRef.current,
        max_scroll_percent: maxScrollPctRef.current,
        page_path: window.location.pathname + window.location.search,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushSummary();
      } else {
        summarySentRef.current = false;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("pagehide", flushSummary);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("pagehide", flushSummary);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return null;
}
