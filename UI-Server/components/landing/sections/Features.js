import React from 'react';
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
      <section style={{ background: 'var(--hero-bg)', padding: isMobile ? '34px 16px 180px' : '62px 20px 300px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ maxWidth: 1060, margin: '0 auto', position: 'relative', zIndex: 2 }}>
          <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 32 : 48 }}>
            <p style={{ color: 'var(--c-main)', fontSize: 12, fontWeight: 600, letterSpacing: '0', textTransform: 'uppercase', marginBottom: 16 }}>FULL STACK. ZERO ASSEMBLY</p>
            <h3 style={{ fontSize: isMobile ? 'clamp(26px,8vw,36px)' : 'clamp(36px,5vw,48px)', fontWeight: 200, color: '#fff', letterSpacing: '-0.03em' }}>Stop duct-taping your tools</h3>
          </Reveal>
          <Reveal delay={0.1} style={{ display: 'flex', justifyContent: 'center', marginBottom: isMobile ? 40 : 64 }}>
            <div style={{ display: 'inline-flex', background: '#252525', border: '1px solid rgba(255,255,255,0.04)', borderRadius: 18, padding: 6, gap: 4 }}>
              {FEATURES.map((f, i) => {
                const isActive = activeFeature === i;
                const iconFilter = isActive
                  ? 'brightness(0) invert(1)'
                  : 'brightness(0) saturate(100%) invert(47%) sepia(4%) saturate(124%) hue-rotate(314deg) brightness(96%) contrast(88%)';

                return (
                  <button
                    key={i}
                    onClick={() => setActiveFeature(i)}
                    style={{
                      padding: isMobile ? '10px 16px' : '12px 28px',
                      borderRadius: 10,
                      fontSize: 14,
                      fontWeight: 400,
                      color: isActive ? '#fff' : 'rgba(255,255,255,0.5)',
                      background: isActive ? 'var(--c-main)' : 'transparent',
                      border: 'none',
                      transition: 'all 0.4s cubic-bezier(0.22, 1, 0.36, 1)',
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
          <div style={{ display: 'grid', gridTemplateColumns: isMobile || isTablet ? '1fr' : '1fr 1.2fr', gap: isMobile ? 40 : 80, alignItems: 'center' }}>
            <Reveal delay={0.08} from="left">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--c-main)', fontSize: 14, fontWeight: 400, marginBottom: 20, letterSpacing: '0em', textTransform: 'uppercase' }}>
                <span>✦</span><span>{FEATURES[activeFeature].tag}</span>
              </div>
              <h3 style={{ fontSize: isMobile ? 'clamp(36px,8vw,46px)' : 'clamp(44px,4vw,54px)', fontWeight: 400, color: '#fff', marginBottom: 20, letterSpacing: '0em' }}>{FEATURES[activeFeature].title} your business</h3>
              <h6 style={{ color: 'rgba(255,255,255, 0.8)', fontSize: 15, lineHeight: 1.2, marginBottom: 40, fontWeight: 50 }}>{FEATURES[activeFeature].desc}</h6>
              <RippleBtn className="cta-btn" style={{ padding: '16px 36px', borderRadius: 12, fontSize: 14, fontWeight: 200 }} onClick={() => setModalOpen(true)}>Try It For Free →</RippleBtn>
            </Reveal>
            <Reveal delay={0.2} from="right"><div className="float-anim">{getPreview(FEATURES[activeFeature].tabLabel)}</div></Reveal>
          </div>
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: -2, pointerEvents: 'none' }}>
          <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: 200 }}>
            <defs>
              <linearGradient id="curveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--c-main)" stopOpacity="0.6" />
                <stop offset="50%" stopColor="var(--c-main)" stopOpacity="1" />
                <stop offset="100%" stopColor="var(--c-main)" stopOpacity="0.6" />
              </linearGradient>
            </defs>
            <path d="M0,0 Q600,260 1200,0 L1200,300 L0,300 Z" fill="#f7f3f1" />
            <path d="M0,0 Q600,260 1200,0" stroke="url(#curveGradient)" strokeWidth="14" fill="none" strokeLinecap="round" />
          </svg>
        </div>
      </section>
    </>
  );
};

export default Features;