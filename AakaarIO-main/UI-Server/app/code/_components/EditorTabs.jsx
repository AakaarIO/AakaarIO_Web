'use client';

/**
 * EditorTabs
 * ----------------------------------------
 * The open files, VS Code style: file icon, name (with the parent folder when
 * two tabs share a name — every Next.js project has several page.tsx), a dot
 * for unsaved edits, an error/warning marker, a close button. The active tab
 * has the accent bar on top.
 *
 *   click / Enter     select          middle-click  close
 *   drag              reorder         right-click   close others / to the right /
 *                                                   copy path / reveal / open to the side
 *   ←  →              move between tabs
 *   +                 new file
 *
 * `children` is the toolbar on the right (language, split, theme, more).
 */

import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { baseName, dirName } from '../_lib/editor';
import { FileIcon } from './icons';
import { ContextMenu } from './menus';
import styles from '../ide.module.css';

export default function EditorTabs({ tabs, active, onSelect, onClose, onNew, onReorder, unsaved, modified, problems, onAction, children }) {
  const listRef = useRef(null);
  const dragFrom = useRef(null);
  const [over, setOver] = useState(null);
  const [menu, setMenu] = useState(null);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs.length]);

  const names = tabs.map(baseName);
  const dup = (i) => names.filter((n) => n === names[i]).length > 1;

  const onKeyDown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = tabs.indexOf(active);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    if (next) {
      e.preventDefault();
      onSelect(next);
      requestAnimationFrame(() => listRef.current?.querySelector('[data-active="true"]')?.focus());
    }
  };

  const menuItems = (p) => {
    const i = tabs.indexOf(p);
    return [
      { label: 'Close', shortcut: 'Alt W', onClick: () => onClose(p) },
      { label: 'Close Others', disabled: tabs.length < 2, onClick: () => onAction('closeOthers', p) },
      { label: 'Close to the Right', disabled: i >= tabs.length - 1, onClick: () => onAction('closeRight', p) },
      { label: 'Close All', onClick: () => onAction('closeAll', p) },
      { divider: true },
      { label: 'Open to the Side', onClick: () => onAction('split', p) },
      { label: 'Reveal in Explorer', onClick: () => onAction('reveal', p) },
      { label: 'Compare with Last Commit', disabled: !modified?.has(p), onClick: () => onAction('compare', p) },
      { divider: true },
      { label: 'Copy Path', onClick: () => onAction('copyPath', p) },
      { label: 'Copy Relative Path', onClick: () => onAction('copyRelative', p) },
    ];
  };

  return (
    <div className={styles.tabBar}>
      <div ref={listRef} className={styles.tabList} role="tablist" aria-label="Open files" onKeyDown={onKeyDown}>
        {tabs.map((t, i) => {
          const isActive = t === active;
          const prob = problems?.get(t);
          const sev = prob?.error ? 'error' : prob?.warning ? 'warning' : null;
          return (
            <div
              key={t}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              data-active={isActive}
              data-over={over === i ? 'true' : undefined}
              data-sev={sev || undefined}
              className={styles.tab}
              title={t}
              draggable
              onClick={() => onSelect(t)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(t))}
              onAuxClick={(e) => e.button === 1 && (e.preventDefault(), onClose(t))}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, path: t });
              }}
              onDragStart={(e) => {
                dragFrom.current = i;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', t);
              }}
              onDragOver={(e) => {
                if (dragFrom.current == null) return;
                e.preventDefault();
                setOver(i);
              }}
              onDragLeave={() => setOver((o) => (o === i ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom.current != null && dragFrom.current !== i) onReorder(dragFrom.current, i);
                dragFrom.current = null;
                setOver(null);
              }}
              onDragEnd={() => {
                dragFrom.current = null;
                setOver(null);
              }}
            >
              <FileIcon path={t} size={14} />
              <span className={styles.tabName}>
                {names[i]}
                {dup(i) && <small>{dirName(t).split('/').slice(-1)[0]}</small>}
              </span>
              {modified?.has(t) && <i className={styles.tabGit} data-kind={modified.get(t)} aria-label="changed since last commit" />}
              <button
                type="button"
                tabIndex={-1}
                className={styles.tabClose}
                data-unsaved={unsaved?.has(t) ? 'true' : undefined}
                aria-label={`Close ${names[i]}${unsaved?.has(t) ? ' (unsaved changes)' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(t);
                }}
              >
                {unsaved?.has(t) ? <i className={styles.unsavedDot} /> : null}
                <X size={13} />
              </button>
            </div>
          );
        })}
        <button type="button" className={styles.tabNew} onClick={onNew} aria-label="New file" title="New file">
          <Plus size={15} />
        </button>
      </div>
      <div className={styles.tabTools}>{children}</div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.path)} onClose={() => setMenu(null)} />}
    </div>
  );
}
