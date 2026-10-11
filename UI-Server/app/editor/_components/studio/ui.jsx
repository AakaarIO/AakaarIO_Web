'use client';

// Small building blocks for the editor chrome. Everything is themed through
// the --s-* tokens in studio.module.css, so it works in light and dark.

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export const cx = (...c) => c.filter(Boolean).join(' ');

// A panel section with a title and an optional action on the right ("See all").
export function Section({ title, action, children, className }) {
  return (
    <section className={cx('space-y-2.5', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between">
          {title && <h3 className="text-[13px] font-semibold text-[var(--s-text)]">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function LinkButton({ children, ...props }) {
  return (
    <button type="button" className="text-xs font-medium text-[var(--s-muted)] hover:text-[var(--s-text)] hover:underline" {...props}>
      {children}
    </button>
  );
}

// Toolbar button: icon and/or label, with an active state.
export function ToolButton({ active, children, className, title, ...props }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={typeof title === 'string' ? title : undefined}
      aria-pressed={active === undefined ? undefined : !!active}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 h-8 min-w-8 px-2 rounded-md text-[13px] font-medium whitespace-nowrap transition-colors',
        'disabled:opacity-40 disabled:pointer-events-none',
        active ? 'bg-[var(--s-active)] text-[var(--s-accent)]' : 'text-[var(--s-text)] hover:bg-[var(--s-hover)]',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export const Divider = ({ vertical = true }) =>
  vertical ? <span className="w-px h-6 mx-1 bg-[var(--s-border)] shrink-0" /> : <hr className="border-[var(--s-border)]" />;

export function Kbd({ children }) {
  return <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-muted)]">{children}</kbd>;
}

// A colour chip. Clickable (a <button>) only when it has an onClick; without
// one it's a plain preview (<span>), so it can sit inside another button —
// e.g. the toolbar's Colour button — without nesting buttons.
export function Swatch({ color, size = 28, selected, onClick, title, className }) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      {...(onClick ? { type: 'button', onClick } : { 'aria-hidden': true })}
      title={title || color}
      className={cx('block rounded-md border shrink-0', onClick && 'transition-transform hover:scale-105', selected ? 'ring-2 ring-[var(--s-accent)] ring-offset-2 ring-offset-[var(--s-panel)]' : '', className)}
      style={{
        width: size,
        height: size,
        borderColor: 'var(--s-border)',
        background: color && color !== 'transparent' ? color : 'repeating-conic-gradient(#d9dce1 0 25%, #fff 0 50%) 50% / 10px 10px',
      }}
    />
  );
}

export function Toggle({ on, onChange, label }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex items-center justify-between w-full py-1 text-[13px] text-[var(--s-text)]">
      <span>{label}</span>
      <span className={cx('relative w-8 h-[18px] rounded-full transition-colors', on ? 'bg-[var(--s-accent)]' : 'bg-[var(--s-strong-border)]')}>
        <span className={cx('absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-all', on ? 'left-4' : 'left-0.5')} />
      </span>
    </button>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, unit = '' }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between text-xs text-[var(--s-muted)]">
        <span>{label}</span>
        <span className="tabular-nums text-[var(--s-text)]">
          {Math.round(value * 100) / 100}
          {unit}
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </label>
  );
}

export function NumberField({ label, value, onChange, step = 1, min, suffix }) {
  return (
    <label className="flex items-center h-8 gap-1.5 px-2 rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
      <span className="text-[11px] font-medium text-[var(--s-faint)] w-3">{label}</span>
      <input
        type="number"
        step={step}
        min={min}
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ''}
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
        className="w-full min-w-0 text-[13px] bg-transparent outline-none tabular-nums text-[var(--s-text)]"
      />
      {suffix && <span className="text-[11px] text-[var(--s-faint)]">{suffix}</span>}
    </label>
  );
}

export function TextInput(props) {
  return (
    <input
      {...props}
      className={cx(
        'w-full h-9 px-3 text-[13px] rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)] placeholder:text-[var(--s-faint)] outline-none focus:border-[var(--s-accent)]',
        props.className,
      )}
    />
  );
}

// Click-to-open popover anchored under its trigger; closes on outside click or Escape.
export function Popover({ trigger, children, align = 'left', width = 240, className }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  // Fixed positioning from the trigger's rect, so a popover inside a
  // scrolling toolbar isn't clipped by it.
  const toggle = () => {
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect();
      const left = align === 'right' ? r.right - width : r.left;
      setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(left, window.innerWidth - width - 8)) });
    }
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle })}
      {open && pos && (
        <div
          className={cx('fixed z-[6000] p-3 rounded-xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)] text-[var(--s-text)]', className)}
          style={{ width, top: pos.top, left: pos.left }}
        >
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>
      )}
    </div>
  );
}

// A menu: [{ label, icon, onClick, hint, checked, divider, disabled }]
export function Menu({ trigger, items, align = 'left', width = 240 }) {
  return (
    <Popover trigger={trigger} align={align} width={width} className="!p-1.5">
      {({ close }) => (
        <div role="menu">
          {items.filter(Boolean).map((it, i) =>
            it.divider ? (
              <div key={i} className="my-1 h-px bg-[var(--s-border)]" />
            ) : it.heading ? (
              <div key={i} className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--s-faint)]">
                {it.heading}
              </div>
            ) : (
              <button
                key={i}
                role="menuitem"
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  close();
                  it.onClick?.();
                }}
                className="flex items-start w-full gap-2.5 px-2.5 py-2 text-left rounded-md text-[13px] text-[var(--s-text)] hover:bg-[var(--s-hover)] disabled:opacity-40"
              >
                <span className="w-4 h-4 mt-px shrink-0 text-[var(--s-muted)]">{it.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-medium">{it.label}</span>
                  {it.description && <span className="block text-xs text-[var(--s-muted)]">{it.description}</span>}
                </span>
                {it.checked && <span className="text-[var(--s-accent)]">✓</span>}
                {it.hint && <span className="text-[11px] text-[var(--s-faint)]">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </Popover>
  );
}

export function DropdownLabel({ children }) {
  return (
    <>
      {children}
      <ChevronDown size={14} className="opacity-70" />
    </>
  );
}
