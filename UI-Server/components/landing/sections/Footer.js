// components/landing/sections/Footer.js
//
// Closing footer: a giant Aakaar.io wordmark over a field of monospace
// glyphs. The glyphs shimmer constantly and light up in a soft spotlight that
// follows the cursor (or drifts on its own when nobody is hovering). Every
// colour — glyph glow, haze and the logo mark — reads the live site theme
// tokens, so the footer follows the Brand Identity palette too.

"use client";

import React, { useRef } from "react";
import { useGlyphField } from "@/hooks/useGlyphField";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const WORD = "'Sora', 'Plus Jakarta Sans', sans-serif";

export default function Footer() {
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const hazeRef = useRef(null);

  // Glyph field + spotlight (shared with the prompt-entry hero).
  useGlyphField(rootRef, canvasRef, hazeRef);

  return (
    <footer ref={rootRef} className="site-footer" style={{ position: "relative", overflow: "hidden", background: "linear-gradient(180deg, #0B0C0E 0%, #050506 45%)", fontFamily: UI, isolation: "isolate" }}>
      {/* Soft coloured haze under the glyphs, tracking the spotlight */}
      <div
        ref={hazeRef}
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none", WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 45%)", maskImage: "linear-gradient(180deg, transparent 0%, #000 45%)", background: "radial-gradient(520px circle at var(--fx, 50%) var(--fy, 45%), rgba(var(--c-main-rgb), 0.22), transparent 70%), radial-gradient(1100px circle at var(--fx, 50%) var(--fy, 45%), rgba(var(--c-dark-rgb), 0.12), transparent 70%)" }}
      />
      <canvas ref={canvasRef} aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none", WebkitMaskImage: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 18%, #000 42%)", maskImage: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 18%, #000 42%)" }} />

      <div style={{ position: "relative", zIndex: 2, maxWidth: 1480, margin: "0 auto", padding: "clamp(56px, calc(8 * var(--zvw)), 110px) clamp(16px, calc(3 * var(--zvw)), 40px) 0" }}>
        <a href="#top" aria-label="Aakaar.io — back to top" className="ft-word" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.04em", textDecoration: "none", fontFamily: WORD, fontWeight: 700, fontSize: "clamp(64px, calc(15.5 * var(--zvw)), 236px)", lineHeight: 1, letterSpacing: "-0.045em", color: "#fff", userSelect: "none", whiteSpace: "nowrap" }}>
          <LogoMark />
          <span style={{ textShadow: "0 10px 60px rgba(0,0,0,0.55)" }}>
            akaar<span style={{ color: "var(--c-main)" }}>.io</span>
          </span>
        </a>
      </div>

      <div style={{ position: "relative", zIndex: 2, maxWidth: 1480, margin: "0 auto", padding: "clamp(28px, calc(4 * var(--zvw)), 48px) clamp(16px, calc(3 * var(--zvw)), 40px) 28px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 14, fontSize: 13.5, color: "rgba(255,255,255,0.55)" }}>
        <span>Built in India, for builders everywhere.</span>
        <a href="#top" className="ft-top" style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "rgba(255,255,255,0.75)", textDecoration: "none" }}>
          Back to top
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </a>
      </div>
    </footer>
  );
}

// The real Aakaar "A" mark (public/assets/aakaar-mark-*.png), traced from
// the brand's own logo artwork rather than redrawn by eye. It's split into
// two layers so the "i" dot can still bounce on hover independently of the
// rest of the mark:
//   aakaar-mark-base.png – the Λ, crossbar and "i" stem (dot cut out)
//   aakaar-mark-dot.png  – just the "i" dot, same 1024×1024 frame, so it
//                          lines up over the base with no offset math.
// Both are plain orange-on-transparent PNGs; `.brand-tinted` hue-rotates
// them to the live theme colour the same way the FAQ illustration does.
// `idPrefix` is no longer used (there are no per-instance SVG defs to scope
// any more) but stays in the signature so existing call sites don't need to
// change.
export function LogoMark({ idPrefix = "ft" }) {
  return (
    <span className="ft-mark" style={{ position: "relative", display: "inline-block", height: "0.86em", aspectRatio: "1 / 1", flexShrink: 0, marginRight: "-0.02em" }} aria-hidden="true">
      <img src="/assets/aakaar-mark-base.png" alt="" draggable={false} className="brand-tinted" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", userSelect: "none" }} />
      <img src="/assets/aakaar-mark-dot.png" alt="" draggable={false} className="ft-dot brand-tinted" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", userSelect: "none" }} />
    </span>
  );
}
