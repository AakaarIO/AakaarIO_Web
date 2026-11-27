'use client';

// Deep-space backdrop shared by the landing sections: drifting star dust on a
// small 2D canvas (no WebGL needed for points), faint orbit lines and a soft
// nebula tint in the brand colour. Technique after the starfield/meteor
// components in Magic UI / Aceternity: a fixed pool of stars, each twinkling
// on its own phase, with a slight parallax drift tied to scroll.
//
// Cheap by design: DPR capped at 1.5, ~1 star per 9k px², drawing stops while
// the section is off-screen or the tab is hidden, and under
// prefers-reduced-motion a single still frame is drawn.

import { useEffect, useRef } from 'react';
import c from './Celestial.module.css';

function StarDust({ density = 1, color = '255,255,255' }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = 1;
    let w = 0, h = 0, stars = [], raf = 0, visible = false, last = 0;

    const seed = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(120, Math.round(((w * h) / 16000) * density));
      stars = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.random() < 0.08 ? 1.3 + Math.random() * 0.6 : 0.4 + Math.random() * 0.7,
        a: 0.25 + Math.random() * 0.6, p: Math.random() * Math.PI * 2,
        s: 0.4 + Math.random() * 1.2, d: 0.02 + Math.random() * 0.06,
      }));
    };
    const draw = (t) => {
      ctx.clearRect(0, 0, w, h);
      for (const st of stars) {
        const tw = reduce ? 1 : 0.65 + 0.35 * Math.sin(st.p + t * 0.001 * st.s);
        ctx.globalAlpha = st.a * tw;
        ctx.fillStyle = `rgb(${color})`;
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const tick = (t) => {
      raf = 0;
      if (!visible || document.hidden) return;
      // stars drift very slowly: 30fps is indistinguishable and halves the cost
      if (last && t - last < 33) { raf = requestAnimationFrame(tick); return; }
      const dt = Math.min(64, t - (last || t)); last = t;
      for (const st of stars) { st.y -= st.d * dt * 0.06; if (st.y < -2) st.y = h + 2; }
      draw(t);
      raf = requestAnimationFrame(tick);
    };
    const start = () => { if (!reduce && !raf && visible) { last = 0; raf = requestAnimationFrame(tick); } };

    seed(); draw(0);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }, { rootMargin: '100px' });
    io.observe(canvas);
    const ro = new ResizeObserver(() => { seed(); draw(performance.now()); });
    ro.observe(canvas);
    const onVis = () => start();
    document.addEventListener('visibilitychange', onVis);
    return () => { io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); cancelAnimationFrame(raf); };
  }, [density, color]);
  return <canvas ref={ref} className={c.canvas} aria-hidden="true" />;
}

/** Drop inside a position:relative section, before its content. */
export function CelestialBackdrop({ stars = 1, orbits = true, nebula = true, nebulaAt = ['80%', '10%'], starColor }) {
  return (
    <div className={c.layer} aria-hidden="true" style={{ '--nx': nebulaAt[0], '--ny': nebulaAt[1] }}>
      {nebula && <div className={c.nebula} />}
      {orbits && (
        <svg className={c.orbits} data-parallax="0.12" viewBox="0 0 1300 500" preserveAspectRatio="xMidYMid meet">
          <ellipse cx="650" cy="250" rx="640" ry="230" />
          <g className={c.spin}><ellipse cx="650" cy="250" rx="470" ry="168" /></g>
          <ellipse cx="650" cy="250" rx="300" ry="106" />
        </svg>
      )}
      {stars > 0 && <StarDust density={stars} color={starColor} />}
    </div>
  );
}

export const celestialContent = c.content;
