import { ImageResponse } from "next/og";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const runtime = "edge";
export const alt = `${SITE_NAME} — cozy isometric farm game`;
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
          padding: "64px 72px",
          background: "linear-gradient(145deg, #f4e7c8 0%, #d8c69e 42%, #8faf6e 100%)",
          color: "#3a2f22",
          fontFamily: "Georgia, 'Times New Roman', serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            fontSize: 28,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: "#5f4a32",
          }}
        >
          Organic Isometric Farm
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 84, lineHeight: 1.05, fontWeight: 700 }}>{SITE_NAME}</div>
          <div
            style={{
              maxWidth: 900,
              fontSize: 32,
              lineHeight: 1.35,
              color: "#4d3d2b",
            }}
          >
            {SITE_DESCRIPTION}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#5f4a32" }}>
          hearth-meadow-farm.vercel.app
        </div>
      </div>
    ),
    { ...size }
  );
}
