'use client';

// Selection chrome drawn above the elements, in world space (a child of the
// pan/zoom transform): the ring, the type label, the 8 resize handles, the
// W×H readout, and smart guides while dragging. It follows a running
// gesture through the store's `transient` state, so handles and numbers
// stay live without re-rendering any element.

import React from 'react';
import { Group } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';

const HANDLES = [
  { dir: 'nw', corner: true, style: (s, o) => ({ left: -o, top: -o, cursor: 'nw-resize' }) },
  { dir: 'ne', corner: true, style: (s, o) => ({ right: -o, top: -o, cursor: 'ne-resize' }) },
  { dir: 'sw', corner: true, style: (s, o) => ({ left: -o, bottom: -o, cursor: 'sw-resize' }) },
  { dir: 'se', corner: true, style: (s, o) => ({ right: -o, bottom: -o, cursor: 'se-resize' }) },
  { dir: 'n', cls: '-translate-x-1/2 left-1/2', style: (s, o) => ({ top: -o, cursor: 'n-resize' }) },
  { dir: 's', cls: '-translate-x-1/2 left-1/2', style: (s, o) => ({ bottom: -o, cursor: 's-resize' }) },
  { dir: 'w', cls: '-translate-y-1/2 top-1/2', style: (s, o) => ({ left: -o, cursor: 'w-resize' }) },
  { dir: 'e', cls: '-translate-y-1/2 top-1/2', style: (s, o) => ({ right: -o, cursor: 'e-resize' }) },
];

function liveRect(el, transient) {
  if (transient?.kind === 'move' && transient.ids.has(el.id)) {
    return { x: el.x + transient.dx, y: el.y + transient.dy, width: el.width, height: el.height };
  }
  if (transient?.kind === 'resize' && transient.id === el.id) return transient.rect;
  return el;
}

function SelectionBox({ el, rect, zoom, onResizeStart }) {
  const handleSize = 8 / zoom;
  const handleOffset = handleSize / 2;
  const grouped = !!el.groupId || !!el.component;
  const label = el.component?.role === 'main' ? `◆ ${el.component.name || 'Component'}` : el.component?.role === 'instance' ? '◇ Instance' : el.type.charAt(0).toUpperCase() + el.type.slice(1);
  return (
    <div className="absolute left-0 top-0 pointer-events-none" style={{ transform: `translateX(${rect.x}px) translateY(${rect.y}px)`, width: rect.width, height: rect.height, zIndex: 2000 }}>
      <div className={`w-full h-full ${grouped ? 'ring-2 ring-purple-500 ring-dashed ring-offset-2 ring-offset-transparent' : 'ring-2 ring-blue-500 ring-offset-2 ring-offset-transparent'}`} />

      <div
        className={`absolute -top-6 left-0 flex items-center gap-1 px-2 py-0.5 text-[10px] text-white font-bold rounded-t shadow-lg whitespace-nowrap z-10 ${grouped ? 'bg-purple-500' : 'bg-blue-500'}`}
        style={{ transform: `scale(${1 / zoom})`, transformOrigin: 'left bottom' }}
      >
        {el.groupId && <Group size={10} />}
        {label}
      </div>

      {!el.locked && (
        <>
          {HANDLES.map((h) => {
            const size = handleSize * (h.corner ? 1.5 : 1.2);
            const off = handleOffset * (h.corner ? 1.5 : 1.2);
            return (
              <div
                key={h.dir}
                // stop the canvas's own mousedown (marquee / deselect) from firing
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  onResizeStart(e, el.id, h.dir);
                }}
                className={`absolute z-20 transition-transform bg-white border-2 border-blue-500 rounded-full shadow-md pointer-events-auto hover:scale-125 ${h.cls || ''}`}
                style={{ width: size, height: size, ...h.style(size, off) }}
              />
            );
          })}

          <div
            className="absolute -bottom-10 left-1/2 -translate-x-1/2 px-2 py-1 bg-gray-900 border border-blue-500/50 text-[10px] text-blue-300 font-mono font-bold rounded shadow-2xl whitespace-nowrap z-20"
            style={{ transform: `translateX(-50%) scale(${1 / zoom})`, transformOrigin: 'center top' }}
          >
            <span className="opacity-60 text-[8px] mr-1">W</span>
            {Math.round(rect.width)}
            <span className="mx-1.5 opacity-30">|</span>
            <span className="opacity-60 text-[8px] mr-1">H</span>
            {Math.round(rect.height)}
          </div>
        </>
      )}
    </div>
  );
}

export function Overlay({ elements, selectedIds, zoom, onResizeStart }) {
  const transient = useEditorStore((s) => s.transient);
  // Connectors draw their own selection (a highlighted line).
  const selected = selectedIds.length ? elements.filter((el) => selectedIds.includes(el.id) && el.type !== 'connector') : [];
  const guides = transient?.kind === 'move' ? transient.guides : [];
  const line = 1 / zoom;

  return (
    <>
      {selected.map((el) => (
        <SelectionBox key={el.id} el={el} rect={liveRect(el, transient)} zoom={zoom} onResizeStart={onResizeStart} />
      ))}
      {guides.map((g, i) => (
        <div
          key={i}
          className="absolute left-0 top-0 pointer-events-none bg-pink-500"
          style={
            g.axis === 'x'
              ? { transform: `translateX(${g.v - line / 2}px) translateY(${g.from}px)`, width: line, height: g.to - g.from, zIndex: 2001 }
              : { transform: `translateX(${g.from}px) translateY(${g.v - line / 2}px)`, width: g.to - g.from, height: line, zIndex: 2001 }
          }
        />
      ))}
    </>
  );
}
