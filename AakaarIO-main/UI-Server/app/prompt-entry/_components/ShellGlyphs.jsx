'use client';

/**
 * ShellGlyphs
 * ----------------------------------------
 * One glyph field (the landing footer's cursor spotlight, via the shared
 * useGlyphField hook) behind the whole workspace. A single canvas means the
 * light moves seamlessly between areas instead of stopping at their edges.
 *
 * Where it shows (soft CSS masks, so every edge fades out):
 *  - a band across the top, behind the Build.io hero — fades away as the
 *    page scrolls down;
 *  - the left panel (templates / history) and the right panel (what we'll
 *    build), which together with the top band cover the corners.
 * It stays out of the middle, behind the description form, so text there
 * stays clean. The panel masks read --side-w / --plan-w, so they follow the
 * panels as they collapse and expand. Small screens keep only the top band.
 */

import { useEffect, useRef } from 'react';
import { useGlyphField } from '@/hooks/useGlyphField';
import styles from '../prompt-entry.module.css';

export default function ShellGlyphs({ rootRef }) {
  const layerRef = useRef(null);
  const canvasRef = useRef(null);
  const hazeRef = useRef(null);

  useGlyphField(rootRef, canvasRef, hazeRef, {
    fadeTop: false,
    baseAlpha: 0,
    idleRadius: 220,
    activeRadius: 300,
    hotAlpha: 0.36,
    wideAlpha: 0.14,
    follow: 0.06,
  });

  // Fade the top band out as the hero scrolls away.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return undefined;
    let raf = 0;
    const update = () => {
      raf = 0;
      layer.style.setProperty('--top-a', Math.max(0, 1 - window.scrollY / 480).toFixed(3));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={layerRef} className={styles.fieldLayer} aria-hidden="true">
      <div ref={hazeRef} className={styles.fieldHaze} />
      <canvas ref={canvasRef} className={styles.fieldCanvas} />
    </div>
  );
}
