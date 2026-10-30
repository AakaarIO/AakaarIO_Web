'use client';

// A connector line, drawn in world space from wherever its attached
// elements are right now — including mid-drag (via the store's transient
// state), so lines stay attached while shapes move.

import React from 'react';
import { connectorEnds, routePath } from '../../_engine/connectors';
import { useEditorStore } from '../../_store/editorStore';

function liveRect(el, t) {
  if (!el) return null;
  if (t?.kind === 'move' && t.ids.has(el.id)) return { ...el, x: el.x + t.dx, y: el.y + t.dy };
  if (t?.kind === 'resize' && t.id === el.id) return { ...el, ...t.rect };
  return el;
}

function Cap({ id, kind, color }) {
  if (kind === 'arrow')
    return (
      <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
      </marker>
    );
  if (kind === 'dot')
    return (
      <marker id={id} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6">
        <circle cx="5" cy="5" r="4" fill={color} />
      </marker>
    );
  return null;
}

export const ConnectorView = React.memo(function ConnectorView({ connector, byId, index, isSelected, activeTool, onPointerDown }) {
  const transient = useEditorStore((s) => s.transient);
  const rectOf = (id) => {
    const el = byId.get(id);
    return el && el.type !== 'connector' ? liveRect(el, transient) : null;
  };
  const { a, b } = connectorEnds(connector, rectOf);
  const moving = transient?.kind === 'move' && transient.ids.has(connector.id);
  if (moving) {
    if (!connector.from?.id) Object.assign(a, { x: a.x + transient.dx, y: a.y + transient.dy });
    if (!connector.to?.id) Object.assign(b, { x: b.x + transient.dx, y: b.y + transient.dy });
  }
  const { d, mid } = routePath(a, b, connector.route || 'elbow');
  const color = connector.css?.color || '#64748b';
  const width = connector.css?.strokeWidth || 2;
  const start = `cs-${connector.id}`;
  const end = `ce-${connector.id}`;
  const label = connector.content;

  return (
    <svg
      data-node-id={connector.id}
      className="canvas-element absolute left-0 top-0 overflow-visible"
      width="1"
      height="1"
      style={{ zIndex: 400 + index, pointerEvents: 'none' }}
    >
      <defs>
        <Cap id={start} kind={connector.startCap} color={color} />
        <Cap id={end} kind={connector.endCap} color={color} />
      </defs>
      {isSelected && <path d={d} fill="none" stroke="var(--s-accent, #ff6b00)" strokeWidth={width + 6} strokeOpacity="0.35" strokeLinecap="round" strokeLinejoin="round" />}
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={connector.css?.dashed ? `${width * 4} ${width * 3}` : undefined}
        markerStart={connector.startCap && connector.startCap !== 'none' ? `url(#${start})` : undefined}
        markerEnd={connector.endCap && connector.endCap !== 'none' ? `url(#${end})` : undefined}
      />
      {/* a wide invisible stroke to make the line easy to click */}
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(14, width + 10)}
        className={activeTool === 'move' && !connector.locked ? 'cursor-move' : ''}
        style={{ pointerEvents: activeTool === 'move' ? 'stroke' : 'none' }}
        onPointerDown={(e) => onPointerDown(e, connector.id)}
      />
      {label && (
        <foreignObject x={mid.x - 80} y={mid.y - 14} width="160" height="28" style={{ overflow: 'visible', pointerEvents: 'none' }}>
          <div className="flex justify-center">
            <span className="px-2 py-0.5 text-[13px] font-medium rounded bg-white text-slate-700 shadow-sm whitespace-nowrap">{label}</span>
          </div>
        </foreignObject>
      )}
    </svg>
  );
});
