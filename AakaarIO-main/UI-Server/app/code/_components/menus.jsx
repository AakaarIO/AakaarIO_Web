'use client';

/**
 * Menus
 * ----------------------------------------
 *  <ContextMenu x y items onClose />   right-click menu at a point
 *  <DropMenu trigger items />          a button that opens a menu below it
 *
 * Items: { label, icon, shortcut, onClick, danger, disabled, checked, divider }
 * ↑/↓ move, Enter runs, Esc closes; clicking away closes. Rendered in the
 * page tree (not a portal) so it inherits the IDE's colour tokens.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { zoomOf } from '../_lib/dom';
import styles from '../ide.module.css';

export function MenuList({ items, onClose, autoFocus = true, label = 'Menu' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (autoFocus) ref.current?.querySelector('button:not(:disabled)')?.focus();
  }, [autoFocus]);

  const onKeyDown = (e) => {
    const btns = [...ref.current.querySelectorAll('button:not(:disabled)')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      btns[(i + 1) % btns.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      btns[(i - 1 + btns.length) % btns.length]?.focus();
    } else if (e.key === 'Home') btns[0]?.focus();
    else if (e.key === 'End') btns[btns.length - 1]?.focus();
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <ul ref={ref} role="menu" aria-label={label} className={styles.menu} onKeyDown={onKeyDown}>
      {items.map((it, i) =>
        it.divider ? (
          <li key={`d${i}`} role="separator" className={styles.menuDivider} />
        ) : (
          <li key={it.label} role="none">
            <button
              type="button"
              role={it.checked != null ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={it.checked != null ? it.checked : undefined}
              className={`${styles.menuItem} ${it.danger ? styles.menuDanger : ''}`}
              disabled={it.disabled}
              onClick={() => {
                onClose();
                it.onClick?.();
              }}
            >
              <span className={styles.menuIcon}>{it.checked ? <Check size={13} /> : it.icon ? <it.icon size={14} /> : null}</span>
              <span className={styles.menuLabel}>{it.label}</span>
              {it.shortcut && <kbd className={styles.menuKey}>{it.shortcut}</kbd>}
            </button>
          </li>
        ),
      )}
    </ul>
  );
}

// Close on a click elsewhere, Escape, scroll or resize.
function useDismiss(ref, onClose, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const down = (e) => !ref.current?.contains(e.target) && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    window.addEventListener('wheel', onClose, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('wheel', onClose);
    };
  }, [ref, onClose, active]);
}

export function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const z = zoomOf(ref.current); // pointer coordinates are screen pixels; left/top are zoomed
    setPos({ left: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)) / z, top: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) / z });
  }, [x, y]);
  useDismiss(ref, onClose);
  return (
    <div ref={ref} className={styles.popover} style={{ position: 'fixed', ...pos }}>
      <MenuList items={items} onClose={onClose} />
    </div>
  );
}

export function DropMenu({ trigger, items, align = 'left', up = false, label, className = '', title, 'aria-label': aria }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const btn = useRef(null);
  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  useDismiss(ref, () => setOpen(false), open);
  return (
    <div ref={ref} className={styles.dropWrap}>
      <button ref={btn} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={aria} title={title} onClick={() => setOpen((o) => !o)}>
        {trigger}
      </button>
      {open && (
        <div className={`${styles.popover} ${styles.dropPop}`} style={{ ...(align === 'right' ? { right: 0 } : { left: 0 }), ...(up ? { bottom: 'calc(100% + 6px)', top: 'auto' } : null) }}>
          <MenuList items={items} onClose={close} label={label} />
        </div>
      )}
    </div>
  );
}
