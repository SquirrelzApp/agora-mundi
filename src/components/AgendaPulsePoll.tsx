"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ThumbsUp, AlertCircle, HelpCircle, Check, Sparkles } from "lucide-react";
import type {
  AgendaReactionSummary,
  AgendaStance,
} from "@/lib/agenda-reactions";
import { trackConversion } from "@/lib/analytics";

interface AgendaPulsePollProps {
  agendaId: string;
  countryCode: string;
  slot: string;
  initialSummary?: AgendaReactionSummary;
  isAuthenticated?: boolean;
  onRequestAuth?: (hint: string) => void;
  discussHref?: string;
  hydrateViewerVote?: boolean;
  compact?: boolean;
}

const STANCE_OPTIONS: Array<{
  key: AgendaStance;
  label: string;
  activeBg: string;
  barColor: string;
  icon: typeof ThumbsUp;
}> = [
  {
    key: "SUPPORT",
    label: "Support",
    activeBg: "bg-emerald-600 text-white border-emerald-600",
    barColor: "bg-emerald-500",
    icon: ThumbsUp,
  },
  {
    key: "CONCERNED",
    label: "Concerned",
    activeBg: "bg-amber-600 text-white border-amber-600",
    barColor: "bg-amber-500",
    icon: AlertCircle,
  },
  {
    key: "SKEPTICAL",
    label: "Skeptical",
    activeBg: "bg-slate-700 text-white border-slate-700",
    barColor: "bg-slate-500",
    icon: HelpCircle,
  },
];

const EMPTY_SUMMARY: AgendaReactionSummary = {
  counts: { SUPPORT: 0, CONCERNED: 0, SKEPTICAL: 0 },
  total: 0,
  viewerStance: null,
};

function applyOptimisticVote(
  prev: AgendaReactionSummary,
  nextStance: AgendaStance
): AgendaReactionSummary {
  if (prev.viewerStance === nextStance) return prev;
  const counts = { ...prev.counts };
  let total = prev.total;

  if (prev.viewerStance && counts[prev.viewerStance] > 0) {
    counts[prev.viewerStance] -= 1;
    total = Math.max(0, total - 1);
  }

  counts[nextStance] = (counts[nextStance] || 0) + 1;
  total += 1;

  return {
    counts,
    total,
    viewerStance: nextStance,
  };
}

export default function AgendaPulsePoll({
  agendaId,
  countryCode,
  slot,
  initialSummary,
  isAuthenticated = false,
  onRequestAuth,
  discussHref,
  hydrateViewerVote = false,
  compact = false,
}: AgendaPulsePollProps) {
  const headingId = useId();
  const [summary, setSummary] = useState<AgendaReactionSummary>(
    initialSummary || EMPTY_SUMMARY
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [justVoted, setJustVoted] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
    }
  }, [initialSummary]);

  // For cached ISR pages (/country/[code], /agenda/[id]), fetch viewer's own vote & fresh counts
  useEffect(() => {
    if (!hydrateViewerVote) return;
    let cancelled = false;
    fetch(`/api/agendas/${encodeURIComponent(agendaId)}/react`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.summary) {
          setSummary(data.summary);
        }
      })
      .catch(() => {
        // ignore network hiccups
      });
    return () => {
      cancelled = true;
    };
  }, [agendaId, hydrateViewerVote]);

  const handleVote = async (stance: AgendaStance) => {
    if (submitting) return;
    const previous = summary;
    const optimistic = applyOptimisticVote(previous, stance);

    setSummary(optimistic);
    setSubmitting(true);
    setErrorMsg(null);
    setJustVoted(true);

    try {
      const res = await fetch(
        `/api/agendas/${encodeURIComponent(agendaId)}/react`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stance }),
        }
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setSummary(previous);
        setJustVoted(false);
        setErrorMsg(errData.error || "Could not record your take.");
        return;
      }

      const data = await res.json();
      if (data?.summary) {
        setSummary(data.summary);
      }

      const label =
        STANCE_OPTIONS.find((o) => o.key === stance)?.label || stance;
      setStatusMessage(`Your stance (${label}) was recorded.`);

      trackConversion("pulse_vote", {
        method: stance.toLowerCase(),
        countryCode,
        slot,
      });
    } catch {
      setSummary(previous);
      setJustVoted(false);
      setErrorMsg("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasVotes = summary.total > 0;
  const showResults = hasVotes || Boolean(summary.viewerStance);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl bg-gray-50/90 border border-gray-200/70 ${
        compact ? "p-2.5 space-y-2" : "p-3.5 space-y-2.5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          id={headingId}
          className="text-[11px] font-bold uppercase tracking-wide text-slate flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-authority" aria-hidden="true" />
          <span>Quick Take — Where do you stand?</span>
        </span>
        {hasVotes && (
          <span className="text-[11px] font-mono text-slate">
            {summary.total} {summary.total === 1 ? "take" : "takes"}
          </span>
        )}
      </div>

      <div
        role="group"
        aria-labelledby={headingId}
        className="grid grid-cols-3 gap-1.5 sm:gap-2"
      >
        {STANCE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const isSelected = summary.viewerStance === opt.key;
          const count = summary.counts[opt.key] || 0;
          const pct =
            summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;

          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={isSelected}
              aria-busy={submitting && isSelected ? "true" : undefined}
              onClick={() => handleVote(opt.key)}
              className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority ${
                isSelected
                  ? opt.activeBg
                  : "bg-white hover:bg-gray-100 text-ink border-gray-200/90"
              }`}
            >
              <span className="inline-flex items-center gap-1 leading-tight">
                {isSelected ? (
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{opt.label}</span>
              </span>
              {showResults && (
                <span
                  className={`text-[10px] font-mono leading-none ${
                    isSelected ? "text-white/90" : "text-slate"
                  }`}
                >
                  {pct}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      {showResults && summary.total > 0 && (
        <div
          className="h-1.5 w-full rounded-full overflow-hidden bg-gray-200 flex"
          aria-hidden="true"
        >
          {STANCE_OPTIONS.map((opt) => {
            const count = summary.counts[opt.key] || 0;
            if (count === 0) return null;
            const widthPct = (count / summary.total) * 100;
            return (
              <div
                key={opt.key}
                className={`${opt.barColor} transition-all duration-300`}
                style={{ width: `${widthPct}%` }}
              />
            );
          })}
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-[11px] font-medium text-rose-700">
          {errorMsg}
        </p>
      )}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </p>

      {justVoted && !isAuthenticated && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate">
          <span>Take recorded! Want to explain why?</span>
          {onRequestAuth ? (
            <button
              type="button"
              onClick={() =>
                onRequestAuth(
                  "Your quick take is counted! Sign in in 1 click to post your reasoning and join the global leaderboard."
                )
              }
              className="min-h-[28px] px-3 py-1 rounded-full bg-authority text-white font-semibold hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
            >
              Add Reasoning →
            </button>
          ) : discussHref ? (
            <Link
              href={discussHref}
              className="min-h-[28px] inline-flex items-center px-3 py-1 rounded-full bg-authority text-white font-semibold hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-authority"
            >
              Join Debate →
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );
}
