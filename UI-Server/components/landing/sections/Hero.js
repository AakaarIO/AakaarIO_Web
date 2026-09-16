import React from 'react';
import { HERO_IMG } from '@/lib/data';
import { Reveal } from '../ui/Reveal';
import { RandomAnimatedButton } from '../ui/Button';
import { NoiseOverlay } from '../ui/TextOverlays';

// ─── Showcase cards (Figma node 136:883) ────────────────────────────────────
const SHOWCASE_CARDS = [
  {
    title: 'Web agency',
    subtitle: 'We build digital experience',
    subtitleColor: 'rgba(255,255,255,0.45)',
    bg: 'linear-gradient(-41.78deg, #000000 45%, #87b700 140%)',
    image: '/assets/dashboard.png',
  },
  {
    title: 'Add agency',
    subtitle: 'Make your customer glued',
    subtitleColor: '#ff6b00',
    bg: 'linear-gradient(-41.51deg, #000000 52%, #ff6b00 100%)',
    image: '/assets/dev-portal.png',
  },
  {
    title: 'AI Security',
    subtitle: 'World class securing offering',
    subtitleColor: '#ff6b00',
    bg: 'linear-gradient(-50.05deg, #000000 56%, #0d6d88 100%)',
    image: '/assets/growth-web.png',
  },
];

// ─── Marquee row items (Figma nodes 136:328 / 136:389) ──────────────────────
const MARQUEE_ROW_1 = [
  'FAST HOSTING INCLUDED', 'GROW YOUR BUSINESS', 'SAVE TIME',
  'NO CODING NEEDED', 'STOP OVERPAYING', 'EVERYTHING IN ONE PLACE',
];
const MARQUEE_ROW_2 = [
  'LANDING PAGE', 'ONLINE PLATFORMS', 'SEO READY',
  'DEVELOPER TOOLS', 'E-COMMERCE', 'PROGRESSIVE WEB APP', 'CUSTOM BRANDING',
];

// Full-bleed marquee strip matching Figma: dark bg + orange-tinted border
function HeroMarquee({ items, reverse, style }) {
  const doubled = [...items, ...items, ...items];
  return (
    <div style={{
      overflow: 'hidden',
      whiteSpace: 'nowrap',
      padding: '13px 0',
      borderTop: '1px solid rgba(var(--c-main),0.2)',
      borderBottom: '1px solid rgba(var(--c-main),0.2)',
      background: 'rgba(0,0,0,0.2)',
      ...style,
    }}>
      <div style={{
        display: 'inline-flex',
        animation: `${reverse ? 'marqueeScrollR' : 'marqueeScroll'} 34s linear infinite`,
      }}>
        {doubled.map((item, i) => (
          <span key={i} style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            fontSize: 11,
            fontFamily: "'Syne', sans-serif",
            fontWeight: 500,
            letterSpacing: '0.13em',
            textTransform: 'uppercase',
            color: 'rgba(255,255,255,0.45)',
            padding: '0 36px',
          }}>
            {item}
            <span style={{ color: 'rgba(var(--c-main),0.4)', fontSize: 7, lineHeight: 1 }}>◆</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Hero Section ─────────────────────────────────────────────────────────────
const Hero = ({
  isMobile,
  activeWaitlistCount,
  typed,
  activeThemeIdx,
  setModalOpen,
  heroRef,
  handleHeroMouseMove,
  handleHeroMouseLeave,
  heroImgRef,
  xrayGridRef,
  tiltBoxRef,
  orb1Ref,
  orb2Ref,
}) => {
  return (
    <section
      ref={heroRef}
      onMouseMove={handleHeroMouseMove}
      onMouseLeave={handleHeroMouseLeave}
      style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      {/* ── Background layers ── */}
      <div ref={heroImgRef} style={{ position: 'absolute', inset: 0, backgroundImage: 'url(' + HERO_IMG + ')', backgroundSize: 'cover', backgroundPosition: 'center top', willChange: 'transform' }} />
      <div
        ref={xrayGridRef}
        style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(var(--c-main-rgb),0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(var(--c-main-rgb),0.15) 1px, transparent 1px)', backgroundSize: '50px 50px', backgroundPosition: 'center center', WebkitMaskImage: 'radial-gradient(circle 400px at -1000px -1000px, black 0%, transparent 100%)', transition: 'opacity 0.3s', pointerEvents: 'none', zIndex: 1 }}
      >
        <div style={{ position: 'absolute', top: '30%', left: '20%', color: 'var(--c-main)', fontSize: 10, fontFamily: 'monospace', opacity: 0.6 }}>{'<Deploying/>'}</div>
      </div>
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 60% 50% at 50% 50%,rgba(var(--c-main),0.08) 0%,transparent 65%)', pointerEvents: 'none' }} />
      <NoiseOverlay opacity={0.018} />
      <div ref={orb1Ref} className="orb-float" style={{ position: 'absolute', top: '18%', left: isMobile ? '2%' : '7%', width: isMobile ? 150 : 260, height: isMobile ? 150 : 260, borderRadius: '50%', background: 'radial-gradient(circle,rgba(var(--c-main-rgb),0.1) 0%,transparent 70%)', pointerEvents: 'none', zIndex: 0 }} />
      <div ref={orb2Ref} className="orb-float" style={{ position: 'absolute', bottom: '22%', right: isMobile ? '2%' : '6%', width: isMobile ? 110 : 200, height: isMobile ? 110 : 200, borderRadius: '50%', background: 'radial-gradient(circle,rgba(255,80,0,0.08) 0%,transparent 68%)', pointerEvents: 'none', animationDelay: '-3.5s', zIndex: 0 }} />

      {/* ── Content wrapper ── */}
      <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', width: '100%', overflowX: 'hidden', paddingTop: isMobile ? 90 : 120, paddingBottom: 0 }}>

        {/* ── Centered copy block ── */}
        <div
          className="hero-entrance"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', maxWidth: '100%', width: '100%', paddingLeft: isMobile ? 16 : 32, paddingRight: isMobile ? 16 : 32, boxSizing: 'border-box' }}
        >
          {/* Waitlist badge */}
          <Reveal delay={0}>
            <div
              data-magnetic
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: isMobile ? '6px 18px' : '8px 24px', fontSize: isMobile ? 11 : 12, color: 'rgba(255,255,255,0.75)', marginBottom: 20, background: 'rgba(var(--c-main-rgb),0.06)', border: '1px solid rgba(var(--c-main-rgb),0.25)', backdropFilter: 'blur(16px)', letterSpacing: '0.04em', fontWeight: 600 }}
            >
              <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 10, height: 10 }}>
                <span style={{ position: 'absolute', width: '100%', height: '100%', borderRadius: '50%', background: 'rgba(var(--c-main-rgb),0.4)', animation: 'dotPing 2s ease-in-out infinite' }} />
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)' }} />
              </span>
              <span style={{ color: '#fff', fontWeight: 800 }}>{activeWaitlistCount.toLocaleString()}</span> founders on the waitlist
            </div>
          </Reveal>

          {/* H1 */}
          <Reveal delay={0.1}>
            <h1 style={{ marginTop: 48, fontSize: isMobile ? 'clamp(28px,7vw,36px)' : 'clamp(32px,4vw,56px)', fontWeight: 400, lineHeight: 1.05, marginBottom: 16, color: 'white', letterSpacing: '-0.03em' }}>
              Your entire startup,<br />built in <span style={{ color: 'var(--c-main)' }}>minutes</span>
            </h1>
          </Reveal>

          {/* Subtitle */}
          <Reveal delay={0.2}>
            <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: isMobile ? 13 : 15, maxWidth: 520, margin: '0 auto', marginBottom: 56, lineHeight: 1.65, fontWeight: 400 }}>
              Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.
            </p>
          </Reveal>

          {/* ── Prompt card (Figma node 136:938 / 136:939) ── */}
          <Reveal delay={0.22} style={{ width: '100%', maxWidth: isMobile ? '100%' : 728, marginBottom: isMobile ? 32 : 60, zIndex: 20, boxSizing: 'border-box' }}>
            <div
              ref={tiltBoxRef}
              style={{
                borderRadius: 16,
                /* Glassmorphism: warmer brown glass with stronger blur */
                background: 'rgba(50,30,15,0.65)',
                backdropFilter: 'blur(32px) saturate(200%)',
                WebkitBackdropFilter: 'blur(32px) saturate(200%)',
                border: '1px solid rgba(255,154,60,0.25)',
                boxShadow: '0 24px 64px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,200,100,0.1)',
                transition: 'transform 0.15s ease-out',
                transformStyle: 'preserve-3d',
                willChange: 'transform',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {/* Orange radial glow (Figma node 136:939 — stronger warm gradient) */}
              <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 100% 80% at 70% 130%, rgba(var(--c-main),0.25) 0%, rgba(204,86,0,0.12) 40%, transparent 85%)', pointerEvents: 'none', zIndex: 0 }} />

              {/* Inner padding matches Figma: top 48px, left 64px, right 44px, bottom 44px */}
              <div style={{ padding: isMobile ? '22px 20px 20px' : '48px 44px 44px 64px', position: 'relative', zIndex: 1 }}>

                {/* Typed prompt — 60% white, Syne, min-height 117px (Figma) */}
                <div style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'left', minHeight: isMobile ? 52 : 117, fontSize: isMobile ? 15 : 18, fontWeight: 400, letterSpacing: '0.01em', lineHeight: 1.55, fontFamily: "'Syne', sans-serif" }}>
                  {typed}
                  <span style={{ display: 'inline-block', width: 2, height: isMobile ? 21 : 27, background: 'rgba(255,255,255,0.55)', marginLeft: 3, verticalAlign: 'middle', animation: 'blink 1.1s step-end infinite' }} />
                </div>

                {/* Bottom row: buttons left · mic + arrow right */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 20 }}>

                  {/* Left buttons */}
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!isMobile && (
                      <button
                        onClick={() => setModalOpen(true)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: '#fff', background: 'rgba(255,255,255,0.05)', border: '0.5px solid rgba(255,255,255,0.9)', padding: '8px 14px', borderRadius: 14, fontFamily: "'Syne', sans-serif", fontWeight: 400, cursor: 'pointer', transition: 'background 0.16s', whiteSpace: 'nowrap' }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; }}
                      >
                        <span>Start Fresh</span>
                      </button>
                    )}
                    <button
                      onClick={() => setModalOpen(true)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: '#fff', background: 'rgba(60,59,59,0.35)', border: '0.5px solid rgba(255,255,255,0.9)', padding: '8px 14px', borderRadius: 14, fontFamily: "'Syne', sans-serif", fontWeight: 400, cursor: 'pointer', transition: 'background 0.16s', whiteSpace: 'nowrap' }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(60,59,59,0.6)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(60,59,59,0.35)'; }}
                    >
                      <span style={{ fontSize: 14, lineHeight: 1 }}>✦</span>
                      <span>Build</span>
                    </button>
                  </div>

                  {/* Right: mic icon + arrow submit */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      aria-label="Voice input"
                      onClick={() => { }}
                      style={{ width: 37, height: 37, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.65)', cursor: 'pointer', transition: 'color 0.14s', padding: 0 }}
                      onMouseEnter={(e) => { e.currentTarget.style.color = '#fff'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.65)'; }}
                    >
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M12 14a3 3 0 003-3V6a3 3 0 10-6 0v5a3 3 0 003 3z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M19 11v1a7 7 0 01-14 0v-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M12 18v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                    <RandomAnimatedButton onClick={() => setModalOpen(true)} />
                  </div>
                </div>

              </div>
            </div>
          </Reveal>
        </div>

        {/* ── 3 Showcase Cards (Figma node 136:883) — break out of centered block ── */}
        <div style={{ width: '100%', paddingLeft: isMobile ? 16 : 40, paddingRight: isMobile ? 16 : 40, paddingBottom: isMobile ? 0 : 0, boxSizing: 'border-box' }}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: isMobile ? 16 : 20, maxWidth: 1360, margin: '0 auto' }}>
            {SHOWCASE_CARDS.map((card, i) => (
              <div
                key={i}
                onClick={() => setModalOpen(true)}
                style={{
                  borderRadius: 16,
                  background: card.bg,
                  border: '3px solid rgba(var(--c-main),0.2)',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  padding: isMobile ? '18px 18px 22px' : '28px 28px 32px',
                  gap: 14,
                  opacity: 0,
                  animation: `galleryFadeIn 0.85s cubic-bezier(0.22, 1, 0.36, 1) ${i * 0.13 + 0.1}s forwards`,
                  transition: 'transform 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(var(--c-main),0.5)';
                  e.currentTarget.style.transform = 'translateY(-5px)';
                  e.currentTarget.style.boxShadow = '0 20px 50px rgba(0,0,0,0.5)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(var(--c-main),0.2)';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
              >
                {/* Screenshot thumbnail */}
                <div style={{ borderRadius: 10, overflow: 'hidden', aspectRatio: '16/10', background: 'rgba(0,0,0,0.35)', flexShrink: 0 }}>
                  <img src={card.image} alt={card.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </div>
                {/* Title + subtitle */}
                <div style={{ paddingTop: 4 }}>
                  <div style={{ fontSize: isMobile ? 26 : 42, fontFamily: "'Syne', sans-serif", fontWeight: 400, color: '#fff', lineHeight: 1.1, marginBottom: 8, letterSpacing: '-0.01em' }}>
                    {card.title}
                  </div>
                  <div style={{ fontSize: 14, color: card.subtitleColor, fontFamily: "'Syne', sans-serif", fontWeight: 400, letterSpacing: '0.01em' }}>
                    {card.subtitle}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── 2 Marquee strips (Figma nodes 136:326–389) — full-bleed ── */}
        <div style={{ width: '100%', marginTop: isMobile ? 36 : 52, paddingBottom: 60 }}>
          <HeroMarquee items={MARQUEE_ROW_1} />
          <HeroMarquee items={MARQUEE_ROW_2} reverse style={{ marginTop: 2 }} />
        </div>

      </div>
    </section>
  );
};

export default Hero;
