import { createHmac } from "crypto";
import { prisma } from "@/lib/prisma";

export const AGENDA_STANCES = ["SUPPORT", "CONCERNED", "SKEPTICAL"] as const;
export type AgendaStance = (typeof AGENDA_STANCES)[number];

export const VISITOR_COOKIE_NAME = "globetake_vid";

export interface AgendaReactionSummary {
  counts: Record<AgendaStance, number>;
  total: number;
  viewerStance: AgendaStance | null;
}

export function emptyReactionSummary(): AgendaReactionSummary {
  return {
    counts: {
      SUPPORT: 0,
      CONCERNED: 0,
      SKEPTICAL: 0,
    },
    total: 0,
    viewerStance: null,
  };
}

export function normalizeAgendaStance(value: unknown): AgendaStance | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  if ((AGENDA_STANCES as readonly string[]).includes(upper)) {
    return upper as AgendaStance;
  }
  return null;
}

export function hashVisitorToken(rawToken: string): string {
  const secret =
    process.env.AUTH_SECRET?.trim() || "globetake-reaction-secret-v1";
  return createHmac("sha256", secret).update(rawToken.trim()).digest("hex");
}

export function buildReactionVoterKey(options: {
  userId?: string | null;
  visitorCookie?: string | null;
}): string | null {
  if (options.userId) {
    return `user:${options.userId}`;
  }
  const cookie = options.visitorCookie?.trim();
  if (cookie && cookie.length >= 8 && cookie.length <= 128) {
    return `anon:${hashVisitorToken(cookie)}`;
  }
  return null;
}

/**
 * Batch-fetches reaction counts and optional viewer stance for multiple agendas
 * in two indexed queries (zero N+1).
 */
export async function getAgendaReactionSummaries(
  agendaIds: string[],
  voterKey: string | null = null
): Promise<Map<string, AgendaReactionSummary>> {
  const result = new Map<string, AgendaReactionSummary>();
  if (agendaIds.length === 0) return result;

  for (const id of agendaIds) {
    result.set(id, emptyReactionSummary());
  }

  try {
    const [grouped, viewerRows] = await Promise.all([
      prisma.agendaReaction.groupBy({
        by: ["agendaItemId", "stance"],
        where: { agendaItemId: { in: agendaIds } },
        _count: { _all: true },
      }),
      voterKey
        ? prisma.agendaReaction.findMany({
            where: {
              agendaItemId: { in: agendaIds },
              voterKey,
            },
            select: {
              agendaItemId: true,
              stance: true,
            },
          })
        : Promise.resolve([]),
    ]);

    for (const row of grouped) {
      const stance = normalizeAgendaStance(row.stance);
      const entry = result.get(row.agendaItemId);
      if (!stance || !entry) continue;
      entry.counts[stance] = row._count._all;
      entry.total += row._count._all;
    }

    for (const vr of viewerRows) {
      const stance = normalizeAgendaStance(vr.stance);
      const entry = result.get(vr.agendaItemId);
      if (stance && entry) {
        entry.viewerStance = stance;
      }
    }
  } catch (err) {
    console.error("getAgendaReactionSummaries fallback:", err);
  }

  return result;
}
