"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, X } from "lucide-react";
import { applyConsentChoice, getStoredConsent } from "@/lib/analytics";

const EEA_EXTRA_TIMEZONES = new Set([
  "Atlantic/Reykjavik",
  "Atlantic/Azores",
  "Atlantic/Madeira",
  "Atlantic/Canary",
  "Atlantic/Faroe",
]);

function isLikelyEeaOrUkTimezone(): boolean {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (!tz) return false;
    if (EEA_EXTRA_TIMEZONES.has(tz)) return true;
    // Exclude non-EEA European-prefixed timezones like Europe/Istanbul or Europe/Moscow
    if (tz.startsWith("Europe/")) {
      return ![
        "Europe/Istanbul",
        "Europe/Moscow",
        "Europe/Kirov",
        "Europe/Samara",
        "Europe/Saratov",
        "Europe/Ulyanovsk",
        "Europe/Volgograd",
        "Europe/Astrakhan",
        "Europe/Minsk",
        "Europe/Kyiv",
        "Europe/Kiev",
        "Europe/Belgrade",
        "Europe/Sarajevo",
        "Europe/Skopje",
        "Europe/Podgorica",
        "Europe/Tirane",
        "Europe/Chisinau",
      ].includes(tz);
    }
    return false;
  } catch {
    return false;
  }
}

export default function ConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (getStoredConsent()) return;
    // Non-EEA visitors already default to granted in Consent Mode v2 bootstrap;
    // avoid cluttering mobile viewports where legal consent banner isn't required.
    if (!isLikelyEeaOrUkTimezone()) return;

    const timer = window.setTimeout(() => setVisible(true), 1500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  const choose = (choice: "granted" | "essential") => {
    applyConsentChoice(choice);
    setVisible(false);
  };

  return (
    <aside
      aria-label="Cookie Preferences"
      className="fixed bottom-[4.5rem] lg:bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:max-w-md z-40 bg-white/95 backdrop-blur-xl rounded-2xl px-3.5 py-2.5 shadow-[0_10px_30px_rgba(15,23,42,0.14)] border border-gray-200/80 flex flex-col gap-2 text-xs text-ink"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <ShieldCheck
            className="w-4 h-4 text-authority shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="text-[11px] text-slate leading-snug">
            We use essential cookies plus privacy-safe analytics to improve live
            world feeds.{" "}
            <Link
              href="/privacy"
              className="text-authority font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
            >
              Privacy
            </Link>
          </p>
        </div>
        <button
          type="button"
          onClick={() => choose("essential")}
          aria-label="Close and keep essential cookies only"
          className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-full hover:bg-gray-100 text-slate shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => choose("essential")}
          className="min-h-[32px] px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-[11px] font-semibold text-ink transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
        >
          Essential Only
        </button>
        <button
          type="button"
          onClick={() => choose("granted")}
          className="min-h-[32px] px-3.5 py-1 rounded-full bg-authority hover:opacity-95 text-[11px] font-semibold text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
        >
          Accept
        </button>
      </div>
    </aside>
  );
}
