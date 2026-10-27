'use client';

/**
 * Notifications
 * ----------------------------------------
 * The bell in the status bar: everything the IDE has told you this session
 * (saved, formatted, deployed, errors), newest first, with a Clear all. The
 * little toasts fade on their own; this is where you read them again.
 */

import { useEffect, useRef, useState } from 'react';
import { BellOff, Check, CircleAlert, Info, Trash2 } from 'lucide-react';
import styles from '../ide.module.css';

const ICON = { ok: Check, error: CircleAlert, info: Info };
const ago = (t, now) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
};

export default function Notifications({ items, onClear, onClose }) {
  const ref = useRef(null);
  const [now] = useState(() => Date.now());
  useEffect(() => {
    const down = (e) => !ref.current?.contains(e.target) && !e.target.closest('[data-notes-trigger]') && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={styles.notes} role="dialog" aria-label="Notifications">
      <header>
        <h2>Notifications</h2>
        <button type="button" onClick={onClear} disabled={!items.length}>
          <Trash2 size={13} /> Clear all
        </button>
      </header>
      {!items.length ? (
        <p className={styles.notesEmpty}>
          <BellOff size={18} />
          Nothing new — you're all caught up.
        </p>
      ) : (
        <ul>
          {items.map((n) => {
            const I = ICON[n.kind] || Info;
            return (
              <li key={n.id} data-kind={n.kind}>
                <I size={14} />
                <span>{n.text}</span>
                <small>{ago(n.at, now)}</small>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
