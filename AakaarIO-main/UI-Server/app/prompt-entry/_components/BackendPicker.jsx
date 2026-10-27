'use client';

/**
 * BackendPicker
 * ----------------------------------------
 * Toolbar chip in the composer ("Backend: Simple database ▾") that opens a
 * list of backend types in a FloatingMenu. Replaces the old row of cards
 * under the text box. Arrow keys move through the options.
 */

import { Check, ChevronDown, Server } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { NICHES } from './data';
import FloatingMenu, { usePopover } from './FloatingMenu';

export default function BackendPicker({ value, onChange, disabled }) {
  const { open, setOpen, wrapRef, btnRef, menuRef } = usePopover();
  const current = NICHES.find((n) => n.id === value) || NICHES[0];

  const pick = (id) => {
    onChange(id);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeys = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const items = [...menuRef.current.querySelectorAll('[role="menuitemradio"]')];
    const i = items.indexOf(document.activeElement);
    items[(i + step + items.length) % items.length]?.focus();
  };

  return (
    <div ref={wrapRef} className={styles.dropdownWrap}>
      <button
        ref={btnRef}
        type="button"
        className={styles.toolChip}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="backend-menu"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
      >
        <Server size={15} aria-hidden="true" />
        <span className={styles.toolChipDim}>Backend:</span> {current.label}
        <ChevronDown size={14} aria-hidden="true" className={styles.toolChevron} />
      </button>
      {open && (
        <FloatingMenu
          anchorRef={btnRef}
          menuRef={menuRef}
          placement="down"
          onClose={() => setOpen(false)}
          id="backend-menu"
          role="menu"
          aria-label="What should the backend handle?"
          className={`${styles.glass} ${styles.glassDeep} ${styles.menuWide}`}
          onKeyDown={onKeys}
        >
          <p className={styles.menuTitle}>What should the backend handle?</p>
          {NICHES.map((n) => {
            const on = n.id === value;
            return (
              <button
                key={n.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className={styles.menuItem}
                onClick={() => pick(n.id)}
              >
                <span className={styles.menuItemText}>
                  {n.label}
                  <small>{n.desc}</small>
                </span>
                {on && <Check size={16} aria-hidden="true" className={styles.menuCheck} />}
              </button>
            );
          })}
        </FloatingMenu>
      )}
    </div>
  );
}
