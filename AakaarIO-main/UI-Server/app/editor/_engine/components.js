// Components, instances and variants (ARCHITECTURE.md §5.1), as pure
// functions over legacy element arrays.
//
//   main root:      component = { id, name, role: 'main', set?, variant? }
//   instance root:  component = { id, role: 'instance' }      (id = the main's component id)
//   instance parts: ref = id of the matching element inside the main
//
// Sync rule (Figma's override model, without per-field bookkeeping): when a
// property of a main's part changes, each instance's matching part takes
// the new value only if it still had the old one; a value the instance
// changed itself is an override and is kept. Parts added to or removed from
// the main are added to / removed from every instance. Positions follow the
// main's offsets whenever those change.

import { deepEqual } from './legacy.js';

export const SYNCED = ['type', 'width', 'height', 'style', 'css', 'effects', 'animation', 'layout', 'sizing', 'constraints', 'hidden', 'content', 'customGradient'];

function childMap(elements) {
  const m = new Map();
  for (const el of elements) {
    if (!el.parentId) continue;
    if (!m.has(el.parentId)) m.set(el.parentId, []);
    m.get(el.parentId).push(el);
  }
  return m;
}

export function subtree(elements, rootId, kids = childMap(elements)) {
  const out = [];
  const stack = [rootId];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const k of kids.get(id) || []) {
      out.push(k);
      stack.push(k.id);
    }
  }
  return out;
}

const isMain = (el) => el.component?.role === 'main';
const isInstance = (el) => el.component?.role === 'instance';
export const hasComponents = (elements) => elements.some((e) => e.component);

// componentId → { root, parts: Map(partId → el) } for every main.
export function mainsOf(elements) {
  const kids = childMap(elements);
  const out = new Map();
  for (const el of elements) {
    if (!isMain(el) || out.has(el.component.id)) continue; // a stray copy of a main never wins
    out.set(el.component.id, { root: el, parts: new Map(subtree(elements, el.id, kids).map((p) => [p.id, p])) });
  }
  return out;
}

const pick = (el) => Object.fromEntries(SYNCED.filter((f) => el[f] !== undefined).map((f) => [f, el[f]]));

// A main's look, independent of where it sits on the canvas.
function signature(m) {
  if (!m) return '';
  const { root, parts } = m;
  return JSON.stringify([pick(root), [...parts.values()].map((p) => [p.id, p.parentId, p.x - root.x, p.y - root.y, pick(p)])]);
}

/** Turn an element into a main component. */
export function makeMain(elements, id, { componentId, name }) {
  return elements.map((el) => (el.id === id ? { ...el, component: { id: componentId, name: name || 'Component', role: 'main' } } : el));
}

/**
 * New instance elements of a main, with the root's top-left at `at`.
 * `main` is { root, parts } from mainsOf(); newId makes element ids.
 */
export function instantiate(main, at, newId) {
  const { root, parts } = main;
  const rootId = newId(root.type);
  const idMap = new Map([[root.id, rootId]]);
  for (const p of parts.values()) idMap.set(p.id, newId(p.type));
  const instRoot = { ...pick(root), id: rootId, x: at.x, y: at.y, locked: false, component: { id: root.component.id, role: 'instance' } };
  const instParts = [...parts.values()].map((p) => ({
    ...pick(p),
    id: idMap.get(p.id),
    parentId: idMap.get(p.parentId),
    x: at.x + (p.x - root.x),
    y: at.y + (p.y - root.y),
    locked: false,
    ref: p.id,
  }));
  return { elements: [instRoot, ...instParts], rootId };
}

/** Make instances follow their mains. `prevMains`/`nextMains` from mainsOf(). */
export function syncInstances(elements, prevMains, nextMains, newId) {
  if (!elements.some(isInstance)) return elements;
  let out = elements;
  let dirty = false;
  const touch = () => {
    if (!dirty) out = [...out];
    dirty = true;
  };

  for (const inst of elements.filter(isInstance)) {
    const next = nextMains.get(inst.component.id);
    const prev = prevMains.get(inst.component.id);
    if (!next || !prev || signature(prev) === signature(next)) continue;

    const kids = childMap(out);
    const instRoot = out.find((e) => e.id === inst.id);
    const parts = subtree(out, inst.id, kids);
    const byRef = new Map(parts.filter((p) => p.ref).map((p) => [p.ref, p]));

    const update = (el, prevMainEl, nextMainEl, offset) => {
      const patch = {};
      for (const f of SYNCED) {
        const was = prevMainEl ? prevMainEl[f] : undefined;
        if (deepEqual(was, nextMainEl[f])) continue;
        if (prevMainEl && !deepEqual(el[f], was)) continue; // overridden here
        patch[f] = nextMainEl[f];
      }
      if (offset) {
        const prevOff = prevMainEl && { x: prevMainEl.x - prev.root.x, y: prevMainEl.y - prev.root.y };
        const nextOff = { x: nextMainEl.x - next.root.x, y: nextMainEl.y - next.root.y };
        if (!prevOff || prevOff.x !== nextOff.x || prevOff.y !== nextOff.y) {
          patch.x = instRoot.x + nextOff.x;
          patch.y = instRoot.y + nextOff.y;
        }
      }
      return Object.keys(patch).length ? { ...el, ...patch } : null;
    };

    // The root itself.
    const nuRoot = update(instRoot, prev.root, next.root, false);
    if (nuRoot) {
      touch();
      out[out.findIndex((e) => e.id === inst.id)] = nuRoot;
    }

    // Existing and new parts.
    const refToId = new Map([[next.root.id, inst.id], ...[...byRef].map(([ref, el]) => [ref, el.id])]);
    const added = [];
    for (const p of next.parts.values()) {
      if (!refToId.has(p.id)) refToId.set(p.id, newId(p.type));
    }
    for (const p of next.parts.values()) {
      const existing = byRef.get(p.id);
      if (existing) {
        const nu = update(existing, prev.parts.get(p.id), p, true);
        const parentId = refToId.get(p.parentId);
        if (nu || existing.parentId !== parentId) {
          touch();
          out[out.findIndex((e) => e.id === existing.id)] = { ...(nu || existing), parentId };
        }
      } else {
        added.push({
          ...pick(p),
          id: refToId.get(p.id),
          parentId: refToId.get(p.parentId),
          x: instRoot.x + (p.x - next.root.x),
          y: instRoot.y + (p.y - next.root.y),
          locked: false,
          ref: p.id,
        });
      }
    }
    // Parts the main no longer has.
    const gone = new Set(parts.filter((p) => p.ref && !next.parts.has(p.ref)).map((p) => p.id));
    if (gone.size || added.length) {
      touch();
      out = out.filter((e) => !gone.has(e.id));
      const last = Math.max(out.findIndex((e) => e.id === inst.id), ...out.map((e, i) => (refToId.has(e.ref) || e.id === inst.id ? i : -1)));
      out.splice(last + 1, 0, ...added);
    }
  }
  return dirty ? out : elements;
}

/**
 * Swap an instance to another variant of the same set: its parts are
 * rebuilt from the other main; position stays.
 */
export function swapVariant(elements, instanceId, target, newId) {
  const inst = elements.find((e) => e.id === instanceId);
  if (!inst || !target) return elements;
  const parts = new Set(subtree(elements, instanceId).map((p) => p.id));
  const fresh = instantiate(target, { x: inst.x, y: inst.y }, newId);
  fresh.elements[0] = { ...fresh.elements[0], id: inst.id };
  for (const p of fresh.elements.slice(1)) if (p.parentId === fresh.rootId) p.parentId = inst.id;
  const idx = elements.findIndex((e) => e.id === instanceId);
  const rest = elements.filter((e) => e.id !== instanceId && !parts.has(e.id));
  rest.splice(Math.min(idx, rest.length), 0, ...fresh.elements);
  return rest;
}

/** Detach an instance: it becomes ordinary elements. */
export function detach(elements, instanceId) {
  const parts = new Set(subtree(elements, instanceId).map((p) => p.id));
  return elements.map((e) => {
    if (e.id === instanceId) {
      const { component, ...rest } = e;
      return rest;
    }
    if (parts.has(e.id) && e.ref) {
      const { ref, ...rest } = e;
      return rest;
    }
    return e;
  });
}

/** Reset an instance's overrides back to its main. */
export function resetInstance(elements, instanceId, main, newId) {
  return swapVariant(elements, instanceId, main, newId);
}
