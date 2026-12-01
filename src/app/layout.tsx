import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { brand } from "@/lib/brand";

const initializeTheme = `(function(){try{var s=localStorage.getItem('pos_theme');var p=window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='dark'||(!s&&p);document.documentElement.classList.toggle('dark',d);document.documentElement.classList.toggle('light',!d)}catch(e){}})();`;
export const metadata: Metadata = {
  metadataBase: process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined,
  title: { default: "ZYRO | " + brand.tagline, template: "%s | ZYRO" },
  applicationName: brand.name, description: brand.description,
  openGraph: { type: "website", siteName: brand.name, title: "ZYRO | " + brand.tagline, description: brand.description },
  icons: { icon: { url: "/icon.svg", type: "image/svg+xml" }, apple: "/brand/icon-180.png" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head><Script id="zyro-theme" strategy="beforeInteractive">{initializeTheme}</Script></head>
    <body suppressHydrationWarning>{children}</body>
  </html>;
}
