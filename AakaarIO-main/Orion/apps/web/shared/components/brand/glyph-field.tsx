"use client";

import { useEffect, useRef } from "react";

/**
 * AakaarIO's background glyph field (AakaarIO UI-Server hooks/useGlyphField.js
 * + ShellGlyphs), as a fixed layer behind the CRM: monospace glyphs that
 * shimmer and light up in a soft spotlight following the pointer, drifting
 * on their own when it is still. Colours are read from the live brand tokens
 * (--c-main / --c-light / --c-deep), so they follow AakaarIO's theme and the
 * person's chosen accent.
 *
 * Same tuning as the builder's shell (baseAlpha 0, hot 0.36, wide 0.14), so
 * the field only shows around the spotlight and never sits behind text at
 * full strength. ~30 fps, paused while the tab is hidden.
 */

const GLYPHS = "#$%&@*+=<>/\\{}[]();:~?!8B0#%&@$";
const CELL_W = 16;
const CELL_H = 21;
const OPTS = { baseAlpha: 0, idleRadius: 220, activeRadius: 300, hotAlpha: 0.36, wideAlpha: 0.14, follow: 0.06 };

type Rgb = [number, number, number];

function parseColor(str: string, fallback: Rgb): Rgb {
  const s = (str || "").trim();
  let m = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return fallback;
}
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function GlyphField({ reduced }: { reduced: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return undefined;

    let w = 0, h = 0, cols = 0, rows = 0;
    let grid: string[] = [];
    let colors = { main: [255, 107, 0] as Rgb, light: [255, 179, 71] as Rgb, deep: [227, 81, 0] as Rgb };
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / CELL_W) + 1;
      rows = Math.ceil(h / CELL_H) + 1;
      grid = Array.from({ length: cols * rows }, randGlyph);
    };

    const pointer = { x: 0, y: 0, active: false };
    const spot = { x: 0, y: 0, r: OPTS.idleRadius };

    const draw = (t: number) => {
      const tx = pointer.active ? pointer.x : w * (0.5 + 0.34 * Math.sin(t * 0.00031));
      const ty = pointer.active ? pointer.y : h * (0.42 + 0.18 * Math.sin(t * 0.00053 + 1.3));
      const targetR = pointer.active ? OPTS.activeRadius : OPTS.idleRadius;
      const k = reduced ? 1 : OPTS.follow;
      spot.x += (tx - spot.x) * k;
      spot.y += (ty - spot.y) * k;
      spot.r += (targetR - spot.r) * (reduced ? 1 : OPTS.follow * 0.75);

      if (!reduced) {
        const n = Math.max(1, (grid.length * 0.012) | 0);
        for (let i = 0; i < n; i++) grid[(Math.random() * grid.length) | 0] = randGlyph();
      }

      ctx.clearRect(0, 0, w, h);
      ctx.font = "600 13px 'JetBrains Mono', ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const r1 = spot.r * spot.r;
      const r2 = spot.r * 2.6 * (spot.r * 2.6);
      for (let row = 0; row < rows; row++) {
        const cy = row * CELL_H + CELL_H / 2;
        for (let col = 0; col < cols; col++) {
          const cx = col * CELL_W + CELL_W / 2;
          const dx = cx - spot.x, dy = cy - spot.y;
          const d2 = dx * dx + dy * dy;
          const hot = Math.exp(-d2 / r1);
          const wide = Math.exp(-d2 / r2);
          const alpha = OPTS.baseAlpha + OPTS.wideAlpha * wide + OPTS.hotAlpha * hot;
          if (alpha < 0.03) continue;
          let rgb = mixRgb(colors.deep, colors.main, Math.min(1, wide * 1.2));
          if (hot > 0.35) rgb = mixRgb(rgb, colors.light, (hot - 0.35) / 0.65);
          ctx.fillStyle = `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${Math.min(1, alpha).toFixed(3)})`;
          ctx.fillText(grid[row * cols + col], cx, cy);
        }
      }
    };

    let raf = 0, frame = 0, last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 33) return;
      last = t;
      if (frame++ % 30 === 0) readColors();
      draw(t);
    };
    const start = () => {
      if (!reduced && !raf) raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      if (reduced) draw(performance.now());
    };
    const onLeave = (e: PointerEvent) => {
      if (!e.relatedTarget) pointer.active = false;
    };
    const onResize = () => {
      resize();
      draw(performance.now());
    };

    resize();
    readColors();
    spot.x = w / 2;
    spot.y = h * 0.42;
    draw(performance.now());
    start();
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reduced]);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-[1] h-full w-full" />;
}
