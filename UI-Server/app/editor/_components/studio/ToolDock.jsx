'use client';

// Pro mode's floating tool bar at the bottom of the canvas (Figma UI3).

import React from 'react';
import { TOOLS } from './panels/ToolsPanel';
import { useEditorActions } from './actions';
import { cx } from './ui';

export function ToolDock() {
  const a = useEditorActions();
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[45] flex items-center gap-0.5 p-1 rounded-xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)]"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {TOOLS.map(({ id, name, key, Icon }) => (
        <button
          key={id}
          type="button"
          title={`${name} (${key})`}
          aria-pressed={a.activeTool === id}
          onClick={() => a.setActiveTool(id)}
          className={cx('flex items-center justify-center w-9 h-9 rounded-lg', a.activeTool === id ? 'bg-[var(--s-accent)] text-[var(--s-on-accent)]' : 'text-[var(--s-text)] hover:bg-[var(--s-hover)]')}
        >
          <Icon size={18} />
        </button>
      ))}
    </div>
  );
}
