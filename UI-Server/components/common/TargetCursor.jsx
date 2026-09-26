'use client';

/**
 * TargetCursor
 * ----------------------------------------
 * A GSAP-driven cursor follower (design-kit 04-ANIMATION-RECIPES §8,
 * reworked as a "target lock" reticle): four small corner brackets trail
 * the pointer free-form, and snap out to frame whatever button or link
 * sits under it — matching its corner radius, leaning slightly toward the
 * pointer, like a targeting reticle. Elements with data-cursor="…" also
 * show a small tag. Over a text field the reticle steps aside for the
 * native I-beam.
 *
 * Colour follows the live theme accent (var(--c-main), the same token
 * the landing page's Brand Identity generator writes), so it re-themes
 * with the rest of the site. Page-agnostic and self-contained — safe to
 * drop into any page (see also app/prompt-entry/_components/TargetCursor
 * .jsx, the original build-console version this was generalised from).
 *
 * The native cursor is kept — this is an enhancement, not a replacement —
 * so people who aren't used to custom cursors never lose track of theirs.
 * Only runs with a fine pointer (mouse/trackpad) and without reduced motion.
 */

import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import styles from './TargetCursor.module.css';

const LOCK_SELECTOR = 'a[href], button, summary, [role="radio"], [data-cursor]';
const TEXT_SELECTOR = 'textarea, input, [contenteditable="true"]';
const FREE_SIZE = 28;
const PAD = 6;
const EASE_OUT_QUART = 'power3.out';

function hasFinePointer() {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
}
function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function TargetCursor() {
  const boxRef = useRef(null);
  const dotRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => {
    if (!hasFinePointer() || prefersReducedMotion()) return undefined;
    const box = boxRef.current;
    const dot = dotRef.current;
    const label = labelRef.current;

    const move = { duration: 0.35, ease: EASE_OUT_QUART };
    const boxX = gsap.quickTo(box, 'x', move);
    const boxY = gsap.quickTo(box, 'y', move);
    const boxW = gsap.quickTo(box, 'width', move);
    const boxH = gsap.quickTo(box, 'height', move);
    const dotX = gsap.quickTo(dot, 'x', { duration: 0.08, ease: 'none' });
    const dotY = gsap.quickTo(dot, 'y', { duration: 0.08, ease: 'none' });
    const labX = gsap.quickTo(label, 'x', { duration: 0.25, ease: EASE_OUT_QUART });
    const labY = gsap.quickTo(label, 'y', { duration: 0.25, ease: EASE_OUT_QUART });

    let target = null;
    let labelText = '';
    let visible = false;
    let last = { x: -100, y: -100 };

    const show = () => {
      if (visible) return;
      visible = true;
      gsap.to([box, dot], { opacity: 1, duration: 0.2 });
    };
    const hide = () => {
      visible = false;
      gsap.to([box, dot, label], { opacity: 0, duration: 0.2 });
    };

    const radiusOf = (el, h) => {
      const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      return Math.max(3, Math.min(r + PAD / 2, h / 2));
    };

    const setLabel = (text) => {
      if (text === labelText) return;
      labelText = text;
      if (text) {
        label.textContent = text;
        gsap.to(label, { opacity: 1, scale: 1, duration: 0.2, ease: EASE_OUT_QUART });
      } else {
        gsap.to(label, { opacity: 0, scale: 0.9, duration: 0.15, ease: EASE_OUT_QUART });
      }
    };

    const update = (x, y) => {
      dotX(x);
      dotY(y);
      labX(x + 16);
      labY(y + 18);

      if (target) {
        const r = target.getBoundingClientRect();
        // Lean toward the pointer a little, so the lock feels magnetic.
        const lx = (x - (r.left + r.width / 2)) * 0.08;
        const ly = (y - (r.top + r.height / 2)) * 0.08;
        boxX(r.left - PAD + lx);
        boxY(r.top - PAD + ly);
        boxW(r.width + PAD * 2);
        boxH(r.height + PAD * 2);
      } else {
        boxX(x - FREE_SIZE / 2);
        boxY(y - FREE_SIZE / 2);
        boxW(FREE_SIZE);
        boxH(FREE_SIZE);
      }
    };

    const onMove = (e) => {
      last = { x: e.clientX, y: e.clientY };
      show();
      const el = e.target instanceof Element ? e.target : null;
      const overText = el?.closest(TEXT_SELECTOR);
      const next = overText ? null : el?.closest(LOCK_SELECTOR) || null;

      if (next !== target) {
        target = next;
        if (target) {
          const r = target.getBoundingClientRect();
          const disabled = target.matches(':disabled, [aria-disabled="true"]');
          gsap.to(box, { '--r': `${radiusOf(target, r.height + PAD * 2)}px`, opacity: disabled ? 0.35 : 1, duration: 0.3, ease: EASE_OUT_QUART });
          gsap.to(dot, { scale: 0, duration: 0.2 });
        } else {
          gsap.to(box, { '--r': '3px', opacity: overText ? 0 : 1, duration: 0.3, ease: EASE_OUT_QUART });
          gsap.to(dot, { scale: overText ? 0 : 1, duration: 0.2 });
        }
      }
      setLabel(target?.closest('[data-cursor]')?.getAttribute('data-cursor') || '');
      update(last.x, last.y);
    };

    // Keep the lock on its element when it moves without the pointer moving
    // (page scroll, or content above it opening/closing).
    const onTick = () => {
      if (visible && target) update(last.x, last.y);
    };
    const onDown = () => {
      setLabel('');
      gsap.to(box, { scale: 0.94, duration: 0.1, ease: EASE_OUT_QUART });
    };
    const onUp = () => gsap.to(box, { scale: 1, duration: 0.3, ease: EASE_OUT_QUART });
    const onLeave = (e) => {
      if (!e.relatedTarget) hide();
    };

    gsap.set([box, dot], { x: -100, y: -100 });
    gsap.set(label, { scale: 0.9 });
    window.addEventListener('pointermove', onMove, { passive: true });
    gsap.ticker.add(onTick);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    document.addEventListener('pointerout', onLeave);

    return () => {
      window.removeEventListener('pointermove', onMove);
      gsap.ticker.remove(onTick);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointerout', onLeave);
      gsap.killTweensOf([box, dot, label]);
    };
  }, []);

  return (
    <>
      <div ref={boxRef} className={styles.cursorBox} aria-hidden="true">
        <span className={`${styles.corner} ${styles.cTL}`} />
        <span className={`${styles.corner} ${styles.cTR}`} />
        <span className={`${styles.corner} ${styles.cBL}`} />
        <span className={`${styles.corner} ${styles.cBR}`} />
      </div>
      <div ref={dotRef} className={styles.cursorDot} aria-hidden="true" />
      <div ref={labelRef} className={styles.cursorLabel} aria-hidden="true" />
    </>
  );
}
