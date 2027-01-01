import { NextRequest, NextResponse } from "next/server";
import { requireCronOrAdminAuth } from "@/lib/request-guard";
import { getBotConfig } from "@/lib/bot/config";
import { getBotStatusReport } from "@/lib/bot/quota";

export const dynamic = "force-dynamic";

/**
 * Private admin telemetry endpoint showing today's Gemini Helium PT quota usage,
 * cooldown status, and 24h activity breakdown.
 * Protected by CRON_SECRET (fails closed in production when unset).
 */
export async function GET(request: NextRequest) {
  const authError = requireCronOrAdminAuth(request);
  if (authError) return authError;

  try {
    const report = await getBotStatusReport(getBotConfig());
    return NextResponse.json(report, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("GET /api/bot/status error:", error);
    return NextResponse.json(
      { error: "Failed to load bot status." },
      { status: 500 }
    );
  }
}
