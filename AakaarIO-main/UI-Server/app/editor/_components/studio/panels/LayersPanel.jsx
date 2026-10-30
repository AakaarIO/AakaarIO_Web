'use client';

// Layers, Figma-style: a tree (children under their frame, collapsible),
// topmost first. Click to select (Shift adds), lock/unlock on hover.

import React, { useMemo, useState } from 'react';
import { ChevronRight, Frame, Type, MousePointer2, TextCursorInput, Image as ImageIcon, Sparkles, Lock, Unlock, Group, Ungroup, Eye, EyeOff, Rows3, Component as ComponentIcon, Diamond, Spline } from 'lucide-react';
import { useEditorActions } from '../actions';
import { ToolButton, cx } from '../ui';
import { PanelBody, Empty } from './common';

const ICONS = { container: Frame, text: Type, button: MousePointer2, input: TextCursorInput, image: ImageIcon, logo: Sparkles };

const labelOf = (el) =>
  el.component?.role === 'main' ? el.component.name || 'Component' :
  el.type === 'connector' ? (el.content || 'Connector') :
  el.type === 'image' ? 'Image' : el.screen || (el.content ? String(el.content).slice(0, 40) : el.type[0].toUpperCase() + el.type.slice(1));

function Row({ el, depth, kids, open, onToggle, a }) {
  const Icon = el.component?.role === 'main' ? ComponentIcon : el.component?.role === 'instance' ? Diamond : el.type === 'connector' ? Spline : el.layout?.mode ? Rows3 : ICONS[el.type] || Frame;
  const selected = a.selectedIds.includes(el.id);
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={kids ? open : undefined}
      onClick={(e) => (e.shiftKey ? a.toggleSelect(el.id) : a.selectWithGroup(el.id))}
      className={cx(
        'group flex items-center h-8 gap-1.5 pr-2 rounded-md cursor-pointer text-[13px]',
        selected ? 'bg-[var(--s-active)] text-[var(--s-text)]' : 'hover:bg-[var(--s-hover)] text-[var(--s-text)]',
      )}
      style={{ paddingLeft: 6 + depth * 16 }}
    >
      <span
        className={cx('w-4 h-4 flex items-center justify-center text-[var(--s-faint)]', kids ? 'hover:text-[var(--s-text)]' : 'invisible')}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
      >
        <ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />
      </span>
      <Icon size={14} className={el.groupId || el.component ? 'text-purple-500' : 'text-[var(--s-muted)]'} />
      <span className={cx('flex-1 min-w-0 truncate', el.hidden && 'opacity-40')}>{labelOf(el)}</span>
      <button
        type="button"
        title={el.hidden ? 'Show' : 'Hide'}
        onClick={(e) => {
          e.stopPropagation();
          a.updateElement(el.id, { hidden: !el.hidden });
        }}
        className={cx('p-0.5 rounded text-[var(--s-muted)] hover:text-[var(--s-text)]', !el.hidden && 'opacity-0 group-hover:opacity-100')}
      >
        {el.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
      <button
        type="button"
        title={el.locked ? 'Unlock' : 'Lock'}
        onClick={(e) => {
          e.stopPropagation();
          a.updateElement(el.id, { locked: !el.locked });
        }}
        className={cx('p-0.5 rounded text-[var(--s-muted)] hover:text-[var(--s-text)]', !el.locked && 'opacity-0 group-hover:opacity-100')}
      >
        {el.locked ? <Lock size={13} /> : <Unlock size={13} />}
      </button>
    </div>
  );
}

export function LayersPanel() {
  const a = useEditorActions();
  const [closed, setClosed] = useState(() => new Set());
  const { roots, children } = useMemo(() => {
    const ids = new Set(a.elements.map((e) => e.id));
    const children = new Map();
    const roots = [];
    // topmost first, like every layers panel
    for (const el of [...a.elements].reverse()) {
      if (el.parentId && ids.has(el.parentId)) {
        if (!children.has(el.parentId)) children.set(el.parentId, []);
        children.get(el.parentId).push(el);
      } else roots.push(el);
    }
    return { roots, children };
  }, [a.elements]);

  const render = (el, depth) => {
    const kids = children.get(el.id);
    const open = !closed.has(el.id);
    return (
      <React.Fragment key={el.id}>
        <Row
          el={el}
          depth={depth}
          kids={kids}
          open={open}
          a={a}
          onToggle={() =>
            setClosed((s) => {
              const n = new Set(s);
              n.has(el.id) ? n.delete(el.id) : n.add(el.id);
              return n;
            })
          }
        />
        {kids && open && kids.map((k) => render(k, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <PanelBody className="!space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold">Layers</h3>
        <div className="flex gap-1">
          <ToolButton title="Group (Ctrl+G)" disabled={a.selectedIds.length < 2} onClick={() => a.groupElements(a.selectedIds)}>
            <Group size={15} />
          </ToolButton>
          <ToolButton title="Ungroup (Ctrl+Shift+G)" disabled={!a.selection.some((el) => el.groupId)} onClick={() => a.ungroupElements(a.selectedIds)}>
            <Ungroup size={15} />
          </ToolButton>
        </div>
      </div>
      <div role="tree" aria-label="Layers" className="space-y-px">
        {roots.length ? roots.map((el) => render(el, 0)) : <Empty>This page is empty. Add something from Elements or Templates.</Empty>}
      </div>
    </PanelBody>
  );
}
