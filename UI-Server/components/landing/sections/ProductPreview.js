import React from 'react';
import { Reveal } from '../ui/Reveal';

const SIDEBAR_MAIN = [
  { label: 'Home', active: true, icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></svg>
  ) },
  { label: 'Projects', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18" /></svg>
  ) },
  { label: 'Templates', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
  ) },
  { label: 'Deployments', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7l9-5z" /><path d="M12 12v10M3 7l9 5 9-5" /></svg>
  ) },
  { label: 'Integrations', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="12" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.6 10.6L15.4 7M8.6 13.4l6.8 3.6" /></svg>
  ) },
];

const SIDEBAR_WORKSPACE = [
  { label: 'Settings', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9.6a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" /></svg>
  ) },
  { label: 'Help & Support', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 015 .3c0 1.7-2.5 1.9-2.5 3.7" /><path d="M12 17h.01" /></svg>
  ) },
];

const WORKFLOW_STEPS = [
  {
    title: 'Describe',
    desc: 'Tell us what you want to build',
    icon: (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.5 8.5 0 01-8.5 8.5c-1.3 0-2.5-.28-3.6-.8L3 21l1.8-5.4A8.44 8.44 0 013 11.5 8.5 8.5 0 1121 11.5z" /></svg>),
  },
  {
    title: 'AI Designs & Builds',
    desc: 'We create your full-stack application',
    icon: (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4L2 12l6 8M16 4l6 8-6 8" /></svg>),
  },
  {
    title: 'Review & Customize',
    desc: 'Iterate with AI in real-time',
    icon: (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 21v-6M4 10V3M12 21v-9M12 8V3M20 21v-4M20 13V3" /><path d="M1 15h6M9 8h6M17 13h6" /></svg>),
  },
  {
    title: 'Deploy',
    desc: 'Launch to the world in one click',
    icon: (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l7 4v6c0 5-3.4 8.5-7 10-3.6-1.5-7-5-7-10V6l7-4z" /><path d="M12 8v5M9.5 10.5L12 13l2.5-2.5" /></svg>),
  },
];

export default function ProductPreview({ isMobile, isTablet }) {
  return (
    <section
      style={{
        position: 'relative',
        zIndex: 5,
        width: '100%',
        padding: isMobile ? '0 16px 80px' : '0 32px 120px',
        marginTop: isMobile ? 32 : 'calc(48px / var(--landing-zoom, 1))',
        boxSizing: 'border-box',
      }}
    >
      <Reveal delay={0} style={{ maxWidth: 1180, margin: '0 auto' }}>
        <div
          className="product-preview-card"
          style={{
            borderRadius: isMobile ? 18 : 28,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
          }}
        >
          {/* Sidebar — hidden on mobile to keep the card contained */}
          {!isMobile && (
            <div style={{ width: 220, flexShrink: 0, borderRight: '1px solid rgba(255,255,255,0.08)', padding: '20px 14px', display: isTablet ? 'none' : 'flex', flexDirection: 'column', gap: 24 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px' }}>
                <span style={{ color: 'var(--hero-orange)', fontWeight: 800, fontSize: "calc(0.9375rem / var(--landing-zoom, 1))" }}>A</span>
                <span style={{ fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'var(--hero-text)' }}>aakaar<span style={{ color: 'var(--hero-orange)' }}>IO</span></span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {SIDEBAR_MAIN.map((item) => (
                  <div key={item.label} className={`pp-sidebar-item${item.active ? ' active' : ''}`} style={{ padding: '9px 10px', fontSize: "calc(0.8125rem / var(--landing-zoom, 1))" }}>
                    {item.icon}
                    {item.label}
                  </div>
                ))}
              </div>

              <div>
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'var(--hero-text-muted)', padding: '0 10px', marginBottom: 8 }}>Workspace</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {SIDEBAR_WORKSPACE.map((item) => (
                    <div key={item.label} className="pp-sidebar-item" style={{ padding: '9px 10px', fontSize: "calc(0.8125rem / var(--landing-zoom, 1))" }}>
                      {item.icon}
                      {item.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Main panel */}
          <div style={{ flex: 1, minWidth: 0, padding: isMobile ? '20px 18px' : '24px 28px' }}>
            {/* Top bar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: isMobile ? 18 : 26, flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'var(--hero-text-muted)', marginBottom: 4 }}>Welcome back,</div>
                <div style={{ fontSize: isMobile ? '1.0625rem' : 'calc(1.1875rem / var(--landing-zoom, 1))', fontWeight: 600, color: 'var(--hero-text)' }}>
                  Let&rsquo;s build something amazing.
                </div>
              </div>
              {!isMobile && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'var(--hero-text-muted)', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: '7px 12px' }}>
                    Search projects...
                  </div>
                  <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'rgba(var(--c-main-rgb), 0.15)', border: '1px solid rgba(var(--c-main-rgb), 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: 'var(--hero-orange-light)' }}>P</div>
                </div>
              )}
            </div>

            {/* Workflow cards */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: isMobile ? 10 : 14, marginBottom: isMobile ? 18 : 26 }}>
              {WORKFLOW_STEPS.map((step) => (
                <div key={step.title} className="pp-workflow-card" style={{ borderRadius: 14, padding: isMobile ? '14px 12px' : '16px 16px' }}>
                  <div style={{ color: 'var(--hero-orange-light)', marginBottom: 10 }}>{step.icon}</div>
                  <div style={{ fontSize: isMobile ? "calc(0.78125rem / var(--landing-zoom, 1))" : "calc(0.84375rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'var(--hero-text)', marginBottom: 4 }}>{step.title}</div>
                  {!isMobile && <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'var(--hero-text-muted)', lineHeight: 1.4 }}>{step.desc}</div>}
                </div>
              ))}
            </div>

            {/* Live preview panel */}
            <div style={{ background: 'var(--hero-surface-2)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 16, padding: isMobile ? '14px 16px' : '18px 22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 18 }}>
                  <span className="pp-tab active" style={{ fontSize: "calc(0.78125rem / var(--landing-zoom, 1))" }}>Preview</span>
                  <span className="pp-tab" style={{ fontSize: "calc(0.78125rem / var(--landing-zoom, 1))" }}>Code</span>
                  <span className="pp-tab" style={{ fontSize: "calc(0.78125rem / var(--landing-zoom, 1))" }}>Deploy</span>
                </div>
                <span className="pp-live-badge" style={{ padding: '4px 10px', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600 }}>
                  <span className="pp-live-dot" />
                  Live
                </span>
              </div>
              <div style={{ fontSize: isMobile ? '0.9375rem' : 'calc(1.0625rem / var(--landing-zoom, 1))', fontWeight: 600, color: 'var(--hero-text)', lineHeight: 1.35 }}>
                From idea to live application.<br />
                Faster than ever.
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
