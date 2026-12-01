import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "globeTake — Live World Agendas & Civic Debate Across 174 Countries";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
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
          background: "linear-gradient(135deg, #0F172A 0%, #1D3557 58%, #1E4E79 100%)",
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
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "60px",
                height: "60px",
                borderRadius: "18px",
                background: "rgba(56, 189, 248, 0.16)",
                border: "2px solid rgba(56, 189, 248, 0.45)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="#F8FAFC" strokeWidth="1.8" />
                <ellipse cx="12" cy="12" rx="4" ry="9" stroke="#F8FAFC" strokeWidth="1.5" />
                <path d="M3.5 12H20.5" stroke="#F8FAFC" strokeWidth="1.5" />
                <circle cx="17.5" cy="6.5" r="2.2" fill="#38BDF8" />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "34px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                globeTake
              </span>
              <span style={{ fontSize: "16px", color: "#93C5FD", fontWeight: 600 }}>
                globetake.com
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 22px",
              borderRadius: "999px",
              background: "rgba(16, 185, 129, 0.16)",
              border: "1px solid rgba(52, 211, 153, 0.4)",
              color: "#6EE7B7",
              fontSize: "18px",
              fontWeight: 700,
            }}
          >
            LIVE GLOBAL PULSE
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div
            style={{
              fontSize: "56px",
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: "-0.03em",
              color: "#FFFFFF",
            }}
          >
            Live World Agendas &amp; Open Civic Debate Across 174 Countries
          </div>
          <div
            style={{
              fontSize: "24px",
              lineHeight: 1.4,
              color: "#CBD5E1",
            }}
          >
            Explore today&apos;s top 3 press agendas per nation on an interactive 3D globe in 70+ languages.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          {[
            "174 Countries",
            "Top 3 Verified Agendas",
            "70+ Languages",
            "AI-Moderated Discourse",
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
