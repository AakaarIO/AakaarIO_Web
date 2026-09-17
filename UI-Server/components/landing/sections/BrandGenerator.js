import React from 'react';
import { BRAND_THEMES } from '@/lib/data';
import { Reveal, SplitReveal } from '../ui/Reveal';
import LogoSimulator from '../simulators/LogoSimulator';
import { SpotlightCard } from '../ui/Button';

const BrandGenerator = ({ isMobile, brandIdx, setBrandIdx, isGeneratingBrand, handleGenerateBrand }) => {
  const brandCols = isMobile ? '1fr' : '1fr 1.2fr';
  const safeBrandIdx = typeof brandIdx === 'number' && brandIdx >= 0 && brandIdx < BRAND_THEMES.length ? brandIdx : 0;
  const currentBrand = BRAND_THEMES[safeBrandIdx] || BRAND_THEMES[0];
  const safeHandleGenerateBrand = handleGenerateBrand || (() => { });
  const safeSetBrandIdx = setBrandIdx || (() => { });
  const safeIsGeneratingBrand = isGeneratingBrand || false;

  return (
    <section style={{ background: '#f7f3f1', padding: isMobile ? '80px 16px 80px' : '0px 20px 10px' }}>
      <div style={{ maxWidth: 1060, margin: '0 auto' }}>
        <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 40 : 56 }}>
          <p style={{ color: currentBrand.primary, fontSize: 12, fontWeight: 400, letterSpacing: '0em', textTransform: 'uppercase', marginBottom: 20 }}>Look Professional</p>
          <SplitReveal text="Bring your brand to life" highlight={['life']} style={{ fontSize: isMobile ? 'clamp(32px,8vw,48px)' : 'clamp(42px,5.5vw,72px)', fontWeight: 400, color: '#000', justifyContent: 'center' }} delay={0.07} />
        </Reveal>
        <div style={{ display: 'grid', gridTemplateColumns: brandCols, gap: 20 }}>
          <Reveal delay={0.1}>
            <SpotlightCard theme="light" style={{ padding: isMobile ? 24 : 40 }}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2,1fr)' : 'repeat(3,1fr)', gap: 10, marginBottom: 32 }}>
                {currentBrand.colors.map((bg, i) => (
                  <div key={i} style={{ height: 64, borderRadius: 14, background: bg, border: bg === '#ffffff' ? '1px solid #eee' : 'none', transform: safeIsGeneratingBrand ? 'scale(0.85)' : 'scale(1)', opacity: safeIsGeneratingBrand ? 0.3 : 1, transition: `all 0.4s cubic-bezier(.22,1,.36,1)` }} />
                ))}
              </div>
              <button onClick={safeHandleGenerateBrand} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, background: currentBrand.bgLight, border: `1px solid ${currentBrand.primary}40`, borderRadius: 50, padding: '16px 0', fontSize: 13, color: currentBrand.primary, fontWeight: 400 }}>
                {safeIsGeneratingBrand ? <><div style={{ width: 14, height: 14, borderRadius: '50%', border: `2px solid ${currentBrand.primary}40`, borderTopColor: currentBrand.primary, animation: 'rotate360 1s linear infinite' }} /> Generating...</> : '✦ Generate Brand Palette'}
              </button>
              <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid rgba(0,0,0,0.05)', display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
                {BRAND_THEMES.map((theme, i) => (
                  <div key={i} onClick={() => safeSetBrandIdx(i)} style={{ width: 24, height: 24, borderRadius: '50%', background: theme.primary, cursor: 'pointer', transform: safeBrandIdx === i ? 'scale(1.25)' : 'scale(1)', boxShadow: safeBrandIdx === i ? `0 0 0 2px #fff, 0 0 0 4px ${theme.primary}` : 'none' }} />
                ))}
              </div>
            </SpotlightCard>
          </Reveal>
          <Reveal delay={0.24}>
            <SpotlightCard theme="light" style={{ padding: isMobile ? 24 : 40 }}>
              <LogoSimulator activeColor={currentBrand.primary} />
            </SpotlightCard>
          </Reveal>
        </div>
      </div>
    </section>
  );
};

export default BrandGenerator;