import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Aakaario — AI App Generator",
  description:
    "Generate production-ready full-stack applications from plain English. Built for India's 70M+ SMBs.",
  keywords: ["AI", "app generator", "SMB", "India", "no-code", "full-stack"],
  openGraph: {
    title: "Aakaario — Build apps with AI",
    description: "Type a description. Get a working app in 120 seconds.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.className} bg-[#050510] text-white antialiased`}>
        {children}
      </body>
    </html>
  );
}
