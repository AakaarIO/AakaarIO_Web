// Document commands. Each one takes an immer draft and mutates it; the
// store runs them through produceWithPatches so every command is undoable
// (ARCHITECTURE.md §4.2).

import { round6 } from './geometry.js';
import { absoluteRect, topLevel } from './tree.js';
import { createPage } from './schema.js';

// Move nodes by a world-space delta. Children follow automatically
// because their coordinates are relative to the parent.
export function moveNodes(page, ids, dx, dy) {
  for (const id of topLevel(page, ids)) {
    const n = page.nodes[id];
    if (!n || n.locked) continue;
    n.x = round6(n.x + dx);
    n.y = round6(n.y + dy);
  }
}

// Resize to an absolute rect. Children keep their absolute position (the
// legacy editor never dragged children along with a resize), so when the
// top/left edge moves their relative offsets are compensated.
export function resizeNode(page, id, rect) {
  const n = page.nodes[id];
  if (!n || n.locked) return;
  const before = absoluteRect(page, id);
  const dx = round6(rect.x - before.x);
  const dy = round6(rect.y - before.y);
  n.x = round6(n.x + dx);
  n.y = round6(n.y + dy);
  n.width = round6(rect.width);
  n.height = round6(rect.height);
  if (dx || dy) {
    for (const c of Object.values(page.nodes)) {
      if (c.parentId === id) {
        c.x = round6(c.x - dx);
        c.y = round6(c.y - dy);
      }
    }
  }
}

// --- pages ------------------------------------------------------------
export function addPage(doc, id, name) {
  doc.pages[id] = createPage(id, name);
  doc.pageOrder.push(id);
}

export function renamePage(doc, id, name) {
  if (doc.pages[id]) doc.pages[id].name = name;
}

export function deletePage(doc, id) {
  if (doc.pageOrder.length <= 1 || !doc.pages[id]) return;
  delete doc.pages[id];
  doc.pageOrder = doc.pageOrder.filter((p) => p !== id);
}

// Match the page list to a legacy [{ id, name }] array: add, rename,
// reorder and remove pages so the document has exactly these.
export function setPageList(doc, list) {
  const ids = list.map((p) => p.id);
  for (const p of list) {
    if (!doc.pages[p.id]) doc.pages[p.id] = createPage(p.id, p.name);
    else if (doc.pages[p.id].name !== p.name) doc.pages[p.id].name = p.name;
  }
  for (const id of Object.keys(doc.pages)) if (!ids.includes(id)) delete doc.pages[id];
  if (doc.pageOrder.join('\u0000') !== ids.join('\u0000')) doc.pageOrder = ids;
}
