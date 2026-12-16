import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { Providers } from "@/providers";
import { ACCENT_BOOT_SCRIPT } from "@/shared/lib/accent";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "ORION — Ask more from CRM",
  description: "ORION, the CRM for your AakaarIO projects: customers, deals and app health.",
  // tab icons: app/icon.png and app/apple-icon.png (the ORION mark)
};

// AakaarIO's shared brand (served by AakaarIO on the same domain): one file
// themes both apps, and brand-sync applies the accent a person picked in
// AakaarIO's Settings. Without AakaarIO (standalone dev) these 404 harmlessly
// and globals.css falls back to the built-in values.
const BRAND_URL = (process.env.NEXT_PUBLIC_BRAND_URL ?? "/brand").replace(/\/$/, "");

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href={`${BRAND_URL}/theme.css`} />
        {/* The saved accent, painted before the first frame (no orange flash). */}
        <script dangerouslySetInnerHTML={{ __html: ACCENT_BOOT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
        {/* beforeInteractive scripts belong inside <body> of the root layout; Next hoists them. */}
        <Script src={`${BRAND_URL}/brand-sync.js`} strategy="beforeInteractive" />
      </body>
    </html>
  );
}
