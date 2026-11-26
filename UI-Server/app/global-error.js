'use client';

// Last-resort screen when the root layout itself fails. It renders its own
// document, so global styles aren't loaded: styles are inline.

const btn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 40, padding: '0 18px',
  borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer', textDecoration: 'none',
};

export default function GlobalError({ error, retry, reset }) {
  const tryAgain = retry || reset;
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#000', color: '#fff', fontFamily: 'Inter, system-ui, sans-serif' }}>
        <title>Something went wrong — AakaarIO</title>
        <div style={{ maxWidth: 440, textAlign: 'center' }}>
          <p style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.08em', color: '#ff6b00', margin: 0 }}>Something went wrong</p>
          <h1 style={{ fontSize: 28, margin: '10px 0 0' }}>AakaarIO couldn’t load</h1>
          <p style={{ fontSize: 14, lineHeight: 1.6, color: 'rgba(255,255,255,0.66)', margin: '10px 0 0' }}>
            It’s on our side. Try again in a moment.{error?.digest ? ` Reference: ${error.digest}` : ''}
          </p>
          <div style={{ marginTop: 22, display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button type="button" onClick={() => tryAgain?.()} style={{ ...btn, background: '#ff6b00', color: '#000', border: 0 }}>Try again</button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ ...btn, border: '1px solid rgba(255,255,255,0.2)', color: '#fff' }}>Home page</a>
          </div>
        </div>
      </body>
    </html>
  );
}
