'use client';

// Arix, drawn as an original SVG fox: big tail, white chest and muzzle,
// dark ear tips and paws. Each part is its own group so arix.module.css can
// animate it independently (breathing, tail wag, blinking, ear twitches,
// talking, a "thinking" sway and a walking hop).
//
// `mood`: 'idle' | 'talking' | 'thinking'. `walking` speeds the bob into a
// hop. `facing` flips the fox horizontally so it looks where it's going.
// `still` drops every animation (used for the small rail icon).

import React from 'react';
import styles from './arix.module.css';

const FUR = '#ff7a1a';
const FUR_DARK = '#e2580a';
const CREAM = '#fff4e6';
const INK = '#2a160b';

export function ArixFox({ size = 72, mood = 'idle', walking = false, facing = 'right', still = false, title }) {
  const cls = still ? '' : [styles.fox, walking && styles.walking, mood === 'talking' && styles.talking, mood === 'thinking' && styles.thinking].filter(Boolean).join(' ');
  const a = (name) => (still ? undefined : styles[name]);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={cls}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      style={{ display: 'block', overflow: 'visible', transform: facing === 'left' ? 'scaleX(-1)' : undefined }}
    >
      {/* soft ground shadow */}
      <ellipse cx="60" cy="113" rx="30" ry="4.5" fill="rgba(0,0,0,0.18)" />

      <g className={a('body')}>
        {/* tail */}
        <g className={a('tail')}>
          <path d="M74 96 C 98 100 117 82 112 58 C 110 50 104 46 99 48 C 104 63 95 78 70 84 Z" fill={FUR} />
          <path d="M112 58 C 110 50 104 46 99 48 C 100.5 54 101.5 59 100.5 64 C 106 66 110 63.5 112 58 Z" fill={CREAM} />
        </g>

        {/* body + chest + paws */}
        <ellipse cx="60" cy="88" rx="25" ry="22" fill={FUR} />
        <path d="M40 80 C 40 96 50 108 60 108 C 70 108 80 96 80 80 C 72 86 66 88 60 88 C 54 88 48 86 40 80 Z" fill={FUR_DARK} opacity="0.35" />
        <ellipse cx="60" cy="93" rx="12.5" ry="14" fill={CREAM} />
        <ellipse cx="49" cy="109" rx="7" ry="4.2" fill={INK} />
        <ellipse cx="71" cy="109" rx="7" ry="4.2" fill={INK} />

        {/* head */}
        <g className={a('head')}>
          <g className={a('earL')}>
            <path d="M33 42 L 39 13 L 55 32 Z" fill={FUR} />
            <path d="M37.5 37 L 40.5 21 L 49.5 32 Z" fill={INK} />
          </g>
          <g className={a('earR')}>
            <path d="M87 42 L 81 13 L 65 32 Z" fill={FUR} />
            <path d="M82.5 37 L 79.5 21 L 70.5 32 Z" fill={INK} />
          </g>
          <path d="M29 47 C 29 31 45 26 60 26 C 75 26 91 31 91 47 C 91 61 77 73 60 73 C 43 73 29 61 29 47 Z" fill={FUR} />
          <path d="M37 54 C 44 51 52 55 60 64 C 68 55 76 51 83 54 C 81 65 71 73 60 73 C 49 73 39 65 37 54 Z" fill={CREAM} />
          {/* eyes with a catch-light */}
          <g className={a('eye')}>
            <ellipse cx="47.5" cy="48" rx="3.8" ry="4.8" fill={INK} />
            <circle cx="48.8" cy="46.4" r="1.3" fill="#fff" />
          </g>
          <g className={a('eye')}>
            <ellipse cx="72.5" cy="48" rx="3.8" ry="4.8" fill={INK} />
            <circle cx="73.8" cy="46.4" r="1.3" fill="#fff" />
          </g>
          {/* cheeks */}
          <ellipse cx="41" cy="57" rx="4" ry="2.4" fill="#ff9c8a" opacity="0.55" />
          <ellipse cx="79" cy="57" rx="4" ry="2.4" fill="#ff9c8a" opacity="0.55" />
          {/* nose + mouth */}
          <ellipse cx="60" cy="61.5" rx="4.2" ry="3" fill={INK} />
          <path className={a('mouth')} d="M56 66 Q 60 71 64 66 Z" fill="#7a2e12" />
        </g>
      </g>

      {/* thinking dots */}
      {mood === 'thinking' && !still && (
        <g>
          {[0, 1, 2].map((i) => (
            <circle key={i} className={styles.dot} style={{ animationDelay: `${i * 0.18}s` }} cx={94 + i * 8} cy={20 - i * 4} r={2.6 + i * 0.6} fill={FUR} />
          ))}
        </g>
      )}
    </svg>
  );
}

// Rail icon: a still, slightly larger fox that fits the 20px icon slot.
export function ArixIcon({ size = 20 }) {
  return <ArixFox size={size + 6} still />;
}
