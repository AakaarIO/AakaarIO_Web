<<<<<<< HEAD
'use client';

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { materialize, DRAG_MIME } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { cx, LinkButton, Section } from '../ui';

export function PanelBody({ children, className }) {
  return <div className={cx('p-4 space-y-6', className)}>{children}</div>;
}

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
      <Search size={16} className="text-[var(--s-faint)] shrink-0" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full text-[14px] bg-transparent outline-none text-[var(--s-text)] placeholder:text-[var(--s-faint)]"
      />
    </label>
  );
}

export const matches = (q, ...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q.trim().toLowerCase()));

// Elements of an item laid out at the origin, for its thumbnail.
export function usePreview(item) {
  return useMemo(() => materialize(item, { x: 0, y: 0 }, { corner: true }).elements, [item]);
}

// Width of an element, kept up to date (thumbnails render at their real size).
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// A thumbnail that inserts its item on click and can be dragged onto the canvas.
export function ItemTile({ item, label, height = 96, background, className }) {
  const a = useEditorActions();
  const preview = usePreview(item);
  const [box, width] = useWidth();
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => a.insertAtCenter(item)}
      title={item.name}
      className={cx('group flex flex-col gap-1.5 text-left min-w-0', className)}
    >
      <span
        ref={box}
        className="flex items-center justify-center w-full overflow-hidden rounded-xl border border-[var(--s-border)] transition-[border-color,box-shadow] group-hover:border-[var(--s-accent)] group-hover:shadow-[0_0_0_3px_var(--s-active)]"
        style={{ height, background: background || 'var(--s-raised)' }}
      >
        {width > 0 && <MiniCanvas elements={preview} width={width} height={height - 2} padding={10} />}
      </span>
      {label && <span className="text-xs text-[var(--s-muted)] truncate group-hover:text-[var(--s-text)]">{label}</span>}
    </button>
  );
}

// A section that shows one row until "See all" is pressed.
export function TileSection({ title, items, columns = 3, rowHeight = 88, labelled = false, background, initial }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, initial ?? columns);
  if (!items.length) return null;
  return (
    <Section title={title} action={items.length > shown.length || all ? <LinkButton onClick={() => setAll(!all)}>{all ? 'Show less' : 'See all'}</LinkButton> : null}>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {shown.map((item) => (
          <ItemTile key={item.key || item.name} item={item} label={labelled ? item.name : undefined} height={rowHeight} background={background} />
        ))}
      </div>
    </Section>
  );
}

export function Empty({ children }) {
  return <p className="px-1 py-8 text-sm text-center text-[var(--s-muted)]">{children}</p>;
}
=======
'use client';

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { materialize, DRAG_MIME } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { cx, LinkButton, Section } from '../ui';

export function PanelBody({ children, className }) {
  return <div className={cx('p-4 space-y-6', className)}>{children}</div>;
}

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] focus-within:border-[var(--s-accent)]">
      <Search size={16} className="text-[var(--s-faint)] shrink-0" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full text-[14px] bg-transparent outline-none text-[var(--s-text)] placeholder:text-[var(--s-faint)]"
      />
    </label>
  );
}

export const matches = (q, ...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q.trim().toLowerCase()));

// Elements of an item laid out at the origin, for its thumbnail.
export function usePreview(item) {
  return useMemo(() => materialize(item, { x: 0, y: 0 }, { corner: true }).elements, [item]);
}

// Width of an element, kept up to date (thumbnails render at their real size).
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// A thumbnail that inserts its item on click and can be dragged onto the canvas.
export function ItemTile({ item, label, height = 96, background, className }) {
  const a = useEditorActions();
  const preview = usePreview(item);
  const [box, width] = useWidth();
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => a.insertAtCenter(item)}
      title={item.name}
      className={cx('group flex flex-col gap-1.5 text-left min-w-0', className)}
    >
      <span
        ref={box}
        className="flex items-center justify-center w-full overflow-hidden rounded-xl border border-[var(--s-border)] transition-[border-color,box-shadow] group-hover:border-[var(--s-accent)] group-hover:shadow-[0_0_0_3px_var(--s-active)]"
        style={{ height, background: background || 'var(--s-raised)' }}
      >
        {width > 0 && <MiniCanvas elements={preview} width={width} height={height - 2} padding={10} />}
      </span>
      {label && <span className="text-xs text-[var(--s-muted)] truncate group-hover:text-[var(--s-text)]">{label}</span>}
    </button>
  );
}

// A section that shows one row until "See all" is pressed.
export function TileSection({ title, items, columns = 3, rowHeight = 88, labelled = false, background, initial }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, initial ?? columns);
  if (!items.length) return null;
  return (
    <Section title={title} action={items.length > shown.length || all ? <LinkButton onClick={() => setAll(!all)}>{all ? 'Show less' : 'See all'}</LinkButton> : null}>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {shown.map((item) => (
          <ItemTile key={item.key || item.name} item={item} label={labelled ? item.name : undefined} height={rowHeight} background={background} />
        ))}
      </div>
    </Section>
  );
}

export function Empty({ children }) {
  return <p className="px-1 py-8 text-sm text-center text-[var(--s-muted)]">{children}</p>;
}
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
