import React from 'react';

// Services AakaarIO really connects to (see API-Server: sitehost/gitdeploy,
// deployer/dns_provider, billing/payments, and the Postgres + Docker stack).
// Plain names, not customer logos: none of these companies is a customer.
const INTEGRATIONS = ['GitHub', 'Cloudflare', 'PostgreSQL', 'Razorpay', 'Docker'];

const textSize = (isMobile) => (isMobile ? '0.875rem' : 'calc(0.875rem / var(--landing-zoom, 1))');

export default function TrustedLogos({ isMobile }) {
  return (
    <div style={{ width: '100%', textAlign: 'center', position: 'relative', zIndex: 10 }}>
      <p style={{ fontSize: textSize(isMobile), color: 'rgba(255,255,255,0.6)', margin: 0, marginBottom: isMobile ? 10 : 12 }}>
        Works with
      </p>
      <ul
        aria-label="Services AakaarIO works with"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: isMobile ? '8px 20px' : '8px 28px',
          maxWidth: 640,
          margin: '0 auto',
          padding: 0,
          listStyle: 'none',
        }}
      >
        {INTEGRATIONS.map((name) => (
          <li key={name} style={{ fontSize: textSize(isMobile), fontWeight: 500, color: 'rgba(255,255,255,0.78)' }}>
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}
