'use client';

/**
 * Minimap
 * ----------------------------------------
 * A zoomed-out picture of the file at the editor's right edge: every line is
 * a row of coloured blocks (the same token colours as the editor), the
 * visible part is a draggable slider, and diagnostics, find matches and
 * changed lines show as ticks down the edge. Click or drag to scroll.
 */

import { useEffect, useRef, useState } from 'react';
import { zoomOf } from '../_lib/dom';
import styles from '../ide.module.css';

const COLOR_VAR = {
  kw: '--syn-kw', kw2: '--syn-kw2', str: '--syn-str', tag: '--syn-tag', cm: '--syn-cm', num: '--syn-num',
  key: '--syn-key', type: '--syn-type', fn: '--syn-fn', prop: '--syn-prop', head: '--syn-head',
};
const W = 88;
const CHAR = 1.2;

export default function Minimap({ tokens, scrollTop, viewH, contentH, onScrollTo, marks = [], theme }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const [h, setH] = useState(0);
  const drag = useRef(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    setH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const n = tokens.length;
  const rowH = Math.max(0.9, Math.min(3, h / Math.max(1, n)));
  const mapH = Math.min(h, n * rowH);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !h) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = Math.max(1, Math.round(mapH * dpr));
    cv.style.width = `${W}px`;
    cv.style.height = `${mapH}px`;
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const css = getComputedStyle(cv);
    const colors = {};
    for (const [k, v] of Object.entries(COLOR_VAR)) colors[k] = css.getPropertyValue(v).trim() || '#888';
    const plain = css.getPropertyValue('--ed-ink').trim() || '#bbb';
    for (let i = 0; i < n; i++) {
      let x = 0;
      const y = i * rowH;
      for (const [cls, text] of tokens[i]) {
        const len = text.length;
        if (x > W) break;
        if (text.trim()) {
          g.globalAlpha = cls ? 0.85 : 0.4;
          g.fillStyle = cls ? colors[cls] || plain : plain;
          g.fillRect(x * CHAR + 4, y + rowH * 0.12, Math.min(len, 90) * CHAR, Math.max(1, rowH * 0.62));
        }
        x += len;
      }
    }
    g.globalAlpha = 1;
  }, [tokens, h, mapH, rowH, n, theme]);

  const ratio = contentH > 0 ? mapH / contentH : 0;
  const sliderH = Math.max(14, Math.min(mapH, viewH * ratio));
  const sliderTop = Math.min(mapH - sliderH, scrollTop * ratio);

  const scrollToY = (clientY) => {
    const r = wrap.current.getBoundingClientRect();
    const y = Math.max(0, Math.min(mapH, (clientY - r.top) / zoomOf(wrap.current)));
    onScrollTo(y / (ratio || 1) - viewH / 2);
  };

  return (
    <div
      ref={wrap}
      className={styles.minimap}
      aria-hidden="true"
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        scrollToY(e.clientY);
      }}
      onPointerMove={(e) => drag.current && scrollToY(e.clientY)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      <canvas ref={canvas} className={styles.minimapCanvas} />
      <div className={styles.minimapSlider} style={{ top: sliderTop, height: sliderH }} />
      {marks.map((m, i) => (
        <i key={i} className={styles.minimapMark} style={{ top: Math.min(mapH - 3, m.line * rowH - rowH), background: m.color, left: m.side === 'left' ? 0 : undefined, right: m.side === 'left' ? undefined : 0 }} />
      ))}
    </div>
  );
}
