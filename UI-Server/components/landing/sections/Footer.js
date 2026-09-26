// components/landing/sections/Footer.js
//
// Closing footer: a giant Aakaar.io wordmark over a field of monospace
// glyphs. The glyphs shimmer constantly and light up in a soft spotlight that
// follows the cursor (or drifts on its own when nobody is hovering). Every
// colour — glyph glow, haze and the logo mark — reads the live site theme
// tokens, so the footer follows the Brand Identity palette too.

"use client";

import React, { useEffect, useRef } from "react";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const WORD = "'Sora', 'Plus Jakarta Sans', sans-serif";
const GLYPHS = "#$%&@*+=<>/\\{}[]();:~?!8B0#%&@$";
const CELL_W = 16;
const CELL_H = 21;

// Theme tokens come back from getComputedStyle as "rgb(r, g, b)" (they're
// registered <color> properties) or as hex if set before registration.
function parseColor(str, fallback) {
  const s = (str || "").trim();
  let m = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  return fallback;
}
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export default function Footer() {
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const hazeRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const haze = hazeRef.current;
    if (!root || !canvas) return;
    const ctx = canvas.getContext("2d");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, cols = 0, rows = 0, grid = [];
    let colors = { main: [255, 107, 0], light: [255, 179, 71], deep: [227, 81, 0] };
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      colors = {
        main: parseColor(cs.getPropertyValue("--c-main"), colors.main),
        light: parseColor(cs.getPropertyValue("--c-light"), colors.light),
        deep: parseColor(cs.getPropertyValue("--c-deep"), colors.deep),
      };
    };
    const randGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

    const resize = () => {
      const r = root.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / CELL_W) + 1;
      rows = Math.ceil(h / CELL_H) + 1;
      grid = Array.from({ length: cols * rows }, randGlyph);
    };

    // Spotlight position: eases toward the cursor while hovering, otherwise
    // drifts along a slow Lissajous path so the footer is never static.
    const pointer = { x: 0, y: 0, active: false };
    const spot = { x: 0, y: 0, r: 0 };

    const draw = (t) => {
      const tx = pointer.active ? pointer.x : w * (0.5 + 0.34 * Math.sin(t * 0.00031));
      const ty = pointer.active ? pointer.y : h * (0.42 + 0.18 * Math.sin(t * 0.00053 + 1.3));
      const targetR = pointer.active ? 230 : 190;
      spot.x += (tx - spot.x) * (reduced ? 1 : 0.08);
      spot.y += (ty - spot.y) * (reduced ? 1 : 0.08);
      spot.r += (targetR - spot.r) * (reduced ? 1 : 0.06);

      if (!reduced) {
        const n = Math.max(1, (grid.length * 0.012) | 0);
        for (let k = 0; k < n; k++) grid[(Math.random() * grid.length) | 0] = randGlyph();
      }

      ctx.clearRect(0, 0, w, h);
      ctx.font = `600 13px 'JetBrains Mono', ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const R1 = spot.r * spot.r;
      const R2 = (spot.r * 2.6) * (spot.r * 2.6);
      for (let row = 0; row < rows; row++) {
        const cy = row * CELL_H + CELL_H / 2;
        // Fade the field toward the very top so it blends into the section above.
        const e = Math.min(1, cy / (h * 0.45));
        const edge = e * e * (3 - 2 * e); // smoothstep
        for (let col = 0; col < cols; col++) {
          const cx = col * CELL_W + CELL_W / 2;
          const dx = cx - spot.x, dy = cy - spot.y;
          const d2 = dx * dx + dy * dy;
          const hot = Math.exp(-d2 / R1);
          const wide = Math.exp(-d2 / R2);
          const alpha = (0.045 + 0.24 * wide + 0.75 * hot) * edge;
          if (alpha < 0.03) continue;
          let rgb = mixRgb(colors.deep, colors.main, Math.min(1, wide * 1.2));
          if (hot > 0.35) rgb = mixRgb(rgb, colors.light, (hot - 0.35) / 0.65);
          ctx.fillStyle = `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${Math.min(1, alpha).toFixed(3)})`;
          ctx.fillText(grid[row * cols + col], cx, cy);
        }
      }
      if (haze) {
        haze.style.setProperty("--fx", `${spot.x}px`);
        haze.style.setProperty("--fy", `${spot.y}px`);
      }
    };

    let raf = 0, running = false, frame = 0, last = 0;
    const loop = (t) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 33) return; // ~30fps is plenty for a glyph shimmer
      last = t;
      if (frame++ % 30 === 0) readColors();
      draw(t);
    };
    const start = () => { if (!running && !reduced) { running = true; raf = requestAnimationFrame(loop); } };
    const stop = () => { running = false; cancelAnimationFrame(raf); };

    const onMove = (e) => {
      const r = root.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.active = true;
      if (reduced) draw(performance.now());
    };
    const onLeave = () => { pointer.active = false; };

    resize();
    readColors();
    spot.x = w / 2; spot.y = h * 0.42; spot.r = 190;
    draw(performance.now());

    const ro = new ResizeObserver(() => { resize(); draw(performance.now()); });
    ro.observe(root);
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { threshold: 0 });
    io.observe(root);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <footer ref={rootRef} className="site-footer" style={{ position: "relative", overflow: "hidden", background: "linear-gradient(180deg, #0B0C0E 0%, #050506 45%)", fontFamily: UI, isolation: "isolate" }}>
      {/* Soft coloured haze under the glyphs, tracking the spotlight */}
      <div
        ref={hazeRef}
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none", WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 45%)", maskImage: "linear-gradient(180deg, transparent 0%, #000 45%)", background: "radial-gradient(520px circle at var(--fx, 50%) var(--fy, 45%), rgba(var(--c-main-rgb), 0.22), transparent 70%), radial-gradient(1100px circle at var(--fx, 50%) var(--fy, 45%), rgba(var(--c-dark-rgb), 0.12), transparent 70%)" }}
      />
      <canvas ref={canvasRef} aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none", WebkitMaskImage: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 18%, #000 42%)", maskImage: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 18%, #000 42%)" }} />

      <div style={{ position: "relative", zIndex: 2, maxWidth: 1480, margin: "0 auto", padding: "clamp(56px, 8vw, 110px) clamp(16px, 3vw, 40px) 0" }}>
        <a href="#top" aria-label="Aakaar.io — back to top" className="ft-word" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.04em", textDecoration: "none", fontFamily: WORD, fontWeight: 700, fontSize: "clamp(64px, 15.5vw, 236px)", lineHeight: 1, letterSpacing: "-0.045em", color: "#fff", userSelect: "none", whiteSpace: "nowrap" }}>
          <LogoMark />
          <span style={{ textShadow: "0 10px 60px rgba(0,0,0,0.55)" }}>
            akaar<span style={{ color: "var(--c-main)" }}>.io</span>
          </span>
        </a>
      </div>

      <div style={{ position: "relative", zIndex: 2, maxWidth: 1480, margin: "0 auto", padding: "clamp(28px, 4vw, 48px) clamp(16px, 3vw, 40px) 28px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 14, fontSize: 13.5, color: "rgba(255,255,255,0.55)" }}>
        <span>Built in India, for builders everywhere.</span>
        <a href="#top" className="ft-top" style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "rgba(255,255,255,0.75)", textDecoration: "none" }}>
          Back to top
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </a>
      </div>
    </footer>
  );
}

// The Aakaar "A" mark, redrawn as a vector so it stays crisp at display size
// and its gradient follows the theme: a rounded Λ, the "i" dot, the "i" stem
// and the swoosh crossbar.
export function LogoMark({ idPrefix = "ft" }) {
  return (
    <svg viewBox="0 0 140 140" className="ft-mark" style={{ height: "0.86em", width: "auto", overflow: "visible", flexShrink: 0, marginRight: "-0.02em" }} aria-hidden="true">
      <defs>
        <linearGradient id={`${idPrefix}-mark-grad`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--c-main)" }} />
          <stop offset="1" style={{ stopColor: "var(--c-light)" }} />
        </linearGradient>
        <linearGradient id={`${idPrefix}-mark-stem`} x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" style={{ stopColor: "var(--c-light)" }} />
          <stop offset="1" style={{ stopColor: "var(--c-main)" }} />
        </linearGradient>
      </defs>
      <path d="M34 118 C54 98 82 94 104 101 L110 116 C86 108 60 112 42 131 Z" style={{ fill: "var(--c-deep)" }} />
      <path d="M16 128 L70 18 L84 42" fill="none" stroke={`url(#${idPrefix}-mark-grad)`} strokeWidth="25" strokeLinecap="round" strokeLinejoin="round" />
      <circle className="ft-dot" cx="93" cy="57" r="12" fill={`url(#${idPrefix}-mark-stem)`} />
      <path d="M105 84 L125 127" fill="none" stroke={`url(#${idPrefix}-mark-stem)`} strokeWidth="23" strokeLinecap="round" />
    </svg>
  );
}
