'use client';

// A static, scaled-down render of some elements — page thumbnails,
// template and section previews. Uses the same ElementContent as the
// canvas, so a thumbnail looks exactly like the design.

import React from 'react';
import { ElementContent } from './NodeView';

export function boundsOf(elements) {
  if (!elements.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const el of elements) {
    x1 = Math.min(x1, el.x);
    y1 = Math.min(y1, el.y);
    x2 = Math.max(x2, el.x + el.width);
    y2 = Math.max(y2, el.y + el.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export const MiniCanvas = React.memo(function MiniCanvas({ elements, width, height, background = 'transparent', padding = 0 }) {
  const b = boundsOf(elements);
  if (!b) return <div style={{ width, height, background }} />;
  const scale = Math.min((width - padding * 2) / b.width, (height - padding * 2) / b.height);
  const ox = (width - b.width * scale) / 2;
  const oy = (height - b.height * scale) / 2;
  return (
    <div className="relative overflow-hidden pointer-events-none" style={{ width, height, background }} aria-hidden>
      <div className="absolute left-0 top-0" style={{ transform: `translate(${ox}px, ${oy}px) scale(${scale})`, transformOrigin: '0 0' }}>
        {elements.map((el, i) => (
          <div
            key={el.id || i}
            className="absolute"
            style={{ left: el.x - b.x, top: el.y - b.y, width: el.width, height: el.height, zIndex: el.type === 'container' ? i + 100 : i + 500 }}
          >
            <ElementContent element={el} />
          </div>
        ))}
      </div>
    </div>
  );
});
