'use client';

// Page strip, all-pages grid, page notes and the shortcuts list. The strip
// of page thumbnails (with +) floats above the quick-tools bar when "Pages"
// is on; the controls that open these live in QuickBar.jsx.

import React from 'react';
import { Plus, X } from 'lucide-react';
import { MiniCanvas } from '../canvas/MiniCanvas';
import { useEditorActions } from './actions';
import { Popover, Kbd, cx } from './ui';
import { useEditorStore } from '../../_store/editorStore';
import styles from './studio.module.css';

export const SHORTCUTS = [
  ['Select / move', 'V'],
  ['Hand (pan)', 'H or hold Space'],
  ['Frame · Rectangle · Ellipse · Text', 'F · R · O · T'],
  ['Undo · Redo', 'Ctrl+Z · Ctrl+Shift+Z'],
  ['Duplicate', 'Ctrl+D'],
  ['Group · Ungroup', 'Ctrl+G · Ctrl+Shift+G'],
  ['Delete', 'Del'],
  ['Nudge (10px with Shift)', 'Arrow keys'],
  ['Edit text', 'Double-click'],
  ['Add to selection', 'Shift+click'],
  ['Move without snapping', 'Hold Ctrl while dragging'],
  ['Zoom', 'Ctrl+scroll'],
];

function PageStrip({ a }) {
  return (
    // Centred over the visible canvas (right of the floating rail/flyout),
    // like the other floating bars; the strip is pointer-events:none so the
    // canvas on either side stays clickable.
    // Sits just above the floating quick-tools bar.
    <div className="absolute z-[45] flex justify-center pointer-events-none" style={{ bottom: 74, left: 'var(--chrome-left, 12px)', right: 'calc(var(--chrome-right, 12px) + var(--chrome-arix, 0px))' }}>
    <div className={cx('flex items-end gap-2 max-w-full p-2 rounded-2xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)] overflow-x-auto pointer-events-auto', styles.hscroll)}>
      {a.pages.map((p, i) => (
        <div key={p.id} className="relative group shrink-0">
          <button
            type="button"
            onClick={() => a.switchPage(p.id)}
            className={cx('block overflow-hidden rounded-lg border-2', p.id === a.activePageId ? 'border-[var(--s-accent)]' : 'border-transparent hover:border-[var(--s-strong-border)]')}
            title={p.name}
          >
            <MiniCanvas elements={a.pageElements[p.id] || []} width={128} height={76} background="var(--s-app)" padding={6} />
            <span className="absolute left-1 bottom-1 px-1.5 py-0.5 text-[11px] font-semibold rounded bg-[var(--s-pop)]/90 text-[var(--s-text)] max-w-[110px] truncate">
              {i + 1} - {p.name}
            </span>
          </button>
          {a.pages.length > 1 && (
            <button
              type="button"
              title="Delete page"
              onClick={() => a.deletePage(p.id)}
              className="absolute top-1 right-1 hidden group-hover:flex items-center justify-center w-5 h-5 rounded-full bg-[var(--s-pop)] border border-[var(--s-border)]"
            >
              <X size={11} />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        title="Add page"
        onClick={a.addPage}
        className="flex items-center justify-center w-[76px] h-[80px] rounded-lg border-2 border-dashed border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:border-[var(--s-strong-border)] shrink-0"
      >
        <Plus size={22} />
      </button>
    </div>
    </div>
  );
}

function PagesGrid({ a, onClose }) {
  return (
    // Starts below the floating top nav (z-60), which still sits over it.
    <div className="absolute inset-0 z-[55] p-8 overflow-y-auto bg-[var(--s-app)]" style={{ paddingTop: 'calc(var(--chrome-top, 74px) + 8px)' }}>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-semibold">All pages</h2>
        <button type="button" onClick={onClose} className="p-2 rounded-md hover:bg-[var(--s-hover)]" title="Close grid view">
          <X size={18} />
        </button>
      </div>
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
        {a.pages.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              a.switchPage(p.id);
              onClose();
            }}
            className="text-left group"
          >
            <span className={cx('block overflow-hidden rounded-xl border-2', p.id === a.activePageId ? 'border-[var(--s-accent)]' : 'border-[var(--s-border)] group-hover:border-[var(--s-strong-border)]')}>
              <MiniCanvas elements={a.pageElements[p.id] || []} width={320} height={190} background="var(--s-panel)" padding={12} />
            </span>
            <span className="block mt-2 text-[13px] font-medium">
              {i + 1} · {p.name}
            </span>
          </button>
        ))}
        <button type="button" onClick={a.addPage} className="flex items-center justify-center h-[194px] rounded-xl border-2 border-dashed border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)]">
          <Plus size={28} />
        </button>
      </div>
    </div>
  );
}

// The page strip and the all-pages grid, rendered at <main> level. The old
// fixed footer bar that hosted Notes / zoom / Pages / grid / full screen /
// help is gone — those controls now live in the floating quick-tools bar
// (QuickBar.jsx), so the canvas runs all the way to the bottom of the screen.
export function PageOverlays() {
  const a = useEditorActions();
  const grid = useEditorStore((s) => s.ui.pagesGrid);
  return (
    <>
      {a.pagesOpen && <PageStrip a={a} />}
      {grid && <PagesGrid a={a} onClose={() => a.setUI({ pagesGrid: false })} />}
    </>
  );
}

// Notes for the current page — the popover the footer used to host.
export function NotesPopover({ trigger }) {
  const a = useEditorActions();
  const pageIndex = a.pages.findIndex((p) => p.id === a.activePageId);
  return (
    <Popover width={320} trigger={trigger}>
      <label className="block space-y-2">
        <span className="text-xs font-semibold">Notes for “{a.pages[pageIndex]?.name}”</span>
        <textarea
          value={a.notes[a.activePageId] || ''}
          onChange={(e) => a.setNote(a.activePageId, e.target.value)}
          rows={6}
          placeholder="Ideas, feedback, what this page is for…"
          className="w-full p-2 text-[13px] rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] outline-none focus:border-[var(--s-accent)] resize-none"
        />
      </label>
    </Popover>
  );
}

export function ShortcutsDialog({ onClose }) {
  return (
    <div className="fixed inset-0 z-[7000] flex items-center justify-center bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()} className="w-[440px] p-5 rounded-2xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)]">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[15px] font-semibold">Keyboard shortcuts</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md hover:bg-[var(--s-hover)]" title="Close">
            <X size={16} />
          </button>
        </div>
        <ul className="space-y-2">
          {SHORTCUTS.map(([what, keys]) => (
            <li key={what} className="flex items-center justify-between gap-4 text-[13px]">
              <span className="text-[var(--s-muted)]">{what}</span>
              <Kbd>{keys}</Kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
