'use client';

// The small floating bar above the selection (Canva): Ask Arix, lock,
// duplicate, delete, more. Lives in world space inside the pan/zoom
// transform and is counter-scaled, so it stays the same size on screen.
// Follows a running drag or resize through the store's `transient`.

import React from 'react';
import { Sparkles, Lock, Unlock, Copy, Trash2, MoreHorizontal, ArrowUpToLine, ArrowDownToLine, Group, Ungroup, Component as ComponentIcon, Unplug, CornerDownRight } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';
import { useEditorActions } from './actions';
import { Menu } from './ui';

function live(el, t) {
  if (t?.kind === 'move' && t.ids.has(el.id)) return { ...el, x: el.x + t.dx, y: el.y + t.dy };
  if (t?.kind === 'resize' && t.id === el.id) return { ...el, ...t.rect };
  return el;
}

const btn = 'flex items-center justify-center h-8 min-w-8 px-1.5 rounded-md text-[var(--s-text)] hover:bg-[var(--s-hover)]';

export function QuickActions({ zoom }) {
  const a = useEditorActions();
  const transient = useEditorStore((s) => s.transient);
  const editingId = useEditorStore((s) => s.ui.editingId);
  if (!a.selection.length || editingId || a.activeTool !== 'move') return null;

  const rects = a.selection.map((el) => live(el, transient));
  const x1 = Math.min(...rects.map((r) => r.x));
  const x2 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.min(...rects.map((r) => r.y));
  const locked = a.selection.every((el) => el.locked);

  return (
    <div
      className="absolute flex items-center gap-0.5 p-1 rounded-xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)] whitespace-nowrap"
      style={{ left: (x1 + x2) / 2, top: y1 - 56 / zoom, transform: `translate(-50%, 0) scale(${1 / zoom})`, transformOrigin: 'center top', zIndex: 5000 }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button type="button" className={`${btn} gap-1.5 text-[13px] font-medium`} title="Ask Arix to change this" onClick={a.magicEdit}>
        <Sparkles size={15} className="text-[var(--s-accent)]" /> Ask Arix
      </button>
      <span className="w-px h-5 mx-0.5 bg-[var(--s-border)]" />
      <button type="button" className={btn} title={locked ? 'Unlock' : 'Lock'} onClick={() => a.updateSelection({ locked: !locked })}>
        {locked ? <Unlock size={16} /> : <Lock size={16} />}
      </button>
      <button type="button" className={btn} title="Duplicate (Ctrl+D)" onClick={a.duplicateSelection}>
        <Copy size={16} />
      </button>
      <button type="button" className={btn} title="Delete (Del)" onClick={a.deleteSelection}>
        <Trash2 size={16} />
      </button>
      <Menu
        align="right"
        width={210}
        trigger={({ toggle }) => (
          <button type="button" className={btn} title="More" onClick={toggle}>
            <MoreHorizontal size={16} />
          </button>
        )}
        items={[
          { label: 'Bring to front', icon: <ArrowUpToLine size={16} />, onClick: () => a.reorder('front') },
          { label: 'Send to back', icon: <ArrowDownToLine size={16} />, onClick: () => a.reorder('back') },
          a.selection.length > 1 && !a.selection.some((s) => s.groupId) && { label: 'Group', hint: 'Ctrl+G', icon: <Group size={16} />, onClick: () => a.groupElements(a.selectedIds) },
          a.selection.some((s) => s.groupId) && { label: 'Ungroup', hint: 'Ctrl+⇧+G', icon: <Ungroup size={16} />, onClick: () => a.ungroupElements(a.selectedIds) },
          { divider: true },
          !a.selection.some((s) => s.component) && { label: 'Create component', hint: 'Ctrl+Alt+K', icon: <ComponentIcon size={16} />, onClick: a.createComponent },
          a.selection.length === 1 && a.selection[0].component?.role === 'instance' && { label: 'Go to main component', icon: <CornerDownRight size={16} />, onClick: () => a.goToMain(a.selection[0].component.id) },
          a.selection.length === 1 && a.selection[0].component?.role === 'instance' && { label: 'Detach instance', icon: <Unplug size={16} />, onClick: () => a.detachInstance(a.selection[0].id) },
        ]}
      />
    </div>
  );
}
