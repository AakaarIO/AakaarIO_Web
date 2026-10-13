import './globals.css';

export const metadata = {
  title: 'Aakaar.io — Your entire startup, built in minutes',
  description:
    'Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.',
  // Favicon/tab icons come from Next's file-convention metadata instead of
  // an `icons` field here: app/favicon.ico, app/icon.png and
  // app/apple-icon.png are picked up automatically and get the correct
  // hashed URLs + sizes/type attributes computed from the files themselves.
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    // suppressHydrationWarning: the brand-palette generator (Divider.js →
    // BrandGenerator) writes --c-main/--c-dark/--c-light custom properties
    // straight onto document.documentElement.style after mount, so <html>
    // legitimately carries a client-only inline style the server never
    // rendered. This only silences the attribute diff on this one element —
    // it does not hide real mismatches in children.
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* Shared brand (public/brand): the one place that themes AakaarIO and
            its CRM; brand-sync applies a person's chosen accent colour. */}
        {/* eslint-disable-next-line @next/next/no-css-tags -- runtime stylesheet shared with the CRM, not a build asset */}
        <link rel="stylesheet" href="/brand/theme.css" />
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- must run before paint so there is no colour flash */}
        <script src="/brand/brand-sync.js" />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
