'use client';

import { useEffect } from 'react';

const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable=true]';
const SHEET = '[role=dialog], [role=alertdialog], [aria-modal=true], form';

/**
 * Keeps the on-screen keyboard from covering the field being typed in.
 * - Publishes the keyboard height as the CSS variable --keyboard-inset
 *   (bottom-fixed bars and sheets add it to their bottom offset).
 * - When a field inside a dialog or form gets focus, scrolls it into view
 *   once the keyboard has opened.
 * Renders nothing; mounted once in the root layout.
 */
export default function KeyboardAware() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    let frame = 0;
    let timer = 0;

    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!vv) return;
        const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        root.style.setProperty('--keyboard-inset', `${inset > 80 ? Math.round(inset) : 0}px`);
      });
    };

    const onFocusIn = (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(FIELD) || !target.closest(SHEET)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const rect = target.getBoundingClientRect();
        const visibleBottom = vv ? vv.height + vv.offsetTop : window.innerHeight;
        if (rect.bottom > visibleBottom - 16 || rect.top < 0) {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }, 300);
    };

    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    document.addEventListener('focusin', onFocusIn);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      document.removeEventListener('focusin', onFocusIn);
      root.style.removeProperty('--keyboard-inset');
    };
  }, []);
  return null;
}
