import React, { useRef, useLayoutEffect } from 'react';
import { FEATURES, MARQUEE_ITEMS, MARQUEE_ITEMS_2 } from '@/lib/data';
import { useInView } from '@/hooks/useInView';
import { RippleBtn } from '../ui/Button';
import { Marquee } from '../ui/TextOverlays.js';
import PromptForm from '../forms/PromptForm';
import ThemeForm from '../forms/ThemeForm';
import LaunchSimulator from '../simulators/LaunchSimulator';

function Reveal({ children, delay, from, style }) {
  const d = delay || 0;
  const f = from || 'bottom';
  const s = style || {};
  const [ref, inView] = useInView(0.06);
  const tx = f === 'left' ? `translateX(${inView ? 0 : -50}px)` : f === 'right' ? `translateX(${inView ? 0 : 50}px)` : f === 'scale' ? `scale(${inView ? 1 : 0.9})` : `translateY(${inView ? 0 : 50}px)`;
  return (
    <div ref={ref} style={{ ...s, opacity: inView ? 1 : 0, transform: tx, transition: `opacity 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s, transform 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s` }}>
      {children}
    </div>
  );
}

function SplitReveal({ text, className, style, delay, tag, highlight = [] }) {
  const s = style || {};
  const d = delay || 0;
  const Tag = tag || 'h2';
  const [ref, inView] = useInView(0.1);
  const words = String(text || '').split(' ');
  return (
    <Tag ref={ref} style={{ ...s, overflow: 'hidden', display: 'flex', flexWrap: 'wrap', gap: '0 0.26em' }}>
      {words.map((word, wi) => {
        const clean = word.replace(/[^a-zA-Z0-9]/g, '');
        const isHighlighted = highlight.includes(word) || highlight.includes(clean);
        return (
          <span key={wi} style={{ display: 'inline-block', overflow: 'hidden' }}>
            <span className={className} style={{ display: 'inline-block', opacity: inView ? 1 : 0, transform: inView ? 'translateY(0)' : 'translateY(115%)', transition: `opacity 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s, transform 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s`, color: isHighlighted ? 'var(--c-main)' : 'inherit' }}>
              {word}
            </span>
          </span>
        );
      })}
    </Tag>
  );
}

const Features = ({ isMobile, isTablet, activeFeature, setActiveFeature, setModalOpen }) => {
  const featureTabs = [
    { label: 'Generate', icon: '/assets/generate.svg' },
    { label: 'Customize', icon: '/assets/customize-gray.svg' },
    { label: 'Launch', icon: '/assets/launch-gray.svg' },
  ];

  // Sliding pill indicator: one shared element that glides to whichever tab
  // is active, rather than each button independently swapping its own
  // background (which just cross-fades in place — no actual motion between
  // tabs). Measured against the real button widths since "Generate",
  // "Customize" and "Launch" aren't the same length.
  const tabsWrapRef = useRef(null);
  const tabRefs = useRef([]);
  const pillRef = useRef(null);

  useLayoutEffect(() => {
    const wrap = tabsWrapRef.current;
    const btn = tabRefs.current[activeFeature];
    const pill = pillRef.current;
    if (!wrap || !btn || !pill) return;
    // Layout pixels (offsetLeft / offsetWidth), not getBoundingClientRect():
    // the landing page is CSS-zoomed, and screen pixels would be scaled twice.
    pill.style.transform = `translateX(${btn.offsetLeft}px)`;
    pill.style.width = `${btn.offsetWidth}px`;
  }, [activeFeature, isMobile]);

  const getPreview = (tabLabel) => {
    switch (tabLabel) {
      case 'Generate':
        return <PromptForm />;
      case 'Customize':
        return <ThemeForm />;
      case 'Launch':
        return <LaunchSimulator />;
      default:
        return null;
    }
  };

  return (
    <>
      <div style={{ background: '#09090b' }}>
        <Marquee items={MARQUEE_ITEMS} />
        <Marquee items={MARQUEE_ITEMS_2} reverse={true} />
      </div>
      <section style={{ background: 'var(--hero-bg)', padding: isMobile ? '26px 16px 64px' : '40px 20px 88px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ maxWidth: 1060, margin: '0 auto', position: 'relative', zIndex: 2 }}>
          <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 20 : 28 }}>
            <p style={{ color: 'var(--c-main)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, letterSpacing: '0', marginBottom: 10 }}>FULL STACK. ZERO ASSEMBLY</p>
            <h3 style={{ fontSize: isMobile ? 'clamp(26px,calc(8 * var(--zvw)),36px)' : 'clamp(36px,calc(5 * var(--zvw)),48px)', fontWeight: 200, color: '#fff', lineHeight: 1.15, letterSpacing: '-0.03em' }}>Stop duct-taping your tools</h3>
          </Reveal>
          <Reveal delay={0.1} style={{ display: 'flex', justifyContent: 'center', marginBottom: isMobile ? 28 : 36 }}>
            <div ref={tabsWrapRef} className="tab-switcher-glass" style={{ position: 'relative', display: 'inline-flex', borderRadius: 999, padding: 6, gap: 4 }}>
              {/* The one element that actually moves — glides under whichever
                  button is active. Starts at width 0 (invisible) until the
                  layout effect above measures the initial active tab and
                  positions it, so there's no flash at the wrong spot. */}
              <div
                ref={pillRef}
                aria-hidden="true"
                className="tab-pill-active"
                style={{
                  position: 'absolute',
                  top: 6,
                  bottom: 6,
                  left: 0,
                  width: 0,
                  borderRadius: 999,
                  transition: 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), width 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
                  pointerEvents: 'none',
                  zIndex: 0,
                }}
              />
              {FEATURES.map((f, i) => {
                const isActive = activeFeature === i;
                const iconFilter = isActive
                  ? 'brightness(0) invert(1)'
                  : 'brightness(0) saturate(100%) invert(47%) sepia(4%) saturate(124%) hue-rotate(314deg) brightness(96%) contrast(88%)';

                return (
                  <button
                    key={i}
                    ref={(el) => { tabRefs.current[i] = el; }}
                    onClick={() => setActiveFeature(i)}
                    className={isActive ? '' : 'tab-pill-inactive'}
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      padding: isMobile ? '10px 16px' : '12px 28px',
                      borderRadius: 999,
                      fontSize: "calc(0.875rem / var(--landing-zoom, 1))",
                      fontWeight: 400,
                      color: isActive ? '#fff' : 'rgba(255,255,255,0.5)',
                      background: 'transparent',
                      border: 'none',
                      transition: 'color 0.3s ease',
                      cursor: 'pointer'
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <img
                        src={featureTabs[i].icon}
                        alt=""
                        aria-hidden="true"
                        style={{
                          width: i === 1 ? 18 : i === 2 ? 14 : 18,
                          height: i === 1 ? 18 : i === 2 ? 17 : 18,
                          display: 'block',
                          filter: iconFilter,
                          transition: 'filter 0.4s cubic-bezier(0.22, 1, 0.36, 1)'
                        }}
                      />
                      <span>{f.tabLabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Reveal>
          {/* minmax(0, ...) rather than bare 1fr/1.2fr — a grid track's
              implicit min-width is "auto" (its content's own min-content
              width), so a wide child (like the preview card's title bar)
              can force the TRACK itself wider than its fr share, growing
              the whole grid past maxWidth. minmax(0, …) is what makes the
              column actually respect its share and let content shrink or
              scroll internally instead. */}
          <div style={{ display: 'grid', gridTemplateColumns: isMobile || isTablet ? '1fr' : 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: isMobile ? 40 : 80, alignItems: 'center' }}>
            <Reveal delay={0.08} from="left">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--c-main)', fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 400, marginBottom: 12, letterSpacing: '0em' }}>
                <span>✦</span><span>{FEATURES[activeFeature].tag}</span>
              </div>
              <h3 style={{ fontSize: isMobile ? 'clamp(36px,calc(8 * var(--zvw)),46px)' : 'clamp(44px,calc(4 * var(--zvw)),54px)', fontWeight: 400, color: '#fff', lineHeight: 1.02, marginBottom: 14, letterSpacing: '-0.01em' }}>{FEATURES[activeFeature].title} your business</h3>
              <h6 style={{ color: 'rgba(255,255,255, 0.8)', fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", lineHeight: 1.5, marginBottom: 24, fontWeight: 50 }}>{FEATURES[activeFeature].desc}</h6>
              <RippleBtn className="cta-btn cta-btn--glass" style={{ padding: '16px 36px', borderRadius: 999, fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, marginBottom: 24 }} onClick={() => setModalOpen(true)}>Try It For Free →</RippleBtn>

              {/* Kept on one row rather than wrapping — nowrap + whiteSpace:
                  nowrap on each label below. On very narrow phones the row
                  can exceed the column width, so it scrolls horizontally
                  instead of breaking onto a second line or overflowing the
                  page. */}
              <div style={{ display: 'flex', gap: isMobile ? 10 : 20, flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: isMobile ? 4 : 0 }}>
                {[
                  {
                    label: 'Real Code', sub: 'Export anytime',
                    icon: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4L2 12l6 8M16 4l6 8-6 8" /></svg>),
                  },
                  {
                    label: 'No Lock-in', sub: 'Your code, always',
                    icon: (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 018 0v3" /></svg>),
                  },
                  {
                    label: 'Production Ready', sub: 'Deploy in one click',
                    icon: (<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L3 14h7l-1 8 11-14h-7l0-6z" /></svg>),
                  },
                ].map((b) => (
                  <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 10, minWidth: 0, flex: '0 1 auto' }}>
                    <div className="feature-badge-icon" style={{ width: isMobile ? 28 : 34, height: isMobile ? 28 : 34, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'rgba(255,255,255,0.8)' }}>{b.icon}</div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: isMobile ? "calc(0.75rem / var(--landing-zoom, 1))" : "calc(0.78125rem / var(--landing-zoom, 1))", color: '#fff', fontWeight: 500, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{b.label}</div>
                      <div style={{ fontSize: isMobile ? "calc(0.75rem / var(--landing-zoom, 1))" : "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.4)', lineHeight: 1.3, whiteSpace: 'nowrap' }}>{b.sub}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Reveal>
            <Reveal delay={0.2} from="right"><div className="float-anim">{getPreview(FEATURES[activeFeature].tabLabel)}</div></Reveal>
          </div>
        </div>
        {/* Shrunk from 200px to 120px, and its own flat fill area (below the
            wave) recoloured from #f7f3f1 to #fbfbfa so it's the SAME colour
            as Capabilities' own section background — before, those two
            near-white tones met at a faint but visible seam partway through
            what looked like one continuous gap. Matching them makes this
            curve's fill and the section below it read as one surface. */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: -2, pointerEvents: 'none' }}>
          <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: 80 }}>
            <defs>
              <linearGradient id="curveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--c-main)" stopOpacity="0.6" />
                <stop offset="50%" stopColor="var(--c-main)" stopOpacity="1" />
                <stop offset="100%" stopColor="var(--c-main)" stopOpacity="0.6" />
              </linearGradient>
            </defs>
            <path d="M0,0 Q600,260 1200,0 L1200,300 L0,300 Z" fill="#fbfbfa" />
            <path d="M0,0 Q600,260 1200,0" stroke="url(#curveGradient)" strokeWidth="14" fill="none" strokeLinecap="round" />
          </svg>
        </div>
      </section>
    </>
  );
};

export default Features;