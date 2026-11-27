'use client';

import React, { useRef, useLayoutEffect, useEffect, useCallback, useId, useState } from 'react';
import gsap from 'gsap';
import { RippleBtn } from './Button.js';
import { LogoMark } from '../sections/Footer';
import { zoomOf } from './zoom';

// ─── Liquid glass floating nav ───────────────────────────────────────────
//
// Three layers make the "liquid glass" read, researched against the current
// (2026) implementations of Apple's Liquid Glass on the web:
//
//  1. Base glass — backdrop-filter blur + a gradient rim (.floating-nav /
//     ::before in globals.css). Once the page scrolls it tightens and darkens
//     (.floating-nav--scrolled) so it stays legible over busy sections.
//  2. A decorative distortion sheen: a soft gradient layer warped through an
//     SVG feTurbulence -> feDisplacementMap filter, which bends light the
//     way blur()/saturate() alone can't. Applying that filter to
//     backdrop-filter itself only renders in Chromium (Safari/Firefox drop
//     it silently) — so it's applied to this static gradient overlay
//     instead, never to the live backdrop or to any text. That keeps it both
//     cross-browser and unable to blur the logo or links.
//  3. GSAP-driven liquid motion: a pill that glides and squashes/stretches
//     between nav links on hover or keyboard focus (gsap.quickTo, elastic
//     ease), a specular sheen that tracks the cursor across the glass, and a
//     staggered entrance. All are event-driven tweens that start and stop —
//     no permanent rAF loop, in keeping with the performance work already
//     done elsewhere on this page.
//
// The link whose section is on screen gets a small glowing dot
// (IntersectionObserver, so no scroll handler of its own).
//
// prefers-reduced-motion disables the pill glide, cursor sheen, and entrance
// spring; the nav still renders and works, just without the motion.

export default function FloatingNav({
  isMobile,
  navScrolled,
  links,
  onNavigate,
  onLogoClick,
  onSignIn,
  onGetStarted,
  menuOpen,
  setMenuOpen,
}) {
  const navRef = useRef(null);
  const linksRef = useRef(null);
  const pillRef = useRef(null);
  const sheenRef = useRef(null);
  const turbRef = useRef(null);
  const wrapRef = useRef(null);
  // useId(), not a ref — the id is read during render (filter id="...") and
  // refs can't be accessed there; useId() is React's render-safe stable id.
  const filterId = `liquidGlassNav-${useId().replace(/:/g, '')}`;
  const [active, setActive] = useState(null);

  const pillMove = useRef(null);
  const pillWidth = useRef(null);
  const sheenMove = useRef(null);
  const pillShown = useRef(false);

  const reduceMotion = useCallback(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    []
  );

  // ── Entrance: the glass drops in with a liquid overshoot and squash, then
  //     its contents follow in a short stagger. ──
  useLayoutEffect(() => {
    if (!wrapRef.current) return;
    const ctx = gsap.context(() => {
      const parts = gsap.utils.toArray('[data-nav-part]');
      if (reduceMotion()) {
        gsap.set(wrapRef.current, { opacity: 1, y: 0 });
        gsap.set(parts, { opacity: 1, y: 0 });
        return;
      }
      gsap
        .timeline({ delay: 0.15 })
        .fromTo(
          wrapRef.current,
          { opacity: 0, y: -34, scaleY: 0.72, transformOrigin: '50% 0%' },
          { opacity: 1, y: 0, scaleY: 1, duration: 1.1, ease: 'elastic.out(1, 0.62)' }
        )
        .fromTo(
          parts,
          { opacity: 0, y: -8,},
          { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out', stagger: 0.05, clearProps: 'filter' },
          0.25
        );
    }, wrapRef);
    return () => ctx.revert();
  }, [reduceMotion, isMobile]);

  // ── GSAP quickTo setters, rebuilt whenever the nav's own size changes so
  //     the pill/sheen travel distances stay correct after a reflow. ──
  useLayoutEffect(() => {
    if (!navRef.current || !pillRef.current || !sheenRef.current) return;
    pillMove.current = gsap.quickTo(pillRef.current, 'x', { duration: 0.55, ease: 'elastic.out(1, 0.55)' });
    pillWidth.current = gsap.quickTo(pillRef.current, 'width', { duration: 0.4, ease: 'power3.out' });
    sheenMove.current = gsap.quickTo(sheenRef.current, 'x', { duration: 0.35, ease: 'power2.out' });
  }, [isMobile]);

  // ── Which in-page section is on screen. Route links (id starts with "/")
  //     and placeholders (no id) never light up. ──
  useEffect(() => {
    const ids = links.map((l) => l.id).filter((id) => id && !id.startsWith('/'));
    const els = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const seen = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => seen.set(e.target.id, e.isIntersecting));
        setActive(ids.find((id) => seen.get(id)) ?? null);
      },
      { rootMargin: '-40% 0px -55% 0px' }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [links]);

  const movePillTo = (el) => {
    if (reduceMotion() || !linksRef.current || !pillRef.current) return;
    const linkRect = el.getBoundingClientRect();
    const hostRect = linksRef.current.getBoundingClientRect();
    const z = zoomOf(linksRef.current);
    const x = (linkRect.left - hostRect.left) / z;
    const w = linkRect.width / z;
    if (!pillShown.current) {
      // First touch: appear in place, growing out of the link, instead of
      // sliding in from the left edge.
      gsap.set(pillRef.current, { x, width: w, scale: 0.85 });
      // quickTo(value, start): restart from here so the next glide begins at x
      pillMove.current?.(x, x);
      pillWidth.current?.(w, w);
      gsap.to(pillRef.current, { opacity: 1, scale: 1, duration: 0.35, ease: 'back.out(2)' });
      pillShown.current = true;
      return;
    }
    pillMove.current?.(x);
    pillWidth.current?.(w);
    gsap.to(pillRef.current, { opacity: 1, scale: 1, duration: 0.25 });
  };

  const hidePill = () => {
    if (!pillRef.current) return;
    pillShown.current = false;
    gsap.to(pillRef.current, { opacity: 0, scale: 0.9, duration: 0.3 });
  };

  const handleNavMouseMove = (e) => {
    if (reduceMotion() || !navRef.current || !sheenRef.current) return;
    const rect = navRef.current.getBoundingClientRect();
    const z = zoomOf(navRef.current);
    sheenMove.current?.((e.clientX - rect.left) / z);
    gsap.to(sheenRef.current, { y: (e.clientY - rect.top) / z, opacity: 0.55, duration: 0.3, overwrite: 'auto' });
  };

  const handleNavMouseLeave = () => {
    if (!sheenRef.current) return;
    gsap.to(sheenRef.current, { opacity: 0, duration: 0.4 });
  };

  // One-shot ripple through the distortion filter: retunes the turbulence's
  // baseFrequency briefly then relaxes it back, like the glass flexing.
  // Finite tween, not a loop.
  const rippleFilter = useCallback(() => {
    if (reduceMotion() || !turbRef.current) return;
    gsap.fromTo(
      turbRef.current,
      { attr: { baseFrequency: '0.006 0.01' } },
      { attr: { baseFrequency: '0.014 0.022' }, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: 1 }
    );
  }, [reduceMotion]);

  const handleGetStarted = () => {
    rippleFilter();
    onGetStarted();
  };

  return (
    <div
      ref={wrapRef}
      className="landing-zoom"
      style={{
        position: 'fixed',
        top: 10,
        left: 0,
        right: 0,
        zIndex: 10000,
        display: 'flex',
        justifyContent: 'center',
        padding: '0 20px',
      }}
    >
      {/* SVG filter def — zero-size, referenced by .liquid-nav-distort's
          `filter: url(#id)`. Never attached to backdrop-filter (Chromium-
          only there) or to any element carrying real text. */}
      <svg aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0 }}>
        <filter id={filterId} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence
            ref={turbRef}
            type="fractalNoise"
            baseFrequency="0.01 0.016"
            numOctaves="2"
            seed="6"
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation="1.4" result="softNoise" />
          <feDisplacementMap in="SourceGraphic" in2="softNoise" scale="9" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      <nav
        ref={navRef}
        aria-label="Main"
        className={`floating-nav${navScrolled ? ' floating-nav--scrolled' : ''}`}
        onMouseMove={handleNavMouseMove}
        onMouseLeave={handleNavMouseLeave}
        onMouseEnter={rippleFilter}
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isMobile ? '5px 5px 5px 14px' : 'calc(5px / var(--landing-zoom, 1)) calc(6px / var(--landing-zoom, 1)) calc(5px / var(--landing-zoom, 1)) calc(18px / var(--landing-zoom, 1))',
          width: '100%',
          height: isMobile ? 52 : 'calc(56px / var(--landing-zoom, 1))',
          boxSizing: 'border-box',
        }}
      >
        {/* GSAP cursor sheen: a soft light that tracks the pointer across
            the glass surface. */}
        <div ref={sheenRef} aria-hidden="true" className="liquid-nav-sheen" />

        {/* Logo — resets the custom scroll state, not a raw #top anchor
            jump (the page hijacks the wheel via a transform wrapper, so a
            native hash jump would desync currentY/targetY from the DOM). */}
        <button
          data-nav-part
          className="nav-logo"
          aria-label="AakaarIO, back to top"
          onClick={onLogoClick}
          style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          {/* the wordmark as the footer sets it: the "A" logo mark stands in for the first letter */}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.04em', fontFamily: "'Sora', 'Plus Jakarta Sans', sans-serif", fontSize: isMobile ? 22 : 'calc(24px / var(--landing-zoom, 1))', fontWeight: 700, lineHeight: 1, letterSpacing: '-0.045em' }}>
            <span className="nav-logo-mark"><LogoMark /></span>
            <span style={{ color: 'var(--hero-text)' }}>
              akaar<span style={{ color: 'var(--hero-orange)' }}>IO</span>
            </span>
          </span>
        </button>

        {!isMobile ? (
          <>
            {/* Center links, with the GSAP liquid pill gliding behind
                whichever one is hovered or focused. */}
            <div
              ref={linksRef}
              className="floating-nav-links"
              onMouseLeave={hidePill}
              style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 }}
            >
              <div ref={pillRef} aria-hidden="true" className="liquid-nav-pill" />
              {links.map((link) => (
                <button
                  key={link.label}
                  data-nav-part
                  className={`floating-nav-link${active && link.id === active ? ' is-active' : ''}`}
                  aria-current={active && link.id === active ? 'location' : undefined}
                  onMouseEnter={(e) => movePillTo(e.currentTarget)}
                  onFocus={(e) => e.currentTarget.matches(':focus-visible') && movePillTo(e.currentTarget)}
                  onBlur={hidePill}
                  onClick={() => onNavigate(link.id)}
                >
                  {link.label}
                  {link.hasDropdown && (
                    <svg className="floating-nav-chev" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  )}
                </button>
              ))}
            </div>

            {/* Right: sign in, get started */}
            <div className="floating-nav-actions" style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <button data-nav-part className="nav-signin" onClick={onSignIn}>
                Sign in
              </button>
              <span data-nav-part style={{ display: 'inline-flex' }}>
                <RippleBtn className="prompt-v2-cta nav-cta" style={{ fontSize: "calc(14px / var(--landing-zoom, 1))", padding: '0 calc(16px / var(--landing-zoom, 1))', minHeight: 'calc(36px / var(--landing-zoom, 1))', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }} onClick={handleGetStarted}>
                  Get Started
                  <svg className="nav-cta-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </RippleBtn>
              </span>
            </div>
          </>
        ) : (
          <button
            data-nav-part
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className={`nav-burger${menuOpen ? ' is-open' : ''}`}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <span /><span /><span />
          </button>
        )}
      </nav>

      {isMobile && menuOpen && (
        <div className="nav-mobile-menu">
          <div style={{ padding: '4px 10px 6px' }}>
            {links.map((link, i) => (
              <button
                key={link.label}
                className={`nav-mobile-link${active && link.id === active ? ' is-active' : ''}`}
                style={{ animationDelay: `${60 + i * 45}ms` }}
                onClick={() => onNavigate(link.id)}
              >
                {link.label}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              </button>
            ))}
            <div className="nav-mobile-actions" style={{ animationDelay: `${60 + links.length * 45}ms` }}>
              <button onClick={onSignIn} className="nav-signin" style={{ flex: 1, fontSize: "calc(0.875rem / var(--landing-zoom, 1))", padding: '12px 0' }}>Sign in</button>
              <RippleBtn className="prompt-v2-cta" style={{ flex: 1, fontSize: "calc(0.875rem / var(--landing-zoom, 1))", padding: '12px 0', justifyContent: 'center' }} onClick={onGetStarted}>Get Started</RippleBtn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
