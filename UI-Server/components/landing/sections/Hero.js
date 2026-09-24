import React, { useRef } from 'react';
import { Reveal } from '../ui/Reveal';
import TrustedLogos from './TrustedLogos';

// Clean plate (no text baked in) + the dashboard as its own transparent
// asset, so every piece of UI here is a real component again: the badge,
// headline, subheading, prompt box and logo row are all live DOM, sized with
// clamp() rather than pinned to an image's coordinate space. That removes the
// whole class of problems the flat-plate approach had — nav collisions,
// letterbox gutters, and type that scaled with the artwork instead of with
// the reader.
const BG = '/assets/hero-space-bg.jpg';
const DASHBOARD = '/assets/dashboard-preview.webp';

const Hero = ({ isMobile, heroRef, onStartWithAI }) => {
  const inputRef = useRef(null);

  const submit = () => {
    onStartWithAI(inputRef.current ? inputRef.current.value.trim() : '');
  };

  const iconBtn = (label, path) => (
    <button type="button" className="prompt-v2-icon-btn" title={label} aria-label={label}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">{path}</svg>
    </button>
  );

  return (
    <section
      ref={heroRef}
      id="top"
      style={{
        position: 'relative',
        width: '100%',
        minHeight: '100vh',
        overflow: 'hidden',
        background: 'var(--hero-bg)',
        paddingBottom: 0,
      }}
    >
      {/* Earth plate. Sized to the full section WIDTH rather than cover,
          which does two things: the whole frame stays visible (cover was
          cropping ~24% of the width and losing the moon), and the horizon
          rises from 60% of the section to ~42%, so the logo row sits on the
          earth below it instead of floating above it in empty space — the
          arrangement in the reference. The section runs taller than the
          image, and the overlay below fades that remainder into the page. */}
      <div
        style={{
          position: 'absolute',
          // Lifted by a width-scaled amount. The plate's height tracks
          // viewport WIDTH (it's sized to full width at 3:2) while the
          // content stack is clamp-limited and nearly constant, so a fixed
          // percentage would let the horizon sink below the logo row on wide
          // screens. At 20vw the horizon clears the logo row by 10-150px
          // across 1280-2560, including after the content was raised.
          top: isMobile ? 0 : 'calc(120px - 20vw)',
          left: 0,
          right: 0,
          // Box matches the plate's own aspect, so the mask below fades
          // exactly at the image's lower edge rather than mid-artwork.
          height: isMobile ? '100%' : 'calc(100vw / 1.5)',
          backgroundImage: `url(${BG})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center top',
          backgroundRepeat: 'no-repeat',
          // Dissolve the bottom edge so the earth falls into shadow instead
          // of stopping on a hard horizontal line.
          maskImage: isMobile ? 'none' : 'linear-gradient(180deg, #000 84%, transparent 100%)',
          WebkitMaskImage: isMobile ? 'none' : 'linear-gradient(180deg, #000 84%, transparent 100%)',
          zIndex: 0,
        }}
      />
      {/* Legibility: darken the top so the nav and headline hold contrast,
          dissolve the bottom into the page colour. The sunrise band through
          the middle is deliberately left alone. */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(180deg, rgba(5,8,13,0.80) 0%, rgba(5,8,13,0.42) 16%, rgba(5,8,13,0.05) 36%, rgba(5,8,13,0) 56%, rgba(5,8,13,0.55) 86%, var(--hero-bg) 100%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      <div
        className="hero-entrance"
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          paddingLeft: isMobile ? 20 : 32,
          paddingRight: isMobile ? 20 : 32,
          paddingTop: isMobile ? 74 : 'clamp(48px, min(5.6vw, 9vh), 100px)',
          boxSizing: 'border-box',
        }}
      >
        {/* Headline */}
        <Reveal delay={0}>
          <h1
            style={{
              fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif",
              fontSize: isMobile ? 'clamp(30px, 8.8vw, 40px)' : 'clamp(26px, min(3.6vw, 6.2vh), 60px)',
              fontWeight: 700,
              lineHeight: 1.04,
              letterSpacing: '-0.035em',
              color: '#fff',
              margin: 0,
              maxWidth: 1000,
            }}
          >
            Turn your ideas into<br />
            <span className="hero-title-gradient">real software.</span>
          </h1>
        </Reveal>

        {/* Subheading */}
        <Reveal delay={0.06}>
          <p
            style={{
              color: 'rgba(245,247,250,0.66)',
              fontSize: isMobile ? 13.5 : 'clamp(12px, min(1vw, 1.7vh), 17px)',
              lineHeight: 1.55,
              fontWeight: 400,
              maxWidth: 660,
              margin: `${isMobile ? '12px' : 'clamp(8px, min(0.8vw, 1.4vh), 17px)'} auto 0`,
            }}
          >
            Design, build, deploy, and scale full-stack applications with AI.
          </p>
        </Reveal>

        {/* Prompt box */}
        <Reveal
          delay={0.13}
          style={{
            width: '100%',
            maxWidth: 'min(720px, 54vw, 104vh)',
            marginTop: isMobile ? 26 : 'clamp(18px, min(2.2vw, 3.6vh), 44px)',
          }}
        >
          <div
            className="prompt-v2 prompt-v2--lit"
            style={{
              borderRadius: isMobile ? 16 : 18,
              padding: isMobile ? '14px 14px 11px' : 'min(17px, 2.9vh) min(19px, 1.5vw) min(13px, 2.2vh)',
              textAlign: 'left',
            }}
          >
            <textarea
              ref={inputRef}
              className="prompt-v2-input"
              rows={isMobile ? 2 : 1}
              placeholder="Describe what you want to build..."
              aria-label="Describe what you want to build"
              style={{ fontSize: isMobile ? 14 : 'clamp(13px, min(0.98vw, 1.7vh), 16px)', height: isMobile ? 40 : 'min(26px, 4.2vh)' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: isMobile ? 10 : 'min(14px, 2.4vh)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {iconBtn('Add attachment', (
                  <>
                    <path d="M21 11.5V7a2 2 0 00-2-2H9L7 3H5a2 2 0 00-2 2v14a2 2 0 002 2h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M18 15v6M15 18h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </>
                ))}
                {iconBtn('Add image', (
                  <>
                    <rect x="3" y="4.5" width="18" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
                    <circle cx="8.6" cy="9.6" r="1.5" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M3.6 16.4l4.6-4a2 2 0 012.7.07l3 2.86a2 2 0 002.63.06l1.9-1.62a2 2 0 012.64.05l1.4 1.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </>
                ))}
                {iconBtn('Reference a website', (
                  <>
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M3 12h18M12 3c2.4 2.5 3.6 5.7 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.7-3.6-9S9.6 5.5 12 3z" stroke="currentColor" strokeWidth="1.6" />
                  </>
                ))}
              </div>

              <button
                type="button"
                className="prompt-v2-cta"
                onClick={submit}
                style={{ padding: isMobile ? '10px 16px' : 'min(11px, 1.7vh) min(21px, 1.6vw)', fontSize: isMobile ? 13 : 'clamp(12px, min(0.9vw, 1.55vh), 15px)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z" />
                </svg>
                Start with AI
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          </div>
        </Reveal>

        {/* Trusted by */}
        <Reveal delay={0.2} style={{ width: '100%', marginTop: isMobile ? 26 : 'clamp(14px, min(1.8vw, 3vh), 42px)' }}>
          <TrustedLogos isMobile={isMobile} />
        </Reveal>

      </div>

      {/* Dashboard preview — the supplied asset, kept transparent (PNG →
          WebP, 1199 KB → 157 KB) so its orange glow bleeds into the artwork
          rather than sitting on a visible box. Sits outside the padded
          content column so it can run to ~94% of the viewport, matching the
          reference's ~85%+ span. Capped at the asset's native 1974px so it
          never upscales into softness. */}
      <Reveal
        delay={0.27}
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          marginTop: isMobile ? 2 : 'max(-46px, -3.4vh)',
          // The fade ends at 90.5% of the image, so everything below that is
          // already fully transparent and safe to trim: 0.095 x (94vw/2.477)
          // = 3.6vw. Unlike the earlier attempt, the clip line sits at zero
          // opacity rather than 91%, so there's nothing to cut through.
          marginBottom: isMobile ? -14 : '-3.6vw',
        }}
      >
        <img
          src={DASHBOARD}
          alt="The Aakaar.io workspace: describe your app, AI designs and builds it, review and customise, then deploy."
          style={{
            display: 'block',
            width: isMobile ? '100%' : 'min(1974px, 98vw, 235vh)',
            maxWidth: isMobile ? '100%' : 'none',
            height: 'auto',
            margin: '0 auto',
            paddingLeft: isMobile ? 16 : 0,
            paddingRight: isMobile ? 16 : 0,
            boxSizing: 'border-box',
            maskImage: 'linear-gradient(180deg, #000 0%, #000 84%, rgba(0,0,0,0.5) 87.5%, transparent 90.5%)',
            WebkitMaskImage: 'linear-gradient(180deg, #000 0%, #000 84%, rgba(0,0,0,0.5) 87.5%, transparent 90.5%)',
          }}
        />
      </Reveal>
    </section>
  );
};

export default Hero;
