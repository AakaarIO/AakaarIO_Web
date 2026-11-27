'use client';

// Loading state with Arix the fox. Arix types on a tiny laptop and little UI
// blocks fly up out of it and snap together into a website card, then the
// card clears and the build starts again. Pure SVG + CSS keyframes
// (transform/opacity only), so it also runs in BootSkeleton before any
// JavaScript has loaded. Reduced motion shows a still pose with the card
// already built. A short status line below cycles while you wait.

import { useEffect, useState } from 'react';
import { ArixFox } from '@/app/editor/_components/studio/arix/ArixFox';
import k from './kit.module.css';

const DEFAULT_LINES = ['Fetching your workspace…', 'Warming up the build tools…', 'Almost there…'];

// Blocks of the website card, in build order. fx/fy: where each one starts,
// relative to its final spot (the laptop, down and to the left).
const BLOCKS = [
  { x: 79, y: 13, w: 46, h: 5, r: 2.5, fill: '#ff7a1a', fx: -40, fy: 86 },
  { x: 79, y: 22, w: 21, h: 16, r: 3, fill: '#ffb36b', fx: -36, fy: 70 },
  { x: 104, y: 23, w: 21, h: 3.5, r: 1.75, fill: 'rgba(255,255,255,0.55)', fx: -62, fy: 70 },
  { x: 104, y: 29, w: 15, h: 3.5, r: 1.75, fill: 'rgba(255,255,255,0.35)', fx: -56, fy: 64 },
  { x: 104, y: 34.5, w: 12, h: 4.5, r: 2.25, fill: '#ff7a1a', fx: -52, fy: 58 },
  { x: 79, y: 42, w: 14, h: 9, r: 2, fill: 'rgba(255,255,255,0.22)', fx: -36, fy: 50 },
  { x: 95, y: 42, w: 14, h: 9, r: 2, fill: 'rgba(255,255,255,0.22)', fx: -52, fy: 50 },
  { x: 111, y: 42, w: 14, h: 9, r: 2, fill: 'rgba(255,255,255,0.22)', fx: -68, fy: 50 },
];

export default function MascotLoader({ lines = DEFAULT_LINES, label = 'Loading', size = 140, fullPage = false }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return undefined;
    const id = setInterval(() => setI((n) => (n + 1) % lines.length), 1800);
    return () => clearInterval(id);
  }, [lines.length]);
  const s = size / 140;
  return (
    <div className={fullPage ? `${k.mascot} ${k.mascotPage}` : k.mascot} role="status" aria-live="polite" aria-label={label}>
      <div className={k.mascotStage} style={{ width: size, height: size }} aria-hidden="true">
        <div style={{ position: 'absolute', inset: 0, transform: `scale(${s})`, transformOrigin: '0 0', width: 140, height: 140 }}>
          {/* the website card being assembled */}
          <svg className={k.mascotCard} width="140" height="140" viewBox="0 0 140 140">
            <rect className={k.mascotFrame} x="73" y="6" width="58" height="51" rx="7" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" />
            {BLOCKS.map((b, n) => (
              <rect
                key={n}
                className={k.mascotBlock}
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                rx={b.r}
                fill={b.fill}
                style={{ '--fx': `${b.fx}px`, '--fy': `${b.fy}px`, animationDelay: `${n * 0.22}s` }}
              />
            ))}
            <g className={k.mascotSpark}>
              <path d="M128 4 l1.6 3.4 3.4 1.6 -3.4 1.6 -1.6 3.4 -1.6 -3.4 -3.4 -1.6 3.4 -1.6 z" fill="#ffd3a8" />
            </g>
          </svg>

          {/* Arix */}
          <div className={k.mascotFox}>
            <ArixFox size={92} mood="idle" />
          </div>

          {/* laptop seen from behind, with typing paws on the deck */}
          <svg className={k.mascotLaptop} width="140" height="140" viewBox="0 0 140 140">
            <rect x="29" y="103" width="42" height="26" rx="3.5" fill="#d7dbe2" />
            <rect x="29" y="103" width="42" height="26" rx="3.5" fill="url(#mlShade)" />
            <circle cx="50" cy="116" r="3.4" fill="#ff7a1a" opacity="0.9" />
            <rect x="22" y="128.5" width="56" height="4.5" rx="2.2" fill="#aeb4be" />
            <ellipse className={k.mascotPawL} cx="31" cy="128" rx="5.5" ry="3.8" fill="#e2580a" />
            <ellipse className={k.mascotPawR} cx="69" cy="128" rx="5.5" ry="3.8" fill="#e2580a" />
            <defs>
              <linearGradient id="mlShade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
                <stop offset="1" stopColor="#000" stopOpacity="0.12" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </div>
      <p className={k.mascotLine}>
        <span key={i} className={k.mascotText}>{lines[i]}</span>
      </p>
    </div>
  );
}
