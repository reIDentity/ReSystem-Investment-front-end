import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SHARE_DESCRIPTION, SITE_ORIGIN, shareOpenGraph, shareTwitter } from "@/lib/share-metadata";
import "./fonts/fallbacks.css";
import "../styles/base.css";
import "../styles/chrome.css";
import "../styles/hero.css";
import "../styles/sections.css";

const grotesk = localFont({ src: "./fonts/Space-Grotesk-latin.woff2", weight: "500", style: "normal", variable: "--font-display", display: "swap", adjustFontFallback: false, fallback: ["Space Grotesk Fallback"] });
const geist = localFont({ src: "./fonts/Geist-latin.woff2", weight: "400 500", style: "normal", variable: "--font-text", display: "swap", adjustFontFallback: false, fallback: ["Geist Fallback"] });

// Canonical and og:url belong to each page: set here, every child would inherit the home URL.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "reSystem Investment — Own a share of the products that earn real revenue",
  description: SHARE_DESCRIPTION,
  openGraph: shareOpenGraph,
  twitter: shareTwitter,
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0091ff" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${grotesk.variable} ${geist.variable}`}>
      <body>{children}</body>
    </html>
  );
}
