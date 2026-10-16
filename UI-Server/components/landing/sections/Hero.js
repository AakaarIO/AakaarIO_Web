import React, { useRef, useState } from 'react';
import { Reveal } from '../ui/Reveal';
import TrustedLogos from './TrustedLogos';
import RequestHandoff, { requestChips } from '@/app/prompt-entry/_components/RequestHandoff';
import { featuresFor, guessProductType } from '@/app/prompt-entry/_components/blueprint';

// Clean plate (no text baked in) + the dashboard as its own transparent
// asset, so every piece of UI here is a real component again: the badge,
// headline, subheading, prompt box and logo row are all live DOM, sized with
// clamp() rather than pinned to an image's coordinate space. That removes the
// whole class of problems the flat-plate approach had — nav collisions,
// letterbox gutters, and type that scaled with the artwork instead of with
// the reader.
const BG = '/assets/hero-space-bg.jpg';
const DASHBOARD = '/assets/dashboard-preview.webp';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The box zooms toward the viewer and fades, then the next page opens.
function playBoxExit(box, go) {
  if (!box || reducedMotion()) {
    go();
    return;
  }
  const zoom = box.animate(
    [
      { transform: 'scale(1.025)', opacity: 1 },
      { transform: 'scale(1.25)', opacity: 0 },
    ],
    { duration: 450, easing: 'cubic-bezier(0.55, 0, 1, 0.45)', fill: 'forwards' }
  );
  // A hidden tab pauses animations; go anyway after a moment.
  let gone = false;
  const once = () => {
    if (gone) return;
    gone = true;
    go();
  };
  zoom.onfinish = once;
  setTimeout(once, 900);
}

const Hero = ({ isMobile, heroRef, onStartWithAI }) => {
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const sentRef = useRef('');
  const [chips, setChips] = useState(null);

  // An empty box goes straight to Build.io; a written request plays the
  // "User request" read-back in the box, then opens Build.io with it.
  const submit = () => {
    if (chips) return;
    const text = inputRef.current ? inputRef.current.value.trim() : '';
    if (!text) {
      onStartWithAI('');
      return;
    }
    sentRef.current = text;
    inputRef.current?.blur();
    const type = guessProductType(text, 'fullstack');
    setChips(requestChips({ prompt: text, template: null, type, features: featuresFor(type, []) }));
  };

  const finish = () => playBoxExit(boxRef.current, () => onStartWithAI(sentRef.current));

  const iconBtn = (label, path) => (
    <button type="button" className="prompt-v2-icon-btn" title={label} aria-label={label}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">{path}</svg>
    </button>
  );

  return (
    <section
      ref={heroRef}
      id="top"
      style={{
        position: 'relative',
        width: '100%',
        minHeight: 'calc(100 * var(--zvh))',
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
        className="hero-bg-plate"
        style={{
          position: 'absolute',
          // Lifted by a width-scaled amount. The plate's height tracks
          // viewport WIDTH (it's sized to full width at 3:2) while the
          // content stack is clamp-limited and nearly constant, so a fixed
          // percentage would let the horizon sink below the logo row on wide
          // screens. At 20vw the horizon clears the logo row by 10-150px
          // across 1280-2560, including after the content was raised.
          top: isMobile ? 0 : 'calc(120px - calc(20 * var(--zvw)))',
          left: 0,
          right: 0,
          // Box matches the plate's own aspect, so the mask below fades
          // exactly at the image's lower edge rather than mid-artwork.
          height: isMobile ? '100%' : 'calc(calc(100 * var(--zvw)) / 1.5)',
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
          paddingTop: isMobile ? 74 : 'clamp(88px, min(calc(6.4 * var(--zvw)), calc(10.2 * var(--zvh))), 130px)',
          boxSizing: 'border-box',
        }}
      >
        {/* Headline — plain, solid, no hover effect. */}
        <Reveal delay={0}>
          <h1
            style={{
              fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif",
              fontSize: isMobile ? 'clamp(30px, calc(8.8 * var(--zvw)), 40px)' : 'clamp(26px, min(calc(3.6 * var(--zvw)), calc(6.2 * var(--zvh))), 60px)',
              fontWeight: 700,
              lineHeight: 1.04,
              letterSpacing: '-0.035em',
              color: '#fff',
              margin: 0,
              maxWidth: 1000,
            }}
          >
            Skip the build queue.<br />
            <span className="hero-title-gradient">Ship it live.</span>
          </h1>
        </Reveal>

        {/* Prompt box */}
        <Reveal
          delay={0.13}
          style={{
            width: '100%',
            maxWidth: 'min(660px, calc(50 * var(--zvw)), calc(96 * var(--zvh)))',
            marginTop: isMobile ? 26 : 'clamp(18px, min(calc(2.2 * var(--zvw)), calc(3.6 * var(--zvh))), 44px)',
          }}
        >
          <div
            ref={boxRef}
            className="prompt-v2 prompt-v2--lit"
            data-handoff={chips ? 'true' : undefined}
            style={{
              position: 'relative',
              borderRadius: isMobile ? 15 : 16,
              padding: isMobile ? '14px 13px 11px' : 'min(15px, calc(2.2 * var(--zvh))) min(18px, calc(1.4 * var(--zvw))) min(12px, calc(1.8 * var(--zvh)))',
              textAlign: 'left',
            }}
          >
            <textarea
              ref={inputRef}
              className="prompt-v2-input"
              rows={isMobile ? 2 : 1}
              placeholder="Describe what you want to build..."
              readOnly={!!chips}
              aria-label="Describe what you want to build"
              style={{ fontSize: isMobile ? 13.5 : 'clamp(12.5px, min(calc(0.95 * var(--zvw)), calc(1.7 * var(--zvh))), 15px)', height: isMobile ? 38 : 'min(26px, calc(3.9 * var(--zvh)))' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: isMobile ? 9 : 'min(12px, calc(2 * var(--zvh)))' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 7 : 9 }}>
                {iconBtn('Add attachment', (
                  <path d="M21.4 11.1l-8.9 8.9a5.5 5.5 0 01-7.8-7.8l8.9-8.9a3.7 3.7 0 015.2 5.2l-8.9 8.9a1.8 1.8 0 01-2.6-2.6l8.2-8.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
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
                style={{ padding: isMobile ? '10px 15px' : 'min(10px, calc(1.6 * var(--zvh))) min(18px, calc(1.4 * var(--zvw)))', fontSize: isMobile ? 12.5 : 'clamp(11.5px, min(calc(0.85 * var(--zvw)), calc(1.5 * var(--zvh))), 13.5px)' }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M10 3l1.8 5.4L17 10l-5.2 1.6L10 17l-1.8-5.4L3 10l5.2-1.6L10 3z" />
                  <path d="M18.5 13.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" />
                </svg>
                Start with AI
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            </div>

            {chips && <RequestHandoff bare chips={chips} onDone={finish} />}
          </div>
        </Reveal>

        {/* Trusted by */}
        <Reveal delay={0.2} style={{ width: '100%', marginTop: isMobile ? 26 : 'clamp(14px, min(calc(1.8 * var(--zvw)), calc(3 * var(--zvh))), 42px)' }}>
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
          className="hero-focus-fade brand-tinted"
          src={DASHBOARD}
          alt="The Aakaar.io workspace: describe your app, AI designs and builds it, review and customise, then deploy."
          style={{
            display: 'block',
            width: isMobile ? '100%' : 'min(1974px, calc(98 * var(--zvw)), calc(235 * var(--zvh)))',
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
