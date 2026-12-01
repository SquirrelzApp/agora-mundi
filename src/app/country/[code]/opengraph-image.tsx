import { ImageResponse } from "next/og";
import { getWorldCountryMetaByCode } from "@/lib/world-countries";

export const alt = "Country Live Agendas & Global Debate — globeTake";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function CountryOpenGraphImage({
  params,
}: {
  params: { code: string };
}) {
  const meta = getWorldCountryMetaByCode(params.code);
  const title = meta
    ? `${meta.name} — Live News Agendas & Debate`
    : "globeTake — Country Live Agendas";
  const subtitle = meta
    ? `${meta.officialName} • ${meta.region}${meta.capital ? ` • Capital: ${meta.capital}` : ""}`
    : "Explore verified national agendas and global commentary on globeTake.";
  const tempoLabel = meta?.tempo || "LIVE";
  const codeBadge = (meta?.code || params.code || "GL").toUpperCase();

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
          background: "linear-gradient(135deg, #0F172A 0%, #1D3557 60%, #1E4E79 100%)",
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
                globetake.com/country/{codeBadge.toLowerCase()}
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              padding: "10px 22px",
              borderRadius: "999px",
              background:
                tempoLabel === "HOT"
                  ? "rgba(244, 63, 94, 0.22)"
                  : "rgba(56, 189, 248, 0.18)",
              border:
                tempoLabel === "HOT"
                  ? "1px solid rgba(251, 113, 133, 0.5)"
                  : "1px solid rgba(56, 189, 248, 0.45)",
              color: tempoLabel === "HOT" ? "#FDA4AF" : "#7DD3FC",
              fontSize: "18px",
              fontWeight: 700,
            }}
          >
            {tempoLabel} AGENDA FEED
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "980px" }}>
          <div
            style={{
              fontSize: "54px",
              fontWeight: 800,
              lineHeight: 1.14,
              letterSpacing: "-0.03em",
              color: "#FFFFFF",
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: "24px", lineHeight: 1.4, color: "#CBD5E1" }}>
            {subtitle}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          {["Top 3 National Agendas", "Verified Press Sources", "Open Civic Debate"].map(
            (pill) => (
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
            )
          )}
        </div>
      </div>
    ),
    size
  );
}
