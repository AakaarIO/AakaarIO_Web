'use client';

// Canva's footer and page strip: notes · zoom slider · % · Pages · n / N ·
// grid view · full screen · help. The strip of page thumbnails (with +)
// floats above the footer when "Pages" is on.

import React, { useState } from 'react';
import { StickyNote, PanelsTopLeft, LayoutGrid, Maximize, Minimize, HelpCircle, Plus, X } from 'lucide-react';
import { MiniCanvas } from '../canvas/MiniCanvas';
import { useEditorActions } from './actions';
import { Menu, Popover, Kbd, cx } from './ui';
import styles from './studio.module.css';

// Zoom slider is logarithmic so 10%–500% feels even.
const ZMIN = 0.1;
const ZMAX = 5;
const toSlider = (z) => Math.log(z / ZMIN) / Math.log(ZMAX / ZMIN);
const fromSlider = (t) => ZMIN * Math.pow(ZMAX / ZMIN, t);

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
    <div className="absolute z-[45] flex justify-center pointer-events-none bottom-14" style={{ left: 'var(--chrome-left, 12px)', right: 'var(--chrome-right, 12px)' }}>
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

export function Footer() {
  const a = useEditorActions();
  const [grid, setGrid] = useState(false);
  const [full, setFull] = useState(false);
  const pageIndex = a.pages.findIndex((p) => p.id === a.activePageId);

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.();
    setFull(!document.fullscreenElement);
  };

  return (
    <>
      {a.pagesOpen && <PageStrip a={a} />}
      {grid && <PagesGrid a={a} onClose={() => setGrid(false)} />}
      <footer className="relative z-[50] flex items-center h-12 gap-1 px-3 shrink-0 border-t border-[var(--s-border)] bg-[var(--s-bar)] text-[13px]">
        <Popover
          width={320}
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} className={cx('inline-flex items-center gap-1.5 h-8 px-2 rounded-md hover:bg-[var(--s-hover)]', open && 'bg-[var(--s-hover)]')}>
              <StickyNote size={17} /> Notes
            </button>
          )}
        >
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

        <div className="flex-1" />

        <input
          aria-label="Zoom"
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={toSlider(a.zoom)}
          onChange={(e) => a.zoomTo(fromSlider(Number(e.target.value)))}
          className="w-40"
        />
        <Menu
          align="right"
          width={160}
          trigger={({ toggle }) => (
            <button type="button" onClick={toggle} className="w-14 h-8 rounded-md hover:bg-[var(--s-hover)] tabular-nums font-medium">
              {Math.round(a.zoom * 100)}%
            </button>
          )}
          items={[
            { label: 'Fit to screen', onClick: a.fitToScreen },
            { divider: true },
            ...[300, 200, 125, 100, 75, 50, 25, 10].map((z) => ({ label: `${z}%`, checked: Math.round(a.zoom * 100) === z, onClick: () => a.zoomTo(z / 100) })),
          ]}
        />
        <button
          type="button"
          onClick={() => a.setUI({ pagesOpen: !a.pagesOpen })}
          className={cx('inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md', a.pagesOpen ? 'bg-[var(--s-active)] text-[var(--s-text)]' : 'hover:bg-[var(--s-hover)]')}
        >
          <PanelsTopLeft size={17} /> Pages
        </button>
        <span className="px-2 tabular-nums text-[var(--s-muted)]">
          {pageIndex + 1} / {a.pages.length}
        </span>
        <button type="button" title="Grid view" onClick={() => setGrid(true)} className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--s-hover)]">
          <LayoutGrid size={17} />
        </button>
        <button type="button" title="Full screen" onClick={toggleFull} className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--s-hover)]">
          {full ? <Minimize size={17} /> : <Maximize size={17} />}
        </button>
        <button type="button" title="Keyboard shortcuts (?)" onClick={() => a.setShortcutsOpen(true)} className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--s-hover)]">
          <HelpCircle size={18} />
        </button>
      </footer>
    </>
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
