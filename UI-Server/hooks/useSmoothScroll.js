import { useRef, useEffect, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/**
 * The landing page's scroll API, on top of the site's one Lenis instance
 * (components/common/SmoothScroll.jsx, reached through window.__lenis).
 * The document scrolls natively, so the scrollbar, keyboard, anchor links,
 * focus scrolling and ScrollTrigger all work; Lenis only eases the wheel.
 *
 * The returned API is unchanged so existing consumers keep working:
 *   wrapperRef – outer element (#smooth-wrapper); no longer needed for scrolling
 *   wrapRef    – the content (#smooth-content); watched for size changes
 *   currentY   – ref whose .current is the current (eased) scroll offset
 *   targetY    – ref-like object; reading .current gives the scroll target,
 *                assigning .current smooth-scrolls there
 *
 * With prefers-reduced-motion there is no Lenis and the page scrolls natively.
 */
const useSmoothScroll = () => {
  const wrapperRef = useRef(null);
  const wrapRef = useRef(null);
  const currentY = useRef(0);

  const [targetY] = useState(() => {
    const o = {};
    Object.defineProperty(o, 'current', {
      get() {
        if (typeof window === 'undefined') return 0;
        return window.__lenis ? window.__lenis.targetScroll : window.scrollY;
      },
      set(y) {
        if (typeof window === 'undefined') return;
        if (window.__lenis) window.__lenis.scrollTo(y);
        else window.scrollTo({ top: y, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      },
    });
    return o;
  });

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    // Publish the current position every frame for the progress bar, nav
    // state and parallax hooks reading currentY / window._smoothY.
    const update = () => {
      const y = window.__lenis ? window.__lenis.scroll : window.scrollY;
      currentY.current = y;
      window._smoothY = y;
    };
    gsap.ticker.add(update);

    // Content height changes (images, accordions, fonts) → re-measure, but
    // debounced: an accordion animating open resizes the content every frame.
    let refreshTimer;
    const content = wrapRef.current;
    const ro = content
      ? new ResizeObserver(() => {
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => {
            window.__lenis?.resize();
            ScrollTrigger.refresh();
          }, 150);
        })
      : null;
    if (ro) ro.observe(content);

    return () => {
      clearTimeout(refreshTimer);
      gsap.ticker.remove(update);
      ro?.disconnect();
    };
  }, []);

  return { wrapperRef, wrapRef, currentY, targetY, smoother: { current: null } };
};

export { useSmoothScroll };
