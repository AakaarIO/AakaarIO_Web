'use client';

// Above the headline: whose models the product runs on, linked to them. The pill
// is filled with a soft mesh that drifts, and bends round the pointer like a
// liquid (badgeMesh.js). Their wordmark lies on top and is never bent. With
// reduced motion, or without WebGL, the mesh is a still one in CSS.

import { useEffect, useRef } from 'react';
import { useUserSettings } from '@/lib/userSettings';
import { createBadgeMesh } from './badgeMesh';
import s from './home.module.css';

export default function Badge({ logo }) {
  const ref = useRef(null);
  const { reduceMotion } = useUserSettings();

  useEffect(() => {
    if (reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let mesh = null;
    let gone = false;
    const start = async () => {
      const made = await createBadgeMesh(ref.current);
      if (gone) made?.dispose();
      else mesh = made; // null without WebGL
    };
    // Safari has no requestIdleCallback
    const idle = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 600);
    return () => {
      gone = true;
      (window.cancelIdleCallback || clearTimeout)(idle);
      mesh?.dispose();
    };
  }, [reduceMotion]);

  return (
    <a ref={ref} className={s.badge} href="https://www.sarvam.ai" target="_blank" rel="noopener noreferrer">
      <span>Powered by</span>
      {logo ? <img src={logo} alt="Sarvam AI" /> : <strong>Sarvam AI</strong>}
    </a>
  );
}
