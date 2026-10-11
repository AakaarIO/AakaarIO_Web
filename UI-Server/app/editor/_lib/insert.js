<<<<<<< HEAD
// Element presets and insertion: everything the Elements / Text / Tools
// panels, drag-and-drop and keyboard shortcuts add to the canvas.
//
// An "item" is a legacy element template ({ type, width, height, content,
// style, css }) optionally with child `elements` positioned relative to it —
// the same shape LIBRARY_COMPONENTS already uses.

import { fontStack } from './fonts.js';
let seq = 0;
export const newId = (type) => `${type}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export const SHAPES = [
  { key: 'rect', name: 'Rectangle', type: 'container', width: 240, height: 160, style: '', content: '', css: { background: '#8b95a5' } },
  { key: 'rounded', name: 'Rounded rectangle', type: 'container', width: 240, height: 160, style: '', content: '', css: { background: '#8b95a5', borderRadius: 24 } },
  { key: 'circle', name: 'Circle', type: 'container', width: 180, height: 180, style: '', content: '', css: { background: '#8b95a5', borderRadius: 9999 } },
  { key: 'pill', name: 'Pill', type: 'container', width: 240, height: 72, style: '', content: '', css: { background: '#8b95a5', borderRadius: 9999 } },
  { key: 'outline', name: 'Outline box', type: 'container', width: 240, height: 160, style: '', content: '', css: { borderWidth: 3, borderStyle: 'solid', borderColor: '#8b95a5', borderRadius: 12 } },
  { key: 'divider', name: 'Divider', type: 'container', width: 320, height: 4, style: '', content: '', css: { background: '#8b95a5', borderRadius: 2 } },
];

export const FRAMES = [
  { key: 'desktop', name: 'Desktop', note: '1440 × 900', frame: true, type: 'container', width: 1440, height: 900, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'tablet', name: 'Tablet', note: '834 × 1112', frame: true, type: 'container', width: 834, height: 1112, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'mobile', name: 'Mobile', note: '390 × 844', frame: true, type: 'container', width: 390, height: 844, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'section', name: 'Section', note: '1200 × 600', frame: true, type: 'container', width: 1200, height: 600, style: '', content: '', css: { background: '#f4f5f7' } },
];

export const UI_ITEMS = [
  { key: 'btn-primary', name: 'Primary button', type: 'button', width: 180, height: 52, content: 'Get started', style: '', css: { background: 'var(--c-main, #ff6b00)', color: '#111111', borderRadius: 12 } },
  { key: 'btn-dark', name: 'Dark button', type: 'button', width: 180, height: 52, content: 'Learn more', style: '', css: { background: '#111113', color: '#ffffff', borderRadius: 12 } },
  { key: 'btn-ghost', name: 'Outline button', type: 'button', width: 180, height: 52, content: 'Contact us', style: '', css: { borderWidth: 2, borderStyle: 'solid', borderColor: '#111113', color: '#111113', borderRadius: 12 } },
  { key: 'input', name: 'Input field', type: 'input', width: 320, height: 64, content: 'you@example.com', style: '', css: { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: '#d0d5dd', borderRadius: 10, color: '#111113' } },
  { key: 'logo', name: 'Logo', type: 'logo', width: 180, height: 48, content: 'Brand', style: '', css: { color: '#111113' } },
];

// FigJam-style whiteboard pieces.
const sticky = (key, name, background) => ({
  key, name, type: 'text', width: 220, height: 220, content: 'Write something…', style: '',
  css: { background, color: '#1f2937', fontSize: 20, fontWeight: 500, padding: 20, lineHeight: 1.35, boxShadow: '0 6px 16px rgba(0,0,0,0.12)', borderRadius: 4 },
});
export const WHITEBOARD = [
  sticky('sticky-yellow', 'Yellow sticky', '#fff3a3'),
  sticky('sticky-pink', 'Pink sticky', '#ffc9de'),
  sticky('sticky-green', 'Green sticky', '#c7f0cf'),
  sticky('sticky-blue', 'Blue sticky', '#c9e4ff'),
  {
    key: 'section', name: 'Section', type: 'container', width: 900, height: 560, content: '', style: '', frame: true,
    css: { background: 'rgba(148,163,184,0.12)', borderWidth: 1, borderStyle: 'solid', borderColor: 'rgba(148,163,184,0.5)', borderRadius: 12 },
    elements: [{ type: 'text', x: 20, y: 14, width: 300, height: 32, content: 'Section', style: '', css: { fontSize: 18, fontWeight: 600, color: '#475569' } }],
  },
];

// Canva's Text panel: "Add a heading / subheading / a little bit of body text".
export const TEXT_STYLES = [
  { key: 'heading', name: 'Add a heading', type: 'text', width: 640, height: 96, content: 'Add a heading', style: '', css: { fontSize: 64, fontWeight: 800, color: '#111113', lineHeight: 1.1 } },
  { key: 'subheading', name: 'Add a subheading', type: 'text', width: 520, height: 56, content: 'Add a subheading', style: '', css: { fontSize: 32, fontWeight: 600, color: '#111113' } },
  { key: 'body', name: 'Add a little bit of body text', type: 'text', width: 460, height: 64, content: 'Add a little bit of body text', style: '', css: { fontSize: 18, fontWeight: 400, color: '#3a3f47', lineHeight: 1.5 } },
];

// Font pairings for the Text panel (heading font / body font).
export const FONT_COMBOS = [
  { key: 'editorial', heading: 'Playfair Display', body: 'Inter', title: 'The Daily Edit', sub: 'Stories worth slowing down for' },
  { key: 'tech', heading: 'Space Grotesk', body: 'DM Sans', title: 'Ship faster', sub: 'Everything your team needs, in one place' },
  { key: 'bold', heading: 'Bebas Neue', body: 'Montserrat', title: 'BIG LAUNCH', sub: 'Doors open Friday at 9' },
  { key: 'friendly', heading: 'Poppins', body: 'Nunito', title: 'Hello there', sub: 'Make something you love' },
  { key: 'classic', heading: 'Lora', body: 'Open Sans', title: 'Since 1987', sub: 'Family recipes, made fresh daily' },
  { key: 'handmade', heading: 'Pacifico', body: 'Raleway', title: 'Sweet Bakes', sub: 'Small batch · Big heart' },
];

export function comboItem(combo) {
  return {
    key: `combo-${combo.key}`,
    name: combo.title,
    type: 'container',
    width: 560,
    height: 180,
    style: '',
    content: '',
    css: {},
    elements: [
      { type: 'text', x: 0, y: 0, width: 560, height: 96, content: combo.title, style: '', css: { fontFamily: fontStack(combo.heading), fontSize: 64, fontWeight: 700, color: '#111113', lineHeight: 1.1 } },
      { type: 'text', x: 0, y: 112, width: 560, height: 48, content: combo.sub, style: '', css: { fontFamily: fontStack(combo.body), fontSize: 22, color: '#3a3f47' } },
    ],
  };
}

export const imageItem = (src, width, height) => ({ type: 'image', width, height, content: src, style: '', css: { objectFit: 'cover' } });

// The top-level container under a world point, if any (new elements
// dropped inside a frame become its children, as before).
function containerAt(elements, x, y, width, height) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type === 'container' && x >= el.x && x + width <= el.x + el.width && y >= el.y && y + height <= el.y + el.height) return el;
  }
  return null;
}

/**
 * Turn an item into legacy elements placed at world point `at` (the item's
 * centre, or its top-left when `corner` is true). Returns { elements, rootId }.
 */
export function materialize(item, at, { corner = false, existing = [] } = {}) {
  const { elements: kids = [], key, name, note, frame, fromLibrary, category, ...base } = item;
  const x = Math.round(corner ? at.x : at.x - item.width / 2);
  const y = Math.round(corner ? at.y : at.y - item.height / 2);
  const rootId = newId(item.type);
  // Frames (screens) and whole sections/templates stay top-level; anything
  // else dropped inside a frame becomes its child, as before.
  const parent = frame || kids.length ? null : containerAt(existing, x, y, item.width, item.height);
  const root = {
    id: rootId,
    ...base,
    x,
    y,
    locked: false,
    ...(parent ? { parentId: parent.id } : {}),
  };
  const children = kids.map((k) => ({ ...k, id: newId(k.type), parentId: rootId, x: x + k.x, y: y + k.y, locked: false }));
  return { elements: [root, ...children], rootId };
}

// Copies of elements (and everything inside them), offset by `offset`.
// Returns { elements, ids } where ids are the copies of the given roots.
export function duplicate(all, rootIds, offset = 24) {
  const byParent = new Map();
  for (const el of all) {
    if (!el.parentId) continue;
    if (!byParent.has(el.parentId)) byParent.set(el.parentId, []);
    byParent.get(el.parentId).push(el);
  }
  const wanted = new Set();
  const stack = [...rootIds];
  while (stack.length) {
    const id = stack.pop();
    if (wanted.has(id)) continue;
    wanted.add(id);
    for (const k of byParent.get(id) || []) stack.push(k.id);
  }
  const map = new Map([...wanted].map((id) => [id, newId(all.find((e) => e.id === id)?.type || 'el')]));
  const groupMap = new Map();
  const elements = all
    .filter((el) => wanted.has(el.id))
    .map((el) => {
      const copy = { ...el, id: map.get(el.id), x: el.x + offset, y: el.y + offset, locked: false };
      if (el.parentId && map.has(el.parentId)) copy.parentId = map.get(el.parentId);
      if (el.groupId) {
        if (!groupMap.has(el.groupId)) groupMap.set(el.groupId, `group-${newId('g')}`);
        copy.groupId = groupMap.get(el.groupId);
      }
      return copy;
    });
  return { elements, ids: rootIds.map((id) => map.get(id)) };
}

// MIME type used when dragging an item from a panel onto the canvas.
export const DRAG_MIME = 'application/x-canvasio-item';
=======
// Element presets and insertion: everything the Elements / Text / Tools
// panels, drag-and-drop and keyboard shortcuts add to the canvas.
//
// An "item" is a legacy element template ({ type, width, height, content,
// style, css }) optionally with child `elements` positioned relative to it —
// the same shape LIBRARY_COMPONENTS already uses.

import { fontStack } from './fonts.js';
let seq = 0;
export const newId = (type) => `${type}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export const SHAPES = [
  { key: 'rect', name: 'Rectangle', type: 'container', width: 240, height: 160, style: '', content: '', css: { background: '#8b95a5' } },
  { key: 'rounded', name: 'Rounded rectangle', type: 'container', width: 240, height: 160, style: '', content: '', css: { background: '#8b95a5', borderRadius: 24 } },
  { key: 'circle', name: 'Circle', type: 'container', width: 180, height: 180, style: '', content: '', css: { background: '#8b95a5', borderRadius: 9999 } },
  { key: 'pill', name: 'Pill', type: 'container', width: 240, height: 72, style: '', content: '', css: { background: '#8b95a5', borderRadius: 9999 } },
  { key: 'outline', name: 'Outline box', type: 'container', width: 240, height: 160, style: '', content: '', css: { borderWidth: 3, borderStyle: 'solid', borderColor: '#8b95a5', borderRadius: 12 } },
  { key: 'divider', name: 'Divider', type: 'container', width: 320, height: 4, style: '', content: '', css: { background: '#8b95a5', borderRadius: 2 } },
];

export const FRAMES = [
  { key: 'desktop', name: 'Desktop', note: '1440 × 900', frame: true, type: 'container', width: 1440, height: 900, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'tablet', name: 'Tablet', note: '834 × 1112', frame: true, type: 'container', width: 834, height: 1112, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'mobile', name: 'Mobile', note: '390 × 844', frame: true, type: 'container', width: 390, height: 844, style: 'overflow-hidden', content: '', css: { background: '#ffffff' } },
  { key: 'section', name: 'Section', note: '1200 × 600', frame: true, type: 'container', width: 1200, height: 600, style: '', content: '', css: { background: '#f4f5f7' } },
];

export const UI_ITEMS = [
  { key: 'btn-primary', name: 'Primary button', type: 'button', width: 180, height: 52, content: 'Get started', style: '', css: { background: 'var(--c-main, #ff6b00)', color: '#111111', borderRadius: 12 } },
  { key: 'btn-dark', name: 'Dark button', type: 'button', width: 180, height: 52, content: 'Learn more', style: '', css: { background: '#111113', color: '#ffffff', borderRadius: 12 } },
  { key: 'btn-ghost', name: 'Outline button', type: 'button', width: 180, height: 52, content: 'Contact us', style: '', css: { borderWidth: 2, borderStyle: 'solid', borderColor: '#111113', color: '#111113', borderRadius: 12 } },
  { key: 'input', name: 'Input field', type: 'input', width: 320, height: 64, content: 'you@example.com', style: '', css: { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: '#d0d5dd', borderRadius: 10, color: '#111113' } },
  { key: 'logo', name: 'Logo', type: 'logo', width: 180, height: 48, content: 'Brand', style: '', css: { color: '#111113' } },
];

// FigJam-style whiteboard pieces.
const sticky = (key, name, background) => ({
  key, name, type: 'text', width: 220, height: 220, content: 'Write something…', style: '',
  css: { background, color: '#1f2937', fontSize: 20, fontWeight: 500, padding: 20, lineHeight: 1.35, boxShadow: '0 6px 16px rgba(0,0,0,0.12)', borderRadius: 4 },
});
export const WHITEBOARD = [
  sticky('sticky-yellow', 'Yellow sticky', '#fff3a3'),
  sticky('sticky-pink', 'Pink sticky', '#ffc9de'),
  sticky('sticky-green', 'Green sticky', '#c7f0cf'),
  sticky('sticky-blue', 'Blue sticky', '#c9e4ff'),
  {
    key: 'section', name: 'Section', type: 'container', width: 900, height: 560, content: '', style: '', frame: true,
    css: { background: 'rgba(148,163,184,0.12)', borderWidth: 1, borderStyle: 'solid', borderColor: 'rgba(148,163,184,0.5)', borderRadius: 12 },
    elements: [{ type: 'text', x: 20, y: 14, width: 300, height: 32, content: 'Section', style: '', css: { fontSize: 18, fontWeight: 600, color: '#475569' } }],
  },
];

// Canva's Text panel: "Add a heading / subheading / a little bit of body text".
export const TEXT_STYLES = [
  { key: 'heading', name: 'Add a heading', type: 'text', width: 640, height: 96, content: 'Add a heading', style: '', css: { fontSize: 64, fontWeight: 800, color: '#111113', lineHeight: 1.1 } },
  { key: 'subheading', name: 'Add a subheading', type: 'text', width: 520, height: 56, content: 'Add a subheading', style: '', css: { fontSize: 32, fontWeight: 600, color: '#111113' } },
  { key: 'body', name: 'Add a little bit of body text', type: 'text', width: 460, height: 64, content: 'Add a little bit of body text', style: '', css: { fontSize: 18, fontWeight: 400, color: '#3a3f47', lineHeight: 1.5 } },
];

// Font pairings for the Text panel (heading font / body font).
export const FONT_COMBOS = [
  { key: 'editorial', heading: 'Playfair Display', body: 'Inter', title: 'The Daily Edit', sub: 'Stories worth slowing down for' },
  { key: 'tech', heading: 'Space Grotesk', body: 'DM Sans', title: 'Ship faster', sub: 'Everything your team needs, in one place' },
  { key: 'bold', heading: 'Bebas Neue', body: 'Montserrat', title: 'BIG LAUNCH', sub: 'Doors open Friday at 9' },
  { key: 'friendly', heading: 'Poppins', body: 'Nunito', title: 'Hello there', sub: 'Make something you love' },
  { key: 'classic', heading: 'Lora', body: 'Open Sans', title: 'Since 1987', sub: 'Family recipes, made fresh daily' },
  { key: 'handmade', heading: 'Pacifico', body: 'Raleway', title: 'Sweet Bakes', sub: 'Small batch · Big heart' },
];

export function comboItem(combo) {
  return {
    key: `combo-${combo.key}`,
    name: combo.title,
    type: 'container',
    width: 560,
    height: 180,
    style: '',
    content: '',
    css: {},
    elements: [
      { type: 'text', x: 0, y: 0, width: 560, height: 96, content: combo.title, style: '', css: { fontFamily: fontStack(combo.heading), fontSize: 64, fontWeight: 700, color: '#111113', lineHeight: 1.1 } },
      { type: 'text', x: 0, y: 112, width: 560, height: 48, content: combo.sub, style: '', css: { fontFamily: fontStack(combo.body), fontSize: 22, color: '#3a3f47' } },
    ],
  };
}

export const imageItem = (src, width, height) => ({ type: 'image', width, height, content: src, style: '', css: { objectFit: 'cover' } });

// The top-level container under a world point, if any (new elements
// dropped inside a frame become its children, as before).
function containerAt(elements, x, y, width, height) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type === 'container' && x >= el.x && x + width <= el.x + el.width && y >= el.y && y + height <= el.y + el.height) return el;
  }
  return null;
}

/**
 * Turn an item into legacy elements placed at world point `at` (the item's
 * centre, or its top-left when `corner` is true). Returns { elements, rootId }.
 */
export function materialize(item, at, { corner = false, existing = [] } = {}) {
  const { elements: kids = [], key, name, note, frame, fromLibrary, category, ...base } = item;
  const x = Math.round(corner ? at.x : at.x - item.width / 2);
  const y = Math.round(corner ? at.y : at.y - item.height / 2);
  const rootId = newId(item.type);
  // Frames (screens) and whole sections/templates stay top-level; anything
  // else dropped inside a frame becomes its child, as before.
  const parent = frame || kids.length ? null : containerAt(existing, x, y, item.width, item.height);
  const root = {
    id: rootId,
    ...base,
    x,
    y,
    locked: false,
    ...(parent ? { parentId: parent.id } : {}),
  };
  const children = kids.map((k) => ({ ...k, id: newId(k.type), parentId: rootId, x: x + k.x, y: y + k.y, locked: false }));
  return { elements: [root, ...children], rootId };
}

// Copies of elements (and everything inside them), offset by `offset`.
// Returns { elements, ids } where ids are the copies of the given roots.
export function duplicate(all, rootIds, offset = 24) {
  const byParent = new Map();
  for (const el of all) {
    if (!el.parentId) continue;
    if (!byParent.has(el.parentId)) byParent.set(el.parentId, []);
    byParent.get(el.parentId).push(el);
  }
  const wanted = new Set();
  const stack = [...rootIds];
  while (stack.length) {
    const id = stack.pop();
    if (wanted.has(id)) continue;
    wanted.add(id);
    for (const k of byParent.get(id) || []) stack.push(k.id);
  }
  const map = new Map([...wanted].map((id) => [id, newId(all.find((e) => e.id === id)?.type || 'el')]));
  const groupMap = new Map();
  const elements = all
    .filter((el) => wanted.has(el.id))
    .map((el) => {
      const copy = { ...el, id: map.get(el.id), x: el.x + offset, y: el.y + offset, locked: false };
      if (el.parentId && map.has(el.parentId)) copy.parentId = map.get(el.parentId);
      if (el.groupId) {
        if (!groupMap.has(el.groupId)) groupMap.set(el.groupId, `group-${newId('g')}`);
        copy.groupId = groupMap.get(el.groupId);
      }
      return copy;
    });
  return { elements, ids: rootIds.map((id) => map.get(id)) };
}

// MIME type used when dragging an item from a panel onto the canvas.
export const DRAG_MIME = 'application/x-canvasio-item';
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
