import React from 'react';
import { BOTTOM_IMG } from '@/lib/data.js';
import { Reveal } from '../ui/Reveal.js';
import { RippleBtn } from '../ui/Button.js';
import { PremiumCursor } from '../ui/PremiumCursor.js';
import { EarlyAccessModal } from '../modals/Modals.js';
import { HERO_IMG, THEME_SETS } from '@/lib/data.js';
import { NoiseOverlay, Marquee } from '../ui/TextOverlays.js';
import { RandomAnimatedButton } from '../ui/Button.js';
import { SectionDivider } from '../sections/Divider.js';
import {
  IconDiscord,
  IconLinkedIn,
  IconX,
  IconInstagram
} from '../ui/Icons.js';

const marqueeItems = ['Save Time', 'Stop Overpaying', 'Everything In One Place', 'No Coding Needed', 'Grow Your Business', 'Fast Hosting Included', 'Simple Setup'];
const marqueeItems2 = ['Websites', 'Online Stores', 'Portfolios', 'Landing Pages', 'Customer Forms', 'Analytics', 'Custom Domains', 'SEO Ready'];

const Contact = ({
  wrapRef,
  heroRef,
  heroImgRef,
  xrayGridRef,
  orb1Ref,
  orb2Ref,
  tiltBoxRef,
  handleHeroMouseMove,
  handleHeroMouseLeave,
  typed,
  modalOpen,
  setModalOpen,
  scrollProgress,
  navScrolled,
  isMobile,
  menuOpen,
  setMenuOpen,
  socialBtnStyle,
  socialHoverOn,
  socialHoverOff,
  activeWaitlistCount,
  activeThemeIdx,
  targetY,
  showTop,
  features,
  activeFeature,
  setActiveFeature,
  isTablet,
}) => {
  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", background: '#09090b' }}>
      <PremiumCursor />
      <EarlyAccessModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
      <div style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 3, zIndex: 9999, background: 'rgba(var(--c-main-rgb),0.08)' }}>
        <div style={{ height: '100%', width: scrollProgress + '%', background: 'linear-gradient(90deg,var(--c-dark),var(--c-main),var(--c-light))', backgroundSize: '200% 100%', animation: 'progressBar 2s linear infinite', transition: 'width 0.12s linear', boxShadow: '0 0 12px rgba(var(--c-main-rgb),0.7)' }} />
      </div>
      <div style={{ position: 'fixed', top: 16, left: 0, right: 0, zIndex: 10000, display: 'flex', justifyContent: 'center', padding: '0 20px', animation: 'navSlideDown 0.8s cubic-bezier(0.16,1,0.3,1) 0.2s both' }}>
        <nav style={{ borderRadius: 50, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '10px 18px' : '10px 12px 10px 20px', width: '100%', maxWidth: 900, background: navScrolled ? 'rgba(10, 10, 10, 0.75)' : 'rgba(10, 10, 10, 0.3)', backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)', border: navScrolled ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(255,255,255,0.03)', boxShadow: navScrolled ? '0 24px 60px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)' : '0 8px 32px rgba(0,0,0,0.2)', transition: 'all 0.5s cubic-bezier(.22,1,.36,1)' }}>
          <a href="#" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', flexShrink: 0 }}>
            <span style={{ fontSize: 18, fontWeight: 400, letterSpacing: '-0.02em', lineHeight: 1 }}>
              <span style={{ color: 'var(--c-dark)' }}>Aakaar</span><span style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 500, fontSize: 16 }}>.io</span>
            </span>
          </a>
          {!isMobile ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <a href="" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconDiscord /></a>
              <a href="https://www.linkedin.com/company/aakaario" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconLinkedIn /></a>
              <a href="https://x.com/aakaario" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconX /></a>
              <a href="https://www.instagram.com/aakaar.io/" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconInstagram /></a>
              <div style={{ width: 1, height: 24, background: 'rgba(255,255,255,0.15)', margin: '0 6px' }} />
              <RippleBtn className="cta-btn" style={{ fontSize: 13, padding: '10px 24px', borderRadius: 999 }} onClick={() => setModalOpen(true)}>Start Building</RippleBtn>
            </div>
          ) : (
            <button onClick={() => setMenuOpen((o) => !o)} style={{ padding: 8, background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: 999 }}>
              {menuOpen ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>}
            </button>
          )}
        </nav>
        {isMobile && menuOpen && (
          <div style={{ position: 'absolute', top: 'calc(100% + 12px)', left: 16, right: 16, background: 'rgba(17,24,39,0.97)', backdropFilter: 'blur(24px)', borderRadius: 24, border: '1px solid rgba(107,114,128,0.3)', padding: '10px', boxShadow: '0 24px 70px rgba(0,0,0,0.7)', animation: 'mobileMenuIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both' }}>
            <div style={{ padding: '10px 10px 6px' }}>
              <RippleBtn className="cta-btn" style={{ width: '100%', fontSize: 15, padding: '16px 0', borderRadius: 14, fontWeight: 400 }} onClick={() => setModalOpen(true)}>Start Building</RippleBtn>
            </div>
          </div>
        )}
      </div>
      <div ref={wrapRef} style={{ position: 'fixed', top: 0, left: 0, right: 0, willChange: 'transform' }}>
        <div style={{ minHeight: '100vh', overflowX: 'hidden', background: '#09090b', color: '#fff' }}>
          <section ref={heroRef} onMouseMove={handleHeroMouseMove} onMouseLeave={handleHeroMouseLeave} style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div ref={heroImgRef} style={{ position: 'absolute', inset: '-10%', backgroundImage: 'url(' + HERO_IMG + ')', backgroundSize: 'cover', backgroundPosition: 'center', willChange: 'transform' }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg,rgba(9,9,11,0.86) 0%,rgba(9,9,11,0.45) 44%,rgba(9,9,11,0.7) 70%,#09090b 100%)' }} />
            <div ref={xrayGridRef} style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(var(--c-main-rgb),0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(var(--c-main-rgb),0.15) 1px, transparent 1px)', backgroundSize: '50px 50px', backgroundPosition: 'center center', WebkitMaskImage: 'radial-gradient(circle 400px at -1000px -1000px, black 0%, transparent 100%)', transition: 'opacity 0.3s', pointerEvents: 'none', zIndex: 1 }}>
              <div style={{ position: 'absolute', top: '30%', left: '20%', color: 'var(--c-main)', fontSize: 10, fontFamily: 'monospace', opacity: 0.6 }}>{'<Deploying/>'}</div>
            </div>
            <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 60% 40% at 50% 60%,rgba(var(--c-main-rgb),0.15) 0%,transparent 70%)', pointerEvents: 'none' }} />
            <NoiseOverlay opacity={0.018} />
            <div ref={orb1Ref} className="orb-float" style={{ position: 'absolute', top: '18%', left: isMobile ? '2%' : '7%', width: isMobile ? 150 : 260, height: isMobile ? 150 : 260, borderRadius: '50%', background: 'radial-gradient(circle,rgba(var(--c-main-rgb),0.1) 0%,transparent 70%)', pointerEvents: 'none', zIndex: 0 }} />
            <div ref={orb2Ref} className="orb-float" style={{ position: 'absolute', bottom: '22%', right: isMobile ? '2%' : '6%', width: isMobile ? 110 : 200, height: isMobile ? 110 : 200, borderRadius: '50%', background: 'radial-gradient(circle,rgba(255,80,0,0.08) 0%,transparent 68%)', pointerEvents: 'none', animationDelay: '-3.5s', zIndex: 0 }} />
            <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', width: '100%', overflowX: 'hidden', paddingTop: isMobile ? 90 : 110, paddingBottom: 60, paddingLeft: 20, paddingRight: 20 }}>
              <div className="hero-entrance" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', maxWidth: '100%', width: '100%', boxSizing: 'border-box' }}>
                <Reveal delay={0}>
                  <div data-magnetic style={{ display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: isMobile ? '6px 18px' : '8px 24px', fontSize: isMobile ? 11 : 12, color: 'rgba(255,255,255,0.75)', marginBottom: 8, background: 'rgba(var(--c-main-rgb),0.06)', border: '1px solid rgba(var(--c-main-rgb),0.25)', backdropFilter: 'blur(16px)', letterSpacing: '0.04em', fontWeight: 600 }}>
                    <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 10, height: 10 }}>
                      <span style={{ position: 'absolute', width: '100%', height: '100%', borderRadius: '50%', background: 'rgba(var(--c-main-rgb),0.4)', animation: 'dotPing 2s ease-in-out infinite' }} />
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)' }} />
                    </span>
                    <span style={{ color: '#fff', fontWeight: 800 }}>{activeWaitlistCount.toLocaleString('en-US')}</span> founders on the waitlist
                  </div>
                </Reveal>
                <Reveal delay={0.1}>
                  <h1 style={{ marginTop: 8, fontSize: isMobile ? 'clamp(28px,7vw,36px)' : 'clamp(32px,4vw,56px)', fontWeight: 400, lineHeight: 1.05, marginBottom: 8, color: 'white', letterSpacing: '-0.03em' }}>
                    Your entire startup,<br />built in <span style={{ color: 'var(--c-main)' }}>minutes</span>
                  </h1>
                </Reveal>
                <Reveal delay={0.2}>
                  <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: isMobile ? 13 : 15, marginBottom: 32, maxWidth: 520, margin: '0 auto', lineHeight: 1.6, fontWeight: 400 }}>
                    Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.
                  </p>
                </Reveal>
                <Reveal delay={0.22} style={{ width: '100%', maxWidth: 540, marginTop: 24, marginBottom: 20, zIndex: 20 }}>
                  <div ref={tiltBoxRef} style={{ padding: 6, borderRadius: 20, background: 'rgba(30, 15, 0, 0.4)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)', border: '1px solid rgba(var(--c-main-rgb), 0.15)', boxShadow: '0 20px 40px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.05), 0 0 30px rgba(var(--c-main-rgb),0.1)', transition: 'transform 0.15s ease-out', transformStyle: 'preserve-3d', willChange: 'transform' }}>
                    <div style={{ borderRadius: 14, padding: isMobile ? '10px 14px' : '12px 18px', background: 'rgba(var(--c-main-rgb),0.05)', border: '1px solid rgba(var(--c-main-rgb), 0.1)', transform: 'translateZ(30px)' }}>
                      <div style={{ color: 'rgba(255,255,255,0.9)', textAlign: 'left', minHeight: 24, fontSize: isMobile ? 12 : 14, fontWeight: 500, letterSpacing: '0.01em' }}>
                        {typed}<span style={{ display: 'inline-block', width: 2, height: 16, background: 'var(--c-main)', marginLeft: 4, verticalAlign: 'middle', animation: 'blink 1.1s step-end infinite' }} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, transform: 'translateZ(20px)' }}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {(isMobile ? ['✦ Build'] : ['⌘ Start Fresh', '✦ Build']).map((label) => (
                            <button key={label} style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 14px', borderRadius: 50, fontWeight: 600 }} onClick={() => setModalOpen(true)}>{label}</button>
                          ))}
                        </div>
                        <RandomAnimatedButton onClick={() => setModalOpen(true)} />
                      </div>
                    </div>
                  </div>
                </Reveal>
                <Reveal delay={0.44} style={{ width: '100%', maxWidth: 680, zIndex: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: isMobile ? 12 : 16 }}>
                    {THEME_SETS[activeThemeIdx].map((card, i) => (
                      <div className="gallery-card" key={`${activeThemeIdx}-${i}`} onClick={() => setModalOpen(true)} style={{ padding: 8, borderRadius: 24, background: 'rgba(255, 255, 255, 0.03)', backdropFilter: 'blur(20px)', border: '1px solid rgba(255, 255, 255, 0.08)', boxShadow: '0 16px 40px rgba(0,0,0,0.5)', opacity: 0, animation: `galleryFadeIn 0.8s cubic-bezier(0.22, 1, 0.36, 1) ${i * 0.15}s forwards` }}>
                        <div style={{ height: isMobile ? 110 : 130, borderRadius: 16, overflow: 'hidden', position: 'relative' }}>
                          <img src={card.url} alt={card.label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          <div style={{ position: 'absolute', bottom: 8, left: 8, background: 'rgba(0,0,0,0.75)', padding: '4px 10px', borderRadius: 8, color: '#fff', fontSize: 10, fontWeight: 400 }}>{card.label}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
              </div>
            </div>
          </section>
          <div style={{ background: '#09090b' }}>
            <Marquee items={marqueeItems} />
            <Marquee items={marqueeItems2} reverse={true} />
          </div>
          <section style={{ background: '#09090b', padding: isMobile ? '80px 16px 60px' : '140px 20px 100px', position: 'relative', overflow: 'hidden' }}>
            <div style={{ maxWidth: 1060, margin: '0 auto', position: 'relative', zIndex: 2 }}>
              <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 32 : 48 }}>
                <p style={{ color: 'var(--c-main)', fontSize: 12, fontWeight: 400, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 16 }}>Everything Under One Roof</p>
                <h2 style={{ fontSize: isMobile ? 'clamp(36px,8vw,48px)' : 'clamp(46px,5vw,64px)', fontWeight: 400, color: '#fff', letterSpacing: '-0.03em' }}>Stop duct-taping your tools</h2>
              </Reveal>
              <Reveal delay={0.1} style={{ display: 'flex', justifyContent: 'center', marginBottom: isMobile ? 40 : 64 }}>
                <div style={{ display: 'inline-flex', background: 'rgba(20,20,20,0.6)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 16, padding: 8, gap: 4 }}>
                  {features.map((f, i) => (
                    <button key={i} onClick={() => setActiveFeature(i)} style={{ padding: isMobile ? '10px 20px' : '12px 36px', borderRadius: 10, fontSize: 14, fontWeight: 600, color: activeFeature === i ? '#000' : 'rgba(255,255,255,0.5)', background: activeFeature === i ? 'var(--c-main)' : 'transparent', border: 'none', transition: 'all 0.4s cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' }}>{f.tabLabel}</button>
                  ))}
                </div>
              </Reveal>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile || isTablet ? '1fr' : '1fr 1.2fr', gap: isMobile ? 40 : 80, alignItems: 'center' }}>
                <Reveal delay={0.08} from="left">
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--c-main)', fontSize: 12, fontWeight: 400, marginBottom: 20, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    <span>✦</span><span>{features[activeFeature].tag}</span>
                  </div>
                  <h3 style={{ fontSize: isMobile ? 'clamp(36px,8vw,46px)' : 'clamp(44px,4vw,54px)', fontWeight: 400, color: '#fff', marginBottom: 20, letterSpacing: '-0.03em' }}>{features[activeFeature].title} your business</h3>
                  <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, lineHeight: 1.7, marginBottom: 40 }}>{features[activeFeature].desc}</p>
                  <RippleBtn className="cta-btn" style={{ padding: '16px 36px', borderRadius: 12, fontSize: 14 }} onClick={() => setModalOpen(true)}>Try It For Free →</RippleBtn>
                </Reveal>
                <Reveal delay={0.2} from="right"><div className="float-anim">{features[activeFeature].preview}</div></Reveal>
              </div>
            </div>
          </section>

          <SectionDivider
            isMobile={isMobile}
            isTablet={isTablet}
            activeWaitlistCount={activeWaitlistCount}
          />


        </div>
      </div>
    </div>
  );
};

export default Contact;