"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, X } from "lucide-react";
import { applyConsentChoice, getStoredConsent } from "@/lib/analytics";

export default function ConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!getStoredConsent()) {
      const timer = window.setTimeout(() => setVisible(true), 1200);
      return () => window.clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;

  const choose = (choice: "granted" | "essential") => {
    applyConsentChoice(choice);
    setVisible(false);
  };

  return (
    <aside
      aria-label="Cookie & Measurement Preferences"
      className="fixed bottom-18 lg:bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:max-w-md z-40 bg-white/95 backdrop-blur-xl rounded-2xl p-3.5 shadow-[0_12px_36px_rgba(15,23,42,0.16)] border border-gray-200/80 flex flex-col gap-2.5 text-xs text-ink"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-authority shrink-0 mt-0.5" />
          <p className="text-[11px] text-slate leading-relaxed">
            We use essential session cookies plus privacy-safe analytics and
            advertising measurement to understand traffic and improve global
            news feeds.{" "}
            <Link href="/privacy" className="text-authority font-semibold hover:underline">
              Privacy Policy
            </Link>
          </p>
        </div>
        <button
          type="button"
          onClick={() => choose("essential")}
          aria-label="Close and keep essential cookies only"
          className="p-1 rounded-full hover:bg-gray-100 text-slate shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => choose("essential")}
          className="px-3 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-[11px] font-semibold text-ink transition"
        >
          Essential Only
        </button>
        <button
          type="button"
          onClick={() => choose("granted")}
          className="px-3.5 py-1.5 rounded-full bg-authority hover:opacity-95 text-[11px] font-semibold text-white transition"
        >
          Accept All
        </button>
      </div>
    </aside>
  );
}
