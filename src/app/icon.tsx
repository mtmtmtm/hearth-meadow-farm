import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Simple meadow mark used as the favicon / app icon. */
export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#d8c69e",
          borderRadius: 14,
          color: "#4f7a3a",
          fontSize: 42,
          fontWeight: 700,
          fontFamily: "Georgia, serif",
        }}
      >
        H
      </div>
    ),
    { ...size }
  );
}
