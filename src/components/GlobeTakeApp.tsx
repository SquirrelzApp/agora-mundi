"use client";

import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import WorldMapPanel, { CountrySummary } from "@/components/WorldMapPanel";
import CountryHub, { CountryDetail } from "@/components/CountryHub";
import CountryExplorerPanel from "@/components/CountryExplorerPanel";
import LeaderboardSidebar, {
  LeaderboardData,
  GlobalFeedItem,
  GlobalCommentFeedItem,
} from "@/components/LeaderboardSidebar";
import AuthModal, {
  AuthenticatedUser,
  AuthModalMode,
} from "@/components/AuthModal";
import PoliticalCvModal, { PoliticalCvData } from "@/components/PoliticalCvModal";
import {
  WORLD_LANGUAGES,
  getLanguageOption,
  normalizeLanguageCode,
} from "@/lib/language-config";
import {
  trackConversion,
  trackCountrySelect,
  trackEvent,
  trackLanguageChange,
} from "@/lib/analytics";
import {
  Globe,
  MapPin,
  Zap,
  Trophy,
  LogIn,
  UserPlus,
  Sparkles,
  Languages,
} from "lucide-react";

const DEFAULT_PINNED_CODES = [
  "US",
  "GB",
  "DE",
  "FR",
  "TR",
  "UA",
  "RU",
  "IL",
  "CN",
  "JP",
  "IN",
  "BR",
];

type MobileTab = "globe" | "countries" | "pulse" | "ranking";

export interface InitialLocaleInfo {
  lang: string;
  detectedLang: string;
  countryCode: string | null;
  source: string;
  isAuto: boolean;
}

export interface DirectoryCountryLink {
  code: string;
  name: string;
  flagEmoji: string;
}

interface GlobeTakeAppProps {
  initialLocale: InitialLocaleInfo;
  initialGlobalAgendas?: GlobalFeedItem[];
  directoryCountries?: DirectoryCountryLink[];
}

export default function GlobeTakeApp({
  initialLocale,
  initialGlobalAgendas = [],
  directoryCountries = [],
}: GlobeTakeAppProps) {
  const [countries, setCountries] = useState<CountrySummary[]>([]);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string>("A");
  const [focusAgenda, setFocusAgenda] = useState<{
    countryCode: string;
    slot: string;
    agendaId?: string;
    nonce: number;
  } | null>(null);
  const [countryDetail, setCountryDetail] = useState<CountryDetail | null>(
    null
  );
  const [loadingCountry, setLoadingCountry] = useState<boolean>(false);

  const [pinnedCodes, setPinnedCodes] =
    useState<string[]>(DEFAULT_PINNED_CODES);
  const [mobileTab, setMobileTab] = useState<MobileTab>("globe");

  const [commentSort, setCommentSort] = useState<"likes" | "recent">("likes");
  const [activeLanguage, setActiveLanguage] = useState<string>(
    initialLocale.lang
  );
  const [isAutoLanguage, setIsAutoLanguage] = useState<boolean>(
    initialLocale.isAuto
  );
  const [preferredTranslateLang, setPreferredTranslateLang] = useState<string>(
    initialLocale.lang
  );

  const countryCacheRef = useRef<Map<string, CountryDetail>>(new Map());
  const urlHydratedRef = useRef<boolean>(false);
  const activeLanguageRef = useRef<string>(activeLanguage);
  const selectedSlotRef = useRef<string>(selectedSlot);
  const globalFetchSeqRef = useRef<number>(0);
  const countryFetchSeqRef = useRef<number>(0);
  activeLanguageRef.current = activeLanguage;
  selectedSlotRef.current = selectedSlot;

  // Auth & Modals
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(
    null
  );
  const [googleEnabled, setGoogleEnabled] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>(null);
  const [authContextHint, setAuthContextHint] = useState<string | null>(null);
  const [cvModalData, setCvModalData] = useState<PoliticalCvData | null>(null);

  // Global Feed & Leaderboard
  const [leaderboard, setLeaderboard] = useState<LeaderboardData | null>(null);
  const [globalAgendas, setGlobalAgendas] = useState<GlobalFeedItem[]>(
    initialGlobalAgendas
  );
  const [recentComments, setRecentComments] = useState<GlobalCommentFeedItem[]>(
    []
  );

  const languageOptions = useMemo(() => {
    const base = [...WORLD_LANGUAGES];
    const extras = [initialLocale.detectedLang, activeLanguage];
    for (const code of extras) {
      if (code && !base.some((opt) => opt.code === code)) {
        base.unshift(getLanguageOption(code));
      }
    }
    return base;
  }, [initialLocale.detectedLang, activeLanguage]);

  const detectedLangOption = useMemo(
    () => getLanguageOption(initialLocale.detectedLang),
    [initialLocale.detectedLang]
  );

  const activeLangOption = useMemo(
    () => getLanguageOption(activeLanguage),
    [activeLanguage]
  );

  // Sync <html lang="..."> and comment translation target language
  useEffect(() => {
    document.documentElement.lang = activeLanguage;
    setPreferredTranslateLang(activeLanguage);
  }, [activeLanguage]);

  // Restore saved pinned countries + optional URL ?country= param + manual language fallback
  useEffect(() => {
    try {
      const saved = localStorage.getItem("agora_pinned_countries");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPinnedCodes(parsed);
        }
      }

      if (initialLocale.isAuto) {
        const savedLang = localStorage.getItem("globetake_lang");
        if (savedLang && savedLang !== "auto") {
          const norm = normalizeLanguageCode(savedLang);
          setIsAutoLanguage(false);
          setActiveLanguage(norm);
          document.cookie = `globetake_lang=${norm}; path=/; max-age=31536000; SameSite=Lax`;
        }
      }

      const params = new URLSearchParams(window.location.search);
      const urlCountry = params.get("country");
      const urlSlot = params.get("slot");
      const urlAgendaId = params.get("agendaId")?.trim() || null;
      const authError = params.get("authError");
      const authSuccess = params.get("authSuccess");
      if (urlCountry) {
        const normCountry = urlCountry.toUpperCase();
        const normSlot =
          urlSlot && ["A", "B", "C"].includes(urlSlot.toUpperCase())
            ? urlSlot.toUpperCase()
            : "A";
        setSelectedCode(normCountry);
        setSelectedSlot(normSlot);
        if (urlAgendaId) {
          setFocusAgenda({
            countryCode: normCountry,
            slot: normSlot,
            agendaId: urlAgendaId,
            nonce: Date.now(),
          });
        }
      }
      urlHydratedRef.current = true;
      if (authSuccess === "signup" || authSuccess === "login") {
        trackConversion(authSuccess === "signup" ? "sign_up" : "login", {
          method: "google",
        });
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("authSuccess");
        window.history.replaceState({}, "", cleanUrl.toString());
      }
      if (authError) {
        const errorMessages: Record<string, string> = {
          google_cancelled:
            "Google sign-in was cancelled. You can try again anytime.",
          google_state:
            "Security check expired during Google sign-in. Please try again.",
          google_unverified:
            "Your Google account email must be verified to sign in.",
          google_config:
            "Google sign-in is not configured on this server yet.",
        };
        setAuthContextHint(
          errorMessages[authError] || "Google sign-in failed. Please try again."
        );
        setAuthModalMode("login");
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("authError");
        window.history.replaceState({}, "", cleanUrl.toString());
      }
    } catch {
      // ignore
    }
  }, [initialLocale.isAuto]);

  const handleLanguageSelect = (value: string) => {
    const prevLang = activeLanguage;
    if (value === "auto") {
      const nextLang = initialLocale.detectedLang;
      setIsAutoLanguage(true);
      setActiveLanguage(nextLang);
      trackLanguageChange(prevLang, nextLang);
      try {
        localStorage.removeItem("globetake_lang");
        document.cookie =
          "globetake_lang=; path=/; max-age=0; SameSite=Lax";
      } catch {
        // ignore
      }
      return;
    }

    const norm = normalizeLanguageCode(value);
    setIsAutoLanguage(false);
    setActiveLanguage(norm);
    trackLanguageChange(prevLang, norm);
    try {
      localStorage.setItem("globetake_lang", norm);
      document.cookie = `globetake_lang=${norm}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore
    }
  };

  const togglePinnedCountry = (code: string) => {
    setPinnedCodes((prev) => {
      let next: string[];
      if (prev.includes(code)) {
        if (prev.length <= 1) return prev;
        next = prev.filter((c) => c !== code);
      } else {
        next = [code, ...prev];
      }
      try {
        localStorage.setItem("agora_pinned_countries", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data.user || null);
        setGoogleEnabled(Boolean(data.googleEnabled));
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchGlobalState = useCallback(async (lang: string) => {
    const seq = ++globalFetchSeqRef.current;
    const qs = `?lang=${encodeURIComponent(lang)}`;

    const countriesTask = fetch(`/api/countries${qs}`)
      .then(async (res) => {
        if (!res.ok) return;
        const cData = await res.json();
        if (globalFetchSeqRef.current !== seq) return;
        setCountries(cData.countries || []);
      })
      .catch(() => {
        // ignore
      });

    const leaderboardTask = fetch("/api/leaderboard")
      .then(async (res) => {
        if (!res.ok) return;
        const lData = await res.json();
        if (globalFetchSeqRef.current !== seq) return;
        setLeaderboard(lData);
      })
      .catch(() => {
        // ignore
      });

    const feedTask = fetch(`/api/feed${qs}`)
      .then(async (res) => {
        if (!res.ok) return;
        const fData = await res.json();
        if (globalFetchSeqRef.current !== seq) return;
        setGlobalAgendas(fData.recentAgendas || []);
        setRecentComments(fData.recentComments || []);

        // Complete deferred translations (items 5-8) in the background without blocking initial render
        if (fData.hasPendingTranslations) {
          fetch(`/api/feed${qs}&translateRest=1`)
            .then(async (restRes) => {
              if (!restRes.ok) return;
              const restData = await restRes.json();
              if (globalFetchSeqRef.current !== seq) return;
              if (Array.isArray(restData.recentAgendas)) {
                setGlobalAgendas(restData.recentAgendas);
              }
            })
            .catch(() => {
              // ignore
            });
        }
      })
      .catch(() => {
        // ignore
      });

    await Promise.allSettled([countriesTask, leaderboardTask, feedTask]);
  }, []);

  const fetchCountryDetail = useCallback(
    async (
      code: string,
      sort: "likes" | "recent",
      lang: string,
      bypassCache = false,
      agendaId?: string
    ) => {
      const seq = ++countryFetchSeqRef.current;
      const cacheKey = `${code}:${sort}:${lang}:${agendaId || ""}`;
      const cached = !bypassCache
        ? countryCacheRef.current.get(cacheKey)
        : undefined;
      if (cached) {
        setCountryDetail(cached);
        setLoadingCountry(false);
      } else {
        setLoadingCountry(true);
      }

      const syncPreviewAgendas = (countryObj: CountryDetail) => {
        setCountries((prev) =>
          prev.map((c) => {
            if (c.code !== code) return c;
            return {
              ...c,
              agendas: countryObj.agendas.map((ag) => ({
                id: ag.id,
                slot: ag.slot,
                title: ag.title,
                category: ag.category,
                commentCount: ag.commentCount,
              })),
            };
          })
        );
      };

      try {
        const agendaParam = agendaId
          ? `&agendaId=${encodeURIComponent(agendaId)}`
          : "";
        const slotParam = `&slot=${encodeURIComponent(selectedSlotRef.current || "A")}`;
        const baseUrl = `/api/countries/${code}?sort=${sort}&lang=${encodeURIComponent(lang)}${agendaParam}${slotParam}`;
        const res = await fetch(baseUrl);
        if (res.ok) {
          const data = await res.json();
          if (countryFetchSeqRef.current !== seq) return;
          if (data.country) {
            if (!data.hasPendingTranslations) {
              countryCacheRef.current.set(cacheKey, data.country);
            }
            setCountryDetail(data.country);
            syncPreviewAgendas(data.country);

            // Complete remaining hidden slots (B/C) in the background without blocking initial view
            if (data.hasPendingTranslations) {
              fetch(`${baseUrl}&translateRest=1`)
                .then(async (restRes) => {
                  if (!restRes.ok) return;
                  const restData = await restRes.json();
                  if (!restData.country) return;
                  countryCacheRef.current.set(cacheKey, restData.country);
                  syncPreviewAgendas(restData.country);
                  if (countryFetchSeqRef.current === seq) {
                    setCountryDetail(restData.country);
                  }
                })
                .catch(() => {
                  // ignore
                });
            }
          }
        }
      } finally {
        if (countryFetchSeqRef.current === seq) {
          setLoadingCountry(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void fetchSession();

    // Silently pull fresh DB state every 5 minutes when tab is visible
    const refreshTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        countryCacheRef.current.clear();
        void fetchGlobalState(activeLanguageRef.current);
      }
    }, 5 * 60 * 1000);

    return () => clearInterval(refreshTimer);
  }, [fetchSession, fetchGlobalState]);

  useEffect(() => {
    void fetchGlobalState(activeLanguage);
  }, [activeLanguage, fetchGlobalState]);

  useEffect(() => {
    if (!selectedCode) {
      setCountryDetail(null);
      return;
    }
    const targetAgendaId =
      focusAgenda?.countryCode === selectedCode
        ? focusAgenda.agendaId
        : undefined;
    const cached = countryCacheRef.current.get(
      `${selectedCode}:${commentSort}:${activeLanguage}:${targetAgendaId || ""}`
    );
    if (cached) {
      setCountryDetail(cached);
    } else {
      setCountryDetail((prev) => (prev?.code === selectedCode ? prev : null));
    }
    void fetchCountryDetail(
      selectedCode,
      commentSort,
      activeLanguage,
      false,
      targetAgendaId
    );
  }, [
    selectedCode,
    commentSort,
    activeLanguage,
    focusAgenda,
    fetchCountryDetail,
  ]);

  // Sync URL query params cleanly without page reload
  useEffect(() => {
    if (!urlHydratedRef.current) return;
    try {
      const url = new URL(window.location.href);
      if (selectedCode) {
        url.searchParams.set("country", selectedCode);
        url.searchParams.set("slot", selectedSlot);
        if (focusAgenda?.countryCode === selectedCode && focusAgenda.agendaId) {
          url.searchParams.set("agendaId", focusAgenda.agendaId);
        } else {
          url.searchParams.delete("agendaId");
        }
      } else {
        url.searchParams.delete("country");
        url.searchParams.delete("slot");
        url.searchParams.delete("agendaId");
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }
  }, [selectedCode, selectedSlot, focusAgenda]);

  const handleSelectCountry = (
    code: string | null,
    slot = "A",
    options?: {
      expand?: boolean;
      agendaId?: string;
      source?: "globe" | "explorer" | "pulse" | "cv";
    }
  ) => {
    if (code) {
      const matched = countries.find((c) => c.code === code);
      trackCountrySelect(code, matched?.name, options?.source || "globe");
    }
    if (code && options?.expand) {
      setFocusAgenda({
        countryCode: code,
        slot,
        agendaId: options.agendaId,
        nonce: Date.now(),
      });
    } else {
      setFocusAgenda(null);
      if (code && window.scrollY > 120) {
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      }
    }
    setSelectedCode(code);
    setSelectedSlot(slot);
    setMobileTab("globe");
  };

  const handleOpenAuth = (hint?: string) => {
    setAuthContextHint(hint || null);
    setAuthModalMode("login");
  };

  const handleOpenUserCv = async (username: string) => {
    const res = await fetch(`/api/users/${username}`);
    if (res.ok) {
      const data = await res.json();
      setCvModalData(data);
    }
  };

  const handleFollowUser = async (username: string) => {
    if (!currentUser) {
      handleOpenAuth("Sign in to follow users.");
      return;
    }

    const res = await fetch(`/api/users/${username}/follow`, {
      method: "POST",
    });
    if (res.status === 401) {
      handleOpenAuth("Sign in to follow users.");
      return;
    }
    if (res.ok) {
      trackEvent("user_follow", { target_username: username });
      await Promise.all([
        selectedCode
          ? fetchCountryDetail(selectedCode, commentSort, activeLanguage, true)
          : Promise.resolve(),
        fetchGlobalState(activeLanguage),
        fetchSession(),
      ]);
      if (cvModalData && cvModalData.user.username === username) {
        void handleOpenUserCv(username);
      }
    }
  };

  const handleVoteComment = async (commentId: string) => {
    if (!currentUser) {
      handleOpenAuth("Sign in or create an account to like comments.");
      return;
    }

    const res = await fetch(`/api/comments/${commentId}/vote`, {
      method: "POST",
    });
    if (res.status === 401) {
      handleOpenAuth("Sign in to like comments.");
      return;
    }
    if (res.ok && selectedCode) {
      trackEvent("comment_like", {
        comment_id: commentId,
        country_code: selectedCode,
      });
      await Promise.all([
        fetchCountryDetail(selectedCode, commentSort, activeLanguage, true),
        fetchGlobalState(activeLanguage),
      ]);
    }
  };

  return (
    <div className="min-h-dvh w-full max-w-full flex flex-col text-ink relative overflow-x-clip pb-20 lg:pb-6">
      {/* ====================================================================
          STICKY GLASS TOP NAVIGATION BAR
         ==================================================================== */}
      <header className="w-full bg-white/80 backdrop-blur-xl sticky top-0 z-30 shadow-[0_1px_14px_rgb(0,0,0,0.04)]">
        <div className="max-w-[1720px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Brand + Home Globe Reset */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectCountry(null)}
              className="flex items-center gap-1.5 sm:gap-2 font-serif font-bold tracking-wider text-ink hover:text-authority transition shrink-0"
            >
              <span className="w-8 h-8 rounded-2xl bg-authority text-white flex items-center justify-center shadow-xs shrink-0">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="w-[18px] h-[18px]"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" />
                  <ellipse cx="12" cy="12" rx="3.6" ry="8" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M4.2 12H19.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <circle cx="17.5" cy="6.5" r="2" fill="#38BDF8" stroke="#1D3557" strokeWidth="0.9" />
                </svg>
              </span>
              <span className="fluid-brand-title tracking-tight">globeTake</span>
            </button>

            <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-800 text-[11px] font-semibold">
              <Sparkles className="w-3 h-3" />
              <span>174 Countries • 3 Live Agendas</span>
            </span>
          </div>

          {/* Right Language Selector + Auth Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-gray-100/90 hover:bg-gray-200/75 text-xs font-semibold text-ink transition"
              title={
                isAutoLanguage
                  ? `Auto-detected language${
                      initialLocale.countryCode
                        ? ` (${initialLocale.countryCode})`
                        : ""
                    }: ${activeLangOption.englishName}`
                  : `Selected language: ${activeLangOption.englishName}`
              }
            >
              <Languages className="w-3.5 h-3.5 text-authority shrink-0" />
              <select
                aria-label="News Language"
                value={isAutoLanguage ? "auto" : activeLanguage}
                onChange={(e) => handleLanguageSelect(e.target.value)}
                className="bg-transparent text-xs font-semibold text-ink focus:outline-none cursor-pointer max-w-[76px] sm:max-w-[165px] truncate"
              >
                <option value="auto">
                  Auto ({detectedLangOption.nativeName})
                </option>
                {languageOptions.map((langOpt) => (
                  <option key={langOpt.code} value={langOpt.code}>
                    {langOpt.nativeName} ({langOpt.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            {currentUser ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenUserCv(currentUser.username)}
                  className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200/80 text-xs font-semibold text-ink transition"
                >
                  <span
                    className="w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center"
                    style={{ backgroundColor: currentUser.avatarColor }}
                  >
                    {currentUser.displayName.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="max-w-[120px] truncate">
                    @{currentUser.username}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthContextHint(null);
                    setAuthModalMode("profile");
                  }}
                  className="px-3 sm:px-3.5 py-1.5 rounded-full bg-authority text-white text-xs font-semibold shadow-xs hover:opacity-95 transition"
                >
                  My Account
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthContextHint(null);
                    setAuthModalMode("login");
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-gray-200/75 hover:bg-gray-200 text-xs font-semibold text-ink transition"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline sm:inline">Sign In</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthContextHint(null);
                    setAuthModalMode("register");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full bg-authority text-white text-xs font-semibold shadow-sm hover:opacity-95 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Sign Up</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ====================================================================
          MAIN STAGE:
          - Desktop (lg+): 3-Column Wide Command Center (Explorer | Globe+Hub | Live Pulse & Ranking)
          - Mobile (<lg): Smooth Tabbed Workspace with Bottom Collapsible Tab Bar
         ==================================================================== */}
      <main className="max-w-[1720px] w-full mx-auto px-3 sm:px-5 pt-4 sm:pt-5 flex-1">
        <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)_320px] xl:grid-cols-[335px_minmax(0,1fr)_355px] gap-5 items-start">
          {/* 1. LEFT PANEL: 174 Country Explorer (Always visible on Desktop, Tab on Mobile) */}
          <div
            className={`${
              mobileTab === "countries" ? "block" : "hidden"
            } lg:block lg:sticky lg:top-18`}
          >
            <CountryExplorerPanel
              countries={countries}
              selectedCode={selectedCode}
              pinnedCodes={pinnedCodes}
              onSelectCountry={(code) =>
                handleSelectCountry(code, "A", { source: "explorer" })
              }
              onTogglePin={togglePinnedCountry}
            />
          </div>

          {/* 2. CENTER STAGE: Interactive 3D Globe (Hero -> Compact Dock) + Selected Country Hub */}
          <div
            className={`${
              mobileTab === "globe" ? "flex" : "hidden"
            } lg:flex flex-col items-center space-y-4 min-w-0`}
          >
            <WorldMapPanel
              countries={countries}
              selectedCode={selectedCode}
              pinnedCodes={pinnedCodes}
              detectedCountryCode={initialLocale.countryCode}
              onSelectCountry={(code) => handleSelectCountry(code, "A")}
              onOpenExplorer={() => setMobileTab("countries")}
            />

            {/* MOBILE ABOVE-THE-FOLD LIVE HEADLINES (Immediately visible below compact globe!) */}
            {!selectedCode && globalAgendas.length > 0 && (
              <section
                aria-label="Live Global Headlines"
                className="lg:hidden w-full bg-white/95 backdrop-blur-xl rounded-3xl p-4 shadow-[0_8px_28px_rgba(15,23,42,0.05)] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-authority shrink-0" aria-hidden="true" />
                    <h1 className="font-serif font-bold text-base text-ink">
                      Live World Agendas
                    </h1>
                  </div>
                  <Link
                    href="/agenda"
                    className="text-[11px] font-semibold text-authority hover:underline"
                  >
                    All headlines →
                  </Link>
                </div>

                <ul className="space-y-2">
                  {globalAgendas.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectCountry(item.country.code, item.slot, {
                            expand: true,
                            agendaId: item.id,
                            source: "pulse",
                          })
                        }
                        className="w-full text-left p-3 rounded-2xl bg-gray-100/75 hover:bg-gray-100 active:scale-[0.99] transition space-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-authority truncate">
                            {item.country.flagEmoji} {item.country.name} •{" "}
                            {item.slot}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-slate shrink-0">
                            {item.category}
                          </span>
                        </div>
                        <p
                          dir="auto"
                          className="text-xs sm:text-sm text-ink font-semibold line-clamp-2 leading-snug"
                        >
                          {item.title}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Immediately beneath the shrunken globe when a country is selected! */}
            {selectedCode && (
              <CountryHub
                country={countryDetail}
                loading={loadingCountry}
                selectedSlot={selectedSlot}
                focusAgenda={focusAgenda}
                onSelectSlot={setSelectedSlot}
                commentSort={commentSort}
                onChangeSort={setCommentSort}
                currentUser={currentUser}
                preferredTranslateLang={preferredTranslateLang}
                onChangeTranslateLang={setPreferredTranslateLang}
                onCloseCountry={() => handleSelectCountry(null)}
                onOpenAuth={handleOpenAuth}
                onOpenUserCv={handleOpenUserCv}
                onFollowUser={handleFollowUser}
                onVoteComment={handleVoteComment}
                onCommentCreated={async () => {
                  if (selectedCode) {
                    await Promise.all([
                      fetchCountryDetail(
                        selectedCode,
                        commentSort,
                        activeLanguage,
                        true
                      ),
                      fetchGlobalState(activeLanguage),
                      fetchSession(),
                    ]);
                  }
                }}
              />
            )}
          </div>

          {/* 3. RIGHT PANEL: Global Live Pulse & Leaderboard (Always visible on Desktop, Tabs on Mobile) */}
          <div
            className={`${
              mobileTab === "pulse" || mobileTab === "ranking"
                ? "block"
                : "hidden"
            } lg:block lg:sticky lg:top-18`}
          >
            <LeaderboardSidebar
              key={mobileTab === "ranking" ? "ranking" : "pulse"}
              data={leaderboard}
              globalAgendas={globalAgendas}
              recentComments={recentComments}
              defaultView={mobileTab === "ranking" ? "ranking" : "pulse"}
              onOpenUserCv={handleOpenUserCv}
              onSelectCountryAndSlot={(code, slot, agendaId) =>
                handleSelectCountry(code, slot, {
                  expand: true,
                  agendaId,
                  source: "pulse",
                })
              }
            />
          </div>
        </div>
      </main>

      {/* ====================================================================
          MOBILE COLLAPSIBLE BOTTOM TAB BAR (< lg)
         ==================================================================== */}
      <nav
        aria-label="Mobile Navigation Tabs"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-xl border-t border-gray-200/80 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] px-2 py-1.5"
      >
        <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
          <button
            type="button"
            onClick={() => setMobileTab("globe")}
            className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              mobileTab === "globe"
                ? "bg-authority text-white shadow-xs"
                : "text-slate hover:text-ink"
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>{selectedCode ? `${selectedCode} Agenda` : "Globe"}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("countries")}
            className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              mobileTab === "countries"
                ? "bg-authority text-white shadow-xs"
                : "text-slate hover:text-ink"
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span>Countries</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("pulse")}
            className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              mobileTab === "pulse"
                ? "bg-authority text-white shadow-xs"
                : "text-slate hover:text-ink"
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>Live Pulse</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("ranking")}
            className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              mobileTab === "ranking"
                ? "bg-authority text-white shadow-xs"
                : "text-slate hover:text-ink"
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Rankings</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <AuthModal
        mode={authModalMode}
        currentUser={currentUser}
        googleEnabled={googleEnabled}
        countries={countries}
        contextHint={authContextHint}
        onClose={() => setAuthModalMode(null)}
        onSuccess={(user) => {
          setCurrentUser(user);
          countryCacheRef.current.clear();
          if (selectedCode) {
            void fetchCountryDetail(
              selectedCode,
              commentSort,
              activeLanguage,
              true
            );
          }
          void fetchGlobalState(activeLanguage);
        }}
      />

      <PoliticalCvModal
        cvData={cvModalData}
        onClose={() => setCvModalData(null)}
        onFollow={handleFollowUser}
        onEditOwnProfile={() => {
          setAuthContextHint(null);
          setAuthModalMode("profile");
        }}
        onJumpToCountry={(code, slot, agendaId) =>
          handleSelectCountry(code, slot, {
            expand: true,
            agendaId,
            source: "cv",
          })
        }
      />

      {/* SEO Country Directory & Legal Links Footer */}
      <footer className="max-w-[1720px] w-full mx-auto px-3 sm:px-5 pt-6 pb-2 text-xs text-slate">
        <div className="bg-white/75 backdrop-blur-md rounded-3xl px-5 py-4 shadow-[0_4px_18px_rgba(15,23,42,0.03)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-serif font-bold text-ink">globeTake</span>
              <span>Live Global Agendas &amp; Open Civic Debate</span>
              <Link href="/privacy" className="text-authority font-medium hover:underline">
                Privacy Policy
              </Link>
              <a href="/sitemap.xml" className="text-authority font-medium hover:underline">
                Sitemap
              </a>
            </div>
            {directoryCountries.length > 0 && (
              <span className="text-[11px] font-mono text-slate">
                {directoryCountries.length} Indexed Country Hubs
              </span>
            )}
          </div>

          {directoryCountries.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-[11px] font-semibold text-authority hover:underline select-none">
                Browse all {directoryCountries.length} Country Agenda Pages
              </summary>
              <nav
                aria-label="Global Country Pages Directory"
                className="mt-2.5 flex flex-wrap gap-1.5"
              >
                {directoryCountries.map((c) => (
                  <Link
                    key={c.code}
                    href={`/country/${c.code.toLowerCase()}`}
                    className="px-2 py-0.5 rounded-full bg-gray-100 hover:bg-authority hover:text-white text-[11px] text-ink transition"
                  >
                    {c.flagEmoji} {c.name}
                  </Link>
                ))}
              </nav>
            </details>
          )}
        </div>
      </footer>
    </div>
  );
}
