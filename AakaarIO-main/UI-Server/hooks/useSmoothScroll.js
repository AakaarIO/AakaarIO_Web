import { useRef, useEffect, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ScrollSmoother } from 'gsap/ScrollSmoother';

/**
 * Smooth scrolling for the landing page, powered by GSAP ScrollSmoother.
 *
 * Unlike the previous wheel-hijacking version, ScrollSmoother keeps the
 * browser's NATIVE scroll position real and only eases the visual position.
 * So the scrollbar, keyboard, anchor links, focus scrolling and ScrollTrigger
 * all work, while the page still glides.
 *
 * The returned API is unchanged so existing consumers keep working:
 *   wrapperRef – attach to the outer viewport element (#smooth-wrapper)
 *   wrapRef    – attach to the scrolling content (#smooth-content)
 *   currentY   – ref whose .current is the eased, on-screen scroll offset
 *   targetY    – ref-like object; reading .current gives the native scroll
 *                target, assigning .current smooth-scrolls there
 *
 * `factor` is the old lerp factor (≈0.07); it is mapped to ScrollSmoother's
 * `smooth` duration (seconds to catch up) so callers don't need to change.
 * With prefers-reduced-motion the smoother isn't created at all and the page
 * scrolls natively.
 */
const useSmoothScroll = (factor) => {
  const smoothSeconds = Math.min(2, Math.max(0.6, 0.08 / (factor || 0.068)));
  const wrapperRef = useRef(null);
  const wrapRef = useRef(null);
  const smootherRef = useRef(null);
  const currentY = useRef(0);

  // A stable ref-shaped object with an accessor, so `targetY.current = y`
  // (used by the nav and logo) turns into an eased ScrollSmoother scroll.
  const [targetY] = useState(() => {
    const o = {};
    Object.defineProperty(o, 'current', {
      get() {
        return typeof window === 'undefined' ? 0 : window.scrollY;
      },
      set(y) {
        const s = smootherRef.current;
        if (s) s.scrollTo(y, true);
        else if (typeof window !== 'undefined') window.scrollTo({ top: y, behavior: 'smooth' });
      },
    });
    return o;
  });

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const content = wrapRef.current;
    if (!wrapper || !content) return;

    gsap.registerPlugin(ScrollTrigger, ScrollSmoother);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!reduced) {
      smootherRef.current = ScrollSmoother.create({
        wrapper,
        content,
        smooth: smoothSeconds,
        smoothTouch: 0.12, // light easing on touch; native momentum does the rest
        effects: true, // enables data-speed / data-lag parallax attributes
        normalizeScroll: false,
      });
    }

    // Publish the eased position every frame for the progress bar, nav state,
    // parallax hooks and anything else reading currentY / window._smoothY.
    const update = () => {
      const s = smootherRef.current;
      const y = s ? -(gsap.getProperty(content, 'y') || 0) : window.scrollY;
      currentY.current = y;
      window._smoothY = y;
    };
    gsap.ticker.add(update);

    // Content height changes (images, accordions, fonts) → re-measure, but
    // debounced: an accordion animating open resizes the content every frame.
    let refreshTimer;
    const ro = new ResizeObserver(() => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 150);
    });
    ro.observe(content);

    return () => {
      clearTimeout(refreshTimer);
      gsap.ticker.remove(update);
      ro.disconnect();
      smootherRef.current?.kill();
      smootherRef.current = null;
    };
  }, [smoothSeconds]);

  return { wrapperRef, wrapRef, currentY, targetY, smoother: smootherRef };
};

export { useSmoothScroll };
