import './globals.css';
import BootSkeleton from '@/components/common/BootSkeleton';
import NavSkeleton from '@/components/common/NavSkeleton';
import SessionGuard from '@/components/common/SessionGuard';
import KeyboardAware from '@/components/common/KeyboardAware';
import KitHost from '@/components/kit/KitHost';

const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Syne:wght@400;500;600;700;800' +
  '&family=Sora:wght@300;400;500;600;700&family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap';

export const metadata = {
  title: 'AakaarIO — Your entire startup, built in minutes',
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
  // the layout viewport shrinks when the on-screen keyboard opens, so dvh
  // layouts and fixed bars stay above it (Chrome/Android; iOS uses --keyboard-inset)
  interactiveWidget: 'resizes-content',
  viewportFit: 'cover',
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
        {/* One request for every family, found as soon as the HTML arrives (not
            chained behind globals.css). display=swap: text shows immediately. */}
        <link rel="stylesheet" href={FONTS_URL} />
        {/* The brand palette shared with the CRM (/crm loads the same file). */}
        <link rel="stylesheet" href="/brand/theme.css" />
      </head>
      <body suppressHydrationWarning>
        {/* the dotted-grid skeleton on every full load / reload, gone once the page is ready */}
        <BootSkeleton />
        {/* ...and while switching pages (not app/loading.js — see NavSkeleton) */}
        <NavSkeleton />
        {/* a token the server no longer accepts → sign in again (not a stuck page) */}
        <SessionGuard />
        {/* keeps the on-screen keyboard from covering inputs (sets --keyboard-inset) */}
        <KeyboardAware />
        {children}
        {/* confirm dialog, toasts, Ctrl/Cmd+K palette, first sign-in questions */}
        <KitHost />
      </body>
    </html>
  );
}
