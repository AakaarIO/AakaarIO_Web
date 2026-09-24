import './globals.css';

export const metadata = {
  title: 'Aakaar.io — Your entire startup, built in minutes',
  description:
    'Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.',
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
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
