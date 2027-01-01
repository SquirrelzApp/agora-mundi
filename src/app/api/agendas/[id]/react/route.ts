import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/request-guard";
import {
  VISITOR_COOKIE_NAME,
  buildReactionVoterKey,
  emptyReactionSummary,
  getAgendaReactionSummaries,
  normalizeAgendaStance,
} from "@/lib/agenda-reactions";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const agendaId = params.id?.trim();
  if (!agendaId) {
    return NextResponse.json({ error: "Agenda ID is required." }, { status: 400 });
  }

  const viewer = await getCurrentUser();
  const visitorCookie = request.cookies.get(VISITOR_COOKIE_NAME)?.value || null;
  const voterKey = buildReactionVoterKey({
    userId: viewer?.id,
    visitorCookie,
  });

  const summaries = await getAgendaReactionSummaries([agendaId], voterKey);
  const summary = summaries.get(agendaId) || emptyReactionSummary();

  return NextResponse.json(
    { agendaId, summary },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const agendaId = params.id?.trim();
    if (!agendaId) {
      return NextResponse.json(
        { error: "Agenda ID is required." },
        { status: 400 }
      );
    }

    const ip = getClientIp(request);
    const limit = checkRateLimit(`agenda-react:${ip}`, 30, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many reactions. Please try again in a moment." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    const body = await request.json().catch(() => ({}));
    const stance = normalizeAgendaStance(body?.stance);
    if (!stance) {
      return NextResponse.json(
        { error: "Invalid stance. Expected SUPPORT, CONCERNED, or SKEPTICAL." },
        { status: 400 }
      );
    }

    const [viewer, agenda] = await Promise.all([
      getCurrentUser(),
      prisma.agendaItem.findUnique({
        where: { id: agendaId },
        select: { id: true, countryCode: true, slot: true },
      }),
    ]);

    if (!agenda) {
      return NextResponse.json(
        { error: "Agenda item not found." },
        { status: 404 }
      );
    }

    let rawVisitorToken =
      request.cookies.get(VISITOR_COOKIE_NAME)?.value?.trim() || null;
    let shouldSetVisitorCookie = false;

    if (!viewer && (!rawVisitorToken || rawVisitorToken.length < 8)) {
      rawVisitorToken = randomUUID();
      shouldSetVisitorCookie = true;
    }

    const voterKey = buildReactionVoterKey({
      userId: viewer?.id,
      visitorCookie: rawVisitorToken,
    });

    if (!voterKey) {
      return NextResponse.json(
        { error: "Unable to identify voter session." },
        { status: 400 }
      );
    }

    // Atomic upsert prevents duplicate-key race conditions under concurrent taps
    await prisma.agendaReaction.upsert({
      where: {
        agendaItemId_voterKey: {
          agendaItemId: agenda.id,
          voterKey,
        },
      },
      create: {
        agendaItemId: agenda.id,
        voterKey,
        stance,
      },
      update: {
        stance,
      },
    });

    const summaries = await getAgendaReactionSummaries([agenda.id], voterKey);
    const summary = summaries.get(agenda.id) || emptyReactionSummary();

    const response = NextResponse.json(
      {
        ok: true,
        agendaId: agenda.id,
        countryCode: agenda.countryCode,
        slot: agenda.slot,
        summary,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );

    if (shouldSetVisitorCookie && rawVisitorToken) {
      response.cookies.set(VISITOR_COOKIE_NAME, rawVisitorToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }

    return response;
  } catch (error) {
    console.error("POST /api/agendas/[id]/react error:", error);
    return NextResponse.json(
      { error: "Failed to record reaction." },
      { status: 500 }
    );
  }
}
