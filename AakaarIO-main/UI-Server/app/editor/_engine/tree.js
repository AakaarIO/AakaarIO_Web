// Hierarchy helpers. A page stores `parentId` on each node; the children
// lists and absolute positions are derived, and cached per immutable
// `page.nodes` object (immer hands out a new one on every change). Drafts
// are never cached: a draft keeps its identity while it's being mutated.

import { isDraft } from 'immer';
import { round6 } from './geometry.js';

const childrenCache = new WeakMap();
const absCache = new WeakMap();

// parentId → child ids, in paint order. Roots are under the key null.
export function childrenMap(page) {
  const cacheable = !isDraft(page.nodes);
  const map = cacheable && childrenCache.get(page.nodes);
  if (map && map.order === page.order) return map.value;
  const value = new Map();
  for (const id of page.order) {
    const p = page.nodes[id]?.parentId ?? null;
    if (!value.has(p)) value.set(p, []);
    value.get(p).push(id);
  }
  if (cacheable) childrenCache.set(page.nodes, { order: page.order, value });
  return value;
}

export function absolutePositions(page) {
  const cacheable = !isDraft(page.nodes);
  const cached = cacheable && absCache.get(page.nodes);
  if (cached) return cached;
  const out = new Map();
  const resolve = (id, depth = 0) => {
    if (out.has(id)) return out.get(id);
    const n = page.nodes[id];
    if (!n) return { x: 0, y: 0 };
    let pos;
    if (n.parentId && page.nodes[n.parentId] && depth < 1000) {
      const p = resolve(n.parentId, depth + 1);
      pos = { x: round6(p.x + n.x), y: round6(p.y + n.y) };
    } else {
      pos = { x: n.x, y: n.y };
    }
    out.set(id, pos);
    return pos;
  };
  for (const id of Object.keys(page.nodes)) resolve(id);
  if (cacheable) absCache.set(page.nodes, out);
  return out;
}

export function absoluteRect(page, id) {
  const n = page.nodes[id];
  const p = absolutePositions(page).get(id);
  return { x: p.x, y: p.y, width: n.width, height: n.height };
}

// Every descendant of the given ids (not including the ids themselves).
export function descendants(page, ids) {
  const kids = childrenMap(page);
  const out = new Set();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop();
    for (const c of kids.get(id) || []) {
      if (!out.has(c)) {
        out.add(c);
        stack.push(c);
      }
    }
  }
  return out;
}

// The ids that aren't inside another id of the same set — moving these
// moves everything, because children are positioned relative to parents.
export function topLevel(page, ids) {
  const set = new Set(ids);
  return [...set].filter((id) => {
    let p = page.nodes[id]?.parentId;
    const seen = new Set();
    while (p && page.nodes[p] && !seen.has(p)) {
      if (set.has(p)) return false;
      seen.add(p);
      p = page.nodes[p].parentId;
    }
    return true;
  });
}
