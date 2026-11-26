import React, { useRef, useState } from 'react';
import { Reveal } from '../ui/Reveal';
import TrustedLogos from './TrustedLogos';
import ProductPreview from './ProductPreview';
import RequestHandoff, { requestChips } from '@/app/prompt-entry/_components/RequestHandoff';
import { featuresFor, guessProductType } from '@/app/prompt-entry/_components/blueprint';

// Clean plate (no text baked in) + the dashboard as its own transparent
// asset, so every piece of UI here is a real component again: the badge,
// headline, subheading, prompt box and logo row are all live DOM, sized with
// clamp() rather than pinned to an image's coordinate space. That removes the
// whole class of problems the flat-plate approach had — nav collisions,
// letterbox gutters, and type that scaled with the artwork instead of with
// the reader.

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

  // An empty box goes straight to BuildIO; a written request plays the
  // "User request" read-back in the box, then opens BuildIO with it.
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
        minHeight: 'calc(100 * var(--zvh))',
        overflow: 'hidden',
        background: 'var(--hero-bg)',
        paddingBottom: 0,
      }}
    >
      {/* Plain dark background: no photo, glow or decoration behind the prompt. */}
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
            <span style={{ color: 'var(--c-main)' }}>Ship it live.</span>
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
              style={{ fontSize: isMobile ? '1rem' : 'calc(1rem / var(--landing-zoom, 1))', lineHeight: 1.5, minHeight: isMobile ? 48 : 'calc(28px / var(--landing-zoom, 1))', height: 'auto' }}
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
                style={{ padding: isMobile ? '0 18px' : '0 calc(18px / var(--landing-zoom, 1))', minHeight: isMobile ? 44 : 'calc(42px / var(--landing-zoom, 1))', fontSize: isMobile ? '0.9375rem' : 'calc(0.9375rem / var(--landing-zoom, 1))' }}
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

        {/* Works with: real integrations, not customer logos */}
        <Reveal delay={0.2} style={{ width: '100%', marginTop: isMobile ? 26 : 'clamp(14px, min(calc(1.8 * var(--zvw)), calc(3 * var(--zvh))), 42px)' }}>
          <TrustedLogos isMobile={isMobile} />
        </Reveal>

      </div>

      {/* Product window, drawn as real UI (no baked-in glow image). */}
      <ProductPreview isMobile={isMobile} />
    </section>
  );
};

export default Hero;
