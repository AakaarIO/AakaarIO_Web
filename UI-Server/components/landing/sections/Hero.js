import React from 'react';
import { HERO_IMG } from '@/lib/data';
import { Reveal } from '../ui/Reveal';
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
  heroImgRef,
  xrayGridRef,
  orb1Ref,
  orb2Ref,
}) => {
  return (
    <section
      ref={heroRef}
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
      <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', width: '100%', overflowX: 'hidden', paddingTop: isMobile ? 90 : 0, paddingBottom: 0 }}>

        {/* ── Centered copy block ── */}
        <div
          className="hero-entrance"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', minHeight: isMobile ? 'auto' : '100vh', maxWidth: '100%', width: '100%', paddingLeft: isMobile ? 16 : 32, paddingRight: isMobile ? 16 : 32, paddingTop: isMobile ? 0 : 'clamp(78px, 10vh, 104px)', paddingBottom: isMobile ? 0 : 'clamp(16px, 3vh, 40px)', boxSizing: 'border-box' }}
        >
          {/* Eyebrow pill */}
          <Reveal delay={0}>
            <div
              data-magnetic
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, padding: isMobile ? '7px 20px' : '8px 22px', fontSize: isMobile ? 11 : 12.5, color: 'rgba(255,255,255,0.88)', marginBottom: 0, background: 'rgba(20,14,10,0.45)', border: '1px solid rgba(var(--c-main-rgb),0.45)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', boxShadow: '0 0 28px rgba(var(--c-main-rgb),0.18), inset 0 1px 0 rgba(255,255,255,0.10)', letterSpacing: '0.01em', fontWeight: 400 }}
            >
              Generate. Build. Launch
            </div>
          </Reveal>

          {/* H1 */}
          <Reveal delay={0.1}>
            <h1 style={{ marginTop: isMobile ? 26 : 'min(30px, 3.2vh)', fontSize: isMobile ? 'clamp(30px,8.4vw,42px)' : 'clamp(36px, min(5.8vw, 9vh), 76px)', fontWeight: 400, lineHeight: 1.02, marginBottom: isMobile ? 30 : 'min(44px, 4.8vh)', color: 'white', letterSpacing: '-0.035em' }}>
              Your entire startup,<br />built in <span style={{ color: 'var(--c-main)' }}>minutes</span>
            </h1>
          </Reveal>

          {/* ── Prompt card: glass panel with specular gloss ── */}
          <Reveal delay={0.22} style={{ width: '100%', maxWidth: isMobile ? '100%' : 'min(1000px, 72vw)', marginBottom: isMobile ? 32 : 0, zIndex: 20, boxSizing: 'border-box' }}>
            <div
              style={{
                borderRadius: isMobile ? 20 : 30,
                /* Translucent glass: the hero art reads through the panel */
                background: 'linear-gradient(155deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.04) 30%, rgba(30,18,12,0.22) 62%, rgba(14,10,10,0.30) 100%)',
                backdropFilter: 'blur(26px) saturate(175%)',
                WebkitBackdropFilter: 'blur(26px) saturate(175%)',
                border: '1.5px solid rgba(255,150,60,0.75)',
                boxShadow: '0 34px 90px rgba(0,0,0,0.5), 0 0 80px rgba(var(--c-main-rgb),0.16), 0 0 0 1px rgba(var(--c-main-rgb),0.08), inset 0 1px 0 rgba(255,255,255,0.32), inset 0 -24px 60px rgba(var(--c-main-rgb),0.07)',
                transition: 'border-color 0.3s ease, box-shadow 0.3s ease',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {/* Gloss 1 — top sheen, the highlight that reads as polished glass */}
              <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '52%', background: 'linear-gradient(180deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0.045) 45%, transparent 100%)', pointerEvents: 'none', zIndex: 0 }} />
              {/* Gloss 2 — hairline specular edge along the top */}
              <div style={{ position: 'absolute', top: 0, left: '8%', right: '8%', height: 1, background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)', pointerEvents: 'none', zIndex: 1 }} />
              {/* Gloss 3 — diagonal reflection streak */}
              <div style={{ position: 'absolute', top: '-60%', left: '-12%', width: '48%', height: '220%', transform: 'rotate(18deg)', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.07), transparent)', filter: 'blur(12px)', pointerEvents: 'none', zIndex: 0 }} />
              {/* Gloss 4 — warm glow rising from the lower edge */}
              <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 95% 80% at 72% 125%, rgba(var(--c-main-rgb),0.22) 0%, rgba(204,86,0,0.10) 42%, transparent 85%)', pointerEvents: 'none', zIndex: 0 }} />

              <div style={{ padding: isMobile ? '18px 16px 14px' : 'min(26px, 2.8vh) 30px min(20px, 2.2vh)', position: 'relative', zIndex: 2 }}>

                {/* Prompt input */}
                <textarea
                  className="hero-prompt-input"
                  rows={isMobile ? 2 : 3}
                  placeholder="Ask anything..."
                  aria-label="Describe what you want to build"
                  style={{ minHeight: isMobile ? 52 : 'min(112px, 11.5vh)', fontSize: isMobile ? 15 : 'clamp(17px, 1.35vw, 21px)' }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      setModalOpen(true);
                    }
                  }}
                />

                {/* Bottom row: attachment + image actions left · mic right */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: isMobile ? 10 : 'min(16px, 1.8vh)' }}>

                  <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 14 : 26 }}>
                    <button
                      type="button"
                      className="hero-prompt-action"
                      onClick={() => setModalOpen(true)}
                      style={{ fontSize: isMobile ? 12 : 15 }}
                    >
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M12 8.2v7.6M8.2 12h7.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                      <span>{isMobile ? 'Attach' : 'Add attachment'}</span>
                    </button>

                    <button
                      type="button"
                      className="hero-prompt-action"
                      onClick={() => setModalOpen(true)}
                      style={{ fontSize: isMobile ? 12 : 15 }}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <rect x="3" y="4.5" width="18" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
                        <circle cx="8.6" cy="9.6" r="1.7" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M3.6 16.4l4.6-4a2 2 0 012.7.07l3 2.86a2 2 0 002.63.06l1.9-1.62a2 2 0 012.64.05l1.4 1.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>{isMobile ? 'Images' : 'Generate images'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="hero-mic-btn"
                    aria-label="Voice input"
                    onClick={() => setModalOpen(true)}
                  >
                    <svg width="25" height="25" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M12 14a3 3 0 003-3V6a3 3 0 10-6 0v5a3 3 0 003 3z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M19 11v1a7 7 0 01-14 0v-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M12 18v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>

              </div>
            </div>
          </Reveal>
        </div>

        {/* ── 3 Showcase Cards (Figma node 136:883) — break out of centered block ── */}
        <div id="templates" style={{ width: '100%', paddingLeft: isMobile ? 16 : 40, paddingRight: isMobile ? 16 : 40, paddingBottom: isMobile ? 0 : 0, boxSizing: 'border-box' }}>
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
