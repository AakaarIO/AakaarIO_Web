"use client";

import { useEffect } from "react";

const FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable=true]";
const SHEET = "[role=dialog], [role=alertdialog], aside, .neon-panel";

/**
 * Keeps the on-screen keyboard from covering what the user is typing in.
 *
 * - Publishes the keyboard's height as the CSS variable `--keyboard-inset`
 *   (from window.visualViewport), which bottom-fixed bars add to `bottom`.
 * - When a field inside a dialog or sheet gets focus, scrolls it into view
 *   once the keyboard has opened.
 *
 * Mount once, high in the tree.
 */
export function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    let frame = 0;

    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!vv) return;
        const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        // Ignore small differences (browser toolbars collapsing), only keyboards.
        root.style.setProperty("--keyboard-inset", `${inset > 80 ? Math.round(inset) : 0}px`);
      });
    };

    let focusTimer = 0;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.matches?.(FIELD) || !target.closest(SHEET)) return;
      window.clearTimeout(focusTimer);
      // wait for the keyboard animation, then bring the field to the middle
      focusTimer = window.setTimeout(() => {
        const rect = target.getBoundingClientRect();
        const visibleBottom = vv ? vv.height + vv.offsetTop : window.innerHeight;
        if (rect.bottom > visibleBottom - 16 || rect.top < 0) {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }, 300);
    };

    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    document.addEventListener("focusin", onFocusIn);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(focusTimer);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      document.removeEventListener("focusin", onFocusIn);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
}
