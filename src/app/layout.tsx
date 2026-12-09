import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hearth Meadow · Organic Isometric Farm",
  description:
    "A cozy hand-inked 2D-in-3D isometric farm simulation with living seasons, artisan workshops, grazing herds, offline crop growth, and neighbor visits.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Hearth Meadow",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#d8c69e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased overflow-hidden select-none">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
