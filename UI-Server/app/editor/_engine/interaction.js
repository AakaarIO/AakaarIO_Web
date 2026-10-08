// Canvas gestures (ARCHITECTURE.md §2.5, §3): move and resize.
//
// During a gesture nothing goes through React or the document: the
// affected DOM nodes are positioned directly (store.nodeRegistry) and the
// overlay reads `transient` for live handles, guides and dimensions. On
// pointer-up the gesture commits one command — one undo step, one render.

import { absoluteRect, descendants, topLevel } from './tree.js';
import { unionRect } from './geometry.js';
import { buildSnapTargets, snapMove, SNAP_SCREEN_PX } from './snapping.js';

const DRAG_THRESHOLD_PX = 3;
const MIN_SIZE = 20;

const place = (el, x, y) => {
  if (el) el.style.transform = `translateX(${x}px) translateY(${y}px)`;
};

function track(e, { onMove, onEnd }) {
  const move = (ev) => onMove(ev);
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    onEnd(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// The ids a drag of `id` moves: the whole selection when `id` is part of a
// multi-selection, otherwise `id` and its group — always including every
// group mate, never a locked element.
export function movingIds(elements, id, selectedIds) {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const base = selectedIds.length > 1 && selectedIds.includes(id) ? selectedIds : [id];
  const groups = new Set(base.map((i) => byId.get(i)?.groupId).filter(Boolean));
  const ids = new Set(base);
  if (groups.size) for (const el of elements) if (el.groupId && groups.has(el.groupId)) ids.add(el.id);
  return [...ids].filter((i) => byId.get(i) && !byId.get(i).locked);
}

/**
 * Start moving nodes from a pointer-down on `id`.
 * ctx: { store, zoom, ids } — ids from movingIds().
 */
export function startMove(e, { store, zoom, ids }) {
  const state = store.getState();
  const page = state.doc.pages[state.activePageId];
  if (!page || !ids.length) return;
  const top = topLevel(page, ids);
  const all = new Set([...top, ...descendants(page, top)]);
  const origin = new Map([...all].map((i) => [i, absoluteRect(page, i)]));
  const bounds = unionRect(top.map((i) => origin.get(i)));
  const targets = buildSnapTargets(
    Object.keys(page.nodes).filter((i) => !all.has(i) && page.nodes[i].visible !== false).map((i) => absoluteRect(page, i)),
  );
  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;
  let dx = 0;
  let dy = 0;

  track(e, {
    onMove: (ev) => {
      if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
      started = true;
      const raw = { dx: (ev.clientX - startX) / zoom, dy: (ev.clientY - startY) / zoom };
      const snap = ev.metaKey || ev.ctrlKey ? { ...raw, guides: [] } : snapMove(bounds, raw.dx, raw.dy, targets, SNAP_SCREEN_PX / zoom);
      dx = snap.dx;
      dy = snap.dy;
      for (const i of all) {
        const o = origin.get(i);
        place(state.nodeRegistry.get(i), o.x + dx, o.y + dy);
      }
      store.getState().setTransient({ kind: 'move', ids: all, dx, dy, guides: snap.guides });
    },
    onEnd: () => {
      store.getState().setTransient(null);
      if (!started || (!dx && !dy)) {
        for (const i of all) place(state.nodeRegistry.get(i), origin.get(i).x, origin.get(i).y);
        return;
      }
      store.getState().moveNodes(top, dx, dy);
    },
  });
}

/**
 * Start resizing `id` from a handle. dir: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'.
 * Same rules as the old per-element resize: 20px minimum, the opposite
 * edge stays put, children stay where they are.
 */
export function startResize(e, { store, zoom, id, dir }) {
  const state = store.getState();
  const page = state.doc.pages[state.activePageId];
  if (!page?.nodes[id] || page.nodes[id].locked) return;
  const start = absoluteRect(page, id);
  const startX = e.clientX;
  const startY = e.clientY;
  let rect = start;

  track(e, {
    onMove: (ev) => {
      const ddx = (ev.clientX - startX) / zoom;
      const ddy = (ev.clientY - startY) / zoom;
      let { x, y, width, height } = start;
      if (dir.includes('e')) width = Math.max(MIN_SIZE, start.width + ddx);
      if (dir.includes('s')) height = Math.max(MIN_SIZE, start.height + ddy);
      if (dir.includes('w') && start.width - ddx > MIN_SIZE) {
        width = start.width - ddx;
        x = start.x + ddx;
      }
      if (dir.includes('n') && start.height - ddy > MIN_SIZE) {
        height = start.height - ddy;
        y = start.y + ddy;
      }
      rect = { x, y, width, height };
      const el = state.nodeRegistry.get(id);
      if (el) {
        place(el, x, y);
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
      }
      store.getState().setTransient({ kind: 'resize', id, rect });
    },
    onEnd: () => {
      store.getState().setTransient(null);
      if (rect === start) return;
      store.getState().resizeNode(id, rect);
    },
  });
}
