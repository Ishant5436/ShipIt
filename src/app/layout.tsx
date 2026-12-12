import type { Metadata, Viewport } from "next";
import { brandFonts } from "@/components/brand-fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShipIt - One shipment, one digital platform",
  description: "Shared shipment rooms for exporters, forwarders, customs brokers and transporters, with AI agents that keep work moving.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#e9dfcc" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${brandFonts} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
