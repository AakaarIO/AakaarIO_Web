'use client';

// Floating quick-tools pill at the bottom of the canvas: the drawing tools,
// undo/redo, duplicate/delete for the current selection, and zoom. Same
// pill surface as the top nav and left rail (.pill in studio.module.css).
//
// It carries every tool Pro mode's ToolDock had, so it replaces that dock's
// rendering rather than stacking a second bar in the same spot — ToolDock
// itself is left in place, unused, in case Pro wants its own dock again.
// Everything here calls existing editor actions; nothing new is invented.

import React from 'react';
import { Undo2, Redo2, Copy, Trash2, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { TOOLS } from './panels/ToolsPanel';
import { useEditorActions } from './actions';
import { cx } from './ui';
import styles from './studio.module.css';

const btn =
  'flex items-center justify-center w-9 h-9 rounded-full shrink-0 transition-colors text-[var(--s-text)] hover:bg-[var(--s-hover)] disabled:opacity-35 disabled:hover:bg-transparent';
const Divider = () => <span className="w-px h-5 mx-1 shrink-0 bg-[var(--s-border)]" />;

export function QuickBar() {
  const a = useEditorActions();
  const hasSelection = a.selection.length > 0;

  return (
    // Full-width strip positioned like the context pill, centred over the
    // visible canvas; pointer-events:none so the canvas stays clickable on
    // either side. When the page strip is open it lifts above it.
    <div
      className="absolute z-[47] flex justify-center pointer-events-none"
      style={{
        left: 'var(--chrome-left)',
        right: 'var(--chrome-right)',
        bottom: a.pagesOpen ? 120 : 'var(--chrome-gap)',
        transition: 'bottom 0.2s ease',
      }}
    >
      <div
        role="toolbar"
        aria-label="Quick tools"
        data-chrome-edge="bottom"
        onMouseDown={(e) => e.stopPropagation()}
        className={cx('flex items-center gap-0.5 p-1 max-w-full rounded-full overflow-x-auto', styles.pill, styles.hscroll)}
      >
        {TOOLS.map(({ id, name, key, Icon }) => {
          const on = a.activeTool === id;
          return (
            <button
              key={id}
              type="button"
              title={`${name} (${key})`}
              aria-pressed={on}
              onClick={() => a.setActiveTool(id)}
              className={cx(btn, on && '!bg-[var(--s-accent)] !text-white')}
            >
              <Icon size={17} />
            </button>
          );
        })}

        <Divider />
        <button type="button" className={btn} title="Undo (Ctrl+Z)" disabled={!a.canUndo} onClick={a.undo}>
          <Undo2 size={17} />
        </button>
        <button type="button" className={btn} title="Redo (Ctrl+Shift+Z)" disabled={!a.canRedo} onClick={a.redo}>
          <Redo2 size={17} />
        </button>

        <Divider />
        <button type="button" className={btn} title="Duplicate (Ctrl+D)" disabled={!hasSelection} onClick={a.duplicateSelection}>
          <Copy size={16} />
        </button>
        <button type="button" className={btn} title="Delete (Del)" disabled={!hasSelection} onClick={a.deleteSelection}>
          <Trash2 size={16} />
        </button>

        <Divider />
        <button type="button" className={btn} title="Zoom out" onClick={() => a.zoomTo(a.zoom / 1.25)}>
          <ZoomOut size={17} />
        </button>
        <button
          type="button"
          title="Reset to 100%"
          onClick={() => a.zoomTo(1)}
          className="h-9 px-2 min-w-[52px] rounded-full shrink-0 text-[12.5px] font-semibold tabular-nums text-[var(--s-text)] hover:bg-[var(--s-hover)] transition-colors"
        >
          {Math.round(a.zoom * 100)}%
        </button>
        <button type="button" className={btn} title="Zoom in" onClick={() => a.zoomTo(a.zoom * 1.25)}>
          <ZoomIn size={17} />
        </button>
        <button type="button" className={btn} title="Fit to screen" onClick={a.fitToScreen}>
          <Maximize2 size={16} />
        </button>
      </div>
    </div>
  );
}
