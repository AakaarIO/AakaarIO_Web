// Auto layout and constraints (ARCHITECTURE.md §4.1, §5.1), as pure
// functions over legacy element arrays (absolute coordinates).
//
// Elements are drawn flat, so auto layout is a solver, as in Figma: it
// computes each child's position (and "fill" sizes, and a "hug" frame's own
// size) and writes them back as ordinary coordinates. The store runs it
// after every edit (editorStore.commit), so moving, resizing, typing and
// undo all keep layouts consistent.
//
//   frame.layout   = { mode: 'row' | 'column', gap, padding: [t, r, b, l],
//                      align: 'start' | 'center' | 'end' | 'stretch',     // cross axis
//                      justify: 'start' | 'center' | 'end' | 'between',  // main axis
//                      hugW, hugH }                                       // size to content
//   child.sizing      = { w: 'fixed' | 'fill', h: 'fixed' | 'fill' }
//   child.constraints = { h: 'left' | 'right' | 'leftRight' | 'center' | 'scale',
//                         v: 'top' | 'bottom' | 'topBottom' | 'center' | 'scale' }
//   el.hidden         = true  (skipped by layout, not drawn)

import { round6 } from './geometry.js';
import { settleConnectors } from './connectors.js';

export const DEFAULT_LAYOUT = { mode: 'column', gap: 16, padding: [24, 24, 24, 24], align: 'start', justify: 'start', hugW: false, hugH: true };

const r = round6;

function childrenOf(elements) {
  const map = new Map();
  for (const el of elements) {
    if (!el.parentId) continue;
    if (!map.has(el.parentId)) map.set(el.parentId, []);
    map.get(el.parentId).push(el);
  }
  return map;
}

// Depth of each element (frames are solved deepest first so a nested
// hugging frame has its final size before its parent lays it out).
function depths(elements) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const memo = new Map();
  const depth = (el, guard = 0) => {
    if (memo.has(el.id)) return memo.get(el.id);
    const p = el.parentId && byId.get(el.parentId);
    const d = p && guard < 100 ? depth(p, guard + 1) + 1 : 0;
    memo.set(el.id, d);
    return d;
  };
  elements.forEach((e) => depth(e));
  return memo;
}

// Lay out one frame's children. Returns updated copies (frame first).
function layoutFrame(frame, kids) {
  const L = { ...DEFAULT_LAYOUT, ...frame.layout };
  const [pt, pr, pb, pl] = L.padding || [0, 0, 0, 0];
  const row = L.mode === 'row';
  const main = row ? 'width' : 'height';
  const cross = row ? 'height' : 'width';
  const mainPos = row ? 'x' : 'y';
  const crossPos = row ? 'y' : 'x';
  const fillMain = (k) => (row ? k.sizing?.w : k.sizing?.h) === 'fill';
  const fillCross = (k) => (row ? k.sizing?.h : k.sizing?.w) === 'fill' || L.align === 'stretch';

  // Order along the main axis follows where children currently are, so
  // dragging a child past a sibling reorders it. Leading edges (not
  // centres) keep the order stable when a child grows.
  const ordered = kids.map((k, i) => ({ k, i })).sort((a, b) => a.k[mainPos] - b.k[mainPos] || a.i - b.i).map((o) => o.k);

  const gapTotal = L.gap * Math.max(0, ordered.length - 1);
  const fixedMain = ordered.filter((k) => !fillMain(k)).reduce((s, k) => s + k[main], 0);
  const fillers = ordered.filter(fillMain);

  // Frame size: hug the content, or keep the current size.
  const innerCrossContent = ordered.reduce((m, k) => Math.max(m, fillCross(k) ? 0 : k[cross]), 0);
  const hugMain = row ? L.hugW : L.hugH;
  const hugCross = row ? L.hugH : L.hugW;
  const padMain = row ? pl + pr : pt + pb;
  const padCross = row ? pt + pb : pl + pr;
  const frameMain = hugMain && !fillers.length ? fixedMain + gapTotal + padMain : frame[main];
  const frameCross = hugCross ? innerCrossContent + padCross : frame[cross];

  const innerMain = Math.max(0, frameMain - padMain);
  const innerCross = Math.max(0, frameCross - padCross);
  const fillSize = fillers.length ? Math.max(0, (innerMain - fixedMain - gapTotal) / fillers.length) : 0;

  const sizes = ordered.map((k) => ({
    [main]: fillMain(k) ? fillSize : k[main],
    [cross]: fillCross(k) ? innerCross : k[cross],
  }));
  const used = sizes.reduce((s, z) => s + z[main], 0) + gapTotal;
  const free = Math.max(0, innerMain - used);

  let gap = L.gap;
  let cursor = row ? pl : pt;
  if (L.justify === 'center') cursor += free / 2;
  else if (L.justify === 'end') cursor += free;
  else if (L.justify === 'between' && ordered.length > 1) gap = L.gap + free / (ordered.length - 1);

  const frameOut = { ...frame, [main]: r(frameMain), [cross]: r(frameCross) };
  const crossStart = row ? pt : pl;
  const out = ordered.map((k, i) => {
    const z = sizes[i];
    let c = crossStart;
    if (L.align === 'center') c += (innerCross - z[cross]) / 2;
    else if (L.align === 'end') c += innerCross - z[cross];
    const pos = { [mainPos]: r(frame[mainPos] + cursor), [crossPos]: r(frame[crossPos] + c) };
    cursor += z[main] + gap;
    return { ...k, ...pos, [main]: r(z[main]), [cross]: r(z[cross]) };
  });
  return { frame: frameOut, kids: out };
}

const changed = (a, b) => a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height;

/**
 * Position the children of every auto-layout frame. Returns the same array
 * when nothing moved (so callers can skip a no-op write), otherwise a new
 * array — with layout children reordered to match their layout order.
 */
export function solveAutoLayout(elements) {
  if (!elements.some((e) => e.layout?.mode)) return elements;
  let els = elements;
  let dirty = false;
  const d = depths(els);
  const frames = els.filter((e) => e.layout?.mode && !e.hidden).sort((a, b) => d.get(b.id) - d.get(a.id));
  for (const f of frames) {
    const byId = new Map(els.map((e, i) => [e.id, i]));
    const frame = els[byId.get(f.id)];
    const kids = (childrenOf(els).get(frame.id) || []).filter((k) => !k.hidden);
    const res = layoutFrame(frame, kids);
    const updates = new Map([[frame.id, res.frame], ...res.kids.map((k) => [k.id, k])]);
    // Children follow their parent: a moved child frame drags its own subtree.
    const deltas = new Map();
    for (const [id, nu] of updates) {
      const old = els[byId.get(id)];
      if (changed(old, nu)) dirty = true;
      if (id !== frame.id && (old.x !== nu.x || old.y !== nu.y)) deltas.set(id, { dx: nu.x - old.x, dy: nu.y - old.y });
    }
    if (!dirty && !deltas.size) continue;
    const kidsMap = childrenOf(els);
    const shift = new Map();
    const push = (id, dx, dy) => {
      for (const c of kidsMap.get(id) || []) {
        shift.set(c.id, { dx, dy });
        push(c.id, dx, dy);
      }
    };
    for (const [id, { dx, dy }] of deltas) push(id, dx, dy);
    // Reorder layout children in paint order to their layout order.
    const layoutIds = res.kids.map((k) => k.id);
    const slots = els.map((e, i) => (layoutIds.includes(e.id) ? i : -1)).filter((i) => i >= 0);
    const next = els.map((e) => {
      const u = updates.get(e.id);
      if (u) return u;
      const s = shift.get(e.id);
      return s ? { ...e, x: r(e.x + s.dx), y: r(e.y + s.dy) } : e;
    });
    slots.forEach((slot, j) => {
      const want = updates.get(layoutIds[j]);
      if (next[slot].id !== want.id) dirty = true;
      next[slot] = want;
    });
    els = next;
  }
  return dirty ? els : elements;
}

/**
 * When a frame (without auto layout) changes size, move/resize its children
 * according to their constraints. Children without constraints keep their
 * absolute position, as they always have. `prev` and `next` are the element
 * arrays before and after an edit.
 */
export function applyConstraints(prev, next) {
  if (!next.some((e) => e.constraints)) return next;
  const before = new Map(prev.map((e) => [e.id, e]));
  let out = next;
  let dirty = false;
  const byIndex = new Map(next.map((e, i) => [e.id, i]));
  for (const f of next) {
    const p = before.get(f.id);
    if (!p || f.layout?.mode || (p.width === f.width && p.height === f.height)) continue;
    for (const k of next) {
      if (k.parentId !== f.id || !k.constraints) continue;
      const kp = before.get(k.id);
      if (!kp) continue;
      // Offsets inside the frame before the resize.
      const left = kp.x - p.x;
      const right = p.x + p.width - (kp.x + kp.width);
      const top = kp.y - p.y;
      const bottom = p.y + p.height - (kp.y + kp.height);
      let { x, width } = { x: f.x + left, width: kp.width };
      let { y, height } = { y: f.y + top, height: kp.height };
      const h = k.constraints.h || 'left';
      const v = k.constraints.v || 'top';
      if (h === 'right') x = f.x + f.width - right - width;
      else if (h === 'leftRight') width = Math.max(1, f.width - left - right);
      else if (h === 'center') x = f.x + (f.width - width) / 2 + (left - (p.width - kp.width) / 2);
      else if (h === 'scale') {
        x = f.x + (left / p.width) * f.width;
        width = (kp.width / p.width) * f.width;
      }
      if (v === 'bottom') y = f.y + f.height - bottom - height;
      else if (v === 'topBottom') height = Math.max(1, f.height - top - bottom);
      else if (v === 'center') y = f.y + (f.height - height) / 2 + (top - (p.height - kp.height) / 2);
      else if (v === 'scale') {
        y = f.y + (top / p.height) * f.height;
        height = (kp.height / p.height) * f.height;
      }
      const nu = { ...k, x: r(x), y: r(y), width: r(width), height: r(height) };
      if (!changed(k, nu)) continue;
      if (!dirty) out = [...next];
      dirty = true;
      out[byIndex.get(k.id)] = nu;
    }
  }
  return out;
}

/**
 * Wrap elements in a new auto-layout frame (Figma's Shift+A on a
 * selection). Direction and gap are guessed from how they're arranged.
 * Returns { elements, frameId } or null.
 */
export function wrapInAutoLayout(elements, ids, newId, { withLayout = true } = {}) {
  const sel = elements.filter((e) => ids.includes(e.id));
  if (!sel.length) return null;
  const parents = new Set(sel.map((e) => e.parentId || null));
  const parentId = parents.size === 1 ? [...parents][0] : null;
  const x1 = Math.min(...sel.map((e) => e.x));
  const y1 = Math.min(...sel.map((e) => e.y));
  const x2 = Math.max(...sel.map((e) => e.x + e.width));
  const y2 = Math.max(...sel.map((e) => e.y + e.height));
  const row = x2 - x1 > y2 - y1 && sel.length > 1;
  const sorted = [...sel].sort((a, b) => (row ? a.x - b.x : a.y - b.y));
  const gaps = sorted.slice(1).map((e, i) => (row ? e.x - (sorted[i].x + sorted[i].width) : e.y - (sorted[i].y + sorted[i].height)));
  const gap = Math.max(0, Math.round(gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 16));
  const frameId = newId('container');
  const frame = {
    id: frameId,
    type: 'container',
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
    content: '',
    style: '',
    locked: false,
    ...(parentId ? { parentId } : {}),
    ...(withLayout ? { layout: { mode: row ? 'row' : 'column', gap, padding: [0, 0, 0, 0], align: 'start', justify: 'start', hugW: true, hugH: true } } : {}),
  };
  const firstIndex = Math.min(...sel.map((e) => elements.indexOf(e)));
  const rest = elements.map((e) => (ids.includes(e.id) ? { ...e, parentId: frameId } : e));
  rest.splice(firstIndex, 0, frame);
  return { elements: withLayout ? solveAutoLayout(rest) : rest, frameId };
}

// Run everything that keeps a page consistent after an edit: constraints,
// auto layout, then connectors (which follow wherever things ended up).
export function settle(prev, next) {
  return settleConnectors(prev, solveAutoLayout(applyConstraints(prev, next)));
}
