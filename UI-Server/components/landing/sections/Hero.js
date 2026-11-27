import React, { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Reveal } from '../ui/Reveal';
import ProductPreview from './ProductPreview';
import RequestHandoff, { requestChips } from '@/app/prompt-entry/_components/RequestHandoff';
import { featuresFor, guessProductType } from '@/app/prompt-entry/_components/blueprint';
import hc from './HeroComet.module.css';

// Night-side earth photo (dark horizon, blue rim, sunrise glow, city lights).
const EARTH = '/assets/hero-space-bg.jpg';
const MOON = '/assets/moon.webp';

// Example requests: the empty box cycles through them as its placeholder,
// and the chips under the box fill it.
const EXAMPLES = [
  { chip: 'Bakery booking site', prompt: 'A booking site for my bakery, with online orders and pickup slots' },
  { chip: 'Gym member CRM', prompt: 'A CRM for my gym to track members, plans and renewals' },
  { chip: 'Invoice tracker', prompt: 'An invoice tracker for my studio that flags overdue clients' },
  { chip: 'Photographer portfolio', prompt: 'A portfolio site for my photography with galleries and a booking form' },
];

// Desktop sizes are written in rendered pixels: the landing page is zoomed
// (.landing-zoom), so divide by the zoom to land on the intended size.
const Z = (px) => `calc(${px}px / var(--landing-zoom, 1))`;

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
  const earthRef = useRef(null);
  const moonRef = useRef(null);
  const moonDiscRef = useRef(null);
  // Moon spin: scroll adds a little turn, dragging spins it, and it coasts
  // to a stop. Offsets are background-position %, 200% = one full turn.
  const moonSpin = useRef({ scroll: 0, spin: 0, vel: 0, drag: null, moved: false });
  const [chips, setChips] = useState(null);
  const [phIndex, setPhIndex] = useState(0);

  // Rotate the example placeholder while the box is empty and unfocused.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const id = setInterval(() => {
      const el = inputRef.current;
      if (el && !el.value && document.activeElement !== el) setPhIndex((i) => (i + 1) % EXAMPLES.length);
    }, 3200);
    return () => clearInterval(id);
  }, []);

  // Slow scroll parallax: the earth sinks and turns a little, the moon drifts
  // up and rotates (its texture slides across the disc).
  useEffect(() => {
    if (reducedMotion() || !heroRef || !heroRef.current) return undefined;
    gsap.registerPlugin(ScrollTrigger);
    const st = { trigger: heroRef.current, start: 'top top', end: 'bottom top', scrub: 1.2 };
    const tweens = [
      gsap.to(earthRef.current, { y: isMobile ? 40 : 140, scale: 1.08, rotate: 2.2, ease: 'none', scrollTrigger: st }),
      gsap.to(moonRef.current, { y: isMobile ? -30 : -90, x: isMobile ? 16 : 60, rotate: 18, ease: 'none', scrollTrigger: { ...st } }),
      gsap.to(moonSpin.current, { scroll: 45, ease: 'none', scrollTrigger: { ...st }, onUpdate: () => paintMoon() }),
    ];
    return () => tweens.forEach((t) => { t.scrollTrigger && t.scrollTrigger.kill(); t.kill(); });
  }, [heroRef, isMobile]);

  function paintMoon() {
    const el = moonDiscRef.current;
    if (!el) return;
    const m = moonSpin.current;
    const pos = (((m.scroll + m.spin) % 200) + 200) % 200;
    el.style.backgroundPosition = `${pos}% 50%`;
  }

  // Coast after a drag or a click, slowing with friction.
  useEffect(() => {
    const tick = () => {
      const m = moonSpin.current;
      if (m.drag || Math.abs(m.vel) < 0.01) return;
      m.spin += m.vel;
      m.vel *= 0.95;
      paintMoon();
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  const moonDown = (e) => {
    const m = moonSpin.current;
    m.drag = { x: e.clientX, t: performance.now() };
    m.moved = false;
    m.vel = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moonMove = (e) => {
    const m = moonSpin.current;
    if (!m.drag) return;
    const dx = e.clientX - m.drag.x;
    if (Math.abs(dx) > 2) m.moved = true;
    const w = e.currentTarget.offsetWidth || 54;
    // Dragging right turns the near face right: the texture moves with the pointer.
    const d = (-dx / w) * 100;
    m.spin += d;
    m.vel = d;
    m.drag.x = e.clientX;
    paintMoon();
  };
  const moonUp = () => {
    const m = moonSpin.current;
    if (!m.drag) return;
    m.drag = null;
    if (!m.moved) m.vel = reducedMotion() ? 0 : -6;
    if (reducedMotion()) m.vel = 0;
  };
  const moonKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const m = moonSpin.current;
    if (reducedMotion()) { m.spin -= 25; paintMoon(); } else m.vel = -6;
  };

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

  const fillExample = (text) => {
    const el = inputRef.current;
    if (!el || chips) return;
    el.value = text;
    el.focus({ preventScroll: true });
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
      style={{ position: 'relative', width: '100%', overflow: 'hidden', background: 'var(--hero-bg)', paddingBottom: 0 }}
    >
      {/* Sky: faint static stars and the night-side earth low behind the window. */}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        <div className="hero-stars" />
        <span className={hc.comet} />
        <div
          ref={earthRef}
          className="hero-earth"
          style={{
            backgroundImage: `url(${EARTH})`,
            width: isMobile ? 'calc(260 * var(--zvw))' : 'calc(180 * var(--zvw))',
            left: isMobile ? 'calc(-80 * var(--zvw))' : 'calc(-40 * var(--zvw))',
            height: isMobile ? 'calc(260 * var(--zvw) / 1.5)' : 'calc(180 * var(--zvw) / 1.5)',
            // The photo's horizon crest sits at 44% of its height; put it just
            // behind the top of the app window.
            top: isMobile ? 'calc(78 * var(--zvh) - 0.44 * 260 * var(--zvw) / 1.5)' : 'calc(73 * var(--zvh) - 0.44 * 180 * var(--zvw) / 1.5)',
          }}
        />
      </div>

      {/* The moon sits above the content so it can be dragged to spin. */}
      <div
        ref={moonRef}
        className="hero-moon-wrap"
        style={{
          width: isMobile ? 28 : Z(54),
          height: isMobile ? 28 : Z(54),
          left: isMobile ? 10 : `calc(50% - ${Z(560)})`,
          top: isMobile ? 172 : Z(208),
        }}
      >
        <div
          ref={moonDiscRef}
          className="hero-moon"
          role="button"
          tabIndex={0}
          aria-label="Spin the moon"
          title="Drag to spin"
          style={{ backgroundImage: `url(${MOON})` }}
          onPointerDown={moonDown}
          onPointerMove={moonMove}
          onPointerUp={moonUp}
          onPointerCancel={moonUp}
          onKeyDown={moonKey}
        />
      </div>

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
          paddingTop: isMobile ? 96 : Z(150),
          boxSizing: 'border-box',
        }}
      >
        <Reveal delay={0}>
          <span className="hero-new-pill">
            <b>New</b> Full-stack apps from a single prompt
          </span>
        </Reveal>

        <Reveal delay={0.05}>
          <h1
            style={{
              fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif",
              fontSize: isMobile ? 'clamp(34px, calc(10 * var(--zvw)), 46px)' : `min(${Z(80)}, calc(5.6 * var(--zvw)), calc(8.9 * var(--zvh)))`,
              fontWeight: 700,
              lineHeight: 1.02,
              letterSpacing: '-0.035em',
              color: '#fff',
              margin: 0,
              marginTop: isMobile ? 18 : Z(24),
            }}
          >
            Skip the build queue.<br />
            <span style={{ color: 'var(--c-main)' }}>Ship it live.</span>
          </h1>
        </Reveal>

        <Reveal delay={0.09}>
          <p style={{ margin: 0, marginTop: isMobile ? 16 : Z(22), maxWidth: isMobile ? 420 : Z(600), fontSize: isMobile ? '1rem' : Z(18), lineHeight: 1.55, color: 'var(--hero-text-secondary)' }}>
            Describe your idea. AakaarIO designs, builds and deploys a real full-stack app, live in minutes and yours to keep editing.
          </p>
        </Reveal>

        <Reveal
          delay={0.13}
          style={{ width: '100%', maxWidth: isMobile ? '100%' : Z(720), marginTop: isMobile ? 24 : Z(32) }}
        >
          <div
            ref={boxRef}
            className="prompt-v2 prompt-v2--lit"
            data-handoff={chips ? 'true' : undefined}
            style={{ position: 'relative', borderRadius: isMobile ? 15 : Z(16), padding: isMobile ? '14px 13px 11px' : `${Z(16)} ${Z(16)} ${Z(14)}`, textAlign: 'left' }}
          >
            <textarea
              ref={inputRef}
              className="prompt-v2-input"
              rows={isMobile ? 2 : 1}
              placeholder={EXAMPLES[phIndex].prompt}
              readOnly={!!chips}
              aria-label="Describe what you want to build"
              style={{ fontSize: isMobile ? '1rem' : Z(16), lineHeight: 1.5, minHeight: isMobile ? 48 : Z(28), height: 'auto' }}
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
                style={{ padding: isMobile ? '0 18px' : '0 calc(18px / var(--landing-zoom, 1))', minHeight: isMobile ? 44 : 'calc(42px / var(--landing-zoom, 1))', fontSize: isMobile ? '0.9375rem' : 'calc(0.9375rem / var(--landing-zoom, 1))', whiteSpace: 'nowrap', flexShrink: 0 }}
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

          <div className="hero-chips" role="group" aria-label="Try an example" style={{ marginTop: isMobile ? 14 : Z(18) }}>
            {EXAMPLES.map((ex) => (
              <button key={ex.chip} type="button" className="hero-chip" onClick={() => fillExample(ex.prompt)}>
                {ex.chip}
              </button>
            ))}
          </div>
        </Reveal>
      </div>

      <ProductPreview isMobile={isMobile} />
      <div className="hero-bottom-fade" aria-hidden="true" />
    </section>
  );
};

export default Hero;
