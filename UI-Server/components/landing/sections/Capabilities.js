'use client';

import React, { useState } from 'react';
import { CAPABILITIES } from '@/lib/data';
import { useInView } from '@/hooks/useInView';

// ─── "Under the hood" capability marquee ───────────────────────────────────
//
// Continuous left-to-right auto-scroll (marqueeScroll in globals.css, the
// same technique used by the trusted-by logo rows), with a hover-expand on
// each card:
//
//   - Hovering a card pauses the scroll, scales it up, lifts it, and grows
//     its own height to reveal supporting bullets + a link.
//   - Every OTHER visible card dims and blurs slightly.
//
// This is driven by plain CSS transitions off React state, not GSAP. GSAP
// was tried first and the hover reliably failed to animate across two
// separate attempts with no reproducible cause found by static review —
// most likely a box-shadow layer-count mismatch fighting GSAP's string
// interpolation, or a ref-callback timing issue from the inline ref
// function, but without a browser to actually watch it run, guessing a
// third GSAP fix risked the same outcome again. Plain CSS transitions have
// none of GSAP's moving parts here: the browser interpolates directly
// between two known computed-style states, so there's no imperative timing
// to get wrong.
//
// Card height: cards are normal flex items (not position:absolute) inside a
// flex row with alignItems: 'flex-start', so one card growing taller never
// stretches or shifts its neighbours — flexbox only reflows along the main
// axis based on flex-grow/shrink, never in response to a sibling's height.
// The wrapper reserves the full expanded height up front (rather than
// starting small and trying to overflow into extra space), which sidesteps
// a subtler issue: overflow-x: hidden — required to hide the marquee's
// horizontal bleed — forces the OTHER axis's computed overflow to 'auto'
// the moment it isn't 'visible' too, per the CSS overflow spec. Reserving
// the space up front means content never actually needs to exceed the box,
// so that computed 'auto' never has anything to clip.
const CARD_ICONS = {
  Lightning: '/assets/capability-lightning.svg',
  Database: '/assets/capability-database.svg',
  Palette: '/assets/capability-palette.svg',
  Chart: '/assets/capability-chart.svg',
  Search: '/assets/capability-search.svg',
  Data: '/assets/capability-data.svg',
};

const BULLETS = {
  'All-In-One Platform': ['No plugins to manage', 'One dashboard, one bill', 'Website, forms & database together'],
  'Ready-To-Use Database': ['Auto-provisioned per project', 'Collect leads & orders instantly', 'No schema setup required'],
  'Custom Branding': ['AI-matched fonts & colors', 'Consistent across every page', 'Change your look anytime'],
  'Free Analytics': ['Visitor counts, no cookie banner', 'Built in, not bolted on', 'See what is actually converting'],
  'Fast & SEO Friendly': ['Sub-second load times', 'Meta tags generated for you', 'Mobile-first by default'],
  'You Own Your Data': ['Export anytime, no lock-in', 'Standard formats, real code', 'Cancel without losing anything'],
};

const CARD_W = { desktop: 300, mobile: 250 };
const BASE_H = { desktop: 296, mobile: 264 };
const EXPAND_EXTRA = { desktop: 130, mobile: 122 };

// GSAP's power3.out, approximated as a cubic-bezier — the same curve used
// throughout this page's other hand-authored transitions, so this reads as
// the same "premium" easing even without GSAP driving it.
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CARD_TRANSITION = `height 0.5s ${EASE}, transform 0.5s ${EASE}, box-shadow 0.5s ${EASE}, opacity 0.4s ease, filter 0.4s ease`;

function Reveal({ children, delay, style }) {
  const [ref, inView] = useInView(0.08);
  const d = delay || 0;
  return (
    <div ref={ref} style={{ ...style, opacity: inView ? 1 : 0, transform: inView ? 'translateY(0)' : 'translateY(36px)', transition: `opacity 1s cubic-bezier(0.16,1,0.3,1) ${d}s, transform 1s cubic-bezier(0.16,1,0.3,1) ${d}s` }}>
      {children}
    </div>
  );
}

const Capabilities = ({ isMobile }) => {
  const [hoveredKey, setHoveredKey] = useState(null);
  const baseH = isMobile ? BASE_H.mobile : BASE_H.desktop;
  const expandH = baseH + (isMobile ? EXPAND_EXTRA.mobile : EXPAND_EXTRA.desktop);
  const cardW = isMobile ? CARD_W.mobile : CARD_W.desktop;

  const items = CAPABILITIES.concat(CAPABILITIES); // doubled for the seamless loop

  // No isMobile gate here on purpose. isMobile is a width breakpoint
  // (window.innerWidth < 640) meant for responsive LAYOUT sizing, not a
  // touch-capability check — and a desktop browser at any zoom level above
  // ~150% can have an effective width under 640px while still very much
  // having a mouse. Gating hover behind it meant hover silently did nothing
  // for exactly that case: a normal desktop user, just zoomed in, where
  // isMobile evaluates true despite a real cursor being what's driving the
  // events. mouseenter/mouseleave don't fire on touch devices in the first
  // place, so there was never a need to gate them.
  const handleEnter = (key) => setHoveredKey(key);
  const handleLeave = () => setHoveredKey(null);
  const handleTap = (key) => { if (isMobile) setHoveredKey((prev) => (prev === key ? null : key)); };

  const isPaused = hoveredKey !== null;

  return (
    <section style={{ background: '#fbfbfa', padding: isMobile ? '18px 0 24px' : '16px 0 28px' }}>
      <div style={{ width: '100%', margin: '0 auto' }}>
        <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 34 : 48, padding: isMobile ? '0 16px' : '0 24px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: '1px solid rgba(0,0,0,0.1)', borderRadius: 999, padding: '6px 16px', marginBottom: 22 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)', flexShrink: 0 }} />
            <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'rgba(0,0,0,0.5)' }}>Under the hood</span>
          </div>
          <h2 style={{ fontSize: isMobile ? 'clamp(30px,calc(8 * var(--zvw)),38px)' : 'clamp(42px,calc(4.6 * var(--zvw)),56px)', fontWeight: 800, letterSpacing: '-0.035em', color: '#121212', margin: '0 0 16px' }}>
            One platform. <span style={{ color: 'var(--c-main)' }}>Zero headaches.</span>
          </h2>
          <p style={{ color: 'rgba(0,0,0,0.55)', fontSize: isMobile ? "calc(0.875rem / var(--landing-zoom, 1))" : 16, lineHeight: 1.55, maxWidth: 620, margin: '0 auto' }}>
            We built Aakaario so you don&apos;t have to hire expensive developers or pay for multiple monthly subscriptions.
          </p>
        </Reveal>

        <Reveal delay={0.1} style={{ width: '100%' }}>
          {/* clip-path instead of overflow:hidden for the horizontal clip.
              overflow-x:hidden forces overflow-y to a computed 'auto' the
              moment it isn't also 'visible' (CSS overflow spec), so hiding
              the marquee's horizontal bleed that way meant permanently
              reserving the full EXPANDED card height (~434px) just so a
              vertical scrollbar/clip never appeared — leaving ~140px of
              dead space below the cards at all times, hover or not. inset()
              clips independently per side: 0 left/right hides the marquee
              bleed exactly as before, while -200% top/bottom leaves height
              essentially unconstrained. The wrapper can now reserve only
              the RESTING card height, and a hovered card is simply allowed
              to overflow downward into space that was otherwise wasted. */}
          <div style={{ position: 'relative', width: '100%', clipPath: 'inset(-200% 0px -200% 0px)', height: baseH + 8 }}>
            <div
              // animation (shorthand) + animationPlayState (longhand) in the
              // same style object is exactly what React's dev-mode warning
              // flags: "can lead to styling bugs" — and that's very likely
              // what "hover not working" actually was. On every hover-driven
              // re-render, React reconciles the shorthand and the longhand
              // as competing writes to the same underlying property, and
              // which one wins isn't reliable. Splitting it into the
              // individual longhand properties React's own message
              // recommends removes the conflict entirely: each one is its
              // own property, nothing to reconcile against.
              style={{
                display: 'flex', alignItems: 'flex-start', gap: isMobile ? 20 : 24,
                width: 'max-content', padding: isMobile ? '4px 16px' : '4px 24px',
                animationName: 'marqueeScroll',
                animationDuration: `${isMobile ? 26 : 34}s`,
                animationTimingFunction: 'linear',
                animationIterationCount: 'infinite',
                animationPlayState: isPaused ? 'paused' : 'running',
              }}
            >
              {items.map((cap, i) => {
                const key = `${cap.title}-${i}`;
                const originalIdx = i % CAPABILITIES.length;
                const bullets = BULLETS[cap.title] || [];
                const isTarget = hoveredKey === key;
                const isDimmed = isPaused && !isTarget;

                return (
                  <article
                    key={key}
                    onMouseEnter={() => handleEnter(key)}
                    onMouseLeave={handleLeave}
                    onClick={() => handleTap(key)}
                    onFocus={() => handleEnter(key)}
                    onBlur={handleLeave}
                    tabIndex={0}
                    style={{
                      position: 'relative', flex: `0 0 ${cardW}px`, width: cardW,
                      height: isTarget ? expandH : baseH,
                      transform: isTarget ? 'translateY(-6px) scale(1.055)' : 'translateY(0) scale(1)',
                      transformOrigin: 'center top',
                      opacity: isDimmed ? 0.55 : 1,
                      filter: 'none',
                      zIndex: isTarget ? 20 : 1,
                      background: '#fff', border: '1px solid rgba(0,0,0,0.07)', borderRadius: 18,
                      padding: isMobile ? '22px 20px' : '26px 24px', boxSizing: 'border-box',
                      boxShadow: isTarget
                        ? '0 26px 60px rgba(0,0,0,0.14), 0 4px 14px rgba(var(--c-main-rgb), 0.10)'
                        : '0 1px 3px rgba(0,0,0,0.03)',
                      cursor: 'pointer',
                      outline: 'none', overflow: 'hidden',
                      transition: CARD_TRANSITION,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                      <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(var(--c-main-rgb), 0.10)', border: '1px solid rgba(var(--c-main-rgb), 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <img loading="lazy" decoding="async" src={CARD_ICONS[cap.icon] || CARD_ICONS.Lightning} alt="" aria-hidden="true" style={{ width: 22, height: 22, objectFit: 'contain', display: 'block' }} />
                      </div>
                      <span style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 500, color: 'rgba(0,0,0,0.3)', fontVariantNumeric: 'tabular-nums' }}>{String(originalIdx + 1).padStart(2, '0')}</span>
                    </div>

                    <h3 style={{ fontSize: isMobile ? 19 : 21, fontWeight: 700, color: '#121212', letterSpacing: '-0.02em', lineHeight: 1.2, margin: '18px 0 8px' }}>{cap.title}</h3>
                    <p style={{ fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", lineHeight: 1.5, color: 'rgba(0,0,0,0.52)', margin: 0 }}>{cap.desc}</p>

                    <div style={{
                      opacity: isTarget ? 1 : 0, marginTop: 16, paddingTop: 14, borderTop: '1px solid rgba(0,0,0,0.06)',
                      transition: `opacity 0.35s ease ${isTarget ? '0.12s' : '0s'}`,
                    }}>
                      <ul style={{ listStyle: 'none', margin: '0 0 12px', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {bullets.map((b) => (
                          <li key={b} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", color: 'rgba(0,0,0,0.6)', lineHeight: 1.4 }}>
                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--c-main)', marginTop: 6, flexShrink: 0 }} />
                            {b}
                          </li>
                        ))}
                      </ul>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'var(--c-main)' }}>
                        Learn more
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                      </span>
                    </div>

                    <div style={{ position: 'absolute', left: 24, bottom: 22, width: 26, height: 3, borderRadius: 2, background: 'var(--c-main)' }} />
                    <div aria-hidden="true" style={{ position: 'absolute', right: 20, bottom: 16, width: 34, height: 34, borderRadius: '50%', border: '1px solid rgba(0,0,0,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(0,0,0,0.55)' }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};

export default Capabilities;
