'use client';

import React, { useRef, useLayoutEffect, useCallback, useId } from 'react';
import gsap from 'gsap';
import { RippleBtn } from './Button.js';
import { LogoMark } from '../sections/Footer';
import { zoomOf } from './zoom';

// ─── Liquid glass floating nav ───────────────────────────────────────────
//
// Three layers make the "liquid glass" read, researched against the current
// (2026) implementations of Apple's Liquid Glass on the web:
//
//  1. Base glass — unchanged: backdrop-filter blur + the gradient rim this
//     nav already had (.floating-nav / ::before in globals.css).
//  2. A decorative distortion sheen: a soft gradient layer warped through an
//     SVG feTurbulence -> feDisplacementMap filter, which bends light the
//     way blur()/saturate() alone can't. Applying that filter to
//     backdrop-filter itself only renders in Chromium (Safari/Firefox drop
//     it silently) — so it's applied to this static gradient overlay
//     instead, never to the live backdrop or to any text. That keeps it both
//     cross-browser and unable to blur the logo or links.
//  3. GSAP-driven liquid motion: a pill that glides and squashes/stretches
//     between nav links on hover (gsap.quickTo, elastic ease), and a
//     specular sheen that tracks the cursor across the glass. Both are
//     event-driven tweens that start and stop — no permanent rAF loop, in
//     keeping with the performance work already done elsewhere on this page.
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

  const pillMove = useRef(null);
  const pillWidth = useRef(null);
  const sheenMove = useRef(null);

  const reduceMotion = useCallback(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    []
  );

  // ── Entrance: a liquid "settle" rather than the previous CSS slide-down —
  //     drops in with a slight overshoot and squash, then relaxes flat. ──
  useLayoutEffect(() => {
    if (!wrapRef.current) return;
    const ctx = gsap.context(() => {
      if (reduceMotion()) {
        gsap.set(wrapRef.current, { opacity: 1, y: 0 });
        return;
      }
      gsap.fromTo(
        wrapRef.current,
        { opacity: 0, y: -34, scaleY: 0.72, transformOrigin: '50% 0%' },
        { opacity: 1, y: 0, scaleY: 1, duration: 1.1, ease: 'elastic.out(1, 0.62)', delay: 0.15 }
      );
    }, wrapRef);
    return () => ctx.revert();
  }, [reduceMotion]);

  // ── GSAP quickTo setters, rebuilt whenever the nav's own size changes so
  //     the pill/sheen travel distances stay correct after a reflow. ──
  useLayoutEffect(() => {
    if (!navRef.current || !pillRef.current || !sheenRef.current) return;
    pillMove.current = gsap.quickTo(pillRef.current, 'x', { duration: 0.55, ease: 'elastic.out(1, 0.55)' });
    pillWidth.current = gsap.quickTo(pillRef.current, 'width', { duration: 0.4, ease: 'power3.out' });
    sheenMove.current = gsap.quickTo(sheenRef.current, 'x', { duration: 0.35, ease: 'power2.out' });
  }, [isMobile]);

  const handleLinkEnter = (e) => {
    if (reduceMotion() || !linksRef.current || !pillRef.current) return;
    const linkRect = e.currentTarget.getBoundingClientRect();
    const hostRect = linksRef.current.getBoundingClientRect();
    const z = zoomOf(linksRef.current);
    const x = (linkRect.left - hostRect.left) / z;
    pillMove.current?.(x);
    pillWidth.current?.(linkRect.width / z);
    gsap.to(pillRef.current, { opacity: 1, duration: 0.25 });
  };

  const handleLinksLeave = () => {
    if (!pillRef.current) return;
    gsap.to(pillRef.current, { opacity: 0, duration: 0.3 });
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
        top: isMobile ? 10 : 10,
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
        className="floating-nav"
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
          padding: isMobile ? '5px 5px 5px 14px' : '5px 5px 5px 18px',
          width: '100%',
          maxWidth: 720,
          height: isMobile ? 42 : 44,
          boxSizing: 'border-box',
        }}
      >
        {/* Distortion sheen — a soft diagonal gradient bent through the SVG
            filter, blended over the glass. This is what reads as "liquid"
            rather than flat frosted glass. */}
        <div
          aria-hidden="true"
          className="liquid-nav-distort"
          style={{ filter: `url(#${filterId})` }}
        />

        {/* GSAP cursor sheen: a soft light that tracks the pointer across
            the glass surface. */}
        <div ref={sheenRef} aria-hidden="true" className="liquid-nav-sheen" />

        {/* Logo — resets the custom scroll state, not a raw #top anchor
            jump (the page hijacks the wheel via a transform wrapper, so a
            native hash jump would desync currentY/targetY from the DOM). */}
        <button
          onClick={onLogoClick}
          style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          {/* the wordmark as the footer sets it: the "A" logo mark stands in for the first letter */}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.04em', fontFamily: "'Sora', 'Plus Jakarta Sans', sans-serif", fontSize: isMobile ? 19 : 18, fontWeight: 700, lineHeight: 1, letterSpacing: '-0.045em' }}>
            <LogoMark />
            <span style={{ color: 'var(--hero-text)' }}>
              akaar<span style={{ color: 'var(--hero-orange)' }}>.io</span>
            </span>
          </span>
        </button>

        {!isMobile ? (
          <>
            {/* Center links, with the GSAP liquid pill gliding behind
                whichever one is hovered. */}
            <div
              ref={linksRef}
              onMouseLeave={handleLinksLeave}
              style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 22 }}
            >
              <div ref={pillRef} aria-hidden="true" className="liquid-nav-pill" />
              {links.map((link) => (
                <button
                  key={link.label}
                  className="floating-nav-link"
                  style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontFamily: 'inherit' }}
                  onMouseEnter={handleLinkEnter}
                  onClick={() => onNavigate(link.id)}
                >
                  {link.label}
                  {link.hasDropdown && (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.75 }}>
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  )}
                </button>
              ))}
            </div>

            {/* Right: theme icon, sign in, get started */}
            <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 7 }}>
              <button className="nav-theme-btn" aria-label="Toggle theme" title="Dark mode (site is dark-only for now)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
              </button>
              <button
                onClick={onSignIn}
                style={{ fontSize: 11.5, color: 'var(--hero-text)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', padding: '6px 13px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.2s ease', whiteSpace: 'nowrap' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
              >
                Sign in
              </button>
              <RippleBtn className="prompt-v2-cta" style={{ fontSize: 11.5, padding: '7px 15px', whiteSpace: 'nowrap' }} onClick={handleGetStarted}>
                Get Started
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </RippleBtn>
            </div>
          </>
        ) : (
          <button onClick={() => setMenuOpen((o) => !o)} style={{ position: 'relative', zIndex: 2, padding: 8, background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: 999 }}>
            {menuOpen ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>
            )}
          </button>
        )}
      </nav>

      {isMobile && menuOpen && (
        <div style={{ position: 'absolute', top: 'calc(100% + 12px)', left: 16, right: 16, background: 'rgba(15,21,28,0.97)', backdropFilter: 'blur(24px)', borderRadius: 24, border: '1px solid rgba(255,255,255,0.12)', padding: '10px', boxShadow: '0 24px 70px rgba(0,0,0,0.7)', animation: 'mobileMenuIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both' }}>
          <div style={{ padding: '4px 10px 6px' }}>
            {links.map((link) => (
              <button key={link.label} onClick={() => onNavigate(link.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '14px 6px', background: 'transparent', border: 'none', borderBottom: '1px solid rgba(255,255,255,0.07)', color: 'var(--hero-text-secondary)', fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }}>{link.label}</button>
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button onClick={onSignIn} style={{ flex: 1, fontSize: 14, color: 'var(--hero-text)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', padding: '12px 0', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit' }}>Sign in</button>
              <RippleBtn className="prompt-v2-cta" style={{ flex: 1, fontSize: 14, padding: '12px 0', justifyContent: 'center' }} onClick={onGetStarted}>Get Started</RippleBtn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
