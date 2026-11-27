'use client';

// The site's one scroll system: a single Lenis instance on the document,
// driven by the GSAP ticker and synced with ScrollTrigger. Mounted once in
// app/layout.js. Touch keeps native scrolling (syncTouch off).
//
// Native scrolling is kept for:
//  - prefers-reduced-motion (Lenis is not created at all);
//  - anything inside [data-lenis-prevent] (modals, drawers, the editor
//    canvas, the code IDE) and any nested scrollable panel
//    (allowNestedScroll);
//  - the full-screen app pages (editor, code), which don't scroll the document;
//  - a locked page (overflow: hidden on <html>/<body>, e.g. an open modal).
// Anchor links (#id) are eased by Lenis too. Other code reaches it through
// window.__lenis (hooks/useSmoothScroll.js).

import { useEffect } from 'react';
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const locked = () =>
  document.documentElement.getAttribute('data-app') === 'fixed' ||
  document.body.style.overflow === 'hidden' ||
  document.documentElement.style.overflow === 'hidden';

export default function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    gsap.registerPlugin(ScrollTrigger);
    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
      syncTouch: false,
      anchors: true,
      autoRaf: false,
      autoToggle: true,
      allowNestedScroll: true,
      prevent: (node) => locked() || !!(node.closest && node.closest('[data-lenis-prevent],[role="dialog"],[aria-modal="true"]')),
    });
    window.__lenis = lenis;
    lenis.on('scroll', ScrollTrigger.update);
    const raf = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
      if (window.__lenis === lenis) window.__lenis = null;
    };
  }, []);
  return null;
}
