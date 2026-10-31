// Smart guides (ARCHITECTURE.md §2.5): while a selection moves, its left /
// centre / right edges snap to the same edges of every other element, and
// likewise top / middle / bottom. Hold ⌘/Ctrl to move freely.

export const SNAP_SCREEN_PX = 6;

const xLines = (r) => [r.x, r.x + r.width / 2, r.x + r.width];
const yLines = (r) => [r.y, r.y + r.height / 2, r.y + r.height];

// Precompute the candidate lines once per gesture.
export function buildSnapTargets(rects) {
  const xs = [];
  const ys = [];
  for (const r of rects) {
    for (const v of xLines(r)) xs.push({ v, r });
    for (const v of yLines(r)) ys.push({ v, r });
  }
  xs.sort((a, b) => a.v - b.v);
  ys.sort((a, b) => a.v - b.v);
  return { xs, ys };
}

function nearest(sorted, v) {
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].v < v) lo = mid + 1; else hi = mid;
  }
  let best = null;
  for (const i of [lo - 1, lo]) {
    const t = sorted[i];
    if (t && (!best || Math.abs(t.v - v) < Math.abs(best.v - v))) best = t;
  }
  return best;
}

function snapAxis(lines, sorted, threshold) {
  let best = null;
  for (const line of lines) {
    const t = nearest(sorted, line);
    if (!t) continue;
    const d = t.v - line;
    if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, v: t.v, r: t.r };
  }
  return best;
}

// rect: the moving selection's bounds before the move; dx/dy: the raw
// world-space delta. Returns the adjusted delta and guide lines to draw
// (each guide spans the moved rect and the rect it snapped to).
export function snapMove(rect, dx, dy, targets, threshold) {
  const moved = { ...rect, x: rect.x + dx, y: rect.y + dy };
  const sx = snapAxis(xLines(moved), targets.xs, threshold);
  const sy = snapAxis(yLines(moved), targets.ys, threshold);
  const out = { dx: dx + (sx ? sx.d : 0), dy: dy + (sy ? sy.d : 0), guides: [] };
  const final = { ...rect, x: rect.x + out.dx, y: rect.y + out.dy };
  if (sx) {
    out.guides.push({
      axis: 'x',
      v: sx.v,
      from: Math.min(final.y, sx.r.y),
      to: Math.max(final.y + final.height, sx.r.y + sx.r.height),
    });
  }
  if (sy) {
    out.guides.push({
      axis: 'y',
      v: sy.v,
      from: Math.min(final.x, sy.r.x),
      to: Math.max(final.x + final.width, sy.r.x + sy.r.width),
    });
  }
  return out;
}
