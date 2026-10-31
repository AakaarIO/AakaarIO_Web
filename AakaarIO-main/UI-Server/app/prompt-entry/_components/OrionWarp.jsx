'use client';

/**
 * OrionWarp — the entry played when the Orion pill in the header is clicked.
 *
 *   0      space opens out of the pill (clip-path circle)
 *   0.05s  the planet glides from the pill's icon to the middle of the screen
 *   0.8s   shock rings and the ORION wordmark; stars drift
 *   1.25s  "Your AI-native CRM", what's inside it, and an entering bar
 *   1.3s   stars build to warp speed
 *   2.5s   the camera dives into the planet
 *   3.25s  onDone() → navigate; the last frame is ORION's own background
 *          (#05060a), and the launcher skips its splash (WARP_KEY)
 *
 * Built to stay smooth on integrated GPUs: everything animates transform /
 * opacity (plus one clip-path reveal); the only per-frame drawing is a 2D
 * canvas of star streaks at ≤1.5× pixel ratio. No WebGL, no animated blur.
 */

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import s from './orionWarp.module.css';

export const WARP_MS = 3250;
const FEATURES = ['Customers & deals', 'App health', 'Automations', 'Nova AI'];
const PLANET_BOX = 220; // px — the hero SVG
const PLANET_DIAMETER = (PLANET_BOX * 104) / 200; // the sphere inside its 200-unit viewBox
const CENTER_Y = 0.46; // the planet sits a little above the middle

/** `from` is the header icon's rect; `iconRatio` its sphere/box ratio. */
export default function OrionWarp({ from, iconRatio, onDone }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const done = setTimeout(onDone, WARP_MS);
    return () => clearTimeout(done);
  }, [onDone]);

  useEffect(() => stars(canvasRef.current), []);

  const w = window.innerWidth;
  const h = window.innerHeight;
  const ox = from.left + from.width / 2;
  const oy = from.top + from.height / 2;
  const vars = {
    '--ox': `${ox}px`,
    '--oy': `${oy}px`,
    '--fx': `${ox - w / 2}px`,
    '--fy': `${oy - h * CENTER_Y}px`,
    '--fs': (from.width * iconRatio) / PLANET_DIAMETER,
    '--box': `${PLANET_BOX}px`,
    '--cy': `${CENTER_Y * 100}%`,
  };

  return createPortal(
    <div className={s.warp} style={vars} role="status" aria-label="Opening ORION">
      <div className={s.space}>
        <canvas ref={canvasRef} className={s.stars} />
        <div className={s.nebula} />
      </div>
      <div className={s.fly}>
        <div className={s.dive}>
          <div className={s.glow} />
          <div className={s.shock} />
          <div className={s.shock} />
          <HeroPlanet />
        </div>
      </div>
      <div className={s.word}>
        <h2>
          {'ORION'.split('').map((c, i) => (
            <span key={i} style={{ '--i': i }}>
              {c}
            </span>
          ))}
        </h2>
        <p className={s.tag}>Your AI-native CRM · by AakaarIO</p>
        <ul className={s.chips}>
          {FEATURES.map((f, i) => (
            <li key={f} style={{ '--i': i }}>
              {f}
            </li>
          ))}
        </ul>
        <div className={s.enter}>
          <span className={s.track}>
            <span className={s.fill} />
          </span>
          <span>Entering ORION CRM</span>
        </div>
      </div>
      <div className={s.flash} />
      <div className={s.veil} />
    </div>,
    document.body,
  );
}

// A shaded planet: back half of the ring, the sphere with drifting cloud bands
// and a day/night terminator, then the front half of the ring over it.
function HeroPlanet() {
  return (
    <svg className={s.planet} viewBox="0 0 200 200" width={PLANET_BOX} height={PLANET_BOX} aria-hidden="true">
      <defs>
        <radialGradient id="owBody" cx="0.36" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#ffd9a0" />
          <stop offset="0.3" stopColor="#ffa24a" />
          <stop offset="0.68" stopColor="#ff6b00" />
          <stop offset="1" stopColor="#8a2a00" />
        </radialGradient>
        <radialGradient id="owShade" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0.5" stopColor="#0a0400" stopOpacity="0" />
          <stop offset="1" stopColor="#0a0400" stopOpacity="0.72" />
        </radialGradient>
        <linearGradient id="owRing" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.1" />
        </linearGradient>
        <clipPath id="owBall">
          <circle cx="100" cy="100" r="52" />
        </clipPath>
      </defs>

      <g transform="rotate(-22 100 100)" opacity="0.55">
        <path d="M8 100 A92 24 0 0 1 192 100" fill="none" stroke="url(#owRing)" strokeWidth="5" />
        <path d="M22 100 A78 19 0 0 1 178 100" fill="none" stroke="#ffb347" strokeOpacity="0.5" strokeWidth="1.5" />
      </g>

      <circle cx="100" cy="100" r="52" fill="url(#owBody)" />
      <g clipPath="url(#owBall)">
        <g transform="rotate(-22 100 100)">
          <g className={s.bands}>
            {[0, 104].map((dx) => (
              <g key={dx} transform={`translate(${dx} 0)`}>
                <rect x="20" y="70" width="70" height="7" rx="3.5" fill="#fff4e0" opacity="0.2" />
                <rect x="58" y="86" width="96" height="9" rx="4.5" fill="#6b1e00" opacity="0.28" />
                <rect x="10" y="103" width="84" height="6" rx="3" fill="#fff4e0" opacity="0.16" />
                <rect x="70" y="117" width="60" height="8" rx="4" fill="#6b1e00" opacity="0.24" />
                <rect x="30" y="131" width="50" height="5" rx="2.5" fill="#fff4e0" opacity="0.14" />
              </g>
            ))}
          </g>
        </g>
        <circle cx="100" cy="100" r="52" fill="url(#owShade)" />
      </g>
      <circle cx="100" cy="100" r="52.5" fill="none" stroke="#ffc58a" strokeOpacity="0.55" strokeWidth="1.2" />

      <g transform="rotate(-22 100 100)">
        <path id="owFront" d="M8 100 A92 24 0 0 0 192 100" fill="none" stroke="url(#owRing)" strokeWidth="5.5" strokeLinecap="round" />
        <path d="M22 100 A78 19 0 0 0 178 100" fill="none" stroke="#ffb347" strokeOpacity="0.7" strokeWidth="1.5" />
        <circle r="2.6" fill="#fff">
          <animateMotion dur="1.4s" repeatCount="indefinite" rotate="auto">
            <mpath href="#owFront" />
          </animateMotion>
          <animate attributeName="opacity" values="0;1;1;0" dur="1.4s" repeatCount="indefinite" />
        </circle>
      </g>
    </svg>
  );
}

// Star streaks rushing out of the planet. Returns the cleanup.
function stars(canvas) {
  if (!canvas) return undefined;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';

  const cx = w / 2;
  const cy = h * CENTER_Y;
  const count = Math.max(120, Math.min(320, Math.round((w * h) / 7000)));
  const spread = Math.max(w, h);
  const pts = Array.from({ length: count }, () => ({
    x: (Math.random() - 0.5) * spread * 2,
    y: (Math.random() - 0.5) * spread * 2,
    z: Math.random() * 1000 + 1,
    warm: Math.random() < 0.3,
  }));

  // speed (z units per ms) over the timeline: drift, then ease up to warp
  const speed = (t) => (t < 1300 ? 0.12 : t < 2600 ? 0.12 + ((t - 1300) / 1300) ** 2.2 * 2.2 : 2.32 + (t - 2600) * 0.004);

  let raf = 0;
  const t0 = performance.now();
  let last = t0;
  const frame = (now) => {
    const t = now - t0;
    const dt = Math.min(now - last, 50);
    last = now;
    const v = speed(t) * dt;
    ctx.clearRect(0, 0, w, h);
    for (const p of pts) {
      const pz = p.z;
      p.z -= v;
      if (p.z < 1) {
        p.x = (Math.random() - 0.5) * spread * 2;
        p.y = (Math.random() - 0.5) * spread * 2;
        p.z = 1000;
        continue;
      }
      const k = 300 / p.z;
      const x = cx + p.x * k;
      const y = cy + p.y * k;
      const pk = 300 / pz;
      const px = cx + p.x * pk;
      const py = cy + p.y * pk;
      const a = Math.min(1, (1000 - p.z) / 500);
      ctx.strokeStyle = p.warm ? `rgba(255,190,120,${a})` : `rgba(255,255,255,${a})`;
      ctx.lineWidth = Math.min(2.4, 0.4 + k * 0.6);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x + (x === px ? 0.01 : 0), y);
      ctx.stroke();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
