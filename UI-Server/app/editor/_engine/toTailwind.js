// v2 nodes → React + Tailwind source (ARCHITECTURE.md §8).
//
// One component per top-level frame. Children are nested under their
// parent: positioned absolutely inside a normal frame, as flex items inside
// an auto-layout frame (which becomes a flex container). Each node's own
// classes (`className`) are kept as written; hidden layers are left out.

import { childrenMap } from './tree.js';

const px = (n) => `${Math.round(n * 100) / 100}px`;

// Text for a JSX child position: braces and angle brackets must be escaped.
export function jsxText(s) {
  return String(s ?? '').replace(/[{}<>]/g, (c) => `{'${c}'}`);
}

const attr = (s) => String(s ?? '').replace(/"/g, '&quot;');

export function componentName(name, fallback = 'Screen') {
  const words = String(name || '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const base = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') || fallback;
  return /^[A-Za-z]/.test(base) ? base : `${fallback}${base}`;
}

function effectStyle(node) {
  const style = {};
  const shadow = node.effects?.find((e) => e.type === 'drop-shadow' && e.enabled);
  if (shadow) style.boxShadow = `${shadow.x ?? 0}px ${shadow.y ?? 4}px ${shadow.blur ?? 20}px ${shadow.spread ?? 0}px ${shadow.color || 'rgba(0,0,0,0.4)'}`;
  const blur = node.effects?.find((e) => e.type === 'layer-blur');
  if (blur?.radius) style.filter = `blur(${blur.radius}px)`;
  if (node.opacity !== undefined && node.opacity !== null && node.opacity !== 100) style.opacity = node.opacity / 100;
  if (node.blendMode && node.blendMode !== 'normal') style.mixBlendMode = node.blendMode;
  return style;
}

function styleProp(base, node) {
  const style = { ...base, ...(node.meta?.legacy?.customGradient || {}), ...(node.meta?.legacy?.css || {}), ...effectStyle(node) };
  const entries = Object.entries(style).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!entries.length) return '';
  return ` style={{ ${entries.map(([k, v]) => `${k}: ${typeof v === 'number' ? v : `'${String(v).replace(/'/g, "\\'")}'`}`).join(', ')} }}`;
}

const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' };
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };

// Inline layout for a node: absolute inside a normal frame, a flex item
// inside an auto-layout frame, a flex container when it has auto layout.
function layoutStyle(n, { isRoot, flexParent }) {
  const st = {};
  if (isRoot) Object.assign(st, { width: px(n.width), height: px(n.height) });
  else if (flexParent) {
    const row = flexParent.mode === 'row';
    const fillMain = row ? n.sizing?.w === 'fill' : n.sizing?.h === 'fill';
    const fillCross = row ? n.sizing?.h === 'fill' : n.sizing?.w === 'fill';
    if (fillMain) st.flex = '1 1 0';
    else st[row ? 'width' : 'height'] = px(row ? n.width : n.height);
    if (fillCross) st.alignSelf = 'stretch';
    else st[row ? 'height' : 'width'] = px(row ? n.height : n.width);
    st.flexShrink = fillMain ? undefined : 0;
  } else Object.assign(st, { left: px(n.x), top: px(n.y), width: px(n.width), height: px(n.height) });
  if (n.layout?.mode) {
    const [t, r, b, l] = n.layout.padding || [0, 0, 0, 0];
    Object.assign(st, {
      display: 'flex',
      flexDirection: n.layout.mode === 'row' ? 'row' : 'column',
      gap: px(n.layout.gap || 0),
      padding: `${px(t)} ${px(r)} ${px(b)} ${px(l)}`,
      justifyContent: JUSTIFY[n.layout.justify] || 'flex-start',
      alignItems: ALIGN[n.layout.align] || 'flex-start',
    });
    if (n.layout.hugW && !isRoot && !flexParent) st.width = 'max-content';
    if (n.layout.hugH && !flexParent) st.height = isRoot ? 'auto' : 'max-content';
  }
  return st;
}

function renderNode(page, id, depth, kids, ctx) {
  const n = page.nodes[id];
  if (n.visible === false || n.type === 'connector') return null;
  const pad = '  '.repeat(depth);
  const position = ctx.isRoot ? 'relative overflow-hidden' : ctx.flexParent ? 'relative' : 'absolute';
  const cls = [position, n.className].filter(Boolean).join(' ');
  // A prototype link becomes navigation to the target screen's route.
  const target = n.interactions?.[0]?.to && ctx.routeOf?.(n.interactions[0].to);
  const nav = target ? ` onClick={() => (window.location.hash = '${target}')}` : '';
  const open = (tag, extra = '') => `${pad}<${tag} className="${attr(cls)}"${styleProp(layoutStyle(n, ctx), n)}${nav}${extra}`;
  const children = (kids.get(id) || [])
    .map((c) => renderNode(page, c, depth + 1, kids, { isRoot: false, flexParent: n.layout?.mode ? n.layout : null, routeOf: ctx.routeOf }))
    .filter(Boolean);

  if (n.meta?.legacyType === 'image') {
    return `${open('img', ` src="${attr(n.meta.legacy.content)}" alt=""`)} />`;
  }
  if (n.type === 'text') {
    return `${open('div')}>\n${pad}  ${jsxText(n.characters)}\n${pad}</div>`;
  }
  if (n.type === 'widget' && n.kind === 'button') {
    return `${open('button', ' type="button"')}>\n${pad}  ${jsxText(n.label)}\n${pad}</button>`;
  }
  if (n.type === 'widget' && n.kind === 'input') {
    return `${open('input', ` placeholder="${attr(n.label)}"`)} />`;
  }
  if (n.type === 'widget' && n.kind === 'logo') {
    return `${open('div')}>\n${pad}  <span className="font-bold">${jsxText(n.label)}</span>\n${pad}</div>`;
  }
  if (!children.length) return `${open('div')} />`;
  return `${open('div')}>\n${children.join('\n')}\n${pad}</div>`;
}

// One element and everything inside it as a JSX snippet ("Copy as code").
export function nodeToJsx(page, id) {
  if (!page.nodes[id]) return '';
  return renderNode(page, id, 0, childrenMap(page), { isRoot: true, flexParent: null }) || '';
}

// One { name, fileName, code } per top-level frame on the page.
export function pageToComponents(page) {
  const kids = childrenMap(page);
  const roots = (kids.get(null) || []).filter((id) => page.nodes[id]?.type === 'frame');
  const used = new Set();
  const names = new Map();
  roots.forEach((id, i) => {
    const n = page.nodes[id];
    let name = componentName(n.meta?.screen, `Screen${i + 1}`);
    for (let k = 2; used.has(name); k++) name = `${componentName(n.meta?.screen, `Screen${i + 1}`)}${k}`;
    used.add(name);
    names.set(id, name);
  });
  const routeOf = (frameId) => (names.has(frameId) ? `#/${names.get(frameId)}` : null);
  return roots.map((id) => {
    const name = names.get(id);
    const code = `export default function ${name}() {\n  return (\n${renderNode(page, id, 2, kids, { isRoot: true, flexParent: null, routeOf })}\n  );\n}\n`;
    return { name, fileName: `${name}.jsx`, code };
  });
}
