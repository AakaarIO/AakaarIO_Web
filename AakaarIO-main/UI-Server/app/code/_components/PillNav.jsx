'use client';

/**
 * PillNav
 * ----------------------------------------
 * The pill in the top bar that moves through the workflow:
 *
 *   Design   back to Canvas.io
 *   Code     the Builder: the architecture, then the agents writing the
 *            project beside its live preview
 *   IDE      the full editor: explorer, tabs, find, diff, terminal …
 *   Database · Deploy
 *
 * Used by both top bars (`variant` picks the stylesheet).
 */

import styles from '../code.module.css';
import ide from '../ide.module.css';

export const PILLS = [
  ['design', 'Design'],
  ['code', 'Code'],
  ['ide', 'IDE'],
  ['database', 'Database'],
  ['deploy', 'Deploy'],
];

export default function PillNav({ active, onPick, variant = 'builder' }) {
  const b = variant === 'builder';
  return (
    <nav className={b ? styles.tabs : ide.pill} aria-label="Workspace">
      {PILLS.map(([id, label]) => {
        const on = active === id;
        return (
          <button
            key={id}
            type="button"
            className={b ? `${styles.tab} ${on ? styles.tabActive : ''}` : `${ide.pillItem} ${on ? ide.pillActive : ''}`}
            aria-current={on ? 'page' : undefined}
            onClick={() => onPick(id)}
            title={id === 'design' ? 'Back to Canvas.io' : id === 'ide' ? 'The full code editor' : undefined}
          >
            {label}
          </button>
        );
      })}
    </nav>
  );
}
