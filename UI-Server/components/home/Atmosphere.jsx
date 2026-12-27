'use client';

// The sky behind a section: CSS gradients that paint with the page, then the
// slow-moving version (sky.js) faded in over them once the browser is idle.
// With reduced motion, or without WebGL, the CSS sky is the whole thing.
// Goes inside a positioned element; something around it must be isolated (.story).

import { useEffect, useRef } from 'react';
import { prefersReducedMotion, useUserSettings } from '@/lib/userSettings';
import { createSky } from './sky';
import s from './home.module.css';

export default function Atmosphere() {
  const hostRef = useRef(null);
  const { reduceMotion } = useUserSettings();

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    let sky = null;
    let gone = false;
    let onScreen = false;
    const sync = () => sky?.setActive(onScreen && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    const start = async () => {
      const made = await createSky(hostRef.current);
      if (gone) made?.dispose();
      else sky = made;
      sync();
    };
    // Safari has no requestIdleCallback
    const idle = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2000 }) : setTimeout(start, 300);
    observer.observe(hostRef.current);
    document.addEventListener('visibilitychange', sync);
    return () => {
      gone = true;
      (window.cancelIdleCallback || clearTimeout)(idle);
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      sky?.dispose();
    };
  }, [reduceMotion]);

  return <div ref={hostRef} className={s.sky} aria-hidden="true" />;
}
