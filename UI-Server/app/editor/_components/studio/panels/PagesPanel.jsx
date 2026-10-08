'use client';

// Pages, like Figma Sites' "Webpages": thumbnail + name, add, rename
// (double-click), delete.

import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { useEditorActions } from '../actions';
import { cx } from '../ui';
import { PanelBody } from './common';

export function PagesPanel() {
  const a = useEditorActions();
  const [renaming, setRenaming] = useState(null);

  return (
    <PanelBody className="!space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold">Pages</h3>
        <button type="button" title="Add page" onClick={a.addPage} className="p-1.5 rounded-md hover:bg-[var(--s-hover)]">
          <Plus size={18} />
        </button>
      </div>
      <ul className="space-y-1">
        {a.pages.map((p, i) => (
          <li key={p.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => a.switchPage(p.id)}
              onKeyDown={(e) => e.key === 'Enter' && a.switchPage(p.id)}
              className={cx(
                'group flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors',
                p.id === a.activePageId ? 'bg-[var(--s-active)]' : 'hover:bg-[var(--s-hover)]',
              )}
            >
              <span className={cx('overflow-hidden rounded-md border shrink-0', p.id === a.activePageId ? 'border-[var(--s-accent)]' : 'border-[var(--s-border)]')}>
                <MiniCanvas elements={a.pageElements[p.id] || []} width={88} height={56} background="var(--s-app)" padding={4} />
              </span>
              {renaming === p.id ? (
                <input
                  autoFocus
                  defaultValue={p.name}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    a.renamePage(p.id, e.target.value);
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className="flex-1 min-w-0 h-8 px-2 text-[13px] rounded-md border border-[var(--s-accent)] bg-[var(--s-raised)] outline-none"
                />
              ) : (
                <span className="flex-1 min-w-0 text-[13px] font-medium truncate" onDoubleClick={() => setRenaming(p.id)} title="Double-click to rename">
                  <span className="mr-1.5 text-[var(--s-faint)]">{i + 1}</span>
                  {p.name}
                </span>
              )}
              {a.pages.length > 1 && (
                <button
                  type="button"
                  title="Delete page"
                  onClick={(e) => {
                    e.stopPropagation();
                    a.deletePage(p.id);
                  }}
                  className="p-1 rounded-md opacity-0 group-hover:opacity-100 hover:bg-[var(--s-hover)] text-[var(--s-muted)]"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </PanelBody>
  );
}
