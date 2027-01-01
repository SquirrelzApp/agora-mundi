import { NextRequest, NextResponse } from "next/server";
import { requireCronOrAdminAuth } from "@/lib/request-guard";
import { runBotCommunityTick } from "@/lib/bot/engine";

export const dynamic = "force-dynamic";

/**
 * Administrative endpoint to trigger a single quota-guarded community tick.
 * Protected by CRON_SECRET (fails closed in production when unset).
 */
export async function POST(request: NextRequest) {
  const authError = requireCronOrAdminAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json().catch(() => ({}));
    const dryRun = Boolean(body?.dryRun);
    const force = Boolean(body?.force);
    const maxComments =
      typeof body?.maxComments === "number" ? body.maxComments : undefined;

    const result = await runBotCommunityTick({
      dryRun,
      force,
      maxComments,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("POST /api/bot/tick error:", error);
    return NextResponse.json(
      { error: "Bot tick failed." },
      { status: 500 }
    );
  }
}
