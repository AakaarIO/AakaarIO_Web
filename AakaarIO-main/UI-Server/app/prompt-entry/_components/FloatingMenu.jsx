'use client';

/**
 * FloatingMenu
 * ----------------------------------------
 * A popover in its own fixed layer (a portal into the page root), so no
 * clipped parent — like the glass side panels — can cut it off. It sits
 * next to its button, stays inside the window, follows the button on
 * scroll/resize, takes focus when it opens, and closes on Esc (focus
 * returns to the button), an outside click, or when focus leaves it.
 *
 * usePopover() holds the open state and refs; pass its refs to the button
 * (btnRef), a wrapper around the button (wrapRef) and <FloatingMenu>.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import styles from '../prompt-entry.module.css';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

export function usePopover() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return { open, setOpen, wrapRef, btnRef, menuRef };
}

const GAP = 8;
const EDGE = 12;

// A menu rendered in its own fixed layer next to `anchorRef`.
// placement 'up':    above the anchor, left-aligned (flips below if no room).
// placement 'down':  below the anchor, left-aligned (flips above if no room).
// placement 'right': beside the anchor, bottom-aligned.
export default function FloatingMenu({ anchorRef, menuRef, placement, onClose, className, children, ...rest }) {
  const [container, setContainer] = useState(null);
  const [pos, setPos] = useState(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    // Work in the menu's own px: the page may be CSS-zoomed on desktop.
    const z = menu.currentCSSZoom || 1;
    const b = anchor.getBoundingClientRect();
    const r = { left: b.left / z, top: b.top / z, right: b.right / z, bottom: b.bottom / z };
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    let left;
    let top;
    if (placement === 'right') {
      left = r.right + EDGE;
      top = r.bottom - h;
    } else if (placement === 'down') {
      left = r.left;
      top = r.bottom + GAP;
      if (top + h > vh - EDGE) top = r.top - GAP - h;
    } else {
      left = r.left;
      top = r.top - GAP - h;
      if (top < EDGE) top = r.bottom + GAP;
    }
    left = Math.max(EDGE, Math.min(left, vw - EDGE - w));
    top = Math.max(EDGE, Math.min(top, vh - EDGE - h));
    setPos({ left, top });
  }, [anchorRef, menuRef, placement]);

  // Render inside the page root (not <body>) so the page's colour tokens
  // apply, but outside the panel, whose backdrop-filter would otherwise
  // trap a position: fixed child.
  useEffect(() => {
    setContainer(anchorRef.current?.closest('[data-pe-root]') || document.body);
  }, [anchorRef]);

  // Position once mounted, animate in, move focus into the menu, and keep
  // it attached to its button on resize / scroll.
  useIsoLayoutEffect(() => {
    if (!container || !menuRef.current) return undefined;
    place();
    const menu = menuRef.current;
    if (!prefersReducedMotion()) {
      const from = placement === 'right' ? { x: -6 } : placement === 'down' ? { y: -6 } : { y: 6 };
      gsap.fromTo(
        menu,
        { opacity: 0, scale: 0.97, ...from },
        { opacity: 1, scale: 1, x: 0, y: 0, duration: 0.18, ease: EASE.outQuart },
      );
    }
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [container, place, placement]);

  // Move focus into the menu once it's positioned and visible (a hidden
  // element can't take focus).
  const focused = useRef(false);
  useEffect(() => {
    if (!pos || focused.current) return;
    focused.current = true;
    menuRef.current?.querySelector('a[href], button:not([disabled])')?.focus();
  }, [pos, menuRef]);

  // Close when keyboard focus moves somewhere outside the menu and its button.
  const onBlur = (e) => {
    const next = e.relatedTarget;
    if (!next) return;
    if (menuRef.current?.contains(next) || anchorRef.current?.contains(next)) return;
    onClose();
  };

  if (!container) return null;
  return createPortal(
    <div
      ref={menuRef}
      className={`${styles.menu} ${styles.menuFloating} ${className || ''}`}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      onBlur={onBlur}
      {...rest}
    >
      {children}
    </div>,
    container,
  );
}
