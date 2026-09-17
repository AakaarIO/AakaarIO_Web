import React, { useState } from 'react';
import { CAPABILITIES } from '@/lib/data';
import { useInView } from '@/hooks/useInView';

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

const Capabilities = ({ isMobile }) => {
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const isRailPaused = hoveredIndex !== null;

  const capabilityIcons = {
    Lightning: '/assets/capability-lightning.svg',
    Database: '/assets/capability-database.svg',
    Palette: '/assets/capability-palette.svg',
    Chart: '/assets/capability-chart.svg',
    Search: '/assets/capability-search.svg',
    Data: '/assets/capability-data.svg',
  };

  return (
    <section style={{ background: '#f7f3f1', padding: isMobile ? '64px 0 84px' : '90px 0 128px', overflow: 'hidden' }}>
      <div style={{ width: '100%', maxWidth: 'none', margin: '0 auto' }}>
        <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 30 : 42, padding: isMobile ? '0 16px' : '0 24px' }}>
          <p style={{ color: 'var(--c-main)', fontSize: 16, fontWeight: 400, letterSpacing: '0em', textTransform: 'uppercase', marginBottom: 20 }}>Under the hood</p>
          <SplitReveal text="One platform. Zero headaches." highlight={['headaches']} style={{ fontSize: isMobile ? 'clamp(34px,8vw,36px)' : 'clamp(48px,5.3vw,64px)', fontWeight: 400, color: '#121212', letterSpacing: '-0.04em', justifyContent: 'center', marginBottom: 18 }} delay={0.07} />
          <p style={{ color: 'rgba(0,0,0,0.58)', fontSize: isMobile ? 12 : 16, lineHeight: 1.55, maxWidth: 820, margin: '0 auto' }}>
            We built Aakaario so you don't have to hire expensive developers or pay for multiple monthly subscriptions.
          </p>
        </Reveal>
        <Reveal delay={0.1} style={{ width: '100%' }}>
          <div style={{ position: 'relative', width: '100%', overflow: 'hidden' }}>
            <div style={{ display: 'flex', gap: isMobile ? 32 : 56, width: 'max-content', padding: isMobile ? '0 16px' : '0 24px', animation: 'marqueeScroll 32s linear infinite', animationPlayState: isRailPaused ? 'paused' : 'running' }}>
            {CAPABILITIES.concat(CAPABILITIES).map((cap, i) => {
              const isHovered = hoveredIndex === i;

              return (
                <article
                  key={`${cap.title}-${i}`}
                  onMouseEnter={() => setHoveredIndex(i)}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onFocus={() => setHoveredIndex(i)}
                  onBlur={() => setHoveredIndex(null)}
                  tabIndex={0}
                  style={{ position: 'relative', width: isMobile ? 270 : 312, flex: '0 0 auto', height: isMobile ? 252 : 304, borderRadius: 12, border: '1px solid rgba(var(--c-main-rgb),0.9)', overflow: 'hidden', cursor: 'default', boxShadow: isHovered ? '0 16px 40px rgba(0,0,0,0.08)' : 'none', outline: 'none' }}
                >
                  <div style={{ position: 'absolute', inset: 0, background: '#efefde', opacity: isHovered ? 0 : 1, transition: 'opacity 0.28s ease' }} />
                  <div style={{ position: 'absolute', inset: 0, background: '#000000', opacity: isHovered ? 1 : 0, transition: 'opacity 0.28s ease' }} />

                  <div style={{ position: 'absolute', inset: 0, padding: isMobile ? '24px 22px' : '28px 26px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start' }}>
                    <div className="cap-icon-wrapper" style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(255, 220, 190, 0.92)', border: '1px solid rgba(var(--c-main-rgb),0.16)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 2, overflow: 'hidden' }}>
                      <img src={capabilityIcons[cap.icon] || capabilityIcons.Lightning} alt="" aria-hidden="true" style={{ width: 20, height: 20, objectFit: 'contain', display: 'block' }} />
                    </div>

                    <div style={{ position: 'relative', zIndex: 2, marginTop: isMobile ? 28 : 38, transition: 'opacity 0.28s ease, transform 0.28s ease', opacity: isHovered ? 0 : 1, transform: isHovered ? 'translateY(-6px)' : 'translateY(0)' }}>
                      <h3 style={{ color: '#101010', fontSize: isMobile ? 33 : 44, lineHeight: 1.02, fontWeight: 400, letterSpacing: '-0.04em', maxWidth: 250 }}>{cap.title}</h3>
                    </div>

                    <div style={{ position: 'absolute', inset: 0, padding: isMobile ? '24px 22px' : '28px 26px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', opacity: isHovered ? 1 : 0, transform: isHovered ? 'translateY(0)' : 'translateY(8px)', transition: 'opacity 0.28s ease, transform 0.28s ease', pointerEvents: 'none' }}>
                      <div className="cap-icon-wrapper" style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(255, 220, 190, 0.92)', border: '1px solid rgba(var(--c-main-rgb),0.16)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                        <img src={capabilityIcons[cap.icon] || capabilityIcons.Lightning} alt="" aria-hidden="true" style={{ width: 20, height: 20, objectFit: 'contain', display: 'block' }} />
                      </div>
                      <h3 style={{ color: '#fff', fontSize: isMobile ? 18 : 20, lineHeight: 1.15, fontWeight: 400, letterSpacing: '-0.03em', marginTop: isMobile ? 28 : 34, maxWidth: 250 }}>{cap.title}</h3>
                      <p style={{ color: 'rgba(255,255,255,0.82)', fontSize: isMobile ? 16 : 18, lineHeight: 1.35, marginTop: 18, maxWidth: 260, fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{cap.desc}</p>
                    </div>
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