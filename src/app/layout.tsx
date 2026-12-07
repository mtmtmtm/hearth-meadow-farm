import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hearth Meadow · Organic Isometric Farm",
  description:
    "A cozy hand-inked 2D-in-3D isometric farm simulation with living weather, grazing herds, closed-fence pastures, offline crop growth, and neighbor visits.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased overflow-hidden select-none">{children}</body>
    </html>
  );
}
