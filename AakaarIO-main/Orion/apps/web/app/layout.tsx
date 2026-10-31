import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import { Providers } from "@/providers";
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
  title: "AakaarIO CRM",
  description: "Customers, deals and app health for your AakaarIO projects.",
  icons: { icon: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/aakaario-mark.png` },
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
      </head>
      <Script src={`${BRAND_URL}/brand-sync.js`} strategy="beforeInteractive" />
      <body suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
