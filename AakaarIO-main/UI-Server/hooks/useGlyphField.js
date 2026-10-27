'use client';

// A field of monospace glyphs drawn on a canvas that shimmer constantly and
// light up in a soft spotlight following the cursor (or drifting on its own
// when nobody is hovering). Colours read the live site theme tokens
// (--c-main / --c-light / --c-deep), so it follows the Brand Identity
// palette.
//
// Used by the landing footer and the prompt-entry hero. Attach `rootRef` to
// the element that receives the pointer, `canvasRef` to an absolutely
// positioned <canvas> filling it, and optionally `hazeRef` to an element whose
// background uses var(--fx) / var(--fy) for a coloured glow under the glyphs.
//
// Options:
//   fadeTop     – fade the glyphs toward the top edge (footer blends into
//                 the section above). Default true.
//   baseAlpha   – how visible glyphs are outside the spotlight. Default 0.045.
//   idleRadius / activeRadius – spotlight size when drifting / hovering.
//   hotAlpha / wideAlpha – brightness of the spotlight core / its wide halo.
//   follow      – how quickly the spotlight catches up with the cursor
//                 (0–1 per frame; lower is smoother). Default 0.08.

import { useEffect } from 'react';

const GLYPHS = '#$%&@*+=<>/\\{}[]();:~?!8B0#%&@$';
const CELL_W = 16;
const CELL_H = 21;

// Theme tokens come back from getComputedStyle as "rgb(r, g, b)" (they're
// registered <color> properties) or as hex if set before registration.
function parseColor(str, fallback) {
  const s = (str || '').trim();
  let m = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return fallback;
}
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function useGlyphField(rootRef, canvasRef, hazeRef, options = {}) {
  const {
    fadeTop = true,
    baseAlpha = 0.045,
    idleRadius = 190,
    activeRadius = 230,
    hotAlpha = 0.75,
    wideAlpha = 0.24,
    follow = 0.08,
  } = options;

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const haze = hazeRef?.current;
    if (!root || !canvas) return undefined;
    const ctx = canvas.getContext('2d');
    // An absolutely positioned canvas keeps its intrinsic 300×150 size even
    // with inset: 0, so make it fill its box before measuring.
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let w = 0, h = 0, cols = 0, rows = 0, grid = [];
    let colors = { main: [255, 107, 0], light: [255, 179, 71], deep: [227, 81, 0] };
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      colors = {
        main: parseColor(cs.getPropertyValue('--c-main'), colors.main),
        light: parseColor(cs.getPropertyValue('--c-light'), colors.light),
        deep: parseColor(cs.getPropertyValue('--c-deep'), colors.deep),
      };
    };
    const randGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / CELL_W) + 1;
      rows = Math.ceil(h / CELL_H) + 1;
      grid = Array.from({ length: cols * rows }, randGlyph);
    };

    // Spotlight position: eases toward the cursor while hovering, otherwise
    // drifts along a slow Lissajous path so the field is never static.
    const pointer = { x: 0, y: 0, active: false };
    const spot = { x: 0, y: 0, r: 0 };

    const draw = (t) => {
      const tx = pointer.active ? pointer.x : w * (0.5 + 0.34 * Math.sin(t * 0.00031));
      const ty = pointer.active ? pointer.y : h * (0.42 + 0.18 * Math.sin(t * 0.00053 + 1.3));
      const targetR = pointer.active ? activeRadius : idleRadius;
      spot.x += (tx - spot.x) * (reduced ? 1 : follow);
      spot.y += (ty - spot.y) * (reduced ? 1 : follow);
      spot.r += (targetR - spot.r) * (reduced ? 1 : follow * 0.75);

      if (!reduced) {
        const n = Math.max(1, (grid.length * 0.012) | 0);
        for (let k = 0; k < n; k++) grid[(Math.random() * grid.length) | 0] = randGlyph();
      }

      ctx.clearRect(0, 0, w, h);
      ctx.font = `600 13px 'JetBrains Mono', ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const R1 = spot.r * spot.r;
      const R2 = (spot.r * 2.6) * (spot.r * 2.6);
      for (let row = 0; row < rows; row++) {
        const cy = row * CELL_H + CELL_H / 2;
        let edge = 1;
        if (fadeTop) {
          // Fade the field toward the very top so it blends into what's above.
          const e = Math.min(1, cy / (h * 0.45));
          edge = e * e * (3 - 2 * e); // smoothstep
        }
        for (let col = 0; col < cols; col++) {
          const cx = col * CELL_W + CELL_W / 2;
          const dx = cx - spot.x, dy = cy - spot.y;
          const d2 = dx * dx + dy * dy;
          const hot = Math.exp(-d2 / R1);
          const wide = Math.exp(-d2 / R2);
          const alpha = (baseAlpha + wideAlpha * wide + hotAlpha * hot) * edge;
          if (alpha < 0.03) continue;
          let rgb = mixRgb(colors.deep, colors.main, Math.min(1, wide * 1.2));
          if (hot > 0.35) rgb = mixRgb(rgb, colors.light, (hot - 0.35) / 0.65);
          ctx.fillStyle = `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${Math.min(1, alpha).toFixed(3)})`;
          ctx.fillText(grid[row * cols + col], cx, cy);
        }
      }
      if (haze) {
        haze.style.setProperty('--fx', `${spot.x}px`);
        haze.style.setProperty('--fy', `${spot.y}px`);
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
    const start = () => {
      if (!running && !reduced) {
        running = true;
        raf = requestAnimationFrame(loop);
      }
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    // Pointer coordinates are relative to the canvas, which may extend past
    // the element listening for the pointer.
    const onMove = (e) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.active = true;
      if (reduced) draw(performance.now());
    };
    const onLeave = () => {
      pointer.active = false;
    };

    resize();
    readColors();
    spot.x = w / 2; spot.y = h * 0.42; spot.r = idleRadius;
    draw(performance.now());

    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { threshold: 0 });
    io.observe(root);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
    };
  }, [rootRef, canvasRef, hazeRef, fadeTop, baseAlpha, idleRadius, activeRadius, hotAlpha, wideAlpha, follow]);
}
