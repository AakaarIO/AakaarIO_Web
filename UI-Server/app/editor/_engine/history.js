// Undo/redo over immer patches (ARCHITECTURE.md §4.2).
//
// An entry is { label, patches, inverse, key, time, pageId }. Consecutive
// entries with the same coalescing key inside COALESCE_MS merge into one
// (a slider scrub, typing into a field, holding an arrow key), so a single
// gesture is a single undo step. Any new entry clears the redo stack.

import { applyPatches, enablePatches } from 'immer';

enablePatches();

export const HISTORY_LIMIT = 200;
export const COALESCE_MS = 1000;

export const emptyHistory = () => ({ past: [], future: [] });

// The page a set of patches touches (paths look like ['pages', pageId, …]).
export function pageOfPatches(patches) {
  for (const p of patches) if (p.path[0] === 'pages' && p.path.length > 1) return p.path[1];
  return null;
}

// A key that identifies "the same kind of edit to the same things": the
// label plus the node ids and fields the patches touch.
export function coalesceKey(label, patches) {
  const parts = new Set();
  for (const p of patches) {
    if (p.path[0] === 'pages' && p.path[2] === 'nodes') parts.add(`${p.path[1]}/${p.path[3]}.${p.path[4] ?? '*'}`);
    else parts.add(p.path.slice(0, 3).join('/'));
  }
  return `${label}|${[...parts].sort().join(',')}`;
}

export function record(history, { label, patches, inverse, coalesce = true }, now = Date.now()) {
  if (!patches.length) return history;
  const key = coalesceKey(label, patches);
  const last = history.past[history.past.length - 1];
  if (coalesce && last && last.key === key && now - last.time < COALESCE_MS) {
    const merged = {
      ...last,
      patches: [...last.patches, ...patches],
      inverse: [...inverse, ...last.inverse],
      time: now,
    };
    return { past: [...history.past.slice(0, -1), merged], future: [] };
  }
  const entry = { label, patches, inverse, key, time: now, pageId: pageOfPatches(patches) };
  return { past: [...history.past, entry].slice(-HISTORY_LIMIT), future: [] };
}

// Close the current entry so the next edit starts a new one, even if it
// would otherwise coalesce (e.g. at the end of a drag).
export function seal(history) {
  const last = history.past[history.past.length - 1];
  if (!last || last.key === null) return history;
  return { ...history, past: [...history.past.slice(0, -1), { ...last, key: null }] };
}

// Returns { doc, history, entry } or null when there's nothing to undo.
// If the patches no longer apply (a collaborator replaced the canvas
// underneath them), the history is dropped rather than corrupting the doc.
export function undo(doc, history) {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  try {
    return {
      doc: applyPatches(doc, entry.inverse),
      history: { past: history.past.slice(0, -1), future: [...history.future, entry] },
      entry,
    };
  } catch {
    return { doc, history: emptyHistory(), entry: null };
  }
}

export function redo(doc, history) {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  try {
    return {
      doc: applyPatches(doc, entry.patches),
      history: { past: [...history.past, { ...entry, key: null }], future: history.future.slice(0, -1) },
      entry,
    };
  } catch {
    return { doc, history: emptyHistory(), entry: null };
  }
}
