// Connectors (FigJam-style lines between shapes).
//
//   { type: 'connector', from: End, to: End, route: 'elbow' | 'straight' | 'curved',
//     startCap: 'none' | 'arrow' | 'dot', endCap: …, content: label, css: { color, strokeWidth } }
//   End = { id, side: 'top' | 'right' | 'bottom' | 'left' }   attached to an element
//       | { x, y }                                             a free point
//
// x/y/width/height are the line's bounding box, kept up to date by
// settleConnectors() so selection, marquee and layers treat a connector
// like any other element. The path itself is computed when drawing, from
// wherever the attached elements are right now.

import { round6 } from './geometry.js';

export const SIDES = ['top', 'right', 'bottom', 'left'];
const NORMAL = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
const PAD = 12;

export function anchor(rect, side) {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const p = { top: [cx, rect.y], right: [rect.x + rect.width, cy], bottom: [cx, rect.y + rect.height], left: [rect.x, cy] }[side];
  return { x: p[0], y: p[1], dir: NORMAL[side] };
}

// The side of `rect` facing `point`.
export function sideToward(rect, point) {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = (point.x - cx) / (rect.width || 1);
  const dy = (point.y - cy) / (rect.height || 1);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
}

// Resolve an end to a point (+ outward direction). `rectOf(id)` gives an
// element's current rect, or null if it's gone.
export function endPoint(end, rectOf, other) {
  if (end?.id) {
    const r = rectOf(end.id);
    if (r) {
      const side = end.side || (other ? sideToward(r, other) : 'right');
      return anchor(r, side);
    }
  }
  return { x: end?.x ?? 0, y: end?.y ?? 0, dir: null };
}

/** SVG path data and label position for a connector between two points. */
export function routePath(a, b, kind = 'elbow') {
  if (kind === 'straight') return { d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  if (kind === 'curved') {
    const dist = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 2);
    const da = a.dir || [Math.sign(b.x - a.x) || 1, 0];
    const db = b.dir || [Math.sign(a.x - b.x) || -1, 0];
    const c1 = { x: a.x + da[0] * dist, y: a.y + da[1] * dist };
    const c2 = { x: b.x + db[0] * dist, y: b.y + db[1] * dist };
    return { d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`, mid: { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 } };
  }
  // Elbow: leave each end along its side's normal, then meet with right angles.
  const da = a.dir || [Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? Math.sign(b.x - a.x) || 1 : 0, Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 0 : Math.sign(b.y - a.y) || 1];
  const db = b.dir || [-da[0], -da[1]];
  const s = { x: a.x + da[0] * 24, y: a.y + da[1] * 24 };
  const e = { x: b.x + db[0] * 24, y: b.y + db[1] * 24 };
  const pts = [a, s];
  if (da[0] !== 0) {
    // horizontal start
    if (db[0] !== 0) {
      const mx = (s.x + e.x) / 2;
      pts.push({ x: mx, y: s.y }, { x: mx, y: e.y });
    } else pts.push({ x: e.x, y: s.y });
  } else if (db[1] !== 0) {
    const my = (s.y + e.y) / 2;
    pts.push({ x: s.x, y: my }, { x: e.x, y: my });
  } else pts.push({ x: s.x, y: e.y });
  pts.push(e, b);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
  const m = pts[Math.floor(pts.length / 2)];
  const m2 = pts[Math.floor(pts.length / 2) - 1];
  return { d, mid: { x: (m.x + m2.x) / 2, y: (m.y + m2.y) / 2 } };
}

/** Both resolved ends of a connector. */
export function connectorEnds(conn, rectOf) {
  const roughA = conn.from?.id ? rectOf(conn.from.id) : null;
  const roughB = conn.to?.id ? rectOf(conn.to.id) : null;
  const centre = (r) => r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  const a = endPoint(conn.from, rectOf, centre(roughB) || (conn.to?.id ? null : conn.to));
  const b = endPoint(conn.to, rectOf, centre(roughA) || (conn.from?.id ? null : conn.from));
  return { a, b };
}

const bbox = (a, b) => {
  const x = Math.min(a.x, b.x) - PAD;
  const y = Math.min(a.y, b.y) - PAD;
  return { x: round6(x), y: round6(y), width: round6(Math.abs(a.x - b.x) + PAD * 2), height: round6(Math.abs(a.y - b.y) + PAD * 2) };
};

/**
 * Keep connectors consistent after an edit: bounding boxes follow the
 * attached elements; a moved connector carries its free ends with it; an
 * end whose element was deleted becomes a free point where it was.
 */
export function settleConnectors(prev, next) {
  if (!next.some((e) => e.type === 'connector')) return next;
  const byIdNext = new Map(next.map((e) => [e.id, e]));
  const byIdPrev = new Map(prev.map((e) => [e.id, e]));
  const rectNext = (id) => {
    const e = byIdNext.get(id);
    return e && e.type !== 'connector' ? e : null;
  };
  const rectPrev = (id) => {
    const e = byIdPrev.get(id);
    return e && e.type !== 'connector' ? e : null;
  };
  let out = next;
  let dirty = false;
  next.forEach((c, i) => {
    if (c.type !== 'connector') return;
    let { from, to } = c;
    const before = byIdPrev.get(c.id);
    // Moved as a whole (dragged): shift free ends by the same amount.
    if (before && (before.x !== c.x || before.y !== c.y)) {
      const dx = c.x - before.x;
      const dy = c.y - before.y;
      if (!from?.id) from = { x: (from?.x ?? 0) + dx, y: (from?.y ?? 0) + dy };
      if (!to?.id) to = { x: (to?.x ?? 0) + dx, y: (to?.y ?? 0) + dy };
    }
    // Ends attached to deleted elements become free points.
    for (const [key, end] of [['from', from], ['to', to]]) {
      if (end?.id && !rectNext(end.id)) {
        const old = rectPrev(end.id);
        const p = old ? anchor(old, end.side || 'right') : { x: c.x, y: c.y };
        if (key === 'from') from = { x: p.x, y: p.y };
        else to = { x: p.x, y: p.y };
      }
    }
    const { a, b } = connectorEnds({ from, to }, rectNext);
    const box = bbox(a, b);
    if (from !== c.from || to !== c.to || box.x !== c.x || box.y !== c.y || box.width !== c.width || box.height !== c.height) {
      if (!dirty) out = [...next];
      dirty = true;
      out[i] = { ...c, from, to, ...box };
    }
  });
  return out;
}

/** A new connector element between two ends. */
export function makeConnector(id, from, to, rectOf, style = {}) {
  const { a, b } = connectorEnds({ from, to }, rectOf);
  return { id, type: 'connector', from, to, route: 'elbow', startCap: 'none', endCap: 'arrow', content: '', style: '', css: { color: '#64748b', strokeWidth: 2, ...style }, locked: false, ...bbox(a, b) };
}
