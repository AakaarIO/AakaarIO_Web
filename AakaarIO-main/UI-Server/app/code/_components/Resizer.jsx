'use client';

// A draggable divider between two panels (sidebar | editor, editor | bottom
// panel, …). Pointer-captured so the drag keeps working over iframes; arrow
// keys resize it too, a double-click resets the size, and (with onCollapse)
// dragging it past the minimum closes the panel.

import { useRef } from 'react';
import { zoomOf } from '../_lib/dom';
import styles from '../ide.module.css';

export default function Resizer({ axis = 'x', value, onChange, min = 160, max = 640, invert = false, onReset, onCollapse, grip = false, label }) {
  const start = useRef(null);
  const clamp = (v) => Math.max(min, Math.min(max, v));
  const horizontal = axis === 'x';

  const down = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { at: horizontal ? e.clientX : e.clientY, value, z: zoomOf(e.currentTarget.parentElement) };
    document.documentElement.dataset.resizing = axis;
  };
  const move = (e) => {
    if (!start.current) return;
    const delta = ((horizontal ? e.clientX : e.clientY) - start.current.at) / start.current.z;
    const raw = Math.round(start.current.value + (invert ? -delta : delta));
    // dragged well past the smallest size: that means "close it"
    if (onCollapse && raw < min - 60) {
      start.current = null;
      delete document.documentElement.dataset.resizing;
      onCollapse();
      return;
    }
    onChange(clamp(raw));
  };
  const up = (e) => {
    start.current = null;
    delete document.documentElement.dataset.resizing;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const key = (e) => {
    const step = e.shiftKey ? 48 : 16;
    const grow = horizontal ? (invert ? 'ArrowLeft' : 'ArrowRight') : invert ? 'ArrowUp' : 'ArrowDown';
    const shrink = horizontal ? (invert ? 'ArrowRight' : 'ArrowLeft') : invert ? 'ArrowDown' : 'ArrowUp';
    if (e.key === grow) onChange(clamp(value + step));
    else if (e.key === shrink) onChange(clamp(value - step));
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={`${styles.resizer} ${horizontal ? styles.resizerX : styles.resizerY} ${grip ? styles.resizerGrip : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={onReset}
    />
  );
}
