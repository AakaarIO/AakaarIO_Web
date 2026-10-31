'use client';

// Short confirmations in the corner ("Saved page.tsx", "Formatted", …).
// Announced politely to screen readers; each fades after a few seconds.

import { Check, CircleAlert, Info } from 'lucide-react';
import styles from '../ide.module.css';

const ICON = { ok: Check, error: CircleAlert, info: Info };

export default function Toasts({ items }) {
  return (
    <div className={styles.toasts} role="status" aria-live="polite">
      {items.map((t) => {
        const Icon = ICON[t.kind] || Info;
        return (
          <div key={t.id} className={`${styles.toast} ${styles[`toast_${t.kind}`] || ''}`}>
            <Icon size={14} />
            <span>{t.text}</span>
          </div>
        );
      })}
    </div>
  );
}
