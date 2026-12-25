import { ImageResponse } from "next/og";
import { prisma } from "@/lib/prisma";
import { getWorldCountryMetaByCode } from "@/lib/world-countries";

export const alt = "Global News Agenda & Civic Debate — globeTake";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function clampText(text: string, maxLength: number): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
}

export default async function AgendaOpenGraphImage({
  params,
}: {
  params: { id: string };
}) {
  let title = "globeTake — Live World Agenda & Debate";
  let codeBadge = "GL";
  let countryName = "Global";
  let category = "WORLD";
  let commentCount = 0;
  let isActive = true;

  try {
    const agenda = await prisma.agendaItem.findUnique({
      where: { id: params.id },
      select: {
        title: true,
        countryCode: true,
        category: true,
        commentCount: true,
        isActive: true,
      },
    });

    if (agenda) {
      title = clampText(agenda.title, 128);
      codeBadge = agenda.countryCode.toUpperCase();
      category = agenda.category.toUpperCase();
      commentCount = agenda.commentCount;
      isActive = agenda.isActive;
      const meta = getWorldCountryMetaByCode(agenda.countryCode);
      countryName = meta?.name || codeBadge;
    }
  } catch {
    // Graceful fallback if database is unavailable while rendering OG card
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background:
            "linear-gradient(135deg, #0F172A 0%, #1D3557 58%, #1E4E79 100%)",
          color: "#F8FAFC",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                background: "#38BDF8",
                color: "#0F172A",
                fontSize: "22px",
                fontWeight: 900,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {codeBadge}
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "28px", fontWeight: 800 }}>globeTake</span>
              <span style={{ fontSize: "15px", color: "#93C5FD" }}>
                {countryName} • globetake.com
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              padding: "10px 22px",
              borderRadius: "999px",
              background: isActive
                ? "rgba(56, 189, 248, 0.18)"
                : "rgba(251, 191, 36, 0.2)",
              border: isActive
                ? "1px solid rgba(56, 189, 248, 0.45)"
                : "1px solid rgba(251, 191, 36, 0.5)",
              color: isActive ? "#7DD3FC" : "#FDE68A",
              fontSize: "18px",
              fontWeight: 700,
            }}
          >
            {isActive ? category : `ARCHIVED • ${category}`}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            maxWidth: "1040px",
          }}
        >
          <div
            style={{
              fontSize: title.length > 90 ? "44px" : "52px",
              fontWeight: 800,
              lineHeight: 1.15,
              letterSpacing: "-0.025em",
              color: "#FFFFFF",
            }}
          >
            {title}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          {[
            "Verified Press Sources",
            `${commentCount} Community Comments`,
            "70+ Languages",
          ].map((pill) => (
            <div
              key={pill}
              style={{
                display: "flex",
                padding: "10px 20px",
                borderRadius: "999px",
                background: "rgba(255, 255, 255, 0.1)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                fontSize: "18px",
                fontWeight: 600,
                color: "#E2E8F0",
              }}
            >
              {pill}
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}
