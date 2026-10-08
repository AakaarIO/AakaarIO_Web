// Geometry helpers shared by the engine. World coordinates are canvas
// pixels; rects are { x, y, width, height } with x/y the top-left corner.

// Absolute ⇄ relative conversions add and subtract parent offsets, which
// drifts in floating point (0.1 + 0.2). Rounding to a micro-pixel keeps
// round trips exact for any value with ≤ 6 decimals and is invisible on
// screen.
export const round6 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : n);

export const rectRight = (r) => r.x + r.width;
export const rectBottom = (r) => r.y + r.height;

export function rectsIntersect(a, b) {
  return a.x <= rectRight(b) && rectRight(a) >= b.x && a.y <= rectBottom(b) && rectBottom(a) >= b.y;
}

export function unionRect(rects) {
  if (!rects.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, rectRight(r));
    y2 = Math.max(y2, rectBottom(r));
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function normalizeRect(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}
