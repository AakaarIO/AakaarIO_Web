import React from 'react';

// Simplified generic wordmarks/icons, muted per the design brief — these are
// not the official brand SVGs (no license to ship those), just tasteful
// icon+text pairings that read the same way in a "trusted by" row.
const LOGOS = [
  {
    name: 'Google',
    icon: (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M21.6 12.23c0-.75-.07-1.47-.19-2.16H12v4.1h5.4a4.62 4.62 0 01-2 3.03v2.5h3.23c1.9-1.75 2.97-4.32 2.97-7.47z" fill="currentColor" opacity="0.9" />
        <path d="M12 22c2.7 0 4.97-.9 6.63-2.4l-3.24-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.8-1.76-5.6-4.12H3.05v2.58A10 10 0 0012 22z" fill="currentColor" opacity="0.7" />
        <path d="M6.4 13.94a5.99 5.99 0 010-3.88V7.48H3.05a10 10 0 000 9.04l3.35-2.58z" fill="currentColor" opacity="0.55" />
        <path d="M12 6.02c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.96 9.96 0 0012 2a10 10 0 00-8.95 5.48l3.35 2.58c.8-2.36 3-4.04 5.6-4.04z" fill="currentColor" opacity="0.4" />
      </svg>
    ),
  },
  {
    name: 'Microsoft',
    icon: (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <rect x="1" y="1" width="10" height="10" opacity="0.85" />
        <rect x="13" y="1" width="10" height="10" opacity="0.65" />
        <rect x="1" y="13" width="10" height="10" opacity="0.65" />
        <rect x="13" y="13" width="10" height="10" opacity="0.45" />
      </svg>
    ),
  },
  {
    name: 'aws',
    icon: null,
    text: 'aws',
    textStyle: { fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', fontStyle: 'italic' },
  },
  {
    name: 'Vercel',
    icon: (
      <svg width="11" height="10" viewBox="0 0 24 22" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 0L24 21.5H0L12 0Z" />
      </svg>
    ),
  },
  {
    name: 'Supabase',
    icon: (
      <svg width="11" height="13" viewBox="0 0 24 26" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M13.2 25.3c-.6.75-1.8.34-1.83-.63l-.3-9.53H2.4c-1.6 0-2.5-1.84-1.5-3.1L11.4.7c.6-.75 1.8-.33 1.83.64l.3 9.53h8.67c1.6 0 2.5 1.84 1.5 3.1L13.2 25.3z" />
      </svg>
    ),
  },
  {
    name: 'Neon',
    icon: (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" xmlns="http://www.w3.org/2000/svg">
        <rect x="2" y="2" width="20" height="20" rx="4" />
        <path d="M8 17V7l8 10V7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

export default function TrustedLogos({ isMobile }) {
  return (
    <div className="hero-focus-fade" style={{ width: '100%', textAlign: 'center', position: 'relative', zIndex: 10 }}>
      {/* Soft scrim: the logo row sits over the earth's city lights, which
          washed the marks out. This lifts contrast without reading as a
          visible panel. */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '50%',
          top: '-14%',
          transform: 'translateX(-50%)',
          width: 'min(1100px, 96%)',
          height: '128%',
          background: 'radial-gradient(ellipse 60% 52% at 50% 50%, rgba(3,6,11,0.72) 0%, rgba(3,6,11,0.42) 55%, transparent 100%)',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      />
      <p style={{
        fontSize: 9.5,
        letterSpacing: '0.2em',
        textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.58)',
        marginBottom: isMobile ? 14 : 18,
        fontWeight: 600,
        textShadow: '0 1px 10px rgba(0,0,0,0.9), 0 0 3px rgba(0,0,0,0.8)',
      }}>
        Trusted by builders worldwide
      </p>
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: isMobile ? '14px 22px' : '15px 36px',
        maxWidth: 620,
        margin: '0 auto',
      }}>
        {LOGOS.map((logo) => (
          <span key={logo.name} className="trusted-logo" style={{ fontSize: isMobile ? 11.5 : 12.5, fontWeight: 500 }}>
            {logo.icon}
            <span style={logo.textStyle}>{logo.text || logo.name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
