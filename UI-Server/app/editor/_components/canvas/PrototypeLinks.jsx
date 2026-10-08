'use client';

// Prototype connections drawn on the canvas (Figma's blue noodles): from
// each linked element to the frame it opens. All of them on the Prototype
// tab; otherwise only the selected element's.

import React from 'react';
import { Play } from 'lucide-react';

export function PrototypeLinks({ elements, selectedIds, showAll, zoom }) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const links = elements.filter((e) => e.link?.to && byId.get(e.link.to) && !e.hidden && (showAll || selectedIds.includes(e.id)));
  const start = showAll ? elements.find((e) => e.flowStart && !e.parentId) || null : null;
  if (!links.length && !start) return null;
  const w = 2 / zoom;
  return (
    <svg className="absolute left-0 top-0 overflow-visible pointer-events-none" width="1" height="1" style={{ zIndex: 1900 }}>
      <defs>
        <marker id="proto-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#0d99ff" />
        </marker>
      </defs>
      {links.map((el) => {
        const t = byId.get(el.link.to);
        const a = { x: el.x + el.width, y: el.y + el.height / 2 };
        const leftward = t.x + t.width / 2 < a.x;
        const b = leftward ? { x: t.x + t.width, y: t.y + Math.min(60, t.height / 2) } : { x: t.x, y: t.y + Math.min(60, t.height / 2) };
        const dx = Math.max(60, Math.abs(b.x - a.x) / 2);
        const c2x = leftward ? b.x + dx : b.x - dx;
        return (
          <g key={el.id}>
            <circle cx={a.x} cy={a.y} r={4 / zoom} fill="#0d99ff" />
            <path d={`M ${a.x} ${a.y} C ${a.x + dx} ${a.y} ${c2x} ${b.y} ${b.x} ${b.y}`} fill="none" stroke="#0d99ff" strokeWidth={w} markerEnd="url(#proto-arrow)" />
          </g>
        );
      })}
      {start && (
        <foreignObject x={start.x} y={start.y - 30 / zoom} width={200 / zoom} height={26 / zoom} style={{ overflow: 'visible' }}>
          <div style={{ transform: `scale(${1 / zoom})`, transformOrigin: '0 0' }} className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white rounded bg-[#0d99ff] whitespace-nowrap">
            <Play size={10} /> Flow start
          </div>
        </foreignObject>
      )}
    </svg>
  );
}
