// Legacy element[] ⇄ v2 page (ARCHITECTURE.md §4.3).
//
// Everything that still speaks the old shape — the Properties panel, the AI
// chat, Blueprint frames, saved projects, collaboration payloads — keeps
// working because this conversion is lossless: `meta.legacyKeys` records
// which keys an element had and in which order, so nodeToElement() hands
// back an element whose JSON matches the original (coordinates rounded to
// a micro-pixel, see geometry.round6). Keys the model doesn't understand
// yet are carried in `meta.legacy` untouched.

import { isDraft } from 'immer';
import { round6 } from './geometry.js';
import { LEGACY_TYPES, legacyTypeOf } from './schema.js';
import { absolutePositions } from './tree.js';

// Keys mapped onto first-class node fields; anything else rides along in meta.legacy.
const MAPPED = new Set(['id', 'type', 'x', 'y', 'width', 'height', 'parentId', 'groupId', 'content', 'style', 'locked', 'effects', 'animation', 'screen', 'layout', 'sizing', 'constraints', 'hidden', 'from', 'to', 'route', 'startCap', 'endCap', 'link', 'component', 'ref']);
const CORE_KEYS = ['id', 'type', 'x', 'y', 'width', 'height'];
const EFFECT_KEYS = new Set(['shadow', 'blur', 'opacity', 'blendMode', 'texture']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
  return true;
}

// --- effects ----------------------------------------------------------
function effectsFromLegacy(fx, node) {
  node.effects = [];
  if (!isObj(fx)) {
    if (fx !== undefined) node.meta.legacy.effects = fx; // unexpected shape: keep verbatim
    return;
  }
  node.meta.effectsKeys = Object.keys(fx).filter((k) => fx[k] !== undefined);
  for (const k of node.meta.effectsKeys) {
    const v = fx[k];
    if (k === 'shadow') node.effects.push(isObj(v) ? { type: 'drop-shadow', ...v } : { type: 'drop-shadow', raw: v });
    else if (k === 'blur') node.effects.push({ type: 'layer-blur', radius: v });
    else if (k === 'opacity') node.opacity = v;
    else if (k === 'blendMode') node.blendMode = v;
    else if (k === 'texture') node.texture = v;
    else (node.meta.effectsExtra ||= {})[k] = v;
  }
}

function effectsToLegacy(node) {
  const out = {};
  for (const k of node.meta.effectsKeys || []) {
    if (k === 'shadow') {
      const s = node.effects.find((e) => e.type === 'drop-shadow');
      if (s) {
        const { type, ...rest } = s;
        out.shadow = 'raw' in rest && Object.keys(rest).length === 1 ? rest.raw : rest;
      }
    } else if (k === 'blur') {
      const b = node.effects.find((e) => e.type === 'layer-blur');
      if (b) out.blur = b.radius;
    } else if (k === 'opacity') out.opacity = node.opacity;
    else if (k === 'blendMode') out.blendMode = node.blendMode;
    else if (k === 'texture') out.texture = node.texture;
    else if (!EFFECT_KEYS.has(k) && node.meta.effectsExtra && k in node.meta.effectsExtra) out[k] = node.meta.effectsExtra[k];
  }
  return out;
}

// --- one element ----------------------------------------------------------
// parentEl: the resolved parent element (legacy coordinates are absolute),
// or null for a root / dangling parent.
export function elementToNode(el, parentEl) {
  const mapped = LEGACY_TYPES[el.type];
  const node = {
    id: el.id,
    type: mapped ? mapped.type : 'unknown',
    parentId: parentEl ? parentEl.id : null,
    x: round6(parentEl ? el.x - parentEl.x : el.x),
    y: round6(parentEl ? el.y - parentEl.y : el.y),
    width: el.width,
    height: el.height,
    rotation: 0,
    visible: true,
    locked: !!el.locked,
    className: el.style ?? '',
    effects: [],
    meta: { legacyKeys: Object.keys(el).filter((k) => el[k] !== undefined), legacy: {} },
  };
  if (mapped?.kind) node.kind = mapped.kind;
  if (!mapped) node.meta.legacyType = el.type;
  if (el.groupId !== undefined) node.groupId = el.groupId;
  if (el.parentId !== undefined && !parentEl) node.meta.danglingParentId = el.parentId;
  if (el.content !== undefined) {
    if (node.type === 'text') node.characters = el.content;
    else if (node.type === 'widget') node.label = el.content;
    else node.meta.legacy.content = el.content;
  }
  if (el.screen !== undefined) node.meta.screen = el.screen;
  if (el.animation !== undefined) node.animation = el.animation;
  if (el.layout !== undefined) node.layout = el.layout;
  if (el.sizing !== undefined) node.sizing = el.sizing;
  if (el.constraints !== undefined) node.constraints = el.constraints;
  if (el.component !== undefined) node.component = el.component;
  if (el.ref !== undefined) node.ref = el.ref;
  if (el.link !== undefined) node.interactions = [el.link];
  for (const k of ['from', 'to', 'route', 'startCap', 'endCap']) if (el[k] !== undefined) node[k] = el[k];
  if (el.hidden !== undefined) {
    node.visible = !el.hidden;
    if (typeof el.hidden !== 'boolean') node.meta.hiddenRaw = el.hidden;
  }
  effectsFromLegacy(el.effects, node);
  for (const k of node.meta.legacyKeys) if (!MAPPED.has(k)) node.meta.legacy[k] = el[k];
  return node;
}

function legacyValue(node, key, abs) {
  switch (key) {
    case 'id': return node.id;
    case 'type': return legacyTypeOf(node);
    case 'x': return abs.x;
    case 'y': return abs.y;
    case 'width': return node.width;
    case 'height': return node.height;
    case 'parentId': return node.parentId ?? node.meta.danglingParentId;
    case 'groupId': return node.groupId;
    case 'content':
      if (node.type === 'text') return node.characters;
      if (node.type === 'widget') return node.label;
      return node.meta.legacy.content;
    case 'style': return node.className;
    case 'locked': return node.locked;
    case 'effects': return 'effects' in node.meta.legacy ? node.meta.legacy.effects : effectsToLegacy(node);
    case 'animation': return node.animation;
    case 'screen': return node.meta.screen;
    case 'layout': return node.layout;
    case 'sizing': return node.sizing;
    case 'constraints': return node.constraints;
    case 'component': return node.component;
    case 'ref': return node.ref;
    case 'link': return node.interactions?.[0];
    case 'from': case 'to': case 'route': case 'startCap': case 'endCap': return node[key];
    case 'hidden': return 'hiddenRaw' in node.meta ? node.meta.hiddenRaw : node.visible === false;
    default: return node.meta.legacy[key];
  }
}

export function nodeToElement(node, abs) {
  const el = {};
  for (const k of node.meta.legacyKeys) {
    const v = legacyValue(node, k, abs);
    if (v !== undefined) el[k] = v;
  }
  for (const k of CORE_KEYS) if (!(k in el)) el[k] = legacyValue(node, k, abs);
  return el;
}

// --- a whole page ---------------------------------------------------------
// Ids must be unique within a page. Later duplicates (AI output can repeat
// ids) get a "~n" suffix so each element stays individually editable.
export function pageFromLegacy(elements) {
  const list = (Array.isArray(elements) ? elements : []).filter(isObj);
  const used = new Set();
  const els = list.map((el, i) => {
    const base = el.id ?? `el-${i}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}~${n}`;
    used.add(id);
    return id === el.id ? el : { ...el, id };
  });
  const byId = new Map(els.map((el) => [el.id, el]));

  // A parent that's missing, or part of a cycle, is treated as no parent
  // (the original parentId is kept so it round-trips).
  const resolveParent = (el) => {
    if (el.parentId === undefined || el.parentId === null) return null;
    const visited = new Set([el.id]);
    let cur = byId.get(el.parentId);
    while (cur) {
      if (visited.has(cur.id)) return null;
      visited.add(cur.id);
      cur = cur.parentId != null ? byId.get(cur.parentId) : null;
    }
    return byId.get(el.parentId) || null;
  };

  const nodes = {};
  const order = [];
  for (const el of els) {
    nodes[el.id] = elementToNode(el, resolveParent(el));
    order.push(el.id);
  }
  return { order, nodes };
}

// Elements are cached per (immutable) node and absolute position, so an
// unchanged node hands back the very same object: React.memo'd views and
// effects keyed on elements only see what actually changed.
const elementCache = new WeakMap();

export function pageToLegacy(page) {
  const abs = absolutePositions(page);
  return page.order.map((id) => {
    const node = page.nodes[id];
    const pos = abs.get(id);
    const cacheable = !isDraft(node);
    const hit = cacheable && elementCache.get(node);
    if (hit && hit.x === pos.x && hit.y === pos.y) return hit.el;
    const el = nodeToElement(node, pos);
    if (cacheable) elementCache.set(node, { x: pos.x, y: pos.y, el });
    return el;
  });
}

// Bring a page (an immer draft) in line with a new legacy element array,
// touching only what changed so the resulting patches stay small.
export function reconcilePage(draftPage, nextElements) {
  const target = pageFromLegacy(nextElements);
  for (const id of Object.keys(draftPage.nodes)) {
    if (!(id in target.nodes)) delete draftPage.nodes[id];
  }
  for (const id of target.order) {
    const next = target.nodes[id];
    const cur = draftPage.nodes[id];
    if (!cur) {
      draftPage.nodes[id] = next;
      continue;
    }
    for (const k of new Set([...Object.keys(cur), ...Object.keys(next)])) {
      if (next[k] === undefined) {
        if (cur[k] !== undefined) delete cur[k];
      } else if (!deepEqual(cur[k], next[k])) {
        cur[k] = next[k];
      }
    }
  }
  if (!deepEqual(draftPage.order, target.order)) draftPage.order = target.order;
}
