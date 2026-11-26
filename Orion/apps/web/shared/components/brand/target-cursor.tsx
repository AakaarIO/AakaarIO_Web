"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

/**
 * AakaarIO's "target lock" cursor (AakaarIO UI-Server
 * components/common/TargetCursor.jsx): four corner brackets trail the pointer
 * and snap out to frame the button or link under it, matching its corner
 * radius and leaning toward the pointer. Elements with data-cursor="…" show a
 * small tag. Over text fields it steps aside for the I-beam. The native
 * cursor stays. Colour is the live brand accent (var(--c-main)).
 *
 * Only with a fine pointer (mouse/trackpad) and without reduced motion.
 */

const LOCK_SELECTOR = 'a[href], button, summary, [role="radio"], [role="tab"], [data-cursor]';
const TEXT_SELECTOR = 'textarea, input, select, [contenteditable="true"]';
const FREE_SIZE = 28;
const PAD = 6;
const EASE = "power3.out";

const corner = "absolute h-[max(8px,calc(var(--r)+4px))] w-[max(8px,calc(var(--r)+4px))] border-solid border-[var(--c-main,#ff6b00)]";

export function TargetCursor() {
  const boxRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const dot = dotRef.current;
    const label = labelRef.current;
    if (!box || !dot || !label) return undefined;

    const move = { duration: 0.35, ease: EASE };
    const boxX = gsap.quickTo(box, "x", move);
    const boxY = gsap.quickTo(box, "y", move);
    const boxW = gsap.quickTo(box, "width", move);
    const boxH = gsap.quickTo(box, "height", move);
    const dotX = gsap.quickTo(dot, "x", { duration: 0.08, ease: "none" });
    const dotY = gsap.quickTo(dot, "y", { duration: 0.08, ease: "none" });
    const labX = gsap.quickTo(label, "x", { duration: 0.25, ease: EASE });
    const labY = gsap.quickTo(label, "y", { duration: 0.25, ease: EASE });

    let target: Element | null = null;
    let labelText = "";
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
    const radiusOf = (el: Element, h: number) => {
      const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      return Math.max(3, Math.min(r + PAD / 2, h / 2));
    };
    const setLabel = (text: string) => {
      if (text === labelText) return;
      labelText = text;
      if (text) {
        label.textContent = text;
        gsap.to(label, { opacity: 1, scale: 1, duration: 0.2, ease: EASE });
      } else {
        gsap.to(label, { opacity: 0, scale: 0.9, duration: 0.15, ease: EASE });
      }
    };
    // The CRM draws <html> at `zoom: 0.85` on desktop (globals.css). Pointer
    // and getBoundingClientRect() coordinates are in screen pixels, but these
    // fixed layers are laid out inside the zoomed page, so every position is
    // divided by the zoom — otherwise the cursor drifts further from the
    // pointer the further it is from the top-left corner.
    const zoom = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const update = (px: number, py: number) => {
      const z = zoom();
      const x = px / z;
      const y = py / z;
      dotX(x);
      dotY(y);
      labX(x + 16);
      labY(y + 18);
      if (target) {
        const b = target.getBoundingClientRect();
        const r = { left: b.left / z, top: b.top / z, width: b.width / z, height: b.height / z };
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

    const onMove = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      show();
      const el = e.target instanceof Element ? e.target : null;
      const overText = el?.closest(TEXT_SELECTOR);
      const next = overText ? null : el?.closest(LOCK_SELECTOR) ?? null;
      if (next !== target) {
        target = next;
        if (target) {
          const r = target.getBoundingClientRect();
          r.height /= zoom();
          const disabled = target.matches(':disabled, [aria-disabled="true"]');
          gsap.to(box, { "--r": `${radiusOf(target, r.height + PAD * 2)}px`, opacity: disabled ? 0.35 : 1, duration: 0.3, ease: EASE });
          gsap.to(dot, { scale: 0, duration: 0.2 });
        } else {
          gsap.to(box, { "--r": "3px", opacity: overText ? 0 : 1, duration: 0.3, ease: EASE });
          gsap.to(dot, { scale: overText ? 0 : 1, duration: 0.2 });
        }
      }
      setLabel(target?.closest("[data-cursor]")?.getAttribute("data-cursor") ?? "");
      update(last.x, last.y);
    };
    const onTick = () => {
      if (visible && target) update(last.x, last.y);
    };
    const onDown = () => {
      setLabel("");
      gsap.to(box, { scale: 0.94, duration: 0.1, ease: EASE });
    };
    const onUp = () => gsap.to(box, { scale: 1, duration: 0.3, ease: EASE });
    const onLeave = (e: PointerEvent) => {
      if (!e.relatedTarget) hide();
    };

    gsap.set([box, dot], { x: -100, y: -100 });
    gsap.set(label, { scale: 0.9 });
    window.addEventListener("pointermove", onMove, { passive: true });
    gsap.ticker.add(onTick);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    document.addEventListener("pointerout", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      gsap.ticker.remove(onTick);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointerout", onLeave);
      gsap.killTweensOf([box, dot, label]);
    };
  }, []);

  return (
    <>
      <div ref={boxRef} aria-hidden="true" style={{ "--r": "3px" } as React.CSSProperties}
        className="pointer-events-none fixed left-0 top-0 z-[9999] h-7 w-7 opacity-0 will-change-transform">
        <span className={`${corner} left-0 top-0 rounded-tl-[var(--r)] border-l-[1.5px] border-t-[1.5px]`} />
        <span className={`${corner} right-0 top-0 rounded-tr-[var(--r)] border-r-[1.5px] border-t-[1.5px]`} />
        <span className={`${corner} bottom-0 left-0 rounded-bl-[var(--r)] border-b-[1.5px] border-l-[1.5px]`} />
        <span className={`${corner} bottom-0 right-0 rounded-br-[var(--r)] border-b-[1.5px] border-r-[1.5px]`} />
      </div>
      <div ref={dotRef} aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] -ml-0.5 -mt-0.5 h-1 w-1 rounded-full bg-[var(--c-main,#ff6b00)] opacity-0" />
      <div ref={labelRef} aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] whitespace-nowrap rounded bg-[var(--c-main,#ff6b00)] px-2 py-0.5 font-mono text-xs leading-4 text-black opacity-0" />
    </>
  );
}
